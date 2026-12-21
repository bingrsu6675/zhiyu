"""Small local teaching samples; editorial sign-off is kept separate."""
import re
PATTERNS=[
 ('虽然','但是','转折复句 虽然……，但是……'),
 ('虽然','可是','转折复句 虽然……，可是……'),
 ('因为','所以','因果复句 因为……，所以……'),
 ('如果','就','如果……，就……'),
 ('不但','而且','递进复句 不但……，而且……'),
 ('一边','一边','一边……，一边……'),
 ('越来越','','越来越'),('正在','','（1）……在/正在+动词'),
 ('把','','“把”字句1'),('比','','（1）A比B+形容词'),('过','','动态助词 过')]
def grammar_matches(text,tokens,query):
    # Split paired constructions into disjoint keyword spans, counting the pair once.
    spans=[];hits=[];used=set()
    boundaries={(t['start'],t['end']) for t in tokens}
    for first,second,title in PATTERNS:
        rx='('+first+')'+(r'[^。！？；\n]{1,32}?('+second+')' if second else '')
        for m in re.finditer(rx,text):
            parts=[m.span(i+1) for i in range(len(m.groups()))]
            if any(s not in boundaries or s in used for s in parts):continue
            rec=query("select id,title,lvl from entries where kind='语法' and title=? limit 1",title)
            if not rec:continue
            hit=rec[0]
            hits.append(dict(**hit,start=m.start(),end=m.end()))
            for a,b in parts:
                spans.append(dict(**hit,start=a,end=b,w=text[a:b]))
                used.add((a,b))
    fragments=[];i=0
    for m in sorted(spans,key=lambda s:s['start']):
        if m['start']>i:fragments.append(dict(w=text[i:m['start']]))
        fragments.append(m);i=m['end']
    if i<len(text):fragments.append(dict(w=text[i:]))
    return sorted(hits,key=lambda s:s['start']),fragments

# Grade and order are editorial suggestions, not assertions about the cultural framework.
TOPICS=[
 (1,'日常问候','我的家人','校园生活','饮食喜好'),
 (2,'旅游经历','交通出行','节日活动','购物体验'),
 (3,'周末计划','学习方法','城市生活','地方美食'),
 (4,'人际交往','健康生活','传统节日','职业选择'),
 (5,'职场沟通','社区文化','文学阅读','环境保护'),
 (6,'职业发展','文化交流','生活方式','社会变迁'),
 (7,'跨文化沟通','语言与身份','城市记忆','当代艺术')]
LESSONS={
 '过':('动态助词','动词 + 过 + 宾语','说明过去的经历。否定时用“没（有）+ 动词 + 过”。',['我去过北京。','他没吃过这个菜。','你坐过飞机吗？'],'旅游经历'),
 '过:动':('动词','过 + 时间或地点','对比“过生日”和“去过北京”，注意声调和位置。',['我在家过生日。','我们一起过年。'],'节日活动'),
 '爱':('动词','爱 + 人或事物','对比“爱妈妈”和“爱看书”，观察后面的成分。',['我爱妈妈。','她爱看书。'],'我的家人'),
 '旅行':('动词','去 + 地点 + 旅行','说说出发时间、目的地和同行的人。',['我要去北京旅行。','你喜欢旅行吗？'],'旅游经历'),
 '非常':('程度副词','非常 + 形容词','用“非常”替换“很”，避免重复表示程度。',['我非常高兴。','今天非常冷。'],'校园生活'),
 '比较句':('比较句','A + 比 + B + 形容词','先说明比较双方，再说明差异。',['今天比昨天冷。','他比我高。'],'校园生活'),
 '把字句':('处置句','主语 + 把 + 宾语 + 动词 + 结果','突出动作对特定对象带来的结果。',['请把门关上。','我把书放在桌子上了。'],'校园生活'),
 '虽然':('转折复句','虽然……，但是……','前句让步，后句表达与预期不同的结果。',['虽然很冷，但是我想出去。','虽然他很忙，但是他每天都看书。'],'学习方法'),
 '因为':('因果复句','因为……，所以……','先说原因，再说结果。',['因为下雨，所以我没去。','因为他喜欢书，所以他常去图书馆。'],'周末计划'),
 '正在':('进行态','正在 + 动词','说明说话时动作仍在进行。',['我正在吃饭。','他正在看书。'],'校园生活'),
 '帮忙':('离合词','帮 + 人 + 的忙','区分“帮助他”和“帮他的忙”。',['你能帮忙吗？','谢谢你来帮忙。'],'人际交往')}
def lesson(r):
    w=r['title'];kind=r['kind'];g=kind=='语法'
    if not r['lvl']:return
    target={'动态助词 过':'过','（1）A比B+形容词':'比较句','“把”字句1':'把字句','转折复句 虽然……，但是……':'虽然','因果复句 因为……，所以……':'因为','（1）……在/正在+动词':'正在'}.get(w,w)
    if w=='过' and r['reading']=='guò':target='过:动'
    spec=LESSONS.get(target) if kind in ('语法','词汇') else None
    rank=int(r['lvl'][0])
    topics=[(x,lv) for lv,*items in reversed(TOPICS) if 0<=rank-lv<=2 for x in items]
    if spec:
        r['teaching']=dict(type=spec[0],structure=spec[1],tip=spec[2],examples=spec[3])
        topics.sort(key=lambda t:t[0]!=spec[4])
    r['topics']=topics[:4]
    if kind=='词汇':
        r['pos']=r['body'].split('　')[2].strip()
    if not r['questions'] and spec:
        r['prompt']='请用“'+spec[1]+'”介绍一个生活场景。'
    else:r['prompt']='围绕“'+topics[0][0]+'”，用“'+w+'”写一句话。'
    if g and not spec:r['prompt']='参考大纲原页，用这个结构完成一组对话。'

SHAPES=['晴睛清请情','日目白田由甲','大太天夫','已己巳','土士','休体','木本末未','人入八','问间闻','爱受','过这边','他地池她','行街','好妈姐','水永','在存','再冉','我找','学字','马鸟','明朋','喝渴','买卖','近进','河何','今令','东车','午牛']
ORIGINS={'日':'象形','月':'象形','木':'象形','水':'象形','山':'象形','火':'象形','人':'象形','口':'象形','目':'象形','马':'象形','鸟':'象形','田':'象形','上':'指事','下':'指事','本':'指事','末':'指事','休':'会意','林':'会意','从':'会意','看':'会意','森':'会意','好':'会意','明':'会意','请':'形声','清':'形声','河':'形声','妈':'形声','过':'形声（据繁体“過”）','语':'形声','汉':'形声（据繁体“漢”）','学':'会意（据繁体“學”）','字':'形声','爱':'形声（据繁体“愛”）'}
