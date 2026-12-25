import unittest,os,tempfile,io
from unittest.mock import patch
from pathlib import Path
from PIL import Image,ImageFont,ImageDraw
from fastapi.testclient import TestClient
import store
with patch.object(store,'initialize'):
    from app import app
c=TestClient(app)

class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.env=patch.dict(os.environ,ZHIYU_DB=str(Path(self.tmp.name)/'test.sqlite'))
        self.env.start()
        self.addCleanup(self.env.stop)
        self.pg=patch.object(store,'DSN',None)
        self.pg.start()
        self.addCleanup(self.pg.stop)
        store.initialize()
        c.cookies.clear()
        self.register(c,'芝老师','teacher')

    def register(self,client,name,role='student'):
        result=client.post('/api/auth/register',json=dict(name=name,password='test-only-password',role=role))
        self.assertEqual(result.status_code,200,result.text)
        return result.json()['user']

    def test_sessions(self):
        other=TestClient(app)
        self.assertEqual(other.get('/api/home').status_code,401)
        self.assertEqual(other.get('/api/history').status_code,401)
        invalid=other.post('/api/auth/register',json=dict(name='测试号',password='short',role='student'))
        self.assertEqual(invalid.status_code,422)
        self.assertNotIn('short',invalid.text)
        credentials=dict(name='晴同学',password='test-only-password',role='teacher')
        user=self.register(other,'晴同学')
        self.assertEqual(other.post('/api/auth/register',json=credentials).status_code,409)
        expired=other.cookies.get('zhiyu_session')
        other.post('/api/auth/logout')
        other.cookies.set('zhiyu_session',expired)
        self.assertIsNone(other.get('/api/auth/me').json()['user'])
        other.cookies.clear()
        self.assertEqual(other.post('/api/auth/login',json={**credentials,'password':'wrong-pass'}).status_code,401)
        self.assertEqual(other.post('/api/auth/login',json=credentials).json()['user'],user)
        self.assertEqual(other.get('/api/home').json()['files'],[])
        for path in ('history','students','material','file/1'):
            self.assertEqual(other.get('/api/'+path).status_code,403)
        self.assertEqual(other.post('/api/review',json={'text':'你好','level':1}).status_code,403)
        self.assertEqual(c.get('/api/learning').status_code,403)
        other.post('/api/answer',json=dict(paper='H31001',num='51',choice='A'))
        self.assertEqual(other.get('/api/learning').json()['done'],1)
        self.assertEqual(c.get('/api/quiz?wrong=true').json(),[])
        with store.session() as run:
            run('update zh_sessions set expires=0 where account=?',user['id'])
        self.assertEqual(other.get('/api/learning').status_code,401)

    def test_classroom(self):
        s,other,t=TestClient(app),TestClient(app),TestClient(app)
        self.register(s,'学生甲')
        self.register(other,'学生乙')
        self.register(t,'另老师','teacher')
        path='/api/classes'
        self.assertEqual(s.post(path+'/create',json={'name':'中文'}).status_code,403)
        room=c.post(path+'/create',json={'name':'一班'}).json()
        join=path+'/join'
        self.assertEqual(c.post(join,json={'code':room['code']}).status_code,403)
        self.assertEqual(s.post(join,json={'code':'NONE'}).status_code,404)
        self.assertEqual(s.post(join,json={'code':room['code'].lower()}).status_code,200)
        self.assertEqual(s.post(join,json={'code':room['code']}).status_code,409)
        payload={'title':'旅行','level':3,'goal':'使用“过”'}
        assign=path+'/'+room['id']+'/tasks'
        self.assertEqual(t.post(assign,json=payload).status_code,404)
        key=c.post(assign,json=payload).json()['id']
        task='/api/tasks/'+key
        submit=task+'/submit'
        body={'text':'我去北京过。'}
        self.assertEqual(other.post(submit,json=body).status_code,403)
        self.assertEqual(s.post(submit,json=body).status_code,200)
        self.assertEqual(s.post(submit,json=body).status_code,409)
        self.assertEqual(s.post(submit,json={**body,'revision':1}).status_code,200)
        self.assertEqual(t.get(path).json(),[])
        self.assertEqual(t.put(task+'?closed=true').status_code,404)
        self.assertEqual(c.put(task+'?closed=true').status_code,200)
        self.assertEqual(s.post(submit,json={**body,'revision':2}).status_code,403)
        c.put(task+'?closed=false')
        other.post(join,json={'code':room['code']})
        public=other.get(path).json()[0]
        self.assertNotIn('members',public)
        self.assertNotIn('code',public)
        self.assertEqual(public['tasks'][0]['submissions'],[])
        sub=c.get(path).json()[0]['tasks'][0]['submissions'][0]
        r=c.post('/api/review',json=dict(**body,level=3)).json()
        for item in r['items']:item['status']='确认'
        grade=dict(**r,**body,level=3,submission=sub['id'],revision=2,student='学生乙',advice='注意词序')
        url='/api/reports'
        self.assertEqual(t.post(url,json=grade).status_code,404)
        self.assertEqual(c.post(url,json={**grade,'revision':1}).status_code,409)
        self.assertEqual(c.get('/api/history').json(),[])
        response=c.post(url,json=grade)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(c.post(url,json=grade).status_code,409)
        self.assertEqual(s.post(submit,json={**body,'revision':2}).status_code,409)
        self.assertEqual(other.get('/api/learning').json()['reports'],[])
        self.assertEqual(s.get('/api/learning').json()['reports'][0]['advice'],'注意词序')
        report=url+'/'+response.json()
        update=dict(student='学生甲',group='一班',published=True,recipient='学生乙')
        self.assertEqual(c.put(report,json=update).status_code,422)
        self.assertEqual(c.put(report,json={**update,'published':False}).status_code,200)
        self.assertEqual(s.get('/api/learning').json()['reports'],[])
        self.assertEqual(c.put(report,json={**update,'recipient':'学生甲'}).status_code,200)
        self.assertTrue(s.get(path).json()[0]['tasks'][0]['submissions'][0]['published'])

    def test_delivery(self):
        student,another,teacher=TestClient(app),TestClient(app),TestClient(app)
        self.register(student,'学员甲')
        self.register(another,'学员乙')
        self.register(teacher,'林老师','teacher')
        e=dict(text='我很非常喜欢旅行。',level=3,student='学员乙')
        r=c.post('/api/review',json=e).json()
        for item in r['items']:item.update(status='确认',cause='private')
        rid=c.post('/api/reports',json={**e,**r,'advice':'复习'}).json()
        url='/api/reports/'+rid
        body=dict(student='学员乙',group='一班',published=True,recipient='学员甲')
        self.assertEqual(teacher.get('/api/history').json(),[])
        self.assertEqual(teacher.put(url,json=body).status_code,404)
        self.assertEqual(student.put(url,json=body).status_code,403)
        self.assertEqual(c.put(url,json={**body,'recipient':'林老师'}).status_code,422)
        self.assertEqual(student.get('/api/learning').json()['reports'],[])
        self.assertEqual(c.put(url,json=body).status_code,200)
        self.assertEqual(another.get('/api/learning').json()['reports'],[])
        result=student.get('/api/learning').json()['reports'][0]
        self.assertEqual(result['text'],e['text'])
        self.assertNotIn('cause',result['items'][0])
        c.put(url,json={**body,'published':False})
        self.assertEqual(student.get('/api/learning').json()['reports'],[])

    def test_data(self):
        h=c.get('/api/home').json()
        self.assertEqual(h['counts']['词汇'],11000)
        self.assertEqual(len(h['files']),67)
        self.assertEqual(c.get('/api/search?kind=词汇&q=过').json()['items'][0]['lvl'],'2')
        self.assertTrue(c.get('/api/stroke/爱').json()['strokes'])
        self.assertTrue(c.get('/api/file/1').content.startswith(b'%PDF'))
    def test_workbench(self):
        char=c.get('/api/search',params={'kind':'汉字','q':'行'}).json()['items'][0]
        page=c.get('/api/entry/'+str(char['id'])).json()
        self.assertIn('háng',page['char']['sounds'])
        self.assertEqual(c.get('/entry/汉字/'+str(char['id'])).status_code,200)
        payload=dict(text='虽然下雨，但是他去过北京。',level=2)
        a=c.post('/api/analyze',json=payload).json()
        self.assertEqual(len(a['grammar']),2)
        self.assertEqual(''.join(t['w'] for t in a['fragments']),payload['text'])
        ans=c.post('/api/ask',json=dict(**payload,question='请问“过”怎么用？')).json()
        self.assertIn('动态助词',ans['answer'])
    def test_student(self):
        p={'group':'三班','student':'025','level':2}
        self.assertEqual(c.post('/api/students',json=p).status_code,200)
        self.assertEqual(c.post('/api/students',json=p).status_code,409)
        self.assertEqual(c.get('/api/students').json(),[p])
    def test_review(self):
        e=dict(text='😄我很非常喜欢旅行。我去北京过。明年在见！',level=3)
        r=c.post('/api/review',json=e).json()
        self.assertEqual(len(r['items']),3)
        for a in r['items']:
            self.assertEqual(e['text'][a['start']:a['end']],a['old'])
            self.assertIsNotNone(a['entry'])
            a['status']='确认'
        body={**e,**r,'advice':'复习'}
        self.assertEqual(c.post('/api/reports',json=body).status_code,200)
        body['items'][0]['start']=0
        self.assertEqual(c.post('/api/reports',json=body).status_code,422)
        self.assertEqual(len(c.get('/api/history').json()),1)
        words=c.post('/api/analyze',json=e).json()['tokens']
        self.assertEqual(''.join(x['w'] for x in words),e['text'])
    def test_agent(self):
        with patch('agents.complete',return_value={'items':[dict(start=12,old='你好',fix='您好',dim='语用',reason='礼貌')]}):
            r=c.post('/api/review',json=dict(ai=True,level=3,text='老师你好')).json()
            self.assertEqual(r['items'][0]['start'],2)
        with patch('agents.complete',side_effect=TimeoutError):
            self.assertTrue(c.post('/api/review',json=dict(ai=True,level=3,text='他经常帮忙我们。')).json()['warning'])
    def test_paper_import(self):
        other=TestClient(app)
        self.register(other,'外班学生')
        url='/api/papers/import'
        content=c.get('/api/papers/template').content
        def send(client,raw,confirm=True):
            return client.post(url,data=dict(name='测试卷',confirm=confirm),
                               files={'file':('试卷.csv',raw)})
        self.assertEqual(send(other,content).status_code,403)
        self.assertEqual(send(c,content,False).json()['items'][0]['answer'],'A')
        self.assertEqual(send(c,content.replace(b',A\r\n',b',Z\r\n')).status_code,422)
        self.assertEqual(len(c.get('/api/quiz').json()),420)
        self.assertEqual(send(c,content).json()['count'],3)
        self.assertEqual(send(c,content).status_code,409)
        self.assertEqual(len(other.get('/api/quiz').json()),420)
        q=c.get('/api/quiz').json()[-1]
        self.assertNotIn('answer',q)
        answer=dict(paper=q['paper'],num=q['num'],choice='习')
        self.assertEqual(other.post('/api/answer',json=answer).status_code,404)
        self.assertTrue(c.post('/api/answer',json=answer).json()['correct'])

    def test_quiz(self):
        r=c.get('/api/quiz').json()
        self.assertEqual(len(r),420)
        self.assertTrue(c.post('/api/answer',json=dict(paper='HSK30000',num='80',choice='牛')).json()['correct'])
        self.assertNotIn('answer',r[0])
        for ans in ['A','F']:
            a=c.post('/api/answer',json=dict(paper='H31001',num='51',choice=ans)).json()
            self.assertEqual(a['correct'],ans=='F')
            self.assertEqual(len(c.get('/api/quiz?wrong=true').json()),int(ans=='A'))
    def test_ocr(self):
        im=Image.new('RGB',(620,100),'white')
        ImageDraw.Draw(im).text((10,15),'我喜欢学习中文。',font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',50),fill='black')
        b=io.BytesIO();im.save(b,format='PNG')
        r=c.post('/api/ocr',files={'file':('test.png',b.getvalue(),'image/png')})
        self.assertIn('中文',r.text)
if __name__=='__main__':unittest.main()

