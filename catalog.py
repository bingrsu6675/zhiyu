import sqlite3,re,json,unicodedata
from pathlib import Path
from contextlib import closing
from functools import lru_cache

from lessons import lesson,grammar_matches,ORIGINS,SHAPES
HERE=Path(__file__).resolve().parent
CHARS=json.loads((HERE/'characters.json').read_text(encoding='utf8'))
def enrich(r):
    if r['kind'] in ('汉字','书写字') and r['title'] in CHARS:
        r['char']=CHARS[r['title']]
        r['reading']=' / '.join(r['char']['sounds'])
    return r

def rows(sql,*params):
    with closing(sqlite3.connect((HERE/'data/catalog.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
        db.row_factory=sqlite3.Row
        return [dict(r) for r in db.execute(sql,params)]

def search(q='',kind='',level='',start=0):
    q=q.strip()
    plain=''.join(x for x in unicodedata.normalize('NFD',q.lower()) if not unicodedata.combining(x))
    cond="(?='' or kind=?) and (?='' or lvl=?) and (instr(lower(title),lower(?)) or instr(plain,?) or (kind in ('文献','理论','偏误') and instr(body||reading,?)))"
    args=(kind,kind,level,level,q,plain,q)
    if kind in ('汉字','书写字') and plain and plain.isascii():
        matches=[enrich(r) for r in rows('select * from entries where kind=? and (?="" or lvl=?)',kind,level,level)
            if any(plain==''.join(x for x in unicodedata.normalize('NFD',v) if not unicodedata.combining(x)) for v in CHARS.get(r['title'],{}).get('sounds',[]))]
        return dict(total=len(matches),items=matches[start:start+24])
    return dict(total=rows('select count(*) n from entries where '+cond,*args)[0]['n'],
                items=list(map(enrich,rows('select * from entries where '+cond+' order by title=? desc,plain=? and plain!="" desc,id limit 24 offset ?',*args,q,plain,start))))

@lru_cache(maxsize=1000)
def link(key):
    if not key:return None
    special={'过':'动态助词 过','比':'（1）A比B+形容词','把':'“把”字句1'}
    found=rows("select * from entries where title=? and kind in ('语法','词汇','汉字','偏误') order by id limit 1",special.get(key,key))
    return found[0] if found else None

@lru_cache
def dictionary():
    words={}
    for r in rows("select * from entries where kind='词汇' order by id"):
        for w in (r['title'].replace('（','').replace('）',''),re.sub('（.*?）','',r['title'])):
            words.setdefault(w,r)
    return words

def analyze(text,level):
    words=dictionary()
    tokens=[];i=0
    while i<len(text):
        w=next((text[i:i+n] for n in range(min(10,len(text)-i),0,-1) if text[i:i+n] in words),text[i])
        r=words.get(w)
        lvl=r['lvl'] if r else '未收录' if re.match('[一-鿿a-zA-Z]',w) else ''
        state='普通'
        if lvl=='未收录':state='未收录'
        elif lvl=='7-9' and level in (7,8):state='合并级'
        elif lvl and int(lvl[0])>level:state='超级'
        tokens.append(dict(w=w,lvl=lvl,state=state,start=i,end=i+len(w),id=r and r['id']))
        i+=len(w)
    grammar,fragments=grammar_matches(text,tokens,rows)
    return dict(tokens=tokens,chars=sum(c.isalnum() for c in text),unique=len({t['w'] for t in tokens if t['id']}),
                grammar=grammar,fragments=fragments,
                high=list(dict.fromkeys(t['w'] for t in tokens if t['state']=='超级')))

@lru_cache
def characters():
    return {v['title']:v for v in rows("select id,title,lvl from entries where kind='汉字'")}

def detail(id):
    r=rows('select * from entries where id=?',id)[0]
    enrich(r)
    w=r['title']
    if 'char' in r:
        r['origin']=ORIGINS.get(w,'待专家核定')
        r['same']=[dict(sound=sound,items=[a for k,a in characters().items() if k!=w and sound in CHARS.get(k,{}).get('sounds',[])]) for sound in r['char']['sounds']]
        similar=set(''.join(s for s in SHAPES if w in s))-{w}
        r['similar']=[characters()[k] for k in sorted(similar) if k in characters()]
        r['words']=rows("select id,title,reading,lvl from entries where kind='词汇' and instr(title,?) order by length(title),id limit 20",w)
    if w=='动态助词 过' :w='过'
    r['related']=rows("select id,title,lvl,kind,reading from entries where id<>? and instr(title,?) and kind in ('词汇','汉字','语法','书写字','偏误') order by title=? desc,kind='语法' desc,length(title) limit 12",id,w,w)
    r['questions']=rows('select paper,num,body from quiz where instr(options,?) or instr(body,?) limit 4','"'+w+'"',w)
    r['examples']=[]
    for a in rows("select * from quiz where num between '51' and '60' and (instr(body,?) or instr(options,?))",w,'"'+w+'"'):
        sentence=re.sub('[（(][）)]',json.loads(a['options'])[ord(a['answer'])-65],a['body'])
        if w in sentence:r['examples'].append([sentence,a['paper']+' #'+a['num']])
        if len(r['examples'])==3:break
    lesson(r)
    return r
