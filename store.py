import json,os,sqlite3,uuid
from contextlib import contextmanager
from datetime import datetime
from catalog import HERE
from contextvars import ContextVar

current=ContextVar('current_user',default=None)

def owner():
    return current.get()['id']

DSN=os.getenv('ZHIYU_DATABASE_URL')
@contextmanager
def session():
    if DSN:
        import psycopg
        c=psycopg.connect(DSN)
    else:c=sqlite3.connect(os.getenv('ZHIYU_DB',str(HERE/'data/work.sqlite')),timeout=10)
    try:
        yield lambda sql,*args:c.execute(sql.replace('?','%s') if DSN else sql,args)
        c.commit()
    finally:c.close()

def initialize():
    with session() as run:
        run('create table if not exists zh_records(id text primary key, kind text, created text, payload text)')
        if DSN:
            run('alter table zh_records add column if not exists owner text')
        elif not any(row[1]=='owner' for row in run('pragma table_info(zh_records)')):
            run('alter table zh_records add column owner text')
        run('create index if not exists zh_owned on zh_records(owner,kind,created)')
        run('create table if not exists zh_users(id text primary key, name text unique not null, role text not null, password text not null)')
        run('create table if not exists zh_sessions(token text primary key, account text not null references zh_users(id), expires bigint not null)')
        run('create table if not exists zh_delivery(report text primary key references zh_records(id), recipient text not null references zh_users(id))')
        run('create index if not exists zh_inbox on zh_delivery(recipient)')
        run('''create table if not exists zh_classes(
            id text primary key, teacher text not null references zh_users(id), name text not null,
            code text unique not null, created text not null, unique(teacher,name))''')
        run('''create table if not exists zh_members(
            classroom text references zh_classes(id), student text references zh_users(id),
            primary key(classroom,student))''')
        run('create index if not exists zh_students on zh_members(student)')
        run('''create table if not exists zh_tasks(
            id text primary key, classroom text not null references zh_classes(id),
            title text not null, goal text not null, level integer not null,
            created text not null, closed integer not null default 0)''')
        run('create index if not exists zh_class_tasks on zh_tasks(classroom,created)')
        run('''create table if not exists zh_submissions(
            id text primary key, task text not null references zh_tasks(id),
            student text not null references zh_users(id), body text not null, submitted text not null,
            revision integer not null, report text unique references zh_records(id), unique(task,student))''')

        run('''create table if not exists zh_attachments(
            submission text primary key references zh_submissions(id), filename text not null, content bytea not null)''')

        run('''create table if not exists zh_papers(
            teacher text not null references zh_users(id), name text not null,
            classroom text references zh_classes(id), payload text not null,
            primary key(teacher,name))''')

def save(kind,obj,id=None):
    id=id or uuid.uuid4().hex
    with session() as run:
        run('insert into zh_records(id,owner,kind,created,payload) values(?,?,?,?,?)',id,owner(),kind,datetime.now().isoformat(timespec='microseconds'),json.dumps(obj,ensure_ascii=False))
        if kind=='report' and obj.get('published'):
            account=run("select id from zh_users where name=? and role='student'",obj['recipient']).fetchone()
            if not account:raise ValueError('未找到该学生账号，请核对后重新发布')
            run('insert into zh_delivery(report,recipient) values(?,?)',id,account[0])
    return id

def records(kind):
    with session() as run:
        return [dict(json.loads(p),id=i,time=t[:19].replace('T',' ')) for i,t,p in run('select id,created,payload from zh_records where owner=? and kind=? order by created desc',owner(),kind)]

def change(kind,id,values):
    with session() as run:
        src=run('select payload from zh_records where id=? and kind=? and owner=?',id,kind,owner()).fetchone()
        if not src:return False
        data=json.loads(src[0])
        # A classroom report is permanently tied to its original submission.
        if kind=='report' and data.get('submission'):
            if any(values[k]!=data[k] for k in ('student','group')) or (values['published'] and values['recipient']!=data['student']):
                raise ValueError('班级作业只能发布给提交该作文的学生')
            values['recipient']=data['student']
        data.update(values)
        run('update zh_records set payload=? where id=? and kind=? and owner=?',json.dumps(data,ensure_ascii=False),id,kind,owner())
        if kind=='report':
            run('delete from zh_delivery where report=?',id)
            if data['published']:
                run("insert into zh_delivery(report,recipient) select ?,id from zh_users where name=? and role='student'",id,data['recipient'])
    save('audit',dict(action='修改'+kind,record=id,fields=list(values)))
    return True
