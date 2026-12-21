const blank=()=>({title:'',level:3,goal:''})

export const Classroom={
 data:()=>({rooms:[],cid:'',tid:'',value:'',mode:'',taskForm:blank(),note:'',draft:'',editing:false,loaded:false}),
 computed:{
  student(){return this.$root.student},
  room(){return this.rooms.find(c=>c.id===this.cid)},
  task(){return this.room?.tasks.find(t=>t.id===this.tid)},
  mine(){return this.student?this.task?.submissions[0]:null},
  waiting(){return this.room?.members.filter(n=>!this.task.submissions.some(s=>s.student===n))||[]},
  key(){return 'zy-draft-'+this.$root.user.id+'-'+this.tid}
 },
 methods:{
  async load(cid=this.cid,tid=this.tid,message=''){
   this.rooms=await this.$root.api('classes')
   this.loaded=true
   this.cid=this.rooms.some(c=>c.id===cid)?cid:this.rooms[0]?.id||''
   this.tid=this.room?.tasks.some(t=>t.id===tid)?tid:''
   this.note=message
   this.mode=''
   this.editing=false
   if(this.student&&this.task){
    this.draft=sessionStorage.getItem(this.key)??this.mine?.text??''
    this.editing=!this.mine||(!this.mine.graded&&this.draft!==this.mine.text)
   }
  },
  select(id){
   this.cid=id;this.tid='';this.mode='';this.note=''
  },
  show(mode){this.mode=this.mode===mode?'':mode;this.note=''},
  async enroll(){
   const result=await this.$root.api(this.student?'classes/join':'classes/create',this.student?{code:this.value}:{name:this.value})
   this.value=''
   await this.load(result.id,'',this.student?'已加入班级':'班级已创建，请将班级码发给学生。')
  },
  async copy(){
   try{await navigator.clipboard.writeText(this.room.code);this.note='班级码已复制'}
   catch{this.note='请选中班级码手动复制'}
  },
  async assign(){
   const r=await this.$root.api('classes/'+this.cid+'/tasks',this.taskForm)
   this.taskForm=blank()
   await this.load(this.cid,r.id,'作业已发布，班级成员现在可以提交作文。')
  },
  async toggle(){
   const closed=!this.task.closed
   await this.$root.api('tasks/'+this.tid+'?closed='+closed,null,'PUT')
   await this.load(this.cid,this.tid,closed?'已停止收取作文，仍可批改已交作业。':'已重新开放提交')
  },
  async submit(){
   await this.$root.api('tasks/'+this.tid+'/submit',{text:this.draft,revision:this.mine?.revision||0})
   sessionStorage.removeItem(this.key)
   await this.load(this.cid,this.tid,'作文已提交，批改后可在这里查看结果。')
  },
  cache(event){sessionStorage.setItem(this.key,event.target.value)},
  grade(s){
   const {title,goal,level}=this.task
   this.$root.go(3,{writing:{submission:s.id,revision:s.revision,student:s.student,text:s.text,group:this.room.name,title,goal,level}})
  },
  state(t){
   const s=t.submissions[0]
   if(this.student)return s?.published?'已批改':s?.graded?'反馈已撤回':s?'待批改':t.closed?'已截止':'待提交'
   return t.submissions.length+' / '+this.room.members.length+' 已交'
  }
 },
 activated(){this.load(this.cid,this.tid,this.$root.intent.sent?'批改结果已发布，学生可以查看。':'')},
 template:`
 <div class="classroom" v-if="loaded">
  <div class="class-head">
   <h1>{{student?'班级作业':'班级管理'}}</h1>
   <div><button @click="load()" :disabled="$root.busy">刷新</button>
    <button v-if="room" class="primary" @click="show('room')">{{mode==='room'?'取消':student?'加入班级':'创建班级'}}</button>
   </div>
  </div>
  <section v-if="mode==='room'||!room" class="enroll">
   <h2>{{student?'加入班级':'创建班级'}}</h2>
   <p>{{student?'向老师索取 8 位班级码，加入后即可查看写作任务。':'填写班级名称，创建成功后即可复制班级码，邀请学生加入。'}}</p>
   <form @submit.prevent="enroll">
    <input v-model.trim="value" :aria-label="student?'班级码':'班级名称'" :maxlength="student?8:60" required :placeholder="student?'8 位班级码':'例如 中文三班'">
    <button class="primary" :disabled="$root.busy||!value">{{student?'加入班级':'创建班级'}}</button>
   </form>
  </section>
  <div v-if="note" class="class-note" role="status">{{note}}</div>
  <div v-if="room" class="class-grid">
   <section class="room-list">
    <h2>我的班级 <small>{{rooms.length}}</small></h2>
    <button v-for="c in rooms" :key="c.id" @click="select(c.id)" :class="{active:c.id===cid}">
     <strong>{{c.name}}</strong>
     <small>{{student?'教师 · '+c.teacher:c.members.length+' 名学生'}}　{{c.tasks.length}} 份作业</small>
    </button>
   </section>
   <div>
    <section class="class-info">
     <div class="class-head"><div><h2>{{room.name}}</h2>
      <div v-if="student">授课教师　{{room.teacher}}</div>
      <div v-else class="code">班级码 <strong>{{room.code}}</strong> <button @click="copy">复制</button></div>
     </div>
     <button v-if="!student" class="primary" @click="show('task')">{{mode==='task'?'取消布置':'布置作业'}}</button></div>
     <details v-if="!student"><summary>班级成员（{{room.members.length}}）</summary>
      <span>{{room.members.join('、')||'暂无成员，请将班级码发给学生。'}}</span>
     </details>
    </section>
    <section v-if="mode==='task'">
     <h2>布置作文作业</h2>
     <form class="task-form" @submit.prevent="assign">
      <label>作文题目<input v-model.trim="taskForm.title" required maxlength="120" placeholder="例如 我的一次旅行"></label>
      <label>目标等级<select v-model="taskForm.level"><option v-for="i in 9" :value="i">HSK {{i}} 级</option></select></label>
      <label>写作要求<textarea required v-model.trim="taskForm.goal" maxlength="500" rows="4" placeholder="说明写作任务、建议字数和要练习的句式"></textarea></label>
      <button class="primary" :disabled="$root.busy||!taskForm.title||!taskForm.goal">发布作业</button>
     </form>
    </section>
    <section v-else-if="!task">
     <h2>作文作业</h2>
     <p v-if="!room.tasks.length">{{student?'老师暂未布置作业。':'暂时没有作业，点击「布置作业」发布第一份写作任务。'}}</p>
     <button class="task-line" v-for="t in room.tasks" :key="t.id" @click="load(cid,t.id)">
      <span><strong>{{t.title}}</strong><small>{{t.date}}　HSK {{t.level}} 级　{{t.closed?'已截止':'提交中'}}</small></span>
      <span>{{state(t)}}　›</span>
     </button>
    </section>
    <template v-else>
     <section>
      <div class="class-head"><button class="link" @click="select(cid)">‹ 返回作业列表</button>
       <button v-if="!student" @click="toggle" :disabled="$root.busy">{{task.closed?'重新开放提交':'截止提交'}}</button>
       <em v-else>{{state(task)}}</em>
      </div>
      <h2>{{task.title}}</h2>
      <small>{{task.date}}　HSK {{task.level}} 级　{{task.closed?'已截止':'提交中'}}</small>
      <p class="pre">{{task.goal}}</p>
     </section>
     <section v-if="student">
      <div class="class-head"><h2>我的作文</h2><small v-if="mine">{{mine.time}} 提交</small></div>
      <template v-if="editing&&!task.closed&&!mine?.graded">
       <textarea aria-label="作文正文" maxlength="5000" v-model="draft" @input="cache" placeholder="在这里写下你的作文…" rows="10"></textarea>
       <small>草稿暂存在本标签页，关闭后清除。　{{draft.length}} / 5000</small>
       <div class="class-actions"><button class="primary" :disabled="$root.busy||!draft.trim()||draft===mine?.text" @click="submit">{{mine?'重新提交':'提交作文'}}</button></div>
      </template>
      <template v-else-if="mine">
       <p class="pre">{{mine.text}}</p>
       <button v-if="mine.published" class="primary" @click="$root.go(8,{submission:mine.id})">查看批改结果</button>
       <button v-else-if="!task.closed&&!mine.graded" @click="editing=true">修改作文</button>
       <small v-else>{{mine.graded?'反馈已撤回，请联系教师。':'等待老师批改。'}}</small>
      </template>
      <p v-else>作业已截止。如需补交，请联系教师。</p>
     </section>
     <section v-else>
      <div class="class-head"><h2>提交情况</h2><em>{{state(task)}}</em></div>
      <div class="task-line" v-for="s in task.submissions" :key="s.id">
       <span><strong>{{s.student}}</strong><small>{{s.time}}　{{s.text.length}} 字符 · {{s.published?'已发布':s.graded?'已撤回':'待批改'}}</small></span>
       <button v-if="!s.graded" class="primary" @click="grade(s)">批改作文</button>
       <button v-else @click="$root.go(4,{submission:s.id})">查看报告</button>
      </div>
      <p v-if="!task.submissions.length">还没有学生提交作文。</p>
      <p v-if="waiting.length">未提交（{{waiting.length}}）　{{waiting.join('、')}}</p>
     </section>
    </template>
   </div>
  </div>
 </div>`
}

