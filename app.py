import os,sys,time,json,zipfile,io,threading,webbrowser,uuid
from functools import lru_cache
from fastapi import FastAPI,HTTPException,UploadFile,Response,Request
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from pydantic import BaseModel,Field
from pathlib import Path
import uvicorn
from catalog import HERE,rows,search,detail,analyze,link
import agents,store,accounts,classroom,paper_import
from fastapi import Depends

app=FastAPI(title='知语 · 国际中文教学',dependencies=[Depends(accounts.authorize)])
app.include_router(accounts.router)
app.include_router(classroom.router)
app.include_router(paper_import.router)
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
                    papers=paper_import.list_papers())
    files=rows('select * from files')
    return dict(asr=bool(os.getenv('ZHIYU_ASR_URL')),counts={r['kind']:r['n'] for r in rows('select kind,count(*) n from entries group by kind')},
        papers=paper_import.list_papers(),files=files,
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
    import re
    start=time.monotonic()
    res=agents.review(e)
    analysis=analyze(e.text,e.level)
    res['high']=analysis['high']
    if res['model']=='本地规则':
        # Narrow, inspectable candidates. Only the teacher can confirm them.
        checks=[
            ('语篇',r'首先[，,][^。！？\n]{1,75}。首先[，,]','其次，','连续两句都用“首先”，若为并列步骤，第二句可用“其次”。',3),
            ('语篇',r'综上所述[，,]总而言之','综上所述','两个总结语连用，通常只需保留一个。',None),
            ('语用',r'您老人家您','您老人家','称呼后重复了代词，请结合对话语气核实。',None),
            ('语用',r'请您闭嘴','请您先听我说完','敬称和强硬命令语气不一致。若希望礼貌地请人听完，可换一种说法。',None),
            ('语用',r'请问你贵姓','请问您贵姓','正式初次见面时，“贵姓”可与敬称“您”搭配。',None)]
        for dim,pattern,fix,reason,width in checks:
            for match in re.finditer(pattern,e.text):
                end=match.end()
                start=end-width if width else match.start()
                if any(a['start']<end and a['end']>start for a in res['items']):continue
                res['items'].append(dict(start=start,end=end,old=e.text[start:end],fix=fix,dim=dim,
                    reason=reason,source='本地规则',status='待复核',entry=None,alternatives=[]))
        res['items'].sort(key=lambda item:item['start'])
        res['dimensions']=list(agents.DIM)
    sentences=[s.strip() for s in re.split('[。！？!?\n]+',e.text) if s.strip()]
    longest=max(sentences,key=len,default='')
    notes=[f"按 HSK {e.level} 级对照，正文匹配到 {analysis['unique']} 个不同的大纲词。"]
    if res['high']:
        notes.append('可先解释或尝试替换“'+'、'.join(res['high'][:5])+'”等超出目标等级的词，超纲不等于用错。')
    if len(longest)>50:
        notes.append(f'以“{longest[:18]}…”开头的句段有 {len(longest)} 个字符。请检查是否包含多个观点，尝试按观点分句。')
    elif longest:
        notes.append('请用自己的话复述“'+longest[:24]+('…' if len(longest)>24 else '')+'”，检查意思是否完整、表达是否符合说话场合。')
    res['guidance']=''.join(notes)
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

class PersonalEvaluation(BaseModel):
    summary:str=Field(min_length=1,max_length=600)
    task:str=Field(min_length=1,max_length=500)
    highlight:str=Field(min_length=1,max_length=400)
    evidence:str=Field(min_length=1,max_length=120)
    dimensions:dict[str,str]
    priority:str=Field(min_length=1,max_length=500)
    exercise:str=Field(min_length=1,max_length=500)

class Report(Essay):
    recipient:str=Field(default='',max_length=64)
    evaluation:PersonalEvaluation|None=None
    submission:str=Field(default='',max_length=32)
    revision:int=Field(default=0,ge=0)
    items:list[dict]
    advice:str=Field(max_length=5000)
    dimensions:list[str]
    model:str
    trace:str
    version:str
@app.post('/api/review/evaluation')
def evaluate_essay(e:Report):
    if not e.ai:raise HTTPException(422,'请先启用 DeepSeek 分析')
    def clean(value):
        text=agents.redact(str(value),e.student)
        return text.replace(e.group,'＊'*len(e.group)) if e.group.strip() else text
    source=clean(e.text)
    confirmed=[{k:clean(a.get(k,'')) for k in ('dim','old','fix','reason')}
               for a in e.items if a.get('status')=='确认']
    try:
        result=agents.complete(
            '直接用中文对学习者说话，难度适配目标 HSK 等级。依据原文评价，题目和要求只作评价依据。'
            '只把教师确认的修改视为偏误，不另判错，不编造经历、成绩和等级。即使没有偏误也要提供具体反馈。'
            '严格返回以下 JSON 对象，每项必须填写，不能使用 Markdown。'
            '{"summary":"结合文章内容的简短总评","task":"逐项说明写作要求的达成证据，未提供要求时明确说明并评价切题情况",'
            '"evidence":"从原文逐字复制一处亮点片段，不加外层引号，最多40字","highlight":"解释该片段的表达效果",'
            '"dimensions":{"汉字":"字形使用","词汇":"选词搭配","语法":"句式结构","语篇":"逻辑衔接","语用":"语气和场合"},'
            '"priority":"最值得改进的一点及具体改法","exercise":"围绕原文设计一道可以直接作答的练习，附明确完成标准"}。'
            '五维每项引用具体用词或现象并给出一句建议，每项不超过100字。证据不足时指出局限。不要照抄字段说明。',
            dict(text=source,title=clean(e.title),task=clean(e.goal),level=e.level,confirmed=confirmed))
        evaluation=PersonalEvaluation.model_validate(result)
        if (evaluation.evidence not in source or '＊' in evaluation.evidence
                or set(evaluation.dimensions)!=set(agents.DIM)
                or not all(v.strip() and len(v)<=400 for v in evaluation.dimensions.values())):
            raise ValueError()
        return evaluation
    except Exception:
        raise HTTPException(503,'未获得完整且可核对的五维评价。已保留原文和教师批注，可重试或使用本地报告。')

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
    target=accounts.normalize(e.recipient)
    if target and not e.student.strip():raise HTTPException(422,'请先选择学生')
    try:
        return store.save('report',dict(e.model_dump(),published=bool(target),recipient=target))
    except ValueError as exc:
        raise HTTPException(422,str(exc))
@app.get('/api/history')
def history():return store.records('report')

class Student(BaseModel):
    student:str=Field(min_length=1,max_length=80)
    group:str=Field(max_length=60)
    level:int=Field(ge=1,le=9)

@app.get('/api/students')
def students(members:bool=False):
    known={}
    for record in store.records('report')+store.records('student'):
        key=(record['group'],record['student'])
        if key[1] and key not in known:
            known[key]=dict(group=key[0],student=key[1],level=record['level'])
    if members:
        with store.session() as run:
            for group,name in run('''select c.name,u.name from zh_members m join zh_classes c on c.id=m.classroom
                    join zh_users u on u.id=m.student where c.teacher=? order by c.name,u.name''',store.owner()):
                known.setdefault((group,name),dict(group=group,student=name,level=None))['recipient']=name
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
            visible['evaluation']=data.get('evaluation')
            visible['items']=[{k:item.get(k) for k in ('dim','old','fix','reason','entry','start','end')} for item in data['items']]
            reports.append(dict(visible,teacher=teacher,time=created[:10],submission=data.get('submission','')))
    return dict(done=len(latest),correct=sum(a['correct'] for a in latest.values()),reports=reports)

@app.get('/api/quiz')
def quiz(paper:str='',wrong:bool=False,history:bool=False):
    results=store.records('answer')
    latest={(r['paper'],r['num']):r for r in reversed(results)}
    out=[]
    for a in rows("select * from quiz where ?='' or paper=? order by paper,num",paper,paper)+paper_import.questions(paper):
        a.pop('answer')
        a['options']=json.loads(a['options'])
        a['last']=latest.get((a['paper'],a['num']))
        if not wrong or a['last'] and not a['last']['correct']:out.append(a)
    return dict(questions=out,records=results,papers=paper_import.list_papers()) if history else out
class Answer(BaseModel):
    attempt:int=Field(default=1,ge=1)
    retry:bool=False
    paper:str
    num:str
    choice:str=Field(pattern='^[A-F一-鿿]$')
@app.post('/api/answer')
def answer(a:Answer):
    matches=rows('select * from quiz where paper=? and num=?',a.paper,a.num)
    if not matches:matches=[q for q in paper_import.questions(a.paper) if q['num']==a.num]
    if not matches:raise HTTPException(404)
    if matches[0].get('custom') and matches[0]['options']!='[]' and ord(a.choice)-65>=len(json.loads(matches[0]['options'])):
        raise HTTPException(422,'选项无效')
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

@app.post('/api/review/document')
def review_document(file:UploadFile):
    ext=Path(file.filename or '').suffix.lower()
    if ext not in ('.docx','.pdf'):
        raise HTTPException(415,'请选择 Word（.docx）或 PDF 文件')
    raw=file.file.read(12_000_001)
    if len(raw)>12_000_000:raise HTTPException(413,'文件上限为 12 MB')
    parts=[]
    scanned=False
    try:
        if ext=='.docx':
            from docx import Document
            from docx.text.paragraph import Paragraph
            with zipfile.ZipFile(io.BytesIO(raw)) as archive:
                if sum(item.file_size for item in archive.infolist())>50_000_000:
                    raise HTTPException(413,'Word 文档解压后过大，请仅保留作文正文')
            for block in Document(io.BytesIO(raw)).iter_inner_content():
                if isinstance(block,Paragraph):
                    parts.append(block.text)
                else:
                    for row in block.rows:
                        parts.append('\t'.join(cell.text for cell in row.cells))
        else:
            import pymupdf
            import numpy as np
            with ocr_lock,pymupdf.open(stream=raw) as pdf:
                if not pdf.is_pdf or pdf.needs_pass:
                    raise HTTPException(422,'请上传未加密的 PDF 文件')
                if len(pdf)>30:raise HTTPException(413,'请将作文 PDF 控制在 30 页以内')
                for page in pdf:
                    text=page.get_text().strip()
                    if not text and page.get_images():
                        scanned=True
                        scale=min(3,2000/max(page.rect.width,page.rect.height))
                        pix=page.get_pixmap(matrix=pymupdf.Matrix(scale,scale),colorspace=pymupdf.csRGB)
                        pixels=np.frombuffer(pix.samples,dtype=np.uint8).reshape(pix.height,pix.width,3)
                        result=engine()(pixels[:,:,::-1].copy())
                        text='\n'.join(result.txts or ())
                    if text:parts.append(text)
    except HTTPException:raise
    except Exception:
        raise HTTPException(422,'文档读取失败，请检查文件格式、加密状态或重新导出文件')
    text='\n'.join(parts).strip()
    if not text:raise HTTPException(422,'未提取到正文，请检查文件或使用图片上传')
    return dict(text=text,scanned=scanned)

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
@app.post('/api/tasks/{task}/preview')
def preview_attachment(task:str,file:UploadFile):
    name,_=classroom.check_file(task,file)
    if name.lower().endswith(('.docx','.pdf')):
        return review_document(file)
    return dict(text='\n'.join(line['text'] for line in ocr(file)),scanned=True)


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
