import {reportView, corrected, count, dims, AnnotatedEssay} from './review.js'

export const Access={
 data:()=>({register:location.pathname==='/register',name:'',password:'',confirm:'',role:'student',error:'',visible:false,sending:false}),
 methods:{
  switchMode(){
   this.register=!this.register
   this.password=this.confirm=this.error=''
   this.visible=false
   history.replaceState(null,'',this.register?'/register':'/login')
  },
  async submit(){
   if(this.sending)return
   this.error=''
   if(this.register&&this.password!==this.confirm){this.error='两次输入的密码不一致';return}
   this.sending=true
   try{
    const data={name:this.name,password:this.password}
    if(this.register)data.role=this.role
    const {user}=await this.$root.api(this.register?'auth/register':'auth/login',data)
    this.$root.changed('/'+user.role)
   }catch(e){this.error=e.message;this.sending=false}
  }
 },
 template:`
 <div class="access">
  <div class="access-box">
   <div class="access-scene">
    <div class="brand"><img src="/mark.svg" alt="">知语</div>
    <h1>国际中文教育平台</h1>
    <p>从一个字、一个词，到一篇好文章。</p>
   </div>
   <form class="access-form" @submit.prevent="submit">
    <h2>{{register?'创建账号':'欢迎回来'}}</h2>
    <p>{{register?'请选择你的身份，注册后直接进入对应页面。':'登录后将自动进入教师端或学生端。'}}</p>
    <div v-if="register" class="roles" role="group" aria-label="注册身份">
     <button v-for="r in ['student','teacher']" type="button" :aria-pressed="role===r" @click="role=r">{{r==='student'?'我是学生':'我是教师'}}</button>
    </div>
    <label>账号<input required v-model.trim="name" autocomplete="username" name="username" minlength="3" maxlength="32" :placeholder="register?'3–32 位汉字、字母、数字或下划线':'请输入账号'"></label>
    <label>密码
     <span class="pass-field"><input required v-model="password" :type="visible?'text':'password'" name="password" :autocomplete="register?'new-password':'current-password'" minlength="8" maxlength="128" :placeholder="register?'至少 8 位字符':'请输入密码'">
     <button type="button" :aria-label="visible?'隐藏密码':'显示密码'" @click="visible=!visible"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path v-if="visible" d="M3 3L21 21"/></svg></button></span>
    </label>
    <label v-if="register">确认密码<input required v-model="confirm" name="confirm" type="password" autocomplete="new-password" maxlength="128" placeholder="再次输入密码"></label>
    <div role="alert" v-if="error">{{error}}</div>
    <button class="primary" type="submit" :disabled="sending">{{sending?'请稍候…':register?'注册并进入':'登录'}}</button>
    <div class="switch-mode">{{register?'已有账号？':'还没有账号？'}}<button type="button" :disabled="sending" @click="switchMode">{{register?'返回登录':'立即注册'}}</button></div>
   </form>
  </div>
 </div>`
}

const study={
 data:()=>({stats:null,report:null,studentView:true,dims,corrected,count}),
 methods:{
  async refresh(){
   this.report=null
   this.stats=null
   this.stats=await this.$root.api('learning')
  }
 },
 activated(){this.refresh()}
}

export const Learning={
 ...study,
 template:`<section class="hero learn">
 <h1>你好，{{$root.user.name}}</h1>
 <p>从一道 HSK 真题开始，或查一查今天遇到的生词。</p>
 <button class="primary" @click="$root.go(2,{wrong:false})">开始练习</button>
 <button @click="$root.go(9)">班级作业</button>
 </section>
 <div class="study-grid" v-if="stats">
 <section>
  <h2>真题进度</h2>
  <div class="row"><span>已练习 <strong>{{stats.done}}</strong> / {{$root.paperCount}} 题</span><span>答对 {{stats.correct}} 题</span></div>
  <progress aria-label="真题完成进度" :value="stats.done" :max="$root.paperCount"></progress>
  <p>每道题按最近一次作答统计。</p>
  <button :disabled="stats.done===stats.correct" @click="$root.go(2,{wrong:true})">复习错题（{{stats.done-stats.correct}}）</button>
 </section>
 <section>
  <div class="row"><h2>作文反馈</h2><button class="link" @click="$root.go(8)">查看全部 →</button></div>
  <template v-if="stats.reports.length">
   <p>来自 {{stats.reports[0].teacher}} · {{stats.reports[0].time}}</p>
   <button class="record" @click="$root.go(8,{latest:true})">{{stats.reports[0].title||'作文报告'}}　·　{{stats.reports[0].items.length}} 处批注</button>
  </template>
  <p v-else>还没有收到反馈。加入班级并提交作文后，老师发布的批改结果会显示在这里。</p>
 </section>
 </div>`
}

export const Feedback={
 components:{AnnotatedEssay},
 ...study,
 async activated(){
  await this.refresh()
  if(this.$root.intent.latest)this.report=this.stats.reports[0]
  if(this.$root.intent.submission){
   this.report=this.stats.reports.find(r=>r.submission===this.$root.intent.submission)
   if(!this.report)this.$root.problem='该报告已撤回，请联系教师'
  }
 },
 template:`<section v-if="stats&&!report">
 <div class="row"><h2>我的报告（{{stats.reports.length}}）</h2><button @click="refresh" :disabled="$root.busy">刷新</button></div>
 <p v-if="!stats.reports.length">暂时没有报告。请老师使用你的学生账号「{{$root.user.name}}」发布反馈。</p>
 <button class="record" v-for="r in stats.reports" @click="report=r"><div class="row"><strong>{{r.title||'作文报告'}}</strong><em>{{r.items.length}} 处批注</em></div>教师账号 {{r.teacher}}　{{r.time}}</button>
 </section>
 <template v-if="report"><section class="tools"><button @click="refresh">返回列表</button></section>
 <section>`+reportView+`<p class="pre">{{report.advice}}</p></section></template>`
}

