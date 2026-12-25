import HanziWriter from 'hanzi-writer'
export const Stroke={
 props:['char'],data:()=>({data:null,missing:false,paused:false,slow:false,step:0}),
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
  play(slow=false){this.step=0;if(slow!==this.slow){this.slow=slow;this.init()}this.paused=false;this.writer.animateCharacter()},
  download(){
   const paths=this.data.strokes
   const cells=paths.map((d,i)=>'<g transform="translate('+i%5*130+' '+Math.floor(i/5)*130+')"><rect width="126" height="126" fill="white" stroke="#b3c6e4"/><g transform="translate(8 105) scale(.108 -.108)">'+paths.slice(0,i+1).map((p,j)=>'<path fill="'+(j===i?'#205bea':'#173160')+'" d="'+p+'"/>').join('')+'</g></g>').join('')
   const height=Math.ceil(paths.length/5)*130
   const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+Math.min(5,paths.length)*130+'" height="'+(height+28)+'">'+cells+'<text x="2" y="'+(height+18)+'" font-size="11">Make Me a Hanzi</text></svg>'
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));a.download=this.char+'-笔顺.svg';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
  }
 },
 template:`<p v-if="missing">笔顺数据暂缺</p><div class="writing" v-else><div ref="canvas" v-show="!step" class="practiceBox"></div>
 <div v-if="step" class="practiceBox"><svg width="166" height="166" viewBox="0 0 166 166" :aria-label="'第 '+step+' 笔'"><g transform="translate(11 137) scale(.14 -.14)"><path v-for="(path,i) in data.strokes" :d="path" :fill="i===step-1?'#ce4529':i<step?'#164cc7':'#d3dff3'"/></g></svg></div><div v-if="data"><strong>{{step?("第 "+step+" 笔 / "):"笔顺演示　"}}{{data.strokes.length}} 画</strong>
 <div><button @click="play()">播放笔顺</button> <button @click="play(true)">慢速</button></div>
 <div><button :disabled="!!step" @click="paused?writer.resumeAnimation():writer.pauseAnimation();paused=!paused">{{paused?'继续':'暂停'}}</button> <button @click="download">下载笔顺图</button></div>
 <div><button :disabled="!step" @click="step--">上一笔</button> <button :disabled="step===data.strokes.length" @click="step++">下一笔</button></div>
 <small>Hanzi Writer / Make Me a Hanzi</small></div></div>`
}
export const Entry={
 components:{Stroke},props:['item'],data:()=>({written:'',checked:'',choice:'',charIndex:0,tab:'条目信息',resource:'',type:'教学提示'}),
 computed:{
  starred(){return this.$root.saved.includes(this.item.id)},
  otherReadings(){return (this.item.readings||[]).filter(s=>s!==this.item.reading)},
  relatedGroups(){
   const groups=new Map()
   for(const entry of this.item.related){
    if(!groups.has(entry.kind))groups.set(entry.kind,[])
    groups.get(entry.kind).push(entry)
   }
   return [...groups]
  },
  chars(){return this.item.kind==='词汇'?[...new Set(this.item.title.match(/[一-鿿]/g)||[])]:[]},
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
 <div class="row"><span><em>{{item.kind}}</em> {{item.lvl?item.lvl+' 级':''}}</span><div style="display:flex;align-items:center;gap:8px">
 <button @click="$root.star(item)" :aria-pressed="starred" :aria-label="starred?'取消收藏':'收藏条目'" :title="starred?'取消收藏':'收藏条目'" style="display:grid;place-items:center;width:44px;height:44px;padding:0" :style="starred?{background:'#fff1f2',borderColor:'#fda4af'}:{borderColor:'#fecdd3'}">
 <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" :fill="starred?'#e11d48':'none'" stroke="#e11d48" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2 15 8.5 22 9.4 16.9 14.4 18.2 21.5 12 18 5.8 21.5 7.1 14.4 2 9.4 9 8.5Z"/></svg>
 </button> <button @click="$root.close()">关闭 ×</button></div></div>
 <div role="status"><small v-if="starred" style="color:#be123c;overflow-wrap:anywhere">已收藏「{{item.title}}」</small></div>
 <div class="entryTitle"><h1>{{tab==='练习题'&&item.drill?'汉字练习':item.title}}</h1><strong>{{item.reading}}</strong><em v-if="item.readings?.length>1">多音字</em></div>
 <p v-if="item.kind==='词汇'&&item.readings?.length>1&&otherReadings.length" class="note">本词条读 <strong>{{item.reading}}</strong>　其他读音 <strong>{{otherReadings.join(' / ')}}</strong><br v-if="item.title==='盛'"><small v-if="item.title==='盛'">chéng · 盛饭、盛汤　　shèng · 茂盛、盛大</small></p>
 <div class="tabs"><button v-for="k in tabs" :class="{active:tab===k}" @click="tab=k;if(k!=='条目信息')type=k">{{k}}</button></div>
 <template v-if="tab==='条目信息'">
 <template v-if="item.char"><div class="facts"><div>部首<strong>{{item.char.radical||'待补充'}}</strong></div><div>结构<strong>{{item.char.struct||'待补充'}}</strong></div><div>造字法<strong>{{item.origin}}</strong></div></div>
 <small>共 {{item.char.n}} 画 · 拼音与部首参考 cnchar、Make Me a Hanzi</small>
 <p v-if="item.formationNote" class="note">{{item.formationNote}}</p>
 <a v-if="item.origin==='待考证'||item.origin.startsWith('表意')" :href="'https://www.zdic.net/hans/'+encodeURIComponent(item.title)" target="_blank" rel="noopener">查阅字源与字形 ↗</a>
 <stroke :char="item.title"/>
 <template v-if="item.uses.length>1"><h3>多音字 · 分读音学用法</h3>
 <div v-for="u in item.uses" :key="u.sound" style="margin-bottom:12px">
 <strong>{{u.sound}}</strong>　{{u.tip||(u.words.length?'在下列词中读 '+u.sound:'大纲内暂无匹配词例')}}
 <a v-if="!u.words.length&&!u.tip" :href="'https://www.zdic.net/hans/'+encodeURIComponent(item.title)" target="_blank" rel="noopener">核对用法 ↗</a>
 <div><button class="chip" v-for="word in u.words" @click="$root.open(word.id)">{{word.title}}　{{word.reading}}</button></div></div></template>
 <div v-for="s in item.same"><h3>同音字　{{s.sound}}</h3><button v-for="w in s.items" class="chip" @click="$root.open(w.id)">{{w.title}}</button><small v-if="!s.items.length">字表中暂无其他同音字</small></div>
 <h3>形近字</h3><button class="chip" v-for="w in item.similar" @click="$root.open(w.id)">{{w.title}}</button><template v-if="item.candidates.length"><small>同部件近形候选，供对比</small><button v-for="a in item.candidates" class="chip" @click="$root.open(a.id)">{{a.title}}</button></template>
 <small v-else-if="!item.similar.length">大纲内暂无已核对的形近字</small>
 <h3>相关词与读音</h3><small v-if="!item.words.length">大纲内暂无相关词</small><button v-for="w in item.words" class="chip" @click="$root.open(w.id)">{{w.title}}　{{w.reading}}</button></template>
 <button v-if="item.characterEntry" class="link" @click="$root.open(item.characterEntry.id)">查看汉字详情 · 部首、读音与练习 ↗</button>
 <div v-if="chars.length&&!item.char"><button v-for="(ch,i) in chars" :class="{active:i===charIndex}" @click="charIndex=i">{{ch}}</button><stroke :key="chars[charIndex]" :char="chars[charIndex]"/></div>
 <p v-if="item.pos">词性　<strong>{{item.pos}}</strong></p>
 <p v-if="item.teaching" class="note">{{item.teaching.type}}　{{item.teaching.structure}}<br>{{item.teaching.tip}}</p>
 <p class="pre">{{item.body}}</p>
 <small>{{item.source}}</small> <a v-if="item.page&&!$root.student" :href="'/api/file/'+$root.syllabus+'#page='+item.page" target="_blank">大纲第 {{item.page}} 页 ↗</a>
 <div v-if="relatedGroups.length"><h3>相关条目</h3>
 <div v-for="[kind,entries] in relatedGroups" :key="kind" style="margin-bottom:14px">
 <div><strong>{{kind}}</strong> <small>（{{entries.length}}）</small></div>
 <button v-for="a in entries" :key="a.id" class="chip" style="white-space:normal;text-align:left;overflow-wrap:anywhere" @click="$root.open(a.id)">{{a.title}} <small v-if="a.reading">{{a.reading}}</small></button>
 </div></div>
 </template>
 <template v-if="tab==='例句'">
 <template v-if="item.teaching"><h3>教学示例 <small>待校验</small></h3><p v-for="s in item.teaching.examples">{{s}}</p></template>
 <template v-if="item.examples.length"><h3>真题语境 <small>按参考答案回填</small></h3><p v-for="e in item.examples">{{e[0]}} <small>{{e[1]}}</small></p></template>
 <p v-if="!item.examples.length&&!item.teaching&&!resources.length">暂无例句，可在下方提交候选例句。</p></template>
 <template v-if="tab==='练习题'">
 <template v-if="item.drill"><h3>看拼音写汉字</h3>
 <p>{{item.reading}}　部首「{{item.char.radical}}」 · {{item.char.n}} 画</p>
 <form @submit.prevent="checked=written"><input aria-label="填写汉字" placeholder="输入本条目的汉字" v-model.trim="written" maxlength="1" @input="checked=''"><button class="primary" :disabled="!written">核对答案</button></form>
 <p role="status" v-if="checked">{{checked===item.title?'回答正确！':'本题目标字为「'+item.title+'」，请对照部首和笔画再写一次。'}}</p>
 <h3>{{item.drill.clue?'选字填空':'辨认汉字'}}</h3>
 <p>{{item.drill.clue?item.drill.clue.title.replace(item.title,'（　）')+'　'+item.drill.clue.reading:'选出本条目对应的汉字。'}}</p>
 <button class="chip" v-for="c in item.drill.options" @click="choice=c" :class="{active:c===choice}">{{c}}</button>
 <p v-if="choice" role="status">{{choice===item.title?'回答正确！'+(item.drill.clue?.title||item.title):'请核对字形和读音，再试一次。'}}</p></template>
 <h3 v-if="item.questions.length||!item.drill">理解练习</h3>
 <button class="record" v-for="q in item.questions" @click="$root.go(2,q)">{{q.paper}} #{{q.num}}　{{q.body}}</button>
 <p v-if="!item.questions.length&&!item.drill">请在大纲示例中找出“{{item.title}}”，说明它在句子中的作用。</p>
 <h3>产出练习</h3><p>{{item.prompt}}</p><small>课堂提示供备课使用，真题来自旧版三级试卷，需核对适用等级。</small></template>
 <template v-if="tab==='话题推荐'"><p>以下为同级或低两级以内的话题草案，供教师筛选。</p><div class="row" v-for="a in item.topics"><strong>{{a[0]}}</strong><em>{{a[1]===7?'7-9':a[1]}} 级</em></div></template>
 <template v-if="tab==='教学提示'">
 <div v-if="item.char"><p>请学生指出「{{item.title}}」的部首「{{item.char.radical}}」，边写边数，共 {{item.char.n}} 画。</p>
 <p v-if="item.uses.length>1">分读音朗读，再选一个词造句。</p>
 <p v-for="u in item.uses">{{u.sound}}　{{u.tip||u.words.map(a=>a.title).join('、')||'请结合课文语境核对。'}}</p>
 <p v-if="item.similar.length">对比「{{item.title}}」和「{{item.similar[0].title}}」，圈出不同的笔画或部件。</p></div>
 <p v-else>{{item.teaching?.tip||(item.char?'先观察部首和结构，再分步演示笔顺。请学生用相关词造句。':'先给出熟悉的语境，让学生说明用法，再换一个情境练习。')}}</p></template>
 <div v-for="a in resources" class="note"><strong>已审核 · {{tab}}</strong><p class="pre">{{a.content}}</p></div>
 <div v-if="item.lvl&&!$root.student" class="contribute"><div class="row"><h3>补充教学资源</h3><select v-model="type"><option v-for="t in tabs.slice(1)">{{t}}</option></select></div>
 <textarea maxlength="2000" placeholder="填写候选内容，审核发布后显示在对应栏目" v-model="resource"></textarea>
 <button @click="submit(false)" :disabled="!resource.trim()||$root.busy">提交审核</button> <button v-if="$root.home.ai" @click="submit(true)" :disabled="$root.busy">生成候选资源</button></div>
 </article></div>`
}
