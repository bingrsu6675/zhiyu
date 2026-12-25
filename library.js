const kinds=['汉字','词汇','语法','语篇','书写字','偏误','理论','文献','全部']
export const Library={
 data:()=>({kinds,q:'',kind:'词汇',lvl:'',offset:0,items:[],total:0,request:0,stars:false,loaded:false}),
 computed:{
  levels(){return ['汉字','词汇','语法','书写字'].includes(this.kind)?(this.kind==='书写字'?['1-2',3,4,5,6,'7-9']:[1,2,3,4,5,6,'7-9']):[]}
 },
 watch:{'$root.saved'(){if(this.stars)this.find()}},
 methods:{
  async find(offset=0,direct=false){
   const i=++this.request
   this.loaded=false
   const q=this.q.trim()
   let r
   if(this.stars){
    const all=await this.$root.api('saved?ids='+this.$root.saved.join(','))
    const filtered=all.filter(a=>[a.title,a.reading,a.plain].some(t=>t.toLowerCase().includes(q.toLowerCase())))
    r={items:filtered.slice(offset,offset+24),total:filtered.length}
   }else{
    r=await this.$root.api('search?'+new URLSearchParams({q,kind:this.kind==='全部'?'':this.kind,level:this.lvl,start:offset}))
   }
   if(i!==this.request)return
   Object.assign(this,{offset,...r,loaded:true})
   if(direct&&q.length===1&&this.kind==='汉字'&&!this.stars&&r.total===1)this.$root.open(r.items[0].id)
  },
  select(k,q=this.q){
   if(k==='语篇')return this.$root.go(1,this.q.trim().length>8?{text:this.q}:{})
   this.q=q;this.kind=k;this.lvl='';this.stars=false;this.find()
  },
  change(l){this.lvl=l;this.find()},
  bookmarks(){this.stars=!this.stars;this.q='';this.lvl='';this.find()},
  label(a){return a.kind==='词汇'?a.body.split('　')[2]?.trim():a.kind},
  flip(o){this.find(o);this.$refs.list.scrollIntoView()}
 },
 activated(){const x=this.$root.intent;if(x.q)this.select(x.kind||'全部',x.q);else this.find(this.offset)},
 template:`
<section class="hero">
<h1>{{$root.student?'中文知识检索':'国际中文教学检索'}}</h1>
<p v-if="$root.student">查字词、看笔顺、学语法，把想复习的内容加入收藏。</p><p v-else>依据新版 HSK 考试大纲，查字词、找句式、分析课文难度。</p>
<form @submit.prevent="find(0,true)"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></svg>
<input type="search" aria-label="检索关键词" :placeholder="stars?'搜索收藏':kind==='语法'?'输入语法关键词，如 比较句、虽然':'输入字词、拼音或语法结构'" v-model="q" @search="!q&&find()">
<button class="primary">检索</button></form>
<div class="hot">常用检索　<button v-for="w in ['过','旅行','把','比较句','离合词']" @click="select(w==='比较句'||w==='离合词'?'语法':w==='把'?'汉字':'词汇',w)">{{w}}</button></div></section>
<section class="catalog" ref="list">
<div class="tabs"><button v-for="k in ($root.student?kinds.filter(k=>k!=='语篇'):kinds)"  @click="select(k)" :aria-pressed="!stars&&kind===k" :class="{active:!stars&&kind===k}">{{k}}</button>
<button class="favorites" :class="{active:stars}" @click="bookmarks"><svg viewBox="0 0 24 24"><path d="M5 3h14v18l-7-5-7 5z"/></svg>我的收藏 {{ $root.saved.length||'' }}</button></div>
<div class="grades" v-if="!stars&&levels.length"><strong>等级</strong><button v-for="l in ['',...levels]" :class="{picked:l===lvl}" :aria-pressed="l===lvl" @click="change(l)">{{l?l+' 级':'全部'}}</button></div>
<div class="row filters"><div><strong>{{stars?'我的收藏':kind+'条目'}}</strong><small>共 {{total.toLocaleString()}} 条</small></div>
<button class="link" v-if="q||lvl" @click="q='';change('')">清空条件</button><small v-else>第 {{offset/24+1}} / {{Math.max(1,Math.ceil(total/24))}} 页</small></div>
<div v-if="loaded&&!items.length" class="empty">{{stars?'未找到收藏。点击条目右侧的书签即可收藏。':kind==='汉字'&&!lvl&&q.trim().length===1?'此字不在当前大纲认读字表内。':'未找到条目，请更换关键词或放宽等级。'}}</div>
<div class="entries"><article v-for="a in items" :key="a.id">
<button class="showEntry" @click="$root.open(a.id)" :title="a.title"><div class="term"><h2>{{a.title}}</h2><small v-if="a.reading">{{a.reading}}</small></div><div class="meta"><em v-if="a.lvl">{{a.kind}} {{a.lvl}} 级</em><span>{{a.kind==='词汇'?label(a):a.kind==='汉字'||a.kind==='书写字'?a.char?.radical+'部  '+a.char?.n+'画':a.body}}</span></div></button>
<button class="bookmark" :aria-pressed="$root.saved.includes(a.id)" :aria-label="($root.saved.includes(a.id)?'取消收藏':'收藏')+a.title" @click="$root.star(a)"><svg viewBox="0 0 24 24"><path d="M5 3h14v18l-7-5-7 5z"/></svg></button></article></div>
<div class="row"><button @click="flip(offset-24)" :disabled="!offset">上一页</button>{{offset/24+1}} / {{Math.max(1,Math.ceil(total/24))}}<button :disabled="offset+24>=total" @click="flip(offset+24)">下一页</button></div></section>`
}
const wordColors={
 1:{backgroundColor:'#ffea85',color:'#644600'},
 2:{backgroundColor:'#baf1ce',color:'#095933'},
 3:{backgroundColor:'#e5c3a4',color:'#69330e'},
 4:{backgroundColor:'#dfcaff',color:'#582098'}
}
export const Passage={
 data:()=>({text:'上个星期，我和朋友一起去北京旅行。虽然天气很冷，但是我们玩得非常开心。我去过长城，也吃过北京烤鸭。',level:2,r:null,filter:'',mode:'词汇',loadingFile:false,sourceName:'',previousText:''}),
 computed:{
  data(){return this.mode==='词汇'?this.r.tokens.filter(t=>t.id):this.r.grammar},
  levels(){const d={};for(const t of this.data)d[t.lvl]=(d[t.lvl]||0)+1;return Object.entries(d).sort()},
  pieces(){return this.mode==='词汇'?this.r.tokens:this.r.fragments},
  unknown(){return [...new Set(this.r.tokens.filter(t=>t.lvl==='未收录').map(t=>t.w))]}
 },
 activated(){if(this.$root.intent.text){this.text=this.$root.intent.text;this.r=null;this.sourceName='';this.previousText=''}},
 methods:{
  async importPassage(event){
   const file=event.target.files[0]
   event.target.value=''
   if(!file||this.loadingFile)return
   const documentFile=/\.(docx|pdf)$/i.test(file.name)
   if(!documentFile&&!/\.(png|jpe?g|webp|bmp)$/i.test(file.name)){
    this.$root.problem='请选择 JPG、PNG、WebP、BMP 图片、Word（.docx）或 PDF 文件'
    return
   }
   if(file.size>12000000){this.$root.problem='文件不能超过 12 MB';return}
   const body=new FormData()
   body.append('file',file)
   const original=this.text
   this.loadingFile=true
   try{
    const result=await this.$root.api(documentFile?'review/document':'ocr',body)
    const text=(documentFile?result.text:result.map(line=>line.text).join('\n')).trim()
    if(!text){this.$root.problem='未识别到文字，请换一份文件';return}
    if(this.text!==original)return
    this.previousText=original
    this.sourceName=file.name
    this.text=text
    this.r=null
   }catch(error){if(!error.displayed)throw error}
   finally{this.loadingFile=false}
  },
  undoImport(){
   this.text=this.previousText;this.previousText='';this.sourceName='';this.r=null
  },
  wordStyle(level){return this.mode==='词汇'?wordColors[level]:undefined},async run(){this.r=await this.$root.api('analyze',{text:this.text,level:this.level});this.filter=''}},
 template:`<section><div class="row"><h2>语篇等级分析</h2><select aria-label="目标等级" v-model="level" @change="r=null"><option v-for="n in 9" :value="n">目标 {{n}} 级</option></select></div>
<div class="row" style="justify-content:flex-start">
<input hidden style="display:none" ref="passageFile" type="file" accept=".png,.jpg,.jpeg,.webp,.bmp,.docx,.pdf" @change="importPassage">
<button class="link" style="display:inline-flex;align-items:center;gap:7px" :disabled="$root.busy" @click="$refs.passageFile.click()"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></svg>{{loadingFile?'正在识别…':'导入文件'}}</button>
<small>图片 · Word（.docx）· PDF（含扫描件）　单个文件 ≤ 12 MB，PDF 最多 30 页</small>
</div>
<div v-if="sourceName" class="row" role="status"><small style="overflow-wrap:anywhere">已导入「{{sourceName}}」，请校对正文后分析。</small><button :disabled="$root.busy" @click="undoImport">恢复导入前文本</button></div>
<textarea aria-label="语篇正文" :readonly="$root.busy" :maxlength="text.length>5000?null:5000" v-model="text" @input="r=null"></textarea><div class="row"><small v-if="text.length>5000" role="alert" style="color:#be123c">共 {{text.length}} 字符，请删减至 5000 字符以内或分段分析。</small><small v-else>{{text.length}} / 5000　按大纲词表匹配，标点不计入字数。</small><button class="primary" :disabled="!text.trim()||text.length>5000||$root.busy" @click="run">分析语篇</button></div></section>
<template v-if="r"><div class="facts stats"><div>字数<strong>{{r.chars}}</strong></div><div>去重词汇<strong>{{r.unique}}</strong></div><div>词汇命中<strong>{{r.tokens.filter(t=>t.id).length}}</strong></div><div>语法候选<strong>{{r.grammar.length}}</strong></div></div>
<div class="grid"><section><div class="tabs"><button v-for="m in ['词汇','语法']" @click="mode=m;filter=''" :class="{active:mode===m}">{{m}}</button></div>
<p class="reading pre"><span v-for="t in pieces" :style="wordStyle(t.lvl)" :class="['lv'+t.lvl,{muted:filter&&filter!==t.lvl,above:t.state==='超级'}]" :title="t.lvl?t.lvl+' '+(t.title||''):null" @click="$root.open(t.id)">{{t.w}}</span></p>
<small>{{mode==='词汇'?'下划线表示高于目标等级，灰色为未收录片段。':'着色部分是候选句式的关键词。关联词配对计一次，请核对语境。'}} 点击颜色标记查看条目。</small>
<h3>语法线索</h3><button class="chip" v-for="g in r.grammar" @click="$root.open(g.id)">{{g.title}} · {{g.lvl}} 级</button><small v-if="!r.grammar.length">当前规则未匹配到句式。</small>
<p v-if="mode==='词汇'&&unknown.length">未收录片段　{{unknown.join('、')}}</p></section>
<section><div class="row"><h2>{{mode}}等级分布</h2><button class="link" @click="filter=''">全部</button></div>
<small>共 {{data.length}} 处命中。点击等级筛选。</small>
<button v-for="[l,n] in levels" class="record" :class="{active:filter===l}" @click="filter=filter===l?'':l"><div class="row"><b :class="'lv'+l" :style="wordStyle(l)">{{l}} 级</b><strong>{{n}} 处　{{(100*n/data.length).toFixed(1)}}%</strong></div><progress :value="n" :max="data.length"></progress></button>
<h3>备课提示</h3>{{r.high.length?'先讲解“'+r.high.slice(0,6).join('、')+'”，再请学生复述原文。':'未发现明确超出目标的词，请核对未收录项与句式。'}}<p v-if="r.grammar.length">让学生标出“{{r.grammar[0].title}}”的使用位置，再替换内容仿写。</p></section></div></template>`
}
