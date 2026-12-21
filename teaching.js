export {Library,Passage} from './library.js'
export const Practice={
 data:()=>({paper:'',wrong:false,type:'全部',list:[],index:0,pick:'',result:null}),
 computed:{cur(){return this.list[this.index]}},
 methods:{
  category(n){return n<=50?"句子匹配":n<=60?"选词填空":n<=70?"阅读理解":"拼音写字"},
  async load(num){this.list=await this.$root.api('quiz?'+new URLSearchParams({paper:this.paper,wrong:this.wrong}));if(num)this.type='全部';if(this.type!=='全部')this.list=this.list.filter(a=>this.category(a.num)===this.type);this.move(Math.max(0,this.list.findIndex(a=>a.num===num)))},
  move(i){this.index=i;this.pick='';this.result=null},
  async submit(){const {paper,num}=this.cur;this.result=await this.$root.api('answer',{paper,num,choice:this.pick});this.cur.last=this.result}
 },
 activated(){const t=this.$root.intent;if(t.wrong!==undefined){this.paper='';this.type='全部';this.wrong=t.wrong}if(t.paper){this.paper=t.paper;this.wrong=false}this.load(t.num)},
 template:`<section><div class="row"><h2>HSK 三级 · 阅读与书写</h2><em>旧版 2.0　共 {{$root.paperCount}} 题</em></div>
<select v-model="type" @change="load()"><option v-for="k in ['全部','句子匹配','选词填空','阅读理解','拼音写字']">{{k}}</option></select> <select v-model="paper" @change="load()"><option value="">全部试卷</option><option v-for="p in $root.home.papers" :value="p.paper">{{p.paper}}　{{p.n}} 题</option></select> <label><input type="checkbox" v-model="wrong" @change="load()"> 只练错题</label>
<small>　按当前账号最近一次提交统计，切换筛选时刷新。</small></section>
<section v-if="cur"><div class="row"><strong>{{category(cur.num)}}　{{cur.paper}}　第 {{cur.num}} 题</strong><a v-if="!$root.student" :href="'/api/file/'+$root.paper(cur.paper)+'#page='+cur.page" target="_blank">核对原卷 ↗</a></div>
<h2 class="question">{{cur.body}}</h2><p v-if="!cur.options.length"><input maxlength="1" v-model="pick" placeholder="请填写一个汉字" :disabled="!!result"></p><div class="options"><button v-for="(o,i) in cur.options" :class="{active:pick==='ABCDEF'[i]}" @click="pick='ABCDEF'[i]" :disabled="!!result">{{'ABCDEF'[i]}}　{{o}}</button></div>
<button class="primary" @click="submit" :disabled="!pick||!!result||$root.busy">提交答案</button>
<div v-if="result" class="note">{{result.correct?'回答正确':'再想一想'}}　参考答案 {{result.answer}}　{{cur.options.length?result.word:""}}　<button v-if="result.word.length<6" @click="$root.go(0,{q:result.word,kind:'词汇'})">查这个词</button> <a v-if="!$root.student" :href="'/api/file/'+$root.paper(cur.paper)+'#page='+cur.answerpage" target="_blank">答案页 ↗</a></div>
<div class="row"><button :disabled="index===0||$root.busy" @click="move(index-1)">上一题</button>{{index+1}} / {{list.length}}<button :disabled="index+1===list.length||$root.busy" @click="move(index+1)">下一题</button></div></section>
<section v-else>当前筛选范围内没有题目。</section>`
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
