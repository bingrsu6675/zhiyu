const dims=['汉字','词汇','语法','语篇','语用']
const grouped=list=>{
 const map=new Map()
 for(const r of list){
  const id=JSON.stringify([r.group,r.student])
  if(!map.has(id))map.set(id,{id,group:r.group,student:r.student,level:r.level,n:0})
  map.get(id).n++
 }
 return [...map.values()]
}
const fresh=()=>({student:'学生 017',group:'中文一班',title:'我的旅行经历',level:3,goal:'用“过”介绍旅行经历',ai:false,text:'我很非常喜欢旅行。去年，我去北京过。\n我和朋友一起去了长城，还吃了北京烤鸭。离开的时候，我对朋友说：“明年在见！”'})
const count=(r,d)=>r.dimensions.includes(d)||r.items.some(x=>x.dim===d)?r.items.filter(a=>a.dim===d).length:'未检测'
function corrected(r){
 const chars=Array.from(r.text)
 for(const a of [...r.items].reverse())chars.splice(a.start,a.end-a.start,a.fix)
 return chars.join('')
}
export {corrected,count,dims}
export const reportView=`
<div class="row"><h2>{{report.title||'作文报告'}}</h2><em>{{report.level}} 级</em></div>
<small v-if="!$root.student">{{report.group}}　{{report.student||'待关联'}}　{{report.goal}}</small>
<small v-if="$root.student">教师 {{report.teacher}}　{{report.time}}　{{report.goal}}</small>
<div class="scores"><div v-for="d in dims">{{d}}<strong>{{count(report,d)}}</strong></div></div>
<small>统计单位为处，含人工补标。<span v-if="!studentView">{{report.model}}　{{report.version}}</span></small>
<p class="pre original">{{report.text}}</p><details v-if="report.items.length"><summary>查看修订全文</summary><p class="pre">{{corrected(report)}}</p></details>
<div class="issue" v-for="a in report.items"><em>{{a.dim}}</em> {{a.old}} → <strong>{{a.fix}}</strong>
<p>{{a.reason}} <button class="link" v-if="a.entry" @click="$root.open(a.entry)">查看依据 ↗</button></p>
<small v-if="!studentView">{{a.source}}　{{a.cause}}</small></div>
<h3>教学建议</h3>`
export const Review={
 data:()=>({dims,count,corrected,studentView:false,e:fresh(),step:0,r:{items:[]},idx:0,image:'',lines:[],advice:'',chat:[],question:'',inFlight:false,students:[],audio:'',clip:null,focusLine:null,source:'文本',summary:null}),
 computed:{
  flags(){return this.lines.flatMap((l,i)=>(l.flags||[]).map(f=>({...f,line:i})))},
  points(){return this.focusLine?.points.map(p=>p.join(',')).join(' ')},
  cur(){return this.r.items[this.idx]},
  pending(){return this.r.items.filter(a=>a.status==='待复核').length},
  report(){return {...this.e,...this.r,advice:this.advice,items:this.r.items.filter(a=>a.status==='确认')}},
  parts(){const chars=Array.from(this.e.text),out=[];let i=0
   this.r.items.forEach((a,j)=>{out.push({s:chars.slice(i,a.start).join('')},{s:a.old,j});i=a.end})
   return [...out,{s:chars.slice(i).join('')}]
  }
 },
 methods:{
  release(){URL.revokeObjectURL(this.image);URL.revokeObjectURL(this.audio);this.image='';this.audio='';this.clip=null;this.lines=[];this.focusLine=null},
  choose(s){if(s){this.e.group=s.group;this.e.student=s.student;this.e.level=s.level}},
  reset(){this.release();this.source='文本';this.e=fresh();this.step=0;this.r={items:[]};this.chat=[];this.advice='';this.lines=[];URL.revokeObjectURL(this.image);this.image=''},
  async upload(ev){
   const f=ev.target.files[0];if(!f)return
   ev.target.value=''
   if(f.name.toLowerCase().endsWith('.txt')){const t=await f.text();this.release();this.e.text=t;return}
   if(this.source==='语音'){this.release();this.clip=f;this.audio=URL.createObjectURL(f);return}
   const body=new FormData();body.append('file',f)
   const lines=await this.$root.api('ocr',body)
   this.release();this.image=URL.createObjectURL(f);this.lines=lines
   this.e.text=lines.map(l=>{
    const a=Array.from(l.text)
    for(const f of l.flags||[])a[f.index]='⭕'
    return a.join('')
   }).join('\n')
   this.focusLine=this.flags[0]
  },
  async dictate(){
   if(!confirm('音频将提交给配置的语音转写服务，成功后替换当前正文。请确认已获授权。'))return
   const body=new FormData();body.append('file',this.clip)
   const a=await this.$root.api('transcribe',body);this.e.text=a.text
  },
  locate(f){this.focusLine=f;const node=this.$refs.essay;node.focus()
    const lineStart=this.e.text.split('\n').slice(0,f.line).reduce((a,v)=>a+v.length+1,0)
    const approx=lineStart+Array.from(this.lines[f.line].text).slice(0,f.index).join('').length
    const pos=this.e.text[approx]==='⭕'?approx:-1
    if(pos>=0)node.setSelectionRange(pos,pos+1)
  },
  async start(){
   if(this.e.ai&&!confirm('本次分析会发送正文、等级及训练目标到 DeepSeek，可能产生费用。请确保内容已脱敏且获得授权。继续吗？'))return
   this.inFlight=true
   try{this.r=await this.$root.api('review',this.e);this.idx=0;this.step=1;this.advice='';this.chat=[]}finally{this.inFlight=false}
  },
  mark(status){
   this.cur.status=status
   const n=this.r.items.findIndex(a=>a.status==='待复核')
   if(n!==-1)this.idx=n
  },
  add(){
   const sel=window.getSelection()
   const node=this.$refs.origin
   if(!sel.rangeCount||!sel.toString()||!node.contains(sel.anchorNode)||!node.contains(sel.focusNode))return alert('请先在原文中拖选要标注的字句。')
   const range=sel.getRangeAt(0),prefix=range.cloneRange();prefix.selectNodeContents(node);prefix.setEnd(range.startContainer,range.startOffset)
   const start=Array.from(prefix.toString()).length,end=start+Array.from(range.toString()).length
   if(end-start>200||this.r.items.some(a=>a.start<end&&a.end>start))return alert('选区过长或与已有标注重叠。')
   const item={start,end,old:range.toString(),dim:'语法',source:'人工',alternatives:[],reason:'教师补标',fix:'',status:'待复核'}
   this.r.items.push(item);this.r.items.sort((a,b)=>a.start-b.start);this.idx=this.r.items.findIndex(a=>a.start===start)
  },
  draft(){
   this.advice=[...new Set(this.report.items.map(a=>a.practice||'结合原句，改写含“'+a.fix+'”的句子。'))].join('\n')||'暂无已确认偏误，建议继续人工通读。'
   const recurring=dims.filter(d=>count(this.report,d)>=2)
   if(recurring.length)this.advice='优先复习'+recurring.join('、')+'中反复出现的问题。'+String.fromCharCode(10)+this.advice
   this.step=2
  },
  async ask(){
   if(this.e.ai&&!confirm('将当前原文、问题和等级发送到 DeepSeek，确认已脱敏并授权？'))return
   const question=this.question
   const a=await this.$root.api('ask',{...this.e,question})
   if(a.entry)this.$root.open(a.entry)
   this.chat.unshift({...a,question});this.question=''
  },
  async save(){
   const linked=!!this.e.submission
   await this.$root.api('reports',this.report)
   this.reset()
   this.$root.go(linked?9:4,linked?{sent:true}:{})
  }
 },
 async activated(){
  const incoming=this.$root.intent.writing
  if(incoming&&!(incoming.submission===this.e.submission&&incoming.revision===this.e.revision)){
   if((this.step||this.e.submission||this.e.text!==fresh().text)&&!confirm('打开这份作业会替换当前未归档的批改内容，继续吗？')){
    this.$root.go(9);return
   }
   this.reset();this.e={...incoming,ai:false}
  }
  this.students=await this.$root.api('students')
 },
 template:`<section v-if="e.submission" class="row"><strong>{{e.group}}　{{e.student}} · {{e.title}}</strong><button @click="$root.go(9)">返回班级</button></section>
<div class="steps"><span v-for="(t,i) in ['提交与校对','偏误复核','报告定稿']" :class="{active:i===step}">{{i+1}}　{{t}}</span></div>
<div class="grid" v-if="step===0">
<section><div class="row"><h2>作文原文</h2><button v-if="!e.submission" @click="reset" :disabled="$root.busy">载入示例</button>
<button v-else @click="reset" :disabled="$root.busy">结束本次批改</button></div>
<fieldset :disabled="!!$root.busy"><template v-if="!e.submission"><input v-model="e.title" maxlength="120" placeholder="题目"><div class="tabs inputs"><button v-for="k in ['文本','图片','语音']" :class="{active:source===k}" @click="source=k">{{k}}</button></div>
<input type="file" :key="source" :accept="source==='语音'?'audio/*':source==='文本'?'.txt':'image/*'" @change="upload">
<template v-if="source==='语音'"><audio v-if="audio" :src="audio" controls></audio><button v-if="$root.home.asr&&clip" @click="dictate">转写音频</button><p v-if="!$root.home.asr" class="note">未配置语音服务。可以在本机播放录音，手动转写到下方。</p></template>
<details v-if="image&&source==='图片'" open><summary>原图对照 · 本地 OCR</summary>
<div class="scan"><img :src="image"><svg v-if="focusLine" :viewBox="'0 0 '+lines[0].width+' '+lines[0].height"><polygon :points="points" /></svg></div>
<button v-for="f in flags" class="chip" @click="locate(f)">第 {{f.line+1}} 行 · {{f.word}} {{Math.round(f.score*100)}}%</button>
<small v-if="flags.length">点击候选查看原图位置。请将正文中的 ⭕ 补录为原字，保留学生实际写错的字，确认后再补标。</small></details>
</template><textarea :readonly="!!e.submission" class="essay" ref="essay" v-model="e.text" maxlength="5000" placeholder="输入正文或上传图片、TXT，核对后开始分析"></textarea>
<small>{{e.text.length}} / 5000　转写阶段请保留原作文的错字和语序。</small></fieldset></section>
<section><h2>学生与任务</h2><fieldset :disabled="!!$root.busy"><p class="pre" v-if="e.submission">{{e.level}} 级 · {{e.goal}}</p><template v-else><label v-if="students.length">选择学生<select @change="choose(students[$event.target.value])"><option value="">手动填写</option><option v-for="(s,i) in students" :value="i">{{s.group}}　{{s.student}}　{{s.level}} 级</option></select></label><label>班级<input v-model="e.group" maxlength="60"></label><label>学生代号<input v-model="e.student" maxlength="80" placeholder="可留空，稍后关联"></label>
<label>学习者等级<select v-model="e.level"><option v-for="n in 9" :value="n">{{n}} 级</option></select></label>
<label>训练目标<input v-model="e.goal" maxlength="500"></label></template>
<label><input type="checkbox" v-model="e.ai" :disabled="!$root.home.ai"> 使用 DeepSeek 五维分析</label>
<small>{{$root.home.ai?'联网分析可能产生费用，请勿提交个人信息。':'未配置模型密钥。'}}默认在本地匹配规则和附件案例，仅覆盖部分汉字、词汇、语法问题。</small>
<button class="primary wide" @click="start" :disabled="!e.text.trim()||(!e.submission&&e.text.includes('⭕'))||e.text.length>5000||inFlight">确认原文，开始分析 →</button></fieldset></section></div>
<div class="grid" v-else-if="step===1"><section><div class="row"><h2>{{e.title||'原文'}}</h2><button @click="step=0">返回编辑</button></div>
<p v-if="r.warning" class="note">{{r.warning}}</p><small>{{r.model}}　标注维度</small><div><em v-for="d in dims" :class="d">{{d}}</em><small>圈出汉字，其余四类按颜色区分。未检测维度可人工补标。</small></div>
<p class="note" v-if="r.high?.length">高于目标等级（不计偏误）　{{r.high.join('、')}}</p>
<p ref="origin"  class="pre reading"><template v-for="part in parts"><template v-if="part.j==null">{{part.s}}</template><mark v-else :class="[r.items[part.j].dim,r.items[part.j].status,{selected:idx===part.j}]" @click="idx=part.j">{{part.s}}</mark></template></p>
<button @mousedown.prevent @click="add">＋ 选中原文补标</button>
<p v-if="!r.items.length">未命中候选，请继续人工检查。</p>
<button v-for="(a,j) in r.items" class="record" :class="{active:j===idx}" @click="idx=j">{{j+1}}　{{a.old}}　{{a.status}}</button>
</section><section><h2>待复核 {{pending}} 处</h2>
<template v-if="cur"><strong>{{cur.old}}</strong><p><small>{{cur.source}}</small></p>
<select v-model="cur.dim" @change="cur.status='待复核'"><option v-for="d in dims">{{d}}</option></select>
<label>改为<input v-model="cur.fix" maxlength="300" @input="cur.status='待复核'" placeholder="请填写完整改写"></label>
<label>说明<textarea v-model="cur.reason" maxlength="500" @input="cur.status='待复核'"></textarea></label>
<div class="note" v-if="cur.summary"><small>关联{{cur.summary.kind}}　{{cur.summary.lvl}} 级</small><p><strong>{{cur.summary.title}}</strong>　{{cur.summary.reading}}</p>{{cur.summary.body.slice(0,86)}}</div>
<button class="link" v-if="cur.entry"  @click="$root.open(cur.entry)">查看详情 · {{cur.key}}</button>
<details v-if="cur.alternatives.length"><summary>其他证据（{{cur.alternatives.length}}）</summary><p v-for="a in cur.alternatives">{{a}}</p></details>
<label>可能成因<input v-model="cur.cause" placeholder="证据不足时留空"></label>
<label>课堂练习<input v-model="cur.practice" placeholder="可手动补充"></label>
<div class="row"><button :disabled="!cur.fix.trim()||cur.fix===cur.old||!cur.reason.trim()" @click="mark('确认')">确认</button><button @click="mark('驳回')">驳回</button></div></template>
<button class="primary wide" :disabled="pending>0" @click="draft">生成报告</button></section></div>
<section v-else>`+reportView+`
<textarea aria-label="教师评语" v-model="advice" maxlength="5000"></textarea><div class="row"><button @click="step=1">返回复核（重生成建议）</button><button class="primary" @click="save" :disabled="$root.busy||(e.submission&&!advice.trim())">{{e.submission?'定稿并发布给学生':'定稿并归档'}}</button></div></section>
<section v-if="step"><h2>教学助教</h2><form @submit.prevent="ask"><input maxlength="500" v-model="question" :placeholder="e.ai?'针对原文追问…':'离线查询大纲，例如输入 过'"><button :disabled="$root.busy||!question.trim()">提问</button></form>
<p v-for="c in chat"><strong>{{c.question}}</strong>　{{c.answer}} <button v-if="c.entry" @click="$root.open(c.entry)">条目 ↗</button> <button v-if="step===2" @click="advice+='\\n'+c.answer">追加到建议</button></p></section>`
}

export const Archive={
 data:()=>({count,dims,corrected,list:[],profiles:[],creating:false,newStudent:{group:'',student:'',level:1},selected:'',report:null,search:'',studentView:false,compare:''}),
 computed:{
  people(){const data=grouped(this.list)
   for(const a of this.profiles){
    const id=JSON.stringify([a.group,a.student])
    if(!data.some(d=>d.id===id))data.push({...a,id,n:0})
   }
   return data
  },
  matches(){return this.list.filter(r=>(!this.selected||this.selected===JSON.stringify([r.group,r.student]))&&(r.group+' '+(r.student||'待关联')+' '+r.title).includes(this.search))},
  same(){const r=this.report;return this.list.filter(a=>r.student&&a.student===r.student&&a.group===r.group&&r.id!==a.id)},
  prev(){return this.same.find(a=>a.id===this.compare)}
 },
 methods:{
  async register(){
   await this.$root.api('students',this.newStudent)
   this.creating=false;this.newStudent={group:'',student:'',level:1};await this.load()
  },
  async load(){this.profiles=await this.$root.api('students');this.list=await this.$root.api('history');this.report=null;this.search='';this.selected=''},
  async update(){const r=this.report;await this.$root.api('reports/'+r.id,{student:r.student,group:r.group,published:r.published,recipient:r.recipient||""},'PUT');await this.load()},
  print(){window.print()}
 },
 async activated(){
  const sid=this.$root.intent.submission
  await this.load()
  if(sid)this.report={...this.list.find(r=>r.submission===sid)}
  this.studentView=false
 },
 template:`<section v-if="!report"><div class="row"><h2>学生档案</h2><button class="primary" @click="creating=!creating">{{creating?'取消':'新建档案'}}</button></div>
<form v-if="creating" class="profileForm" @submit.prevent="register">
<input placeholder="班级" maxlength="60" v-model.trim="newStudent.group"><input required placeholder="姓名或唯一代号" maxlength="80" v-model.trim="newStudent.student">
<select v-model="newStudent.level"><option v-for="i in 9" :value="i">{{i}} 级</option></select><button :disabled="$root.busy||!newStudent.student">保存档案</button></form>
<small>按班级和姓名或代号归档。同名学生请使用不同代号。</small><div class="roster"><button @click="selected=''" :class="{active:!selected}">全部报告 {{list.length}}</button><button v-for="s in people" :class="{active:selected===s.id}" @click="selected=s.id">{{s.student||'待关联'}}　{{s.group}}　{{s.level}} 级　{{s.n}} 篇</button></div><h3>历次报告</h3><input v-model="search" placeholder="按班级、学生代号或作文标题筛选"><p v-if="!matches.length">暂无匹配报告</p>
<button class="record" v-for="r in matches" @click="report={...r};compare='';studentView=false"><div class="row"><strong>{{r.group}}　{{r.student||'待关联'}}　{{r.title}}</strong><em>{{r.items.length}} 处　{{r.published?'已发布给 '+r.recipient:'教师可见'}}</em></div>{{r.time}}</button></section>
<template v-else><section class="tools"><div class="row"><button @click="report=null">返回列表</button><button @click="studentView=!studentView">{{studentView?'返回教师版':'预览学生版'}}</button><button @click="print">打印 / PDF</button></div></section>
<section>`+reportView+`<p class="pre">{{report.advice}}</p></section>
<section v-if="!studentView" class="tools"><h2>纵向对比</h2>
<select v-model="compare"><option value="">选择同班同代号的另一篇作文</option><option v-for="a in same" :value="a.id">{{a.time}} {{a.title}}</option></select>
<template v-if="prev"><p>对照篇 {{prev.text.length}} 字符，本篇 {{report.text.length}} 字符。任务和检测范围可能不同，次数不能直接代表进步。</p>
<div v-for="d in dims" class="row">{{d}}　对照 {{count(prev,d)}}　→　本篇 {{count(report,d)}}</div></template>
<h3>关联信息</h3><p v-if="report.submission">{{report.group}} · {{report.student}}　班级作业仅可发给原提交人。</p><template v-else><input v-model="report.group" placeholder="班级"><input v-model="report.student" placeholder="学生代号"><select v-if="profiles.length" @change="Object.assign(report,{student:profiles[$event.target.value].student,group:profiles[$event.target.value].group})"><option disabled selected>关联已有学生</option><option v-for="(s,i) in profiles" :value="i">{{s.group}}　{{s.student}}</option></select></template><p><label><input type="checkbox" v-model="report.published"> 发布到学生端</label></p><p v-if="report.published&&!report.submission"><label>接收报告的学生账号　<input v-model.trim="report.recipient" maxlength="32" placeholder="学生注册时使用的账号"></label><br><small>请核对账号。保存后，仅该学生可在作文反馈中查看这篇报告。取消勾选并保存可撤回。</small></p><button @click="update" :disabled="$root.busy">保存关联与状态</button></section></template>`
}
