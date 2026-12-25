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
const fresh=()=>({student:'',group:'中文一班',title:'我的旅行经历',level:3,goal:'用“过”介绍旅行经历',ai:false,text:'我很非常喜欢旅行。去年，我去北京过。\n我和朋友一起去了长城，还吃了北京烤鸭。离开的时候，我对朋友说：“明年在见！”'})
const count=(r,d)=>r.dimensions.includes(d)||r.items.some(x=>x.dim===d)?r.items.filter(a=>a.dim===d).length:'未检测'
function corrected(r){
 const chars=Array.from(r.text)
 for(const a of [...r.items].reverse())chars.splice(a.start,a.end-a.start,a.fix)
 return chars.join('')
}
export {corrected,count,dims}
export const AnnotatedEssay={
 props:['report','studentView'],
 data:()=>({selected:-1}),
 computed:{
  correctedText(){return corrected(this.report)},
  annotations(){
   // Backend offsets count Unicode code points, including emoji as one character.
   const chars=Array.from(this.report.text)
   let cursor=0
   const entries=this.report.items.map((item,i)=>{
    const {start,end,old}=item
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<cursor||end<=start||
       end>chars.length||chars.slice(start,end).join('')!==old)return {item,i,valid:false}
    const prefix=chars.slice(cursor,start).join('')
    cursor=end
    const lines=chars.slice(0,start).join('').split('\n')
    const column=Array.from(lines.at(-1)).length+1
    return {item,i,valid:true,prefix,line:lines.length,column}
   })
   return {entries,tail:chars.slice(cursor).join(''),complete:entries.every(x=>x.valid)}
  }
 },
 methods:{
  jump(i,target){
   this.selected=i
   const node=this.$el.querySelector('[data-'+target+'="'+i+'"]')
   node?.focus({preventScroll:true})
   node?.scrollIntoView({block:'center'})
  }
 },
 template:`<div>
 <h3>作文原文 <small v-if="report.items.length">共 {{report.items.length}} 处批注，点击标记查看修改建议</small></h3>
 <p class="pre original" style="line-height:2.2"><template v-for="a in annotations.entries" :key="a.i"><template v-if="a.valid">{{a.prefix}}<mark role="button" tabindex="0" :data-origin="a.i" :class="a.item.dim" :style="{padding:'2px 3px',borderRadius:'4px',borderBottom:'2px solid currentColor',outline:selected===a.i?'2px solid var(--blue)':undefined}" :aria-label="'第'+(a.i+1)+'处，'+a.item.dim+'，'+a.item.old+'，查看修改建议'" :title="a.item.dim+' · 建议改为 '+a.item.fix" @click="jump(a.i,'issue')" @keydown.enter.prevent="jump(a.i,'issue')" @keydown.space.prevent="jump(a.i,'issue')">{{a.item.old}}<sup style="font:bold 12px sans-serif;margin-left:2px;user-select:none">{{a.i+1}}</sup></mark></template></template>{{annotations.tail}}</p>
 <details v-if="report.items.length&&annotations.complete"><summary>查看修订全文</summary><p class="pre">{{correctedText}}</p></details>
 <div class="issue" v-for="a in annotations.entries" :key="a.i" :data-issue="a.i" tabindex="-1" :style="selected===a.i?{borderLeft:'3px solid var(--blue)',paddingLeft:'12px'}:{}">
  <div class="row"><strong>第 {{a.i+1}} 处　{{a.item.dim}}</strong>
   <button v-if="a.valid" class="link" @click="jump(a.i,'origin')">第 {{a.line}} 行 · 第 {{a.column}} 字符　回到原文 ↑</button>
   <small v-else>标注位置与原文不符，请教师核对</small></div>
  <p>{{a.item.old}} → <strong>{{a.item.fix}}</strong></p>
  <p>{{a.item.reason}} <button class="link" v-if="a.item.entry" @click="$root.open(a.item.entry)">查看依据 ↗</button></p>
  <small v-if="!studentView">{{a.item.source}}　{{a.item.cause}}</small>
 </div></div>`
}
export const reportView=`
<div class="row"><h2>{{report.title||'作文报告'}}</h2><em>{{report.level}} 级</em></div>
<small v-if="!$root.student">{{report.group}}　{{report.student||'待关联'}}　{{report.goal}}</small>
<small v-if="$root.student">教师 {{report.teacher}}　{{report.time}}　{{report.goal}}</small>
<div v-if="report.evaluation" style="margin:20px 0">
 <div class="row"><h3 style="margin:0">专属写作评价</h3><em>DeepSeek 辅助生成</em></div>
 <p class="pre">{{report.evaluation.summary}}</p>
 <p><strong>任务完成情况　</strong>{{report.evaluation.task}}</p>
 <div class="note"><strong>原文亮点</strong><p class="pre">“{{report.evaluation.evidence}}”</p>{{report.evaluation.highlight}}</div>
 <h3>五维点评</h3>
 <div v-for="d in dims" :key="d" style="display:grid;grid-template-columns:54px 1fr;gap:12px;align-items:start;padding:10px 0;border-bottom:1px solid var(--line)"><em>{{d}}</em><span>{{report.evaluation.dimensions[d]}}</span></div>
 <h3>下一次写作可以这样改</h3><p class="pre">{{report.evaluation.priority}}</p>
 <div class="note"><strong>针对性练习</strong><div class="pre">{{report.evaluation.exercise}}</div></div>
 <h3>教师确认的偏误</h3>
</div>
<div class="scores"><div v-for="d in dims">{{d}}<strong>{{count(report,d)}}</strong></div></div>
<small>数字为教师已确认的偏误处数，含人工补标。<span v-if="!studentView">{{report.model}}　{{report.version}}</span></small>
<p v-if="report.model==='本地规则'" class="note">本地规则仅筛查部分常见表达。语篇检查重复衔接语，语用检查部分称呼与礼貌表达。零处不代表全文无误。{{report.warning||''}}</p>
<p v-if="!report.items.length" class="note">本次没有已确认的偏误。</p>
<AnnotatedEssay :report="report" :student-view="studentView"/>
<h3>教学建议</h3>`
const StudentLink={
 props:['record','profiles'],
 computed:{
  index(){return this.profiles.findIndex(p=>p.group===this.record.group&&p.student===this.record.student)},
  target(){return this.profiles[this.index]?.recipient}
 },
 methods:{
  select(i){
   const p=this.profiles[i]
   Object.assign(this.record,{group:p?.group??this.record.group,student:p?.student||'',recipient:p?.recipient||''})
  }
 },
 template:`<label v-if="profiles.length">关联学生<select :value="index" @change="select($event.target.value)">
 <option :value="-1">暂不关联学生</option>
 <option v-for="(p,i) in profiles" :value="i">{{p.group}}　{{p.student}}</option></select></label>
 <label v-if="record.published && (!target || (record.recipient && record.recipient!==target))">接收账号<input v-model.trim="record.recipient" maxlength="32" placeholder="学生注册时使用的账号"></label>`
}
export const Review={
 components:{AnnotatedEssay,StudentLink},
 data:()=>({dims,count,corrected,importTitle:'',studentView:false,e:fresh(),step:0,r:{items:[]},idx:0,image:'',lines:[],advice:'',delivery:null,assistantOpen:false,chat:[],question:'',inFlight:false,students:[],audio:'',clip:null,focusLine:null,source:'文本',summary:null}),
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
  choose(s){this.e.student=s?.student||'';if(s){this.e.group=s.group;if(s.level)this.e.level=s.level}},
  replaceSample(filename=''){
   const example=fresh()
   if(this.e.submission)return
   for(const key of this.e.student?['goal']:['group','goal']){
    if(this.e[key]===example[key])this.e[key]=''
   }
   if(!this.e.title||this.e.title===example.title||this.e.title===this.importTitle){
    this.importTitle=filename.replace(/\.[^.]+$/,'').slice(0,120)
    this.e.title=this.importTitle
   }
  },
  reset(){this.delivery=null;this.assistantOpen=false;this.question='';this.release();this.source='文本';this.importTitle='';this.e=fresh();this.step=0;this.r={items:[]};this.chat=[];this.advice='';this.lines=[];URL.revokeObjectURL(this.image);this.image=''},
  async upload(ev){
   const f=ev.target.files[0];if(!f)return
   ev.target.value=''
   if(this.source==='文本'){
    const ext=f.name.toLowerCase().split('.').pop()
    if(!['txt','docx','pdf'].includes(ext)){this.$root.problem='请选择 TXT、Word（.docx）或 PDF 文件。旧版 .doc 请先另存为 .docx。';return}
    if(f.size>12000000){this.$root.problem='请选择 12 MB 以内的文件';return}
    let text
    if(ext==='txt')text=await f.text()
    else{
     const form=new FormData();form.append('file',f)
     const result=await this.$root.api('review/document',form)
     text=result.text
     if(result.scanned)this.$root.problem='扫描页已使用文字识别，请核对原文。'
    }
    if(!text.trim()){this.$root.problem='文件中没有可导入的正文';return}
    this.release();this.replaceSample(f.name);this.e.text=text
    if(text.length>5000)this.$root.problem='正文超过 5000 字符，请删减后再分析。'
    return
   }
   if(this.source==='语音'){this.release();this.clip=f;this.audio=URL.createObjectURL(f);return}
   const body=new FormData();body.append('file',f)
   const lines=await this.$root.api('ocr',body)
   this.release();this.replaceSample(f.name);this.image=URL.createObjectURL(f);this.lines=lines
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
   const a=await this.$root.api('transcribe',body);this.replaceSample(this.clip.name);this.e.text=a.text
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
  async generateEvaluation(){
   if(!confirm('生成专属评价需再次调用 DeepSeek，发送正文、题目、训练目标、等级和已确认的批注，可能产生费用。请确认已脱敏并获授权。取消则保留普通报告。'))return
   this.inFlight=true
   try{
    const evaluation=await this.$root.api('review/evaluation',this.report)
    this.r.evaluation=evaluation
   }finally{this.inFlight=false}
  },
  draft(personal=false){
   this.r.evaluation=null
   this.advice=[...new Set(this.report.items.map(a=>a.practice||'结合原句，改写含“'+a.fix+'”的句子。'))].join('\n')||'暂无已确认偏误，建议继续人工通读。'
   const recurring=dims.filter(d=>count(this.report,d)>=2)
   if(recurring.length)this.advice='优先复习'+recurring.join('、')+'中反复出现的问题。'+String.fromCharCode(10)+this.advice
   if(!this.report.items.length)this.advice=this.r.guidance||this.advice
   this.step=2
   if(personal)this.generateEvaluation().catch(()=>{})
  },
  async ask(){
   if(this.e.ai&&!confirm('将当前原文、问题和等级发送到 DeepSeek，确认已脱敏并授权？'))return
   const question=this.question
   const a=await this.$root.api('ask',{...this.e,question})
   if(a.entry)this.$root.open(a.entry)
   this.chat.unshift({...a,question});this.question=''
  },
  publish(){
   const {student,group}=this.e
   const recipient=this.students.find(p=>p.student===student&&p.group===group)?.recipient||''
   this.delivery={student,group,recipient,published:true}
  },
  async save(send=false){
   const linked=!!this.e.submission
   const payload={...this.report}
   if(send){
    const {group,student,recipient}=this.delivery
    Object.assign(payload,{group,student:student||recipient,recipient})
   }
   await this.$root.api('reports',payload)
   const savedClass=payload.group
   this.reset()
   this.$root.go(linked?9:4,linked?{sent:true}:{savedClass})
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
  this.students=await this.$root.api('students?members=true')
 },
 template:`<section v-if="e.submission" class="row"><strong>{{e.group}}　{{e.student}} · {{e.title}}</strong><button @click="$root.go(9)">返回班级</button></section>
<div :style="step?{position:'sticky',top:'8px',zIndex:3,marginBottom:'20px'}:{}" @keydown.esc="assistantOpen=false;$refs.assistantButton?.focus()">
<div class="steps" :style="step?{marginBottom:0,flexWrap:'wrap',gap:'6px'}:{}"><span v-for="(t,i) in ['提交与校对','偏误复核','报告定稿']" :class="{active:i===step}">{{i+1}}　{{t}}</span>
<button v-if="step" ref="assistantButton" class="primary" style="padding:8px 14px;white-space:nowrap;margin-left:auto" :aria-expanded="assistantOpen" aria-controls="review-assistant" @click="assistantOpen=!assistantOpen; if(assistantOpen) $nextTick(()=>$refs.assistantInput.focus())">教学助教 {{assistantOpen?'▴':'▾'}}</button></div>
<section v-if="step && assistantOpen" id="review-assistant" style="position:absolute;right:0;top:calc(100% + 8px);width:min(480px,100%);max-height:65dvh;overflow:auto;box-shadow:0 12px 36px #102a5c24;padding:18px;overflow-wrap:anywhere">
<div class="row" style="margin-top:0"><strong>教学助教</strong><small>{{e.ai?'针对原文追问':'离线大纲查询'}}</small><button style="margin-left:auto" @click="assistantOpen=false;$refs.assistantButton.focus()">收起</button></div>
<form @submit.prevent="ask"><input ref="assistantInput" style="min-width:0;flex:1" maxlength="500" v-model="question" :placeholder="e.ai?'针对原文追问…':'离线查询大纲，例如输入 过'"><button class="primary" :disabled="$root.busy||!question.trim()">提问</button></form>
<p v-for="c in chat" style="border-top:1px solid var(--line);padding-top:12px;white-space:pre-wrap"><strong style="display:block;color:var(--deep);margin-bottom:6px">{{c.question}}</strong>{{c.answer}} <button v-if="c.entry" @click="$root.open(c.entry)">条目 ↗</button> <button v-if="step===2" @click="advice+='\\n'+c.answer">追加到建议</button></p></section>
</div>
<div class="grid" v-if="step===0">
<section><div class="row"><h2>作文原文</h2><button v-if="!e.submission" @click="reset" :disabled="$root.busy">载入示例</button>
<button v-else @click="reset" :disabled="$root.busy">结束本次批改</button></div>
<fieldset :disabled="!!$root.busy"><template v-if="!e.submission"><input v-model="e.title" maxlength="120" placeholder="题目"><div class="tabs inputs"><button v-for="k in ['文本','图片','语音']" :class="{active:source===k}" @click="source=k">{{k}}</button></div>
<input type="file" :key="source" :accept="source==='语音'?'audio/*':source==='文本'?'.txt,.docx,.pdf':'image/*'" @change="upload">
<small v-if="source==='文本'">支持 TXT、Word（.docx）和 PDF，单个文件不超过 12 MB。导入后可在下方校对正文。</small>
<template v-if="source==='语音'"><audio v-if="audio" :src="audio" controls></audio><button v-if="$root.home.asr&&clip" @click="dictate">转写音频</button><p v-if="!$root.home.asr" class="note">未配置语音服务。可以在本机播放录音，手动转写到下方。</p></template>
<details v-if="image&&source==='图片'" open><summary>原图对照 · 本地 OCR</summary>
<div class="scan"><img :src="image"><svg v-if="focusLine" :viewBox="'0 0 '+lines[0].width+' '+lines[0].height"><polygon :points="points" /></svg></div>
<button v-for="f in flags" class="chip" @click="locate(f)">第 {{f.line+1}} 行 · {{f.word}} {{Math.round(f.score*100)}}%</button>
<small v-if="flags.length">点击候选查看原图位置。请将正文中的 ⭕ 补录为原字，保留学生实际写错的字，确认后再补标。</small></details>
</template><textarea :readonly="!!e.submission" class="essay" ref="essay" @input="e.title==='我的旅行经历'&&!e.submission&&replaceSample()" v-model="e.text" maxlength="5000" placeholder="输入正文或导入 TXT、Word、PDF、图片，核对后开始分析"></textarea>
<small>{{e.text.length}} / 5000　转写阶段请保留原作文的错字和语序。</small></fieldset></section>
<section><h2>学生与任务</h2><fieldset :disabled="!!$root.busy"><p class="pre" v-if="e.submission">{{e.level}} 级 · {{e.goal}}</p><template v-else><label v-if="students.length">选择学生<select :value="e.student?students.findIndex(s=>s.group===e.group && s.student===e.student):''" @change="choose(students[$event.target.value])"><option value="">暂不关联学生</option><option v-for="(s,i) in students" :value="i">{{s.group}}　{{s.student}}　{{s.level?s.level+" 级":""}}</option></select></label><label>班级<input v-model="e.group" @input="e.student=''" maxlength="60"></label>
<label>学习者等级<select v-model="e.level"><option v-for="n in 9" :value="n">{{n}} 级</option></select></label>
<label>训练目标<input v-model="e.goal" maxlength="500"></label></template>
<label><input type="checkbox" v-model="e.ai" :disabled="!$root.home.ai"> 使用 DeepSeek 五维分析及专属评价</label>
<small>{{$root.home.ai?'联网分析可能产生费用，请勿提交个人信息。':'未配置模型密钥。'}}默认在本地匹配规则和附件案例，只筛查少量常见偏误，语篇限重复衔接语，语用限少量称呼和礼貌表达。</small>
<button class="primary wide" @click="start" :disabled="!e.text.trim()||(!e.submission&&e.text.includes('⭕'))||e.text.length>5000||inFlight">确认原文，开始分析 →</button></fieldset></section></div>
<div class="grid" v-else-if="step===1"><section><div class="row"><h2>{{e.title||'原文'}}</h2><button @click="assistantOpen=false;step=0">返回编辑</button></div>
<p v-if="r.warning" class="note">{{r.warning}}</p><small>{{r.model}}　标注维度</small><div><em v-for="d in dims" :class="d">{{d}}</em><small>圈出汉字，其余四类按颜色区分。未检测维度可人工补标。</small></div>
<p class="note" v-if="r.high?.length">高于目标等级（不计偏误）　{{r.high.slice(0,16).join('、')}}{{r.high.length>16?'… 共 '+r.high.length+' 个':''}}</p>
<p ref="origin"  class="pre reading"><template v-for="part in parts"><template v-if="part.j==null">{{part.s}}</template><mark v-else :class="[r.items[part.j].dim,r.items[part.j].status,{selected:idx===part.j}]" @click="idx=part.j">{{part.s}}</mark></template></p>
<button @mousedown.prevent @click="add">＋ 选中原文补标</button>
<p v-if="!r.items.length">没有匹配的偏误候选，可在左侧选中原文补标。{{r.guidance}}</p>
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
<template v-if="e.ai"><p class="note">复核后可根据原文和已确认批注生成五维点评、写作亮点与专项练习。无偏误也可生成。</p><button class="primary wide" :disabled="pending>0||inFlight" @click="draft(true)">生成 DeepSeek 专属评价报告</button></template>
<button :class="e.ai?'wide':'primary wide'" :disabled="pending>0" @click="draft(false)">{{e.ai?'仅生成普通报告':'生成报告'}}</button></section></div>
<section v-else>
<p v-if="inFlight" class="note">正在根据原文和教师批注生成专属评价，请稍候…</p>
<button v-else-if="e.ai&&!r.evaluation" @click="generateEvaluation">生成 DeepSeek 专属评价</button>
<details v-if="r.evaluation" class="tools"><summary>编辑或移除专属评价</summary>
<label v-for="(label,key) in {summary:'总评',task:'任务完成情况',highlight:'亮点说明',priority:'改进建议',exercise:'练习'}">{{label}}<textarea v-model="r.evaluation[key]" :maxlength="key==='summary'?600:key==='highlight'?400:500"></textarea></label>
<label v-for="d in dims">{{d}}<textarea maxlength="400" v-model="r.evaluation.dimensions[d]"></textarea></label>
<button @click="r.evaluation=null">移除专属评价</button></details>`+reportView+`
<textarea aria-label="教师评语" v-model="advice" maxlength="5000"></textarea><div class="row"><button :disabled="inFlight" @click="delivery=null;step=1">返回复核（重生成建议）</button><button :class="{primary:e.submission}" @click="save()" :disabled="inFlight||$root.busy||(e.submission&&!advice.trim())">{{e.submission?'定稿并发布给学生':'定稿并归档'}}</button>
<button v-if="!e.submission&&!delivery" class="primary" :disabled="inFlight||$root.busy" @click="publish">发布到学生端</button></div>
<div v-if="delivery" class="note"><StudentLink :record="delivery" :profiles="students"/>
<div class="row"><small>确认后将同时归档，仅所选账号可查看。</small><button @click="delivery=null">取消</button>
<button class="primary" :disabled="inFlight||$root.busy||!delivery.recipient" @click="save(true)">确认发布</button></div></div></section>
`
}

export const Archive={
 components:{AnnotatedEssay,StudentLink},
 data:()=>({count,dims,corrected,className:null,studentQuery:'',list:[],profiles:[],creating:false,newStudent:{group:'',student:'',level:1},selected:'',report:null,search:'',studentView:false,compare:''}),
 computed:{
  people(){const data=grouped(this.list)
   for(const a of this.profiles){
    const id=JSON.stringify([a.group,a.student])
    if(!data.some(d=>d.id===id))data.push({...a,id,n:0})
   }
   return data
  },
  classes(){return [...new Set(this.people.map(s=>s.group))].sort()},
  roster(){return this.people.filter(s=>(this.className===null||this.className===s.group)&&s.student.includes(this.studentQuery))},
  matches(){return this.list.filter(r=>(this.className===null||this.className===r.group)&&(!this.selected||this.selected===JSON.stringify([r.group,r.student]))&&(r.group+' '+(r.student||'待关联')+' '+r.title).includes(this.search))},
  same(){const r=this.report;return this.list.filter(a=>r.student&&a.student===r.student&&a.group===r.group&&r.id!==a.id)},
  prev(){return this.same.find(a=>a.id===this.compare)}
 },
 methods:{
  async register(){
   await this.$root.api('students',this.newStudent)
   this.className=this.newStudent.group;this.creating=false;this.newStudent={group:'',student:'',level:1};await this.load()
  },
  async load(){this.profiles=await this.$root.api('students?members=true');this.list=await this.$root.api('history');this.report=null;this.search='';this.selected='';this.studentQuery='';if(!this.classes.includes(this.className))this.className=null},
  syncRecipient(){
   const r=this.report
   if(r.published&&!r.recipient)r.recipient=this.profiles.find(p=>p.group===r.group&&p.student===r.student)?.recipient||''
  },
  async update(){const r=this.report;if(r.published&&!r.recipient){this.$root.problem='请选择学生或填写接收账号';return}await this.$root.api('reports/'+r.id,{student:r.student||(r.published?r.recipient:''),group:r.group,published:r.published,recipient:r.recipient||""},'PUT');await this.load()},
  print(){window.print()}
 },
 async activated(){
  const sid=this.$root.intent.submission
  if(this.$root.intent.savedClass!==undefined)this.className=this.$root.intent.savedClass
  await this.load()
  if(sid)this.report={...this.list.find(r=>r.submission===sid)}
  this.studentView=false
 },
 template:`<section v-if="!report"><div class="row"><h2>学生档案</h2><button class="primary" @click="creating=!creating">{{creating?'取消':'新建档案'}}</button></div>
<form v-if="creating" class="profileForm" @submit.prevent="register">
<input placeholder="班级" maxlength="60" v-model.trim="newStudent.group"><input required placeholder="姓名或唯一代号" maxlength="80" v-model.trim="newStudent.student">
<select v-model="newStudent.level"><option v-for="i in 9" :value="i">{{i}} 级</option></select><button :disabled="$root.busy||!newStudent.student">保存档案</button></form>
<div class="roster" style="margin-bottom:12px">
<button :class="{active:className===null}" @click="className=null;selected=studentQuery=search=''">全部班级</button>
<button v-for="g in classes" :class="{active:className===g}" @click="className=g;selected=studentQuery=search=''">{{g||'未分班'}} · {{people.filter(s=>s.group===g).length}} 人</button></div>
<div class="row"><strong>{{className===null?'班级名册':className||'未分班'}} · {{roster.length}} 人</strong><input placeholder="查找学生姓名或代号" v-model.trim="studentQuery" @input="selected=''"><button @click="selected=studentQuery=search=''">查看全组报告</button></div>
<div class="roster" style="display:block;max-height:330px;overflow:auto">
<details v-for="g in classes.filter(g=>roster.some(s=>s.group===g))" :key="g" :open="className!==null||classes.length===1||!!studentQuery">
<summary style="padding:9px 14px;background:var(--pale);color:var(--deep)">{{g||'未分班'}}　{{roster.filter(s=>s.group===g).length}} 人</summary>
<button v-for="s in roster.filter(s=>s.group===g)" style="width:100%;text-align:left;display:grid;grid-template-columns:1fr 65px 70px;gap:6px;margin:0;border-radius:0;border-width:0 0 1px" :class="{active:selected===s.id}" @click="selected=selected===s.id?'':s.id;search=''"><strong>{{s.student||'待关联'}}</strong><span>{{s.level}} 级</span><span>{{s.n}} 篇</span></button>
</details><small v-if="!roster.length">没有匹配的学生</small></div><h3>历次报告</h3><input v-model="search" placeholder="按班级、学生代号或作文标题筛选"><p v-if="!matches.length">暂无匹配报告</p>
<button class="record" v-for="r in matches" @click="report={...r};compare='';studentView=false"><div class="row"><strong>{{r.group}}　{{r.student||'待关联'}}　{{r.title}}</strong><em>{{r.items.length}} 处　{{r.published?'已发布给 '+r.recipient:'教师可见'}}</em></div>{{r.time}}</button></section>
<template v-else><section class="tools"><div class="row"><button @click="report=null">返回列表</button><button @click="studentView=!studentView">{{studentView?'返回教师版':'预览学生版'}}</button><button @click="print">打印 / PDF</button></div></section>
<section>`+reportView+`<p class="pre">{{report.advice}}</p></section>
<section v-if="!studentView" class="tools"><h2>纵向对比</h2>
<select v-model="compare"><option value="">选择同班同代号的另一篇作文</option><option v-for="a in same" :value="a.id">{{a.time}} {{a.title}}</option></select>
<template v-if="prev"><p>对照篇 {{prev.text.length}} 字符，本篇 {{report.text.length}} 字符。任务和检测范围可能不同，次数不能直接代表进步。</p>
<div v-for="d in dims" class="row">{{d}}　对照 {{count(prev,d)}}　→　本篇 {{count(report,d)}}</div></template>
<h3>关联信息</h3><p v-if="report.submission">{{report.group}} · {{report.student}}　仅原提交人可见</p>
<StudentLink v-else :key="report.id" :record="report" :profiles="profiles"/>
<p><label><input type="checkbox" v-model="report.published" @change="syncRecipient"> 发布到学生端</label></p>
<button @click="update" :disabled="$root.busy">保存关联与状态</button></section></template>`
}
