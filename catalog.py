import sqlite3,re,json,unicodedata
from pathlib import Path
from contextlib import closing
from functools import lru_cache

from lessons import lesson,grammar_matches,ORIGINS,SHAPES
HERE=Path(__file__).resolve().parent
CHARS=json.loads((HERE/'characters.json').read_text(encoding='utf8'))
HANZI=json.loads((HERE/'hanzi-reference/characters.json').read_text(encoding='utf8'))
PHRASES=json.loads((HERE/'hanzi-reference/phrases.json').read_text(encoding='utf8'))
for key,info in CHARS.items():
    if not info.get('radical'):
        info['radical']=HANZI[key]['radical']
    if not info.get('struct'):
        info['struct']={'⿰':'左右结构','⿱':'上下结构','⿴':'全包围结构','⿲':'左中右结构','⿳':'上中下结构'}.get(HANZI[key]['parts'][:1],{'币':'上下结构','死':'半包围结构'}.get(key,'独体结构'))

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

USAGE={
 '盛':{'chéng':'把食物装入容器，如盛饭、盛汤。','shèng':'形容兴旺或丰富，如茂盛、丰盛。'},
 '长':{'cháng':'表示长度或时间，如长短、长久。','zhǎng':'表示成长或负责人，如长大、校长。'},
 '行':{'xíng':'表示行走或可行，如步行、行得通。','háng':'表示行业或行列，如银行、一行字。','héng':'用于道行（dàohéng），指修行的功夫或本领。'},
 '乐':{'lè':'表示愉快，如快乐。','yuè':'用于音乐、乐器。'},
 '重':{'chóng':'表示重复，如重新。','zhòng':'表示分量大或重要，如重物、重点。'},
 '好':{'hǎo':'描述性质，如好人、好看。','hào':'表示喜爱，如爱好、好学。'},
 '得':{'dé':'表示获得，如得到。','děi':'表示必须，如我得走了。','de':'连接补语，如跑得快。'}}
STRUCTURE={'pictographic':'象形','pictophonetic':'形声','ideographic':'表意（会意或指事等）'}
def formation(w):
    info=HANZI[w]
    kind=ORIGINS.get(w) or {'刀':'象形','十':'指事','信':'会意','休':'会意','牙':'象形','毛':'象形','斤':'象形','门':'象形','雨':'象形','八':'指事','体':'形声（据繁体“體”）'}.get(w)
    if kind:return kind
    return STRUCTURE.get(info.get('type'),'待考证')

@lru_cache
def word_sounds():
    # Align whole syllables to characters. Substring matching confuses e.g. an and ang.
    index={}
    for r in rows("select id,title,reading,lvl from entries where kind='词汇' order by length(title),id"):
        word=r['title']
        if not all(c in CHARS for c in word):continue
        reading=unicodedata.normalize('NFC',re.sub(r"[-’' ·]","",r['reading'].lower()))
        paths={reading:[]}
        for c in word:
            paths={tail[len(py):]:seq+[py] for tail,seq in paths.items() for py in CHARS[c]['sounds'] if tail.startswith(py)}
        if '' not in paths:continue
        for pair in set(zip(word,paths[''])):
            index.setdefault(pair,[]).append(r)
    return index

@lru_cache
def homophones():
    groups={}
    for c,row in characters().items():
        for sound in CHARS[c]['sounds']:groups.setdefault(sound,[]).append(row)
    return groups

def detail(id):
    r=rows('select * from entries where id=?',id)[0]
    enrich(r)
    w=r['title']
    if r['kind'] in ('词汇','汉字','书写字') and len(w)==1:
        r['readings']=list(dict.fromkeys(CHARS.get(w,{}).get('sounds',[])))
    if r['kind']=='词汇' and len(w)==1:r['characterEntry']=characters().get(w)
    if 'char' in r:
        r['origin']=formation(w)
        meta=HANZI[w]
        r['formationNote']=''
        if meta.get('type')=='pictophonetic' and meta.get('semantic') and meta.get('phonetic') and '形声' in r['origin']:
            r['formationNote']=f"形旁「{meta['semantic']}」提示意义，声旁「{meta['phonetic']}」提示读音。古今读音可能不同。"
        r['uses']=[]
        for sound in r['char']['sounds']:
            items=word_sounds().get((w,sound),[])
            examples=[a for a in items if len(a['title'])>1][:6]
            tip=USAGE.get(w,{}).get(sound,'')
            if not tip and not examples and sound in PHRASES.get(w,{}):
                tip='补充读音示例（cnchar） · '+PHRASES[w][sound]
            r['uses'].append(dict(sound=sound,words=examples,tip=tip))
        r['same']=[dict(sound=sound,items=[a for a in homophones()[sound] if a['title']!=w]) for sound in r['char']['sounds']]
        similar=set(''.join(s for s in SHAPES if w in s))-{w}
        r['similar']=[characters()[k] for k in sorted(similar) if k in characters()]
        # When no curated pair is available, show same-layout, same-component candidates separately.
        r['candidates']=[]
        parts=meta['parts']
        if not r['similar'] and len(parts)==3 and parts[0] in '⿰⿱' and '？' not in parts:
            for k in characters():
                other=HANZI[k]['parts']
                if k!=w and len(other)==3 and other[0]==parts[0] and other[2]==parts[2] and abs(CHARS[k]['n']-r['char']['n'])<=2:
                    r['candidates'].append(characters()[k])
            r['candidates']=r['candidates'][:5]
        r['words']=rows("select id,title,reading,lvl from entries where kind='词汇' and instr(title,?) order by length(title),id limit 20",w)
        clue=min((word for group in r['uses'] for word in group['words'] if word['title'].count(w)==1),
                 key=lambda a:(int(a['lvl'][0]),len(a['title'])),default=None)
        distractors=[a['title'] for a in r['similar']+r['candidates']]+[a['title'] for group in r['same'] for a in group['items']]
        options=list(dict.fromkeys(distractors+[c for c in '山水木火日月' if c!=w]))[:3]
        options.insert(id%4,w)
        r['drill']=dict(clue=clue,options=options)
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
