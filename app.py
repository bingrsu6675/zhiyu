import os,sys,time,json,zipfile,io,threading,webbrowser,uuid
from functools import lru_cache
from fastapi import FastAPI,HTTPException,UploadFile,Response,Request
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel,Field
from pathlib import Path
import uvicorn
from catalog import HERE,rows,search,detail,analyze,link
import agents,store,accounts,classroom
from fastapi import Depends

app=FastAPI(title='知语 · 国际中文教学',dependencies=[Depends(accounts.authorize)])
app.include_router(accounts.router)
app.include_router(classroom.router)
app.add_middleware(TrustedHostMiddleware,allowed_hosts=['127.0.0.1','localhost','testserver'])
store.initialize()

from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import JSONResponse

@app.exception_handler(RequestValidationError)
async def invalid_input(request:Request,exc:RequestValidationError):
    if request.url.path.startswith('/api/auth/'):
        # The default response echoes invalid fields, including short passwords.
        return JSONResponse({'detail':'请检查账号、身份和密码，密码需为 8 至 128 位。'},status_code=422)
    return await request_validation_exception_handler(request,exc)

@app.middleware('http')
async def local_only(request:Request,call_next):
    if request.method!='GET' and request.headers.get('origin') not in (None,str(request.base_url).rstrip('/')):
        return Response(status_code=403)
    res=await call_next(request)
    res.headers['Cache-Control']='no-store'
    res.headers['X-Frame-Options']='DENY'
    return res

@app.get('/api/home')
def home():
    if store.current.get()['role']=='student':
        return dict(files=[],counts={r['kind']:r['n'] for r in rows('select kind,count(*) n from entries group by kind')},
                    papers=rows('select paper,count(*) n from quiz group by paper'))
    files=rows('select * from files')
    return dict(asr=bool(os.getenv('ZHIYU_ASR_URL')),counts={r['kind']:r['n'] for r in rows('select kind,count(*) n from entries group by kind')},
        papers=rows('select paper,count(*) n from quiz group by paper'),files=files,
        ai=bool(os.getenv('DEEPSEEK_API_KEY')),model=agents.MODEL,db='PostgreSQL' if store.DSN else 'SQLite')
app.get('/api/search')(search)
@app.get('/api/saved')
def saved(ids:str=''):
    keys=list(dict.fromkeys(int(s) for s in ids.split(',') if s.isdecimal() and len(s)<10))[:500]
    if not keys:return []
    found=rows("select * from entries where id in ("+','.join('?' for _ in keys)+")",*keys)
    return sorted(found,key=lambda a:keys.index(a['id']))

@app.get('/api/entry/{id}')
def entry(id:int):
    try:r=detail(id)
    except IndexError:raise HTTPException(404)
    r['added']=[a for a in store.records('resource') if a['entry']==id and a['published']]
    return r

@app.get('/api/stroke/{char}')
def stroke(char:str):
    if len(char)!=1 or not '一'<=char<='鿿':raise HTTPException(404)
    file=HERE/'node_modules/hanzi-writer-data'/(char+'.json')
    if not file.is_file():raise HTTPException(404)
    return Response(file.read_bytes(),media_type='application/json')

@app.get('/api/file/{id}')
def file(id:int):
    found=rows('select * from files where id=?',id)
    if not found:raise HTTPException(404)
    r=found[0];path=HERE.parent/r['path']
    if not path.is_file():raise HTTPException(404,'原文件已移动')
    if r['member']:
        with zipfile.ZipFile(path,metadata_encoding='gbk') as z:data=z.read(r['member'])
    else:data=path.read_bytes()
    return Response(data,media_type='application/pdf',headers={'Content-Disposition':'inline'})

class Essay(BaseModel):
    text:str=Field(min_length=1,max_length=5000)
    level:int=Field(ge=1,le=9)
    student:str=Field(default='',max_length=80)
    group:str=Field(default='',max_length=60)
    title:str=Field(default='',max_length=120)
    goal:str=Field(default='',max_length=500)
    ai:bool=False

@app.post('/api/analyze')
def segment(e:Essay):return analyze(e.text,e.level)

@app.post('/api/review')
def review(e:Essay):
    start=time.monotonic()
    res=agents.review(e)
    res['high']=analyze(e.text,e.level)['high']
    for a in res['items']:
        if a['entry']:
            a['summary']=rows('select title,reading,lvl,kind,body from entries where id=?',a['entry'])[0]
    res['trace']=store.save('audit',dict(action='复核',model=res['model'],version=res['version'],count=len(res['items']),seconds=round(time.monotonic()-start,2),warning=res['warning']))
    return res

class Ask(Essay):
    question:str=Field(min_length=1,max_length=500)

@app.post('/api/ask')
def ask(e:Ask):
    term=e.question.strip('？? 。').removeprefix('查询').strip()
    import re
    quoted=re.search('[“「《"]([^”」》"]+)[”」》"]',term)
    if quoted:term=quoted[1]
    else:term=re.sub('^(请问|请解释|查一下|请查|解释一下|什么是)|(?:怎么用|是什么意思|的用法|的意思|是什么等级|是几级|怎么读)$','',term).strip()
    found=link(term) or next(iter(search(term)['items']),None)
    if found and found['kind'] not in ('词汇','语法','汉字','书写字'):found=None
    answer=(found['title']+' '+found['reading']+' '+found['body']) if found else '可直接输入词语或句式查询，如“过”。复杂追问需开启模型。'
    if e.ai:
        try:
            a=agents.complete('根据作文和所给大纲证据回答教学追问，证据不足时说明，不虚构等级，返回 {"answer":"简明解释和练习"}。',dict(question=agents.redact(e.question,e.student),text=agents.redact(e.text,e.student),level=e.level,evidence=found if found and found['kind'] in ['语法','词汇','汉字'] else None))
            answer=str(a['answer'])
        except Exception:answer='模型暂不可用。'+answer
        store.save('audit',dict(action='助教追问',model=agents.MODEL))
    return dict(answer=answer,entry=found and found['id'])

class Report(Essay):
    submission:str=Field(default='',max_length=32)
    revision:int=Field(default=0,ge=0)
    items:list[dict]
    advice:str=Field(max_length=5000)
    dimensions:list[str]
    model:str
    trace:str
    version:str
@app.post('/api/reports')
def archive(e:Report):
    last=0
    for a in e.items:
        try:
            m=agents.Mark.model_validate(a)
            if a['status']!='确认' or m.start<last or not m.fix.strip() or m.fix==m.old or e.text[m.start:a['end']]!=m.old:raise ValueError()
            last=a['end']
        except (KeyError,ValueError,TypeError):raise HTTPException(422,'标注与原文不一致，请重新核对')
    if e.submission:return classroom.grade(e)
    return store.save('report',dict(e.model_dump(),published=False))
@app.get('/api/history')
def history():return store.records('report')

class Student(BaseModel):
    student:str=Field(min_length=1,max_length=80)
    group:str=Field(max_length=60)
    level:int=Field(ge=1,le=9)

@app.get('/api/students')
def students():
    known={}
    for record in store.records('report')+store.records('student'):
        key=(record['group'],record['student'])
        if key[1] and key not in known:
            known[key]=dict(group=key[0],student=key[1],level=record['level'])
    return list(known.values())

@app.post('/api/students')
def new_student(s:Student):
    s.student=s.student.strip()
    s.group=s.group.strip()
    if not s.student:raise HTTPException(422,'请输入姓名或学生代号')
    if any(a['student']==s.student and a['group']==s.group for a in students()):
        raise HTTPException(409,'该班已有此学生，请核对同名学生的代号。')
    return store.save('student',s.model_dump())
class Update(BaseModel):
    student:str
    group:str
    published:bool
    recipient:str=Field(default='',max_length=64)
@app.put('/api/reports/{id}')
def update(id:str,u:Update):
    if u.published and not u.student.strip():raise HTTPException(422,'请先关联学生')
    u.recipient=accounts.normalize(u.recipient) if u.published else ''
    if u.published:
        with store.session() as run:
            if not run("select id from zh_users where role='student' and name=?",u.recipient).fetchone():
                raise HTTPException(422,'请填写已注册的学生账号，档案代号不能代替账号')
    try:
        if not store.change('report',id,u.model_dump()):raise HTTPException(404)
    except ValueError as exc:
        raise HTTPException(422,str(exc))
    return True

@app.get('/api/learning')
def learning():
    answers=store.records('answer')
    latest={(r['paper'],r['num']):r for r in reversed(answers)}
    reports=[]
    with store.session() as run:
        for payload,created,teacher in run('''select r.payload,r.created,u.name from zh_delivery d
                join zh_records r on d.report=r.id join zh_users u on u.id=r.owner
                where d.recipient=? and r.kind='report' order by r.created desc''',store.owner()):
            data=json.loads(payload)
            if not data['published']:continue
            visible={k:data[k] for k in ('title','level','goal','text','dimensions','advice')}
            visible['items']=[{k:item.get(k) for k in ('dim','old','fix','reason','entry','start','end')} for item in data['items']]
            reports.append(dict(visible,teacher=teacher,time=created[:10],submission=data.get('submission','')))
    return dict(done=len(latest),correct=sum(a['correct'] for a in latest.values()),reports=reports)

@app.get('/api/quiz')
def quiz(paper:str='',wrong:bool=False):
    results=store.records('answer')
    latest={r['paper']+r['num']:r for r in reversed(results)}
    out=[]
    for a in rows("select * from quiz where ?='' or paper=? order by paper,num",paper,paper):
        a.pop('answer')
        a['options']=json.loads(a['options'])
        a['last']=latest.get(a['paper']+a['num'])
        if not wrong or a['last'] and not a['last']['correct']:out.append(a)
    return out
class Answer(BaseModel):
    paper:str
    num:str
    choice:str=Field(pattern='^[A-F一-鿿]$')
@app.post('/api/answer')
def answer(a:Answer):
    matches=rows('select * from quiz where paper=? and num=?',a.paper,a.num)
    if not matches:raise HTTPException(404)
    if (matches[0]['options']=='[]') != ('一'<=a.choice<='鿿'):raise HTTPException(422,'请按题型填写答案')
    r=matches[0];w=json.loads(r['options'])[ord(r['answer'])-65] if r['options']!='[]' else r['answer']
    info=dict(a.model_dump(),answer=r['answer'],word=w,correct=r['answer']==a.choice)
    store.save('answer',info)
    return info

class Material(BaseModel):
    type:str=Field(default='教学提示',pattern='^(教学提示|例句|练习题|话题推荐)$')
    entry:int
    content:str=Field(max_length=2000)
    ai:bool=False
@app.post('/api/material')
def add(m:Material):
    item=entry(m.entry)
    content=m.content.strip()
    if m.ai:
        try:
            content=str(agents.complete('请生成符合等级的'+m.type+'，例句给两句，练习题要有理解和产出各一题及答案。返回 {"content":"分行文本"}。', {k:item[k] for k in ('title','lvl','body','reading')})['content'])
        except Exception:raise HTTPException(503,'生成失败，可手动录入')
    if not content:raise HTTPException(422,'请输入资源内容')
    return store.save('resource',dict(type=m.type,title=item['title'],entry=m.entry,content=content,published=False,source=agents.MODEL if m.ai else '教师'))
@app.get('/api/material')
def resource():return store.records('resource')
@app.put('/api/material/{id}')
def publish(id:str,published:bool):return store.change('resource',id,dict(published=published))

@app.post('/api/transcribe')
def transcribe(file:UploadFile):
    import httpx
    url=os.getenv('ZHIYU_ASR_URL')
    if not url:raise HTTPException(503,'未配置语音识别，仍可播放并手动转写。')
    data=file.file.read(20_000_001)
    ext=Path(file.filename or '').suffix.lower()
    if ext not in {'.mp3','.m4a','.wav','.webm','.ogg'} or len(data)>20_000_000:
        raise HTTPException(422,'请上传 20 MB 以内的 mp3、m4a、wav、webm 或 ogg')
    key=os.getenv('ZHIYU_ASR_KEY')
    try:
        headers={'Authorization':'Bearer '+key} if key else {}
        res=httpx.post(url,files={'file':('speech'+ext,data,file.content_type)},headers=headers,
                       data={'language':'zh','model':os.getenv('ZHIYU_ASR_MODEL','whisper-1')},timeout=75)
        res.raise_for_status()
        text=res.json()['text']
        if not isinstance(text,str) or not text.strip():raise ValueError()
        return {'text':text}
    except Exception:raise HTTPException(503,'语音转写失败，请重试或手动录入。')

ocr_lock=threading.Lock()
@lru_cache
def engine():
    from rapidocr import RapidOCR
    return RapidOCR()
@app.post('/api/ocr')
def ocr(file:UploadFile):
    from PIL import Image,ImageOps
    import numpy as np
    raw=file.file.read(12_000_001)
    if len(raw)>12_000_000:raise HTTPException(413,'文件上限为 12 MB')
    try:
        image=Image.open(io.BytesIO(raw))
        if image.width*image.height>24000000:raise ValueError()
        image=ImageOps.exif_transpose(image).convert('RGB')
        image.thumbnail((2000,2000))
    except Exception:raise HTTPException(422,'请上传 2400 万像素以内的图片')
    try:
        with ocr_lock:result=engine()(np.array(image)[:,:,::-1].copy(),return_word_box=True,return_single_char_box=True)
        if not result.txts:raise ValueError()
        lines=[]
        for i,(t,s,b) in enumerate(zip(result.txts,result.scores,result.boxes)):
            flags=[]
            if result.word_results and i<len(result.word_results):
                pos=0
                for word,score,box in result.word_results[i]:
                    off=t.find(word,pos)
                    if off<0:continue
                    if score<0.90:flags.append(dict(index=off,word=word,score=float(score),points=[[int(x),int(y)] for x,y in box]))
                    pos=off+len(word)
            lines.append(dict(text=t,score=round(float(s),3),box=b.tolist(),width=image.width,height=image.height,flags=flags))
        return lines
    except Exception:raise HTTPException(422,'未能识别文字，确认模型依赖或手动录入')
@app.get('/teacher')
@app.get('/student')
@app.get('/login')
@app.get('/register')
def workspace_page():
    from fastapi.responses import FileResponse
    return FileResponse(HERE/'dist/index.html')

@app.get('/entry/{kind}/{id}')
def entry_page(kind:str,id:int):
    from fastapi.responses import FileResponse
    return FileResponse(HERE/'dist/index.html')

app.mount('/', StaticFiles(directory=HERE/'dist',html=True))
if __name__=='__main__':
    port=int(os.getenv('ZHIYU_PORT','8877'))
    if '--open' in sys.argv:
        import urllib.request
        def launch():
            url=f'http://127.0.0.1:{port}/'
            for _ in range(30):
                try:
                    with urllib.request.urlopen(url+'api/auth/me',timeout=1) as r:
                        if 'user' in json.load(r):webbrowser.open(url);return
                except OSError:time.sleep(.3)
        threading.Thread(target=launch,daemon=True).start()
    uvicorn.run(app,host='127.0.0.1',port=port)
