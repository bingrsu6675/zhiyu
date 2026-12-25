"""Teacher-owned practice papers, separate from the read-only HSK catalog."""
import csv
import io
import json
import re
import zipfile
from pathlib import Path
from fastapi import APIRouter, Form, HTTPException, Response, UploadFile
from lxml import etree
import store
from catalog import rows

router = APIRouter(prefix='/api/papers')
HEADER = ['题型','题干','A','B','C','D','E','F','答案']
TYPES = ['单选题','选词填空','阅读理解','句子匹配','拼音写字']


def visible(paper=''):
    sql = '''select p.name,u.name,p.payload from zh_papers p
             join zh_users u on p.teacher=u.id where '''
    if store.current.get()['role']=='teacher':
        sql += 'p.teacher=?'
    else:
        sql += 'p.classroom in (select classroom from zh_members where student=?)'
    with store.session() as run:
        for name,author,payload in run(sql+' order by p.name',store.owner()):
            label=f'{name}（{author}）'
            if not paper or label==paper:
                yield label,json.loads(payload)


def list_papers():
    base=rows('select paper,count(*) n from quiz group by paper')
    if store.current.get()['role']=='teacher':
        with store.session() as run:
            return base+[dict(paper=f'{name}（{user}）',n=len(json.loads(payload)),custom=True,
                              name=name,room=room or '',roomName=label)
                         for name,user,payload,room,label in run('''select p.name,u.name,p.payload,p.classroom,c.name
                         from zh_papers p join zh_users u on p.teacher=u.id
                         left join zh_classes c on c.id=p.classroom where p.teacher=? order by p.name''',store.owner())]
    return base+[
        dict(paper=name,n=len(items),custom=True) for name,items in visible()]


def questions(paper):
    return [dict(item,paper=name,custom=True,options=json.dumps(item['options']))
            for name,items in visible(paper) for item in items]


@router.put('/visibility')
def visibility(name:str=Form(...), classroom:str=Form('')):
    with store.session() as run:
        uid=store.owner()
        if classroom and not run('select 1 from zh_classes where teacher=? and id=?',uid,classroom).fetchone():
            raise HTTPException(403,'只能发布给自己的班级')
        if not run('update zh_papers set classroom=? where teacher=? and name=?',classroom or None,uid,name).rowcount:
            raise HTTPException(404,'试卷不存在')
    return True


@router.get('/template')
def template():
    buf=io.StringIO()
    csv.writer(buf).writerows([HEADER,
        ['单选题','“你好”常用于什么场合？','问候','道别','','','','','A'],
        ['选词填空','我每天（　）中文。','学习','天气','明天','','','','A'],
        ['拼音写字','根据拼音填一个汉字：学（xí）','','','','','','','习']])
    return Response(buf.getvalue().encode('utf-8-sig'),media_type='text/csv',
                    headers={'Content-Disposition':'attachment; filename="zhiyu-template.csv"'})


def spreadsheet(raw):
    # Read only the first sheet and shared strings; never evaluate formulas.
    with zipfile.ZipFile(io.BytesIO(raw)) as book:
        if sum(f.file_size for f in book.infolist())>16_000_000:
            raise ValueError('工作簿解压后过大，请另存为 CSV')
        def xml(path):
            return etree.fromstring(book.read(path),parser=etree.XMLParser(resolve_entities=False,no_network=True))
        def strings(node):
            return ''.join(t.text or '' for t in node.iter('{*}t'))
        shared=[]
        if 'xl/sharedStrings.xml' in book.namelist():
            shared=[strings(n) for n in xml('xl/sharedStrings.xml').iter('{*}si')]
        sheets=list(xml('xl/workbook.xml').iter('{*}sheet'))
        rid=next(v for k,v in sheets[0].attrib.items() if k.endswith('}id'))
        target=next(n.get('Target') for n in xml('xl/_rels/workbook.xml.rels') if n.get('Id')==rid)
        path=target.lstrip('/') if target.startswith('/') else 'xl/'+target
        for row in xml(path).iter('{*}row'):
            values=['']*len(HEADER)
            for cell in row.findall('{*}c'):
                ref=cell.get('r','')
                if cell.find('{*}f') is not None:raise ValueError(f'{ref} 请粘贴纯文本，不能使用公式')
                val=cell.findtext('{*}v','')
                if cell.get('t')=='inlineStr':val=strings(cell)
                if cell.get('t')=='s':val=shared[int(val)]
                if not val:continue
                if not re.fullmatch('[A-I][0-9]+',ref):raise ValueError('请使用模板中的 A 到 I 列')
                values[ord(ref[0])-65]=val
            yield int(row.get('r')),values


def parse(file):
    raw=file.file.read(2_000_001)
    if len(raw)>2_000_000:raise HTTPException(413,'文件不能超过 2 MB')
    ext=Path(file.filename or '').suffix.lower()
    try:
        if ext=='.xlsx':
            lines=spreadsheet(raw)
        elif ext=='.csv':
            try:text=raw.decode('utf-8-sig')
            except UnicodeDecodeError:text=raw.decode('gb18030')
            lines=enumerate(csv.reader(io.StringIO(text),strict=True),1)
        else:raise ValueError('请使用 .csv 或 .xlsx 文件')
        if [s.strip() for s in next(lines)[1]]!=HEADER:raise ValueError('首行列名或顺序不正确，请按模板填写')
        items=[]
        seen=set()
        for line,row in lines:
            values=[v.strip() for v in row]
            if not any(values):continue
            error=''
            if len(values)!=9:error='请保留模板的 9 列，空选项留空'
            else:
                kind,body,*opts,answer=values
                answer=answer.upper()
                options=[s for s in opts if s]
                if kind not in TYPES:error='题型不支持'
                elif not body or len(body)>2000:error='题干应为 1 至 2000 字符'
                elif (body,tuple(options)) in seen:error='题目重复'
                elif kind=='拼音写字':
                    if options or not re.fullmatch('[一-鿿]',answer):error='拼音写字需清空选项，答案填写一个汉字'
                elif len(options)<2 or options!=opts[:len(options)] or len(set(options))!=len(options):
                    error='请从 A 开始连续填写 2 至 6 个不同选项'
                elif any(len(s)>500 for s in options):error='选项不能超过 500 字符'
                elif answer not in list('ABCDEF'[:len(options)]):error='答案应为已填写选项对应的单个字母'
            if error:raise ValueError(f'第 {line} 行：{error}')
            if len(items)>=200:raise ValueError('一套最多 200 题')
            seen.add((body,tuple(options)))
            items.append(dict(num=str(len(items)+1),category=kind,body=body,options=options,answer=answer))
        if not items:raise ValueError('文件中没有试题')
        return items
    except (UnicodeError,etree.XMLSyntaxError):
        raise HTTPException(422,'无法读取文件，请重新导出为 UTF-8 CSV')
    except ValueError as exc:raise HTTPException(422,str(exc))
    except Exception:raise HTTPException(422,'文件为空、受保护或格式损坏，请按模板重新导出')


@router.post('/import')
def import_paper(file:UploadFile,name:str=Form(...),classroom:str=Form(''),confirm:bool=Form(False)):
    name=name.strip()
    if not name or len(name)>48 or not name.isprintable():
        raise HTTPException(422,'试卷名称请填写 1 至 48 个可见字符')
    items=parse(file)
    with store.session() as run:
        uid=store.owner()
        if classroom and not run('select 1 from zh_classes where teacher=? and id=?',uid,classroom).fetchone():
            raise HTTPException(403,'只能发布给自己创建的班级')
        if run('select 1 from zh_papers where teacher=? and name=?',uid,name).fetchone():
            raise HTTPException(409,'已有同名试卷，请修改名称')
        if not confirm:return dict(items=items)
        if not run('insert into zh_papers values(?,?,?,?) on conflict do nothing',
                   uid,name,classroom or None,json.dumps(items,ensure_ascii=False)).rowcount:
            raise HTTPException(409,'试卷已导入')
    return dict(count=len(items))

