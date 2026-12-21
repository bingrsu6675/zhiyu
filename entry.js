import HanziWriter from 'hanzi-writer'
export const Stroke={
 props:['char'],data:()=>({data:null,missing:false,paused:false,slow:false}),
 async mounted(){
  const r=await fetch('/api/stroke/'+this.char)
  if(!r.ok){this.missing=true;return}
  this.data=await r.json()
  this.init()
 },
 methods:{
  init(){
   if(!this.$refs.canvas)return
   this.$refs.canvas.replaceChildren()
   this.writer=HanziWriter.create(this.$refs.canvas,this.char,{width:166,height:166,padding:11,strokeAnimationSpeed:this.slow?.45:1.3,delayBetweenStrokes:this.slow?700:250,strokeColor:'#164cc7',outlineColor:'#d3dff3',charDataLoader:()=>Promise.resolve(this.data)})
  },
  play(slow=false){if(slow!==this.slow){this.slow=slow;this.init()}this.paused=false;this.writer.animateCharacter()},
  download(){
   const paths=this.data.strokes
   const cells=paths.map((d,i)=>'<g transform="translate('+i%5*130+' '+Math.floor(i/5)*130+')"><rect width="126" height="126" fill="white" stroke="#b3c6e4"/><g transform="translate(8 105) scale(.108 -.108)">'+paths.slice(0,i+1).map((p,j)=>'<path fill="'+(j===i?'#205bea':'#173160')+'" d="'+p+'"/>').join('')+'</g></g>').join('')
   const height=Math.ceil(paths.length/5)*130
   const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+Math.min(5,paths.length)*130+'" height="'+(height+28)+'">'+cells+'<text x="2" y="'+(height+18)+'" font-size="11">Make Me a Hanzi</text></svg>'
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));a.download=this.char+'-笔顺.svg';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
  }
 },
 template:`<p v-if="missing">笔顺数据暂缺</p><div class="writing" v-else><div ref="canvas" class="practiceBox"></div><div v-if="data"><strong>笔顺演示　{{data.strokes.length}} 画</strong>
 <div><button @click="play()">播放笔顺</button> <button @click="play(true)">慢速</button></div>
 <div><button @click="paused?writer.resumeAnimation():writer.pauseAnimation();paused=!paused">{{paused?'继续':'暂停'}}</button> <button @click="download">下载笔顺图</button></div>
 <small>Hanzi Writer / Make Me a Hanzi</small></div></div>`
}
export const Entry={
 components:{Stroke},props:['item'],data:()=>({tab:'条目信息',resource:'',type:'教学提示'}),
 computed:{
  tabs(){return this.item.lvl?['条目信息','例句','练习题','话题推荐','教学提示']:['条目信息']},
  resources(){return this.item.added.filter(a=>(a.type||'教学提示')===this.tab)}
 },
 methods:{
  async submit(ai){
   if(ai&&!confirm('将条目和等级发送至 DeepSeek 生成候选内容，可能产生费用。是否继续？'))return
   await this.$root.api('material',{entry:this.item.id,content:this.resource,ai,type:this.type})
   this.$root.go(6)
  }
 },
 template:`<div class="mask" @click.self="$root.close()"><article class="drawer" role="dialog" aria-modal="true" :aria-label="item.title">
 <div class="row"><span><em>{{item.kind}}</em> {{item.lvl?item.lvl+' 级':''}}</span><div><button @click="$root.star(item)">{{$root.saved.includes(item.id)?'取消收藏':'收藏条目'}}</button> <button @click="$root.close()">关闭 ×</button></div></div>
 <div class="entryTitle"><h1>{{item.title}}</h1><strong>{{item.reading}}</strong></div>
 <div class="tabs"><button v-for="k in tabs" :class="{active:tab===k}" @click="tab=k;if(k!=='条目信息')type=k">{{k}}</button></div>
 <template v-if="tab==='条目信息'">
 <template v-if="item.char"><div class="facts"><div>部首<strong>{{item.char.radical||'待补充'}}</strong></div><div>结构<strong>{{item.char.struct||'待补充'}}</strong></div><div>造字法<strong>{{item.origin}}</strong></div></div>
 <stroke :char="item.title"/><small>拼音与部首取自 cnchar，读音请结合词义判断。</small>
 <div v-for="s in item.same"><h3>同音字　{{s.sound}}</h3><button v-for="w in s.items" class="chip" @click="$root.open(w.id)">{{w.title}}</button><small v-if="!s.items.length">字表中暂无其他同音字</small></div>
 <h3>形近字</h3><button class="chip" v-for="w in item.similar" @click="$root.open(w.id)">{{w.title}}</button><small v-if="!item.similar.length">暂未收录</small>
 <h3>相关词与读音</h3><button v-for="w in item.words" class="chip" @click="$root.open(w.id)">{{w.title}}　{{w.reading}}</button></template>
 <p v-if="item.pos">词性　<strong>{{item.pos}}</strong></p>
 <p v-if="item.teaching" class="note">{{item.teaching.type}}　{{item.teaching.structure}}<br>{{item.teaching.tip}}</p>
 <p class="pre">{{item.body}}</p>
 <small>{{item.source}}</small> <a v-if="item.page&&!$root.student" :href="'/api/file/'+$root.syllabus+'#page='+item.page" target="_blank">大纲第 {{item.page}} 页 ↗</a>
 <div v-if="item.related.length"><h3>相关条目</h3><button v-for="a in item.related" class="chip" @click="$root.open(a.id)">{{a.title}} {{a.reading}} · {{a.kind}}</button></div>
 </template>
 <template v-if="tab==='例句'">
 <template v-if="item.teaching"><h3>教学示例 <small>待校验</small></h3><p v-for="s in item.teaching.examples">{{s}}</p></template>
 <template v-if="item.examples.length"><h3>真题语境 <small>按参考答案回填</small></h3><p v-for="e in item.examples">{{e[0]}} <small>{{e[1]}}</small></p></template>
 <p v-if="!item.examples.length&&!item.teaching&&!resources.length">暂无例句，可在下方提交候选例句。</p></template>
 <template v-if="tab==='练习题'"><h3>理解练习</h3>
 <button class="record" v-for="q in item.questions" @click="$root.go(2,q)">{{q.paper}} #{{q.num}}　{{q.body}}</button>
 <p v-if="!item.questions.length">请在大纲示例中找出“{{item.title}}”，说明它在句子中的作用。</p>
 <h3>产出练习</h3><p>{{item.prompt}}</p><small>课堂提示供备课使用，真题来自旧版三级试卷，需核对适用等级。</small></template>
 <template v-if="tab==='话题推荐'"><p>以下为同级或低两级以内的话题草案，供教师筛选。</p><div class="row" v-for="a in item.topics"><strong>{{a[0]}}</strong><em>{{a[1]===7?'7-9':a[1]}} 级</em></div></template>
 <template v-if="tab==='教学提示'"><p>{{item.teaching?.tip||(item.char?'先观察部首和结构，再分步演示笔顺。请学生用相关词造句。':'先给出熟悉的语境，让学生说明用法，再换一个情境练习。')}}</p></template>
 <div v-for="a in resources" class="note"><strong>已审核 · {{tab}}</strong><p class="pre">{{a.content}}</p></div>
 <div v-if="item.lvl&&!$root.student" class="contribute"><div class="row"><h3>补充教学资源</h3><select v-model="type"><option v-for="t in tabs.slice(1)">{{t}}</option></select></div>
 <textarea maxlength="2000" placeholder="填写候选内容，审核发布后显示在对应栏目" v-model="resource"></textarea>
 <button @click="submit(false)" :disabled="!resource.trim()||$root.busy">提交审核</button> <button v-if="$root.home.ai" @click="submit(true)" :disabled="$root.busy">生成候选资源</button></div>
 </article></div>`
}
