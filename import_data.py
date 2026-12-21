"""Rebuild the read-only catalog. Never touch teachers' data."""
import csv,json,re,sqlite3,zipfile,os,unicodedata
from pathlib import Path
from docx import Document
from extract import BASE,ROOT,CACHE
def norm(s):
    return ''.join(c for c in unicodedata.normalize('NFD',s.lower()) if not unicodedata.combining(c) and not c.isspace())
def load(p):
    return json.loads(p.read_text(encoding='utf8'))
def level(page,starts):
    return ['1','2','3','4','5','6','7-9'][sum(page>=x for x in starts)-1]

def materials(c):
    for path in sorted(ROOT.glob('标准/*.pdf')):
        c.execute('insert into files values(null,?,?,?)',('标准',str(path.relative_to(ROOT)),''))
    for path in sorted(ROOT.glob('真题/*.zip')):
        with zipfile.ZipFile(path,metadata_encoding='gbk') as z:
            for name in z.namelist():
                if name.lower().endswith('.pdf'):
                    c.execute('insert into files values(null,?,?,?)',(path.stem,str(path.relative_to(ROOT)),name))
    seen=set()
    for path in sorted(ROOT.glob('文献/**/*.csv')):
        with path.open(encoding='utf-8-sig') as f:
            for row in csv.DictReader(f):
                title=row['title'].strip()
                if not title or title.lower() in seen:continue
                seen.add(title.lower())
                entry('文献',title,'',row['authors']+' '+row['year'],row['abstract'],0,path.name)
    path=next(ROOT.glob('附件3*.docx'))
    for p in Document(path).paragraphs:
        s=p.text.strip()
        if len(s)>22:entry('理论',s[:22],'','',s,0,path.name)
    path=next(ROOT.glob('标准/附件4 *docx'))
    d=Document(path)
    for i,t in enumerate(d.tables):
        previous=''
        for r in t.rows[1:]:
            cells=[v.text.strip() for v in r.cells]
            if cells[-1]=='同上':cells[-1]=previous
            previous=cells[-1]
            if len(cells)>=2 and cells[-2].strip('* '):
                entry('偏误',cells[-2].strip('* '),'',d.paragraphs[i*2+1].text,cells[-1],0,path.name+' '+d.paragraphs[i*2+2].text)

def questions(c):
    for f in sorted(CACHE.glob('H*.json')):
        if f.stem=='hsk':continue
        pages=[re.sub(r'\s+','',s.replace('tiengtrungnet.com','')) for s in load(f)]
        for p,text in enumerate(pages[:19],1):
            if '卷答案' in text:break
            parts=re.split(r'(4[1-9]|[56][0-9]|70|7[6-9]|80)[．.、]',text)
            if len(parts)<3:continue
            options=re.findall(r'[A-F]([^A-F]{1,55})',parts[0].split('例如')[0].split('题',1)[-1])
            for k in range(1,len(parts),2):
                num=parts[k];n=int(num)
                body=parts[k+1].split('H3')[0].rstrip('-0123456789')
                if n<=60:
                    if len(options) not in [5,6] or not re.search('[（(][）)]',body) or len(body)>130:continue
                    opts=options
                elif n<=70:
                    group=re.fullmatch(r'(.+★.+)A([^ABC]+)B([^ABC]+)C([^ABC]+)',body)
                    if not group:continue
                    body=group[1];opts=group.groups()[1:]
                else:
                    if not re.search('[（(][^一-鿿]{1,14}[）)]',body):continue
                    opts=[]
                for ap,a in enumerate(pages[max(p,14):],max(p,14)+1):
                    pattern='([A-F])' if opts else '([一-鿿])(?=7[7-9]|80|$)'
                    m=re.search(num+r'[．.、]'+pattern,a)
                    if m and (not opts or ord(m[1])-65<len(opts)):
                        c.execute('insert or ignore into quiz values(?,?,?,?,?,?,?)',(f.stem,num,body,json.dumps(opts,ensure_ascii=False),m[1],p,ap))
                        break


def entry(kind,title,lvl,reading,body,page,source='新版 HSK 考试大纲 2025-11'):
    db.execute('insert into entries values(null,?,?,?,?,?,?,?,?)',(kind,title,lvl,reading,body,page,source,norm(reading)))

if __name__=='__main__':
    from syllabus import parse
    temp=CACHE/'build.sqlite'
    db=sqlite3.connect(temp)
    db.executescript("""
    drop table if exists entries; drop table if exists files; drop table if exists quiz;
    create table entries(id integer primary key,kind,title,lvl,reading,body,page,source,plain);
    create index ix_title on entries(title);
    create index ix_kind on entries(kind,lvl);
    create table files(id integer primary key,category,path,member);
    create table quiz(paper,num,body,options,answer,page,answerpage,primary key(paper,num));
    """)
    parse(load(CACHE/'hsk.json'),entry,level)
    materials(db)
    questions(db)
    print(db.execute('select kind,count(*) from entries group by kind').fetchall())
    print(db.execute('select count(*),count(distinct paper) from quiz').fetchone())
    db.commit()
    db.close()
    os.replace(temp,CACHE/'catalog.sqlite')
