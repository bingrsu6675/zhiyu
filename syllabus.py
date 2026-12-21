import re

def parse(pages,entry,level):
    count=0
    for n,page in enumerate(pages,1):
        s=page.split('汉考国际')[0].strip().rsplit('\n',1)[0]
        if 4<=n<=265:
            pattern=r'(\d+) (7-9|[1-6])((?:（[\d-]+）)*) +([^ ]+) +'
            matches=list(re.finditer(pattern,s))
            for i,m in enumerate(matches):
                count+=1
                assert int(m[1])==count,(n,count,m[1])
                rest=s[m.end():matches[i+1].start() if i+1<len(matches) else None].strip().replace('\n','')
                posmatch=re.search('[一-鿿（]',rest)
                pivot=posmatch.start() if posmatch else len(rest)
                py=rest[:pivot].strip()
                pos=rest[pivot:]
                entry('词汇',re.sub(r'\d+$','',m[4]),m[2],py,f'大纲序号 {count}　{m[4]}　{pos}　等级 {m[2]}{m[3]}',n)
        if 267<=n<=295:
            lvl=level(n,[267,269,270,272,275,278,281]) if n<288 else ['1-2','3','4','5','6','7-9','7-9','7-9'][n-288]
            for idx,char in re.findall(r'(\d+)\.\s*([一-鿿])',s):
                entry('汉字' if n<288 else '书写字',char,lvl,'',('认读字' if n<288 else '书写字')+' 序号 '+idx,n)
        if 297<=n<=317:
            lvl=level(n,[297,300,303,306,309,312,314])
            lines=[a.strip() for a in s.splitlines() if a and not a.startswith(('HSK','类别'))]
            for i,line in enumerate(lines):
                if len(line)<2:continue
                entry('语法',line,lvl,'','大纲上下文（按行提取）\n'+'\n'.join(lines[max(0,i-2):i+3]),n)
    assert count==11000
