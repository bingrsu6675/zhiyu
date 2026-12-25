"""Local accounts. Only the database determines a signed-in user's role."""
import hashlib
import hmac
import re
import secrets
import time
import uuid
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, SecretStr
import store

router = APIRouter(prefix='/api/auth')
COOKIE = 'zhiyu_session'
LIFETIME = 12 * 3600
SHARED = {'/api/home', '/api/search', '/api/saved', '/api/entry/{id}',
          '/api/stroke/{char}', '/api/classes', '/api/attachments/{sid}', '/api/quiz', '/api/answer'}
LEARNER = {'/api/learning', '/api/classes/join', '/api/tasks/{task}/submit','/api/tasks/{task}/attachment','/api/tasks/{task}/preview'}


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def identify(request: Request):
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    with store.session() as run:
        row = run('''select u.id,u.name,u.role from zh_sessions s
                     join zh_users u on u.id=s.account
                     where s.token=? and s.expires>?''', token_hash(token), int(time.time())).fetchone()
    if row:
        return dict(zip(('id', 'name', 'role'), row))


async def authorize(request: Request):
    # This dependency runs in the request task, before sync handlers run in the thread pool.
    route = request.scope['route'].path
    if not route.startswith('/api/') or route.startswith('/api/auth/'):
        yield
        return
    from starlette.concurrency import run_in_threadpool
    user = await run_in_threadpool(identify, request)
    if not user:
        raise HTTPException(401, '请先登录')
    if request.headers.get('x-zhiyu-user', user['id']) != user['id']:
        raise HTTPException(401, '账号已切换，请刷新页面')
    if route not in SHARED and user['role'] != ('student' if route in LEARNER else 'teacher'):
        raise HTTPException(403, '该账号无权使用此功能')
    reset = store.current.set(user)
    try:
        yield
    finally:
        store.current.reset(reset)


class Credentials(BaseModel):
    name: str = Field(max_length=64)
    password: SecretStr = Field(min_length=8, max_length=128)


class Registration(Credentials):
    role: Literal['student', 'teacher']


def normalize(name):
    return name.strip().lower()


def derive(password, salt):
    return hashlib.pbkdf2_hmac('sha256', password.get_secret_value().encode(), bytes.fromhex(salt), 600000).hex()


def start(request, response, run, uid, name, role):
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    run('delete from zh_sessions where expires<=? or token=?', now, token_hash(request.cookies.get(COOKIE, '')))
    run('insert into zh_sessions values(?,?,?)', token_hash(token), uid, now + LIFETIME)
    response.set_cookie(COOKIE, token, httponly=True, secure=request.url.scheme=='https',
                        samesite='lax', max_age=LIFETIME)
    return {'user': {'id': uid, 'name': name, 'role': role}}


@router.post('/register')
def register(data: Registration, request: Request, response: Response):
    name = normalize(data.name)
    if not re.fullmatch('[a-z0-9一-鿿_]{3,32}', name):
        raise HTTPException(422, '账号需为 3 至 32 个汉字、字母、数字或下划线')
    if not data.password.get_secret_value().strip():
        raise HTTPException(422, '密码不能全为空格')
    uid, salt = uuid.uuid4().hex, secrets.token_hex(16)
    encoded = salt + ':' + derive(data.password, salt)
    with store.session() as run:
        if not run('insert into zh_users values(?,?,?,?) on conflict(name) do nothing',
                   uid, name, data.role, encoded).rowcount:
            raise HTTPException(409, '这个账号已注册，请登录或换一个账号')
        return start(request, response, run, uid, name, data.role)


@router.post('/login')
def login(data: Credentials, request: Request, response: Response):
    name = normalize(data.name)
    with store.session() as run:
        row = run('select id,role,password from zh_users where name=?', name).fetchone()
        salt, expected = row[2].split(':') if row else ('00'*16, '')
        if not hmac.compare_digest(derive(data.password, salt), expected) or not row:
            raise HTTPException(401, '账号或密码错误')
        return start(request, response, run, row[0], name, row[1])


@router.get('/me')
def me(request: Request):
    return {'user': identify(request)}


@router.post('/logout')
def logout(request: Request, response: Response):
    with store.session() as run:
        run('delete from zh_sessions where token=?', token_hash(request.cookies.get(COOKIE, '')))
    response.delete_cookie(COOKIE)
    return {'user': None}

