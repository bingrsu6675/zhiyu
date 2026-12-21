import {createApp} from 'vue/dist/vue.esm-bundler.js'
import './style.css'
import {Entry} from './entry.js'
import './workbench.css'
import './accounts.css'
import {Classroom} from './classroom.js'
import './classroom.css'
import {Access,Learning,Feedback} from './accounts.js'
import {Review,Archive} from './review.js'
import {Library,Passage,Practice,Sources,Resources} from './teaching.js'
const tabs=['教学检索','语篇分析','真题练习','作文评价','学生档案','教学资料','资源审核','学习首页','作文反馈','班级管理']
const pages=[Library,Passage,Practice,Review,Archive,Sources,Resources,Learning,Feedback,Classroom]
const icons=[
 'M19 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M17 16l5 5M8 10h6M11 7v6',
 'M4 3h12l4 4v14H4zM8 16v-3m4 3V8m4 8v-5',
 'M18 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7m-2 8L19 3l3 3-9 9-4 1z',
 'M8 4H5v17h14V4h-3M9 2h6v4H9zM8 13l3 3 5-6',
 'M3 4h18v16H3zM16 4v16M12 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M6 17c0-4 7-4 7 0',
 'M2 6a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM3 10h18',
 'M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 12l3 3 5-6'
]
const app=createApp({
 components:{Entry,Access},
 data:()=>({tabs,icons,page:0,home:null,problem:'',busy:0,detail:null,resource:'',intent:{},seq:0,saved:[],user:null,ready:false}),
 computed:{
  student(){return this.user?.role==='student'},
  landing(){return this.student?'/student':'/teacher'},
  navigation(){return this.student?[7,9,0,2,8]:[0,1,9,3,4,2,5,6]},
  syllabus(){return this.home.files.find(f=>f.path.includes('附件1 '))?.id},
  paperCount(){return this.home.papers.reduce((a,b)=>a+b.n,0)}
 },
 methods:{
  async api(url,data,method){
   this.busy++;this.problem=''
   try{
    const form=data instanceof FormData
    const headers=form?{}:{'Content-Type':'application/json'}
    if(this.user)headers['X-Zhiyu-User']=this.user.id
    const res=await fetch('/api/'+url,{method:method||(data?'POST':'GET'),body:form?data:JSON.stringify(data),headers})
    if(res.status===401&&this.user)location.replace('/login')
    const val=await res.json()
    if(!res.ok)throw Error(typeof val.detail==='string'?val.detail:'数据格式有误，请检查输入。')
    return val
   }catch(e){
    const message=e.message.includes('fetch')?'无法连接本地服务，请检查启动窗口。':e.message
    if(!url.startsWith('auth/')||url==='auth/logout')this.problem=message
    const error=Error(message)
    error.displayed=true
    throw error
   }
   finally{this.busy--}
  },
  async logout(){
   try{await this.api('auth/logout',{});this.changed('/login')}catch{}
  },
  changed(path){
   localStorage.setItem('zy-session',String(Date.now()))
   location.replace(path)
  },
  star(a){
   if(this.saved.length>=500&&!this.saved.includes(a.id)){this.problem='当前浏览器已收藏 500 条，请先取消部分收藏。';return}
   this.saved=this.saved.includes(a.id)?this.saved.filter(id=>id!==a.id):[a.id,...this.saved]
   localStorage.setItem('zy-star-'+this.user.id,JSON.stringify(this.saved))
  },
  close(){this.seq++;this.detail=null;if(location.pathname.startsWith('/entry/'))history.replaceState(null,'',this.landing)},
  go(page,intent={}){if(!this.navigation.includes(page))return;this.close();this.intent=intent;this.page=page;window.scrollTo(0,0)},
  async open(id,route=true){
   if(!id)return
   const ticket=++this.seq
   const d=await this.api('entry/'+id)
   if(ticket!==this.seq)return
   if(route){
    const method=this.detail?'replaceState':'pushState'
    history[method](null,'','/entry/'+encodeURIComponent(d.kind)+'/'+id)
   }
   this.detail=d
  },
  sync(){const id=location.pathname.match(/^[/]entry[/][^/]+[/](\d+)$/)?.[1];if(id)this.open(id,false);else this.close()},
  paper(p){return this.home.files.find(f=>f.member.endsWith('/'+p+'.pdf'))?.id}
 },
 async mounted(){
  window.addEventListener('storage',e=>{if(e.key==='zy-session')location.reload()})
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
  try{
   this.user=(await this.api('auth/me')).user
   if(!this.user){
    if(!['/login','/register'].includes(location.pathname))history.replaceState(null,'','/login')
    document.title='知语 · 登录与注册'
    return
   }
   if(this.student){this.tabs[0]='知识检索';this.tabs[9]='班级作业'}
   this.page=this.navigation[0]
   this.saved=JSON.parse(localStorage.getItem('zy-star-'+this.user.id)||'[]')
   document.title=this.student?'知语 · 学生学习空间':'知语 · 教师工作台'
   if(!location.pathname.startsWith('/entry/'))history.replaceState(null,'',this.landing)
   this.home=await this.api('home')
  }catch(e){this.problem=e.message;return}
  finally{this.ready=true}
  this.sync()
  window.addEventListener('popstate',()=>this.sync())
  window.addEventListener('keydown',e=>{if(e.key==='Escape')this.close()})
 },
 template:`
<div v-if="busy" class="progress">正在处理，请稍候…</div><button class="alert" v-if="problem" @click="problem=''">{{problem}}　×</button>
<div v-if="ready&&problem&&!home" class="empty">暂时无法加载工作区。<button onclick="location.reload()">重新加载</button></div>
<Access v-else-if="ready&&!user"/>
<template v-if="user&&home">
<aside class="side"><div class="brand"><img src="/mark.svg" alt=""><div>知语<small>{{student?'学生学习空间':'国际中文教学工作台'}}</small></div></div>
<nav :class="{learnerNav:student}"><template v-for="i in navigation"><label v-if="[0,3,2].includes(i)">{{({0:'备课与练习',3:'教学评价',2:'教学资源'})[i]}}</label>
<button @click="go(i)" :aria-current="page===i?'page':null" :class="{chosen:i===page}"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="icons[i]"/></svg>{{tabs[i]}}</button></template></nav>
<div class="user"><b>{{student?'学':'师'}}</b><div :title="user.name">{{user.name}}<small>{{student?'学生端':'教师端'}}</small></div><button aria-label="退出登录" title="退出登录" @click="logout">退出</button></div></aside>
<main v-if="home"><header v-if="page!==0&&page!==7&&page!==9"><strong>{{tabs[page]}}</strong><span class="sub">新版 HSK 大纲　2025-11</span><span v-if="!student" class="status">{{home.ai?'模型可选 · 默认离线':'本地模式'}}</span></header>
<div class="wrap"><keep-alive><component :is="'view'+page"/></keep-alive></div></main>
<Entry v-if="detail" :key="detail.id" :item="detail"/></template>`
})
pages.forEach((p,i)=>app.component('view'+i,p))
app.config.errorHandler=(error,instance)=>{
 if(!error.displayed){console.error(error);if(instance)instance.$root.problem='页面遇到问题，请刷新后重试。'}
}
app.mount('#app')
