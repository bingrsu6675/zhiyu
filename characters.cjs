// Rebuild character metadata after replacing the HSK catalog (Node 24).
const cn=require('cnchar'),fs=require('node:fs')
const {DatabaseSync}=require('node:sqlite')
cn.use(require('cnchar-radical'),require('cnchar-poly'))
const db=new DatabaseSync('data/catalog.sqlite',{readOnly:true})
const out={}
for(const {title} of db.prepare("SELECT DISTINCT title FROM entries WHERE kind IN ('汉字','书写字')").all()){
 const [info]=cn.radical(title)
 const sounds=cn.spell(title,'poly','tone','low').replace(/[()]/g,'').split('|').filter(x=>x!==title)
 const n=JSON.parse(fs.readFileSync('node_modules/hanzi-writer-data/'+title+'.json')).strokes.length
 out[title]={...info,sounds,n}
}
db.close()
fs.writeFileSync('characters.json',JSON.stringify(out))
console.log(Object.keys(out).length)
