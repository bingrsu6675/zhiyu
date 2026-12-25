"""Teacher-owned classes, writing assignments and student submissions."""
import json
import secrets
import uuid
from datetime import datetime
from pathlib import Path
from urllib.parse import quote
from fastapi import UploadFile, Form, Response, APIRouter, HTTPException
from pydantic import BaseModel, Field
import store

router = APIRouter(prefix='/api')


def new_id():
    return uuid.uuid4().hex


def now():
    return datetime.now().isoformat(timespec='microseconds')


def invite():
    return ''.join(secrets.choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(8))


class ClassName(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class Join(BaseModel):
    code: str = Field(max_length=16)


class Task(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    goal: str = Field(min_length=1, max_length=500)
    level: int = Field(ge=1, le=9)


class Writing(BaseModel):
    text: str = Field(min_length=1, max_length=5000)
    revision: int = Field(default=0, ge=0)


@router.get('/classes')
def classes():
    teacher = store.current.get()['role']=='teacher'
    uid = store.owner()
    with store.session() as run:
        scope = 'c.teacher=?' if teacher else 'exists(select 1 from zh_members m where m.classroom=c.id and m.student=?)'
        result = {}
        for cid,name,code,author in run('''select c.id,c.name,c.code,u.name from zh_classes c
                join zh_users u on u.id=c.teacher where '''+scope+' order by c.created desc',uid):
            result[cid]=dict(id=cid,name=name,teacher=author,tasks=[])
            if teacher:
                result[cid].update(code=code,members=[])
        if teacher:
            for cid,name in run('''select m.classroom,u.name from zh_members m
                    join zh_classes c on c.id=m.classroom join zh_users u on u.id=m.student
                    where c.teacher=? order by u.name''',uid):
                if cid in result:
                    result[cid]['members'].append(name)
        tasks={}
        for key,cid,title,goal,level,created,closed in run('''select t.id,t.classroom,t.title,t.goal,t.level,t.created,t.closed
                from zh_tasks t join zh_classes c on c.id=t.classroom where '''+scope+' order by t.created desc',uid):
            if cid in result:
                task=dict(id=key,title=title,goal=goal,level=level,date=created[:10],closed=bool(closed),submissions=[])
                result[cid]['tasks'].append(task)
                tasks[key]=task
        # Never send another student's submission to the browser.
        for sid,key,student,body,submitted,rev,report,delivered,filename in run('''select s.id,s.task,u.name,s.body,s.submitted,s.revision,s.report,d.report,f.filename
                from zh_submissions s left join zh_attachments f on f.submission=s.id join zh_tasks t on s.task=t.id join zh_classes c on c.id=t.classroom
                join zh_users u on u.id=s.student left join zh_delivery d on d.report=s.report and d.recipient=s.student
                where '''+('c.teacher=?' if teacher else 's.student=?')+' order by s.submitted desc',uid):
            if key in tasks:
                tasks[key]['submissions'].append(dict(id=sid,student=student,text=body,revision=rev,
                    time=submitted[:16].replace('T',' '),attachment=filename,graded=bool(report),published=bool(delivered)))
        return list(result.values())


@router.post('/classes/create')
def create(data: ClassName):
    name=data.name.strip()
    if not name:
        raise HTTPException(422,'请输入班级名称')
    cid=new_id()
    with store.session() as run:
        for _ in range(5):
            code=invite()
            if run('insert into zh_classes values(?,?,?,?,?) on conflict do nothing',
                   cid,store.owner(),name,code,now()).rowcount:
                return dict(id=cid,code=code)
            if run('select 1 from zh_classes where teacher=? and name=?',store.owner(),name).fetchone():
                raise HTTPException(409,'你已经创建过同名班级')
    raise HTTPException(503,'班级码生成失败，请重试')


@router.post('/classes/join')
def join(data: Join):
    with store.session() as run:
        row=run('select id from zh_classes where code=?',data.code.strip().upper()).fetchone()
        if not row:
            raise HTTPException(404,'班级码无效，请向教师核对')
        if not run('insert into zh_members values(?,?) on conflict do nothing',row[0],store.owner()).rowcount:
            raise HTTPException(409,'你已加入该班级')
        return dict(id=row[0])


@router.post('/classes/{cid}/tasks')
def assign(cid: str, data: Task):
    if not data.title.strip() or not data.goal.strip():
        raise HTTPException(422,'请填写作文题目和写作要求')
    key=new_id()
    with store.session() as run:
        if not run('''insert into zh_tasks(id,classroom,title,goal,level,created)
                 select ?,id,?,?,?,? from zh_classes where id=? and teacher=?''',
                 key,data.title.strip(),data.goal.strip(),data.level,now(),cid,store.owner()).rowcount:
            raise HTTPException(404,'班级不存在或无权操作')
    return dict(id=key)


@router.put('/tasks/{task}')
def set_closed(task: str,closed: bool):
    with store.session() as run:
        if not run('update zh_tasks set closed=? where id=? and classroom in (select id from zh_classes where teacher=?)',
                   int(closed),task,store.owner()).rowcount:
            raise HTTPException(404,'作业不存在或无权操作')
    return True


@router.get('/attachments/{sid}')
def download(sid:str):
    with store.session() as run:
        row=run("""select f.filename,f.content from zh_attachments f
            join zh_submissions s on s.id=f.submission join zh_tasks t on t.id=s.task
            join zh_classes c on c.id=t.classroom where s.id=? and (s.student=? or c.teacher=?)""",
            sid,store.owner(),store.owner()).fetchone()
    if not row:raise HTTPException(404,'找不到附件')
    return Response(bytes(row[1]),media_type='application/octet-stream',headers={
        'Content-Disposition':"attachment; filename*=UTF-8''"+quote(row[0],safe=''),
        'X-Content-Type-Options':'nosniff'})


def check_file(task,file):
    import io,zipfile
    with store.session() as run:
        if not run("""select 1 from zh_tasks t join zh_members m on m.classroom=t.classroom
                       where t.id=? and t.closed=0 and m.student=?""",task,store.owner()).fetchone():
            raise HTTPException(403,'作业已截止或未加入班级')
    name=Path(file.filename or '').name
    ext=Path(name).suffix.lower()
    if len(name)>180:raise HTTPException(422,'请缩短文件名')
    raw=file.file.read(12_000_001)
    if len(raw)>12_000_000:raise HTTPException(413,'附件不能超过 12 MB')
    file.file.seek(0)
    try:
        if ext=='.docx':
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                z.getinfo('word/document.xml')
                if any(a.lower().endswith('vbaproject.bin') for a in z.namelist()):raise ValueError()
        elif ext=='.pdf':
            if not raw.startswith(b'%PDF-'):raise ValueError()
        else:
            from PIL import Image
            with Image.open(io.BytesIO(raw)) as im:
                if im.format!={'.jpg':'JPEG','.jpeg':'JPEG','.png':'PNG'}.get(ext):raise ValueError()
                im.verify()
    except Exception:raise HTTPException(422,'请上传有效的 DOCX、PDF、JPG 或 PNG 文件')
    return name,raw


@router.post('/tasks/{task}/attachment')
def submit_file(task:str,text:str=Form(max_length=5000),revision:int=Form(ge=0),
                file:UploadFile|None=None,remove:bool=Form(False)):
    attachment=check_file(task,file) if file else None
    return save_writing(task,Writing(text=text,revision=revision),attachment,remove)


@router.post('/tasks/{task}/submit')
def submit(task: str,data: Writing):
    return save_writing(task,data)


def save_writing(task,data,attachment=None,remove=False):
    if not data.text.strip():
        raise HTTPException(422,'请填写作文正文')
    uid=store.owner()
    with store.session() as run:
        # Serialize submission against a teacher closing the assignment.
        if not run('''update zh_tasks set closed=0 where id=? and closed=0 and classroom in
                (select classroom from zh_members where student=?)''',task,uid).rowcount:
            raise HTTPException(403,'该作业已截止或你尚未加入班级')
        if data.revision:
            changed=run('''update zh_submissions set body=?,submitted=?,revision=revision+1
                     where task=? and student=? and revision=? and report is null''',
                     data.text,now(),task,uid,data.revision).rowcount
        else:
            changed=run('insert into zh_submissions values(?,?,?,?,?,1,null) on conflict do nothing',
                        new_id(),task,uid,data.text,now()).rowcount
        if not changed:
            raise HTTPException(409,'作业已更新或已批改，请刷新后查看')
        if attachment or remove:
            sid=run('select id from zh_submissions where task=? and student=?',task,uid).fetchone()[0]
            run('delete from zh_attachments where submission=?',sid)
            if attachment:run('insert into zh_attachments values(?,?,?)',sid,*attachment)
    return dict(revision=data.revision+1)


def grade(e):
    """Archive and publish atomically, using the original author and assignment."""
    rid=new_id()
    with store.session() as run:
        row=run('''select s.student,u.name,s.body,c.name,t.title,t.goal,t.level
                   from zh_submissions s join zh_users u on u.id=s.student
                   join zh_tasks t on t.id=s.task join zh_classes c on t.classroom=c.id
                   where s.id=? and c.teacher=?''',e.submission,store.owner()).fetchone()
        if not row:
            raise HTTPException(404,'找不到该作文')
        uid,name,text,group,title,goal,level=row
        if e.text!=text or not e.advice.strip():
            raise HTTPException(422,'请核对学生最新原文，并填写评语')
        data=e.model_dump()
        data.update(student=name,group=group,title=title,goal=goal,level=level,recipient=name,published=True)
        run('insert into zh_records(id,owner,kind,created,payload) values(?,?,?,?,?)',
            rid,store.owner(),'report',now(),json.dumps(data,ensure_ascii=False))
        if not run('update zh_submissions set report=? where id=? and revision=? and report is null',
                   rid,e.submission,e.revision).rowcount:
            raise HTTPException(409,'作文已更新或已批改，请返回班级刷新')
        run('insert into zh_delivery values(?,?)',rid,uid)
    return rid

