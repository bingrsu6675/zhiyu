export {Library,Passage} from './library.js'
export const Practice={
 data:()=>({editingPaper:null,targetRoom:'',importing:false,file:null,name:'',rooms:[],room:'',preview:[],notice:'',questions:[],retryList:[],records:[],paper:'',type:'全部',page:'bank',index:0,pick:'',result:null,wrong:false,loaded:false,round:0}),
 computed:{
  orderedPapers(){return [...this.papers].sort((a,b)=>Number(!!b.questions[0]?.custom)-Number(!!a.questions[0]?.custom))},
  papers(){
   return this.$root.home.papers.map(({paper})=>{
    const questions=this.questions.filter(q=>q.paper===paper)
    const records=this.records.filter(a=>a.paper===paper&&!a.retry)
    const attempt=records.reduce((n,a)=>Math.max(n,a.attempt||1),1)
    const rounds=Array.from(new Set(records.map(a=>a.attempt||1))).sort((a,b)=>b-a)
    const summary=n=>{
     const answers=new Map()
     for(const a of records)if((a.attempt||1)===n&&!answers.has(a.num))answers.set(a.num,a)
     const done=answers.size,total=questions.length,correct=[...answers.values()].filter(a=>a.correct).length
     return {attempt:n,answers,total,done,correct,finished:done===total,score:Math.round(100*correct/total)}
    }
    return {paper,questions,...summary(attempt),rounds:rounds.map(summary)}
   })
  },
  current(){return this.papers.find(p=>p.paper===this.paper)},
  answers(){return this.round>this.current?.attempt?new Map():this.current?.answers||new Map()},
  list(){
   const pool=this.wrong?this.retryList:this.current.questions
   return pool.filter(q=>(this.type==='全部'||(q.category||this.category(q.num))===this.type))
  },
  cur(){return this.list[this.index]},
  resume(){return this.records.map(a=>this.papers.find(p=>p.paper===a.paper)).find(p=>p&&!p.finished&&p.done)},
  history(){return this.records.filter(a=>!this.paper||a.paper===this.paper)},
  mistakes(){return this.questions.filter(q=>q.last?.correct===false)}
 },
 methods:{
  category(n){return n<=50?'句子匹配':n<=60?'选词填空':n<=70?'阅读理解':'拼音写字'},
  async editVisibility(p){
   this.notice='';this.importing=false
   this.rooms=await this.$root.api('classes')
   this.targetRoom=p.room;this.editingPaper=p
  },
  async saveVisibility(){
   const form=new FormData()
   form.append('name',this.editingPaper.name);form.append('classroom',this.targetRoom)
   await this.$root.api('papers/visibility',form,'PUT')
   this.notice=this.targetRoom?'发布成功，班级成员可在真题练习中查看。':'已设为仅自己可见。'
   this.editingPaper=null;await this.load()
  },
  async openImport(){
   this.editingPaper=null
   this.importing=!this.importing;this.notice=''
   if(this.importing)this.rooms=await this.$root.api('classes')
  },
  chooseFile(event){
   this.file=event.target.files[0]||null;this.preview=[]
   if(this.file)this.name=this.file.name.replace(/\.[^.]+$/,'').slice(0,48)
  },
  async importPaper(confirm){
   const form=new FormData()
   form.append('file',this.file);form.append('name',this.name);form.append('classroom',this.room);form.append('confirm',confirm)
   const r=await this.$root.api('papers/import',form)
   if(!confirm){this.preview=r.items;return}
   this.notice='已导入《'+this.name+'》，共 '+r.count+' 题。'+(this.room?'已发布到班级。':'当前仅自己可见，请点击「发布到班级」让学生练习。')
   this.importing=false;this.preview=[];this.name='';this.file=null;this.room=''
   await this.load()
  },
  async load(){
   const data=await this.$root.api('quiz?history=true')
   this.$root.home.papers=data.papers
   this.questions=data.questions;this.records=data.records;this.loaded=true
  },
  bank(){this.result=null;this.page='bank';this.paper='';this.round=0;this.type='全部';this.wrong=false},
  start(paper,wrong=false,num='',again=false){
   this.paper=paper;this.wrong=wrong;this.type='全部';this.retryList=this.mistakes.filter(q=>!paper||q.paper===paper)
   this.round=(this.current?.attempt||1)+(again?1:0)
   this.page='work';this.jump(num)
  },
  jump(num){
   const i=this.list.findIndex(q=>num?q.num===num:this.wrong||!this.answers.has(q.num))
   this.move(Math.max(0,i))
  },
  move(i){
   this.index=i
   this.result=this.wrong?null:this.answers.get(this.cur?.num)||null
   this.pick=this.result?.choice||''
  },
  async submit(){
   const q=this.cur
   const result=await this.$root.api('answer',{paper:q.paper,num:q.num,choice:this.pick,attempt:this.round,retry:this.wrong})
   this.records.unshift({...result,time:new Date().toLocaleString()});q.last=result
   this.result=result
   if(!this.wrong){
    if(this.current?.finished){this.page='score';this.type='全部'}
   }
  }
 },
 async activated(){
  const t=this.$root.intent
  this.bank();this.loaded=false;await this.load()
  if(t.paper)this.start(t.paper,false,t.num)
  else if(t.wrong)this.start('',true)
  else if(t.wrong===false)this.start((this.resume||this.papers.find(p=>!p.finished)||this.papers[0]).paper)
 },
 template:`<template v-if="loaded">
<section v-if="page==='bank'">
 <div class="row"><h2>{{papers.some(p=>p.questions[0]?.custom)?'真题与教师试卷':'HSK 三级 · 阅读与书写真题库'}}</h2><em>{{papers.length}} 套 · {{questions.length}} 题</em></div>
 <div class="row"><button v-if="resume" class="primary" @click="start(resume.paper)">继续练习 {{resume.paper}} · {{resume.done}} / {{resume.total}}</button>
 <div style="margin-left:auto;display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end">
 <button v-if="$root.student" @click="load" :disabled="$root.busy">刷新题库</button><button v-else :disabled="$root.busy" class="primary" @click="openImport">{{importing?'取消导入':'导入试题'}}</button>
 <button @click="page='history'">做题记录（{{records.length}}）</button><button @click="start('',true)">错题本（{{mistakes.length}}）</button></div></div>
 <p v-if="notice" class="note" role="status">{{notice}}</p>
 <div v-if="!$root.student&&!importing&&$root.home.papers.some(x=>x.custom)">
 <div class="row note" v-for="p in $root.home.papers.filter(x=>x.custom)" :key="p.paper">
 <strong>{{p.name}}</strong><span>{{p.roomName?'已发布 · '+p.roomName:'仅自己可见 · 学生不可见'}}</span>
 <button v-if="editingPaper?.paper!==p.paper" :disabled="$root.busy" @click="editVisibility(p)">{{p.room?'修改可见范围':'发布到班级'}}</button>
 <template v-else><select aria-label="发布班级" v-model="targetRoom"><option value="">仅自己</option><option v-for="c in rooms" :value="c.id">{{c.name}}（{{c.members.length}}人）</option></select>
 <button class="primary" :disabled="$root.busy||p.room===targetRoom" @click="saveVisibility">{{targetRoom?'确认发布':'撤回发布'}}</button><button @click="editingPaper=null">取消</button></template>
 </div></div>
 <fieldset v-if="importing&&!$root.student" :disabled="!!$root.busy" class="note" style="min-width:0;border:0">
 <div class="row"><h2>导入一套试卷</h2><a href="/api/papers/template" download>下载 CSV 模板</a></div>
 <p>支持 Excel（.xlsx，首个工作表）和 CSV，每套最多 200 题，文件不超过 2 MB。请保留模板的 9 列。</p>
 <p>单选题、句子匹配、选词填空、阅读理解按 A 至 F 连续填写选项，答案填字母。拼音写字不设选项，答案填一个汉字。</p>
 <div class="row"><input aria-label="试题文件" type="file" accept=".csv,.xlsx" @change="chooseFile">
 <label>试卷名称 <input maxlength="48" v-model.trim="name" @input="preview=[]" placeholder="例如 期中练习"></label>
 <label>可见范围 <select v-model="room" @change="preview=[]"><option value="">仅自己</option><option v-for="c in rooms" :value="c.id">{{c.name}}</option></select></label>
 <button :disabled="!file||!name" @click="importPaper(false)">校验并预览</button></div>
 <template v-if="preview.length">
 <div class="row"><strong>校验通过 · {{preview.length}} 题</strong><button class="primary" @click="importPaper(true)">{{room?'确认导入并发布到班级':'仅导入，不发布'}}</button></div>
 <div style="max-height:300px;overflow:auto"><div v-for="q in preview" class="record">
 <strong>{{q.num}}. {{q.body}}</strong>　<em>{{q.category}}</em>
 <div><span v-for="(v,i) in q.options">{{'ABCDEF'[i]}}. {{v}}　</span></div>答案 {{q.answer}}</div></div>
 </template></fieldset>
 <p><small>每套按收录题目等权折算百分制练习分。提交后自动保存，可从第一道未答题继续。</small></p>
 <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:16px">
 <button v-for="p in orderedPapers" class="record" style="padding:18px;margin:0" @click="p.finished?(paper=p.paper,page='score'):start(p.paper)">
 <div class="row"><strong>{{p.paper}}</strong><em>{{p.finished?p.score+' 分':p.done?'继续练习':'开始练习'}}</em></div>
 <progress style="width:100%" :value="p.done" :max="p.total"></progress>
 <small>{{p.questions[0]?.custom?'教师导入 · ':''}}第 {{p.attempt}} 轮　已答 {{p.done}} / {{p.total}} 题</small></button></div>
</section>
<section v-if="page==='history'">
<div class="row"><button :disabled="$root.busy" @click="bank">返回题库</button><h2>{{paper}} 做题记录</h2><button v-if="paper" @click="paper=''">全部试卷</button></div>
<p v-if="!history.length">暂无答题记录</p>
<details v-for="a in history" style="padding:12px 0;border-bottom:1px solid var(--line)">
<summary>{{a.paper}} · 第 {{a.num}} 题　{{a.retry?'错题重练':'第 '+(a.attempt||1)+' 轮'}}　<em>{{a.correct?'正确':'答错'}}</em>　<small>{{a.time}}</small></summary>
<p>{{questions.find(q=>q.paper===a.paper&&q.num===a.num)?.body}}</p>
你的答案 {{a.choice}}　参考答案 {{a.answer}} {{a.word}}</details>
</section>
<section v-if="page==='score'&&current">
<div class="row"><button :disabled="$root.busy" @click="bank">返回题库</button><h2>{{paper}} · 第 {{current.attempt}} 轮完成</h2></div>
<h1>{{current.score}} 分</h1><p>答对 {{current.correct}} / {{current.total}} 题　答错 {{current.total-current.correct}} 题</p>
<p v-if="result">最后一题{{result.correct?'回答正确':'答错'}}，参考答案 {{result.answer}} {{result.word}}</p>
<button class="primary" @click="start(paper,false,'',true)">再练本卷</button> <button @click="start(paper,true)">本卷错题</button> <button @click="page='history'">查看做题记录</button>
<h3>历次练习成绩</h3><p v-for="r in current.rounds">第 {{r.attempt}} 轮　{{r.correct}} / {{r.total}}　{{r.score}} 分</p>
</section>
<template v-if="page==='work'"><section><div class="row"><button :disabled="$root.busy" @click="bank">返回题库</button><strong>{{paper||'全部试卷'}} · {{wrong?'错题重练':'第 '+round+' 轮'}}</strong><button @click="page='history'">做题记录</button></div>
<select :disabled="$root.busy" v-model="type" @change="jump()"><option v-for="k in ['全部','单选题','句子匹配','选词填空','阅读理解','拼音写字']">{{k}}</option></select>
 <label><input type="checkbox" :disabled="$root.busy" :checked="wrong" @change="start(paper||papers[0].paper,$event.target.checked)"> 只练错题</label>
<small v-if="wrong"> 重练不改动套卷成绩，重新进入时更新错题。</small>
<template v-else><p>已答 {{answers.size}} / {{current.total}} 题　<button class="link" @click="type='全部';jump()">定位未答题</button></p>
<details><summary>答题卡 · 蓝色已答</summary>
<button v-for="q in current.questions" :class="{active:answers.has(q.num)}" @click="type='全部';jump(q.num)">{{q.num}}</button></details></template>
</section>
<section v-if="cur"><div class="row"><strong>{{cur.category||category(cur.num)}}　{{cur.paper}}　第 {{cur.num}} 题</strong><a v-if="!$root.student&&!cur.custom" :href="'/api/file/'+$root.paper(cur.paper)+'#page='+cur.page" target="_blank">核对原卷 ↗</a></div>
<h2 class="question">{{cur.body}}</h2><p v-if="!cur.options.length"><input maxlength="1" v-model="pick" placeholder="请填写一个汉字" :disabled="!!result"></p><div class="options"><button v-for="(o,i) in cur.options" :class="{active:pick==='ABCDEF'[i]}" @click="pick='ABCDEF'[i]" :disabled="!!result">{{'ABCDEF'[i]}}　{{o}}</button></div>
<div v-if="result" class="note">{{result.correct?'回答正确':'再想一想'}}　参考答案 {{result.answer}}　{{cur.options.length?result.word:""}}　<button v-if="result.word.length<6" @click="$root.go(0,{q:result.word,kind:'词汇'})">查这个词</button> <a v-if="!$root.student&&!cur.custom" :href="'/api/file/'+$root.paper(cur.paper)+'#page='+cur.answerpage" target="_blank">答案页 ↗</a></div>
<div class="row"><button :disabled="index===0||$root.busy" @click="move(index-1)">上一题</button>{{index+1}} / {{list.length}}<div style="display:flex;gap:8px;align-items:center;margin-inline-start:0"><button class="primary" @click="submit" :disabled="!pick||!!result||$root.busy">提交答案</button><button :disabled="index+1===list.length||$root.busy" @click="move(index+1)">下一题</button></div></div></section>
<section v-else>当前筛选范围内没有题目。</section></template></template>`
}
export const Sources={
 data:()=>({cat:'标准'}),
 template:`<section><h2>本地原始资料</h2><p>保留原始页码与文件名。大文件首次打开可能需要几秒。资料仅供授权范围内使用。</p>
<div class="tabs"><button v-for="c in [...new Set($root.home.files.map(f=>f.category))]" :class="{active:cat===c}" @click="cat=c">{{c}}</button></div>
<a class="record" target="_blank" v-for="f in $root.home.files.filter(f=>f.category===cat)" :href="'/api/file/'+f.id">{{f.member.split('/').pop()||f.path.split('\\\\').pop()}}　↗</a></section>`
}
export const Resources={
 data:()=>({list:[]}),
 methods:{async load(){this.list=await this.$root.api('material')},async toggle(a){await this.$root.api('material/'+a.id+'?published='+!a.published,null,'PUT');this.load()}},
 activated(){this.load()},
 template:`<section><h2>教学资源审核</h2><p>从大纲条目详情提交例句、话题或练习。核对语言点、等级和答案后，发布到本机条目页。</p>
<button @click="$root.go(0)">选择条目 →</button></section>
<section v-for="a in list"><div class="row"><h2>{{a.title}}</h2><em>{{a.published?'已发布':'待审核'}}</em></div><small>{{a.type||"教学提示"}}　{{a.time}}　{{a.source}}</small><p class="pre">{{a.content}}</p><button @click="toggle(a)">{{a.published?'撤回':'审核通过并发布'}}</button></section>`
}
