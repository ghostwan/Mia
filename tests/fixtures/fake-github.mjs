// Faux GitHub (dépôt privé en mémoire) et faux ordinateurs, pour rejouer la synchronisation entre plusieurs appareils.
// `hook.fn` : exécuté une fois pendant le prochain téléchargement, comme un geste fait pendant une synchronisation.
import { createHash } from 'node:crypto';
const sha=(t)=>createHash('sha1').update(`blob ${Buffer.byteLength(t)}\0`).update(t).digest('hex');
const blobs={},trees={},commits={},refs={}; export const hook={fn:null}; let n=0; export const stat={commits:0};
// `cut.after` : l'API ne rend que les n premiers fichiers de l'arbre (« truncated »), comme pour un dépôt trop volumineux.
export const cut={after:null};
const put=(s,v)=>{const id=createHash('sha1').update(JSON.stringify(v)+(n++)).digest('hex');s[id]=v;return id;};
const reply=(status,body)=>({ok:status<300,status,json:async()=>body});
globalThis.fetch=async(url,{method='GET',body}={})=>{
 const path=url.replace('https://api.github.com/repos/me/mia-data','');const data=body?JSON.parse(body):{};
 if(hook.fn){const f=hook.fn;if(path.startsWith('/git/blobs/')&&method==='GET'){hook.fn=null;await f();}}
 if(path==='')return reply(200,{private:true,default_branch:'main',size:Object.keys(refs).length});
 if(method==='GET'&&path.startsWith('/git/ref/heads/'))return refs.main?reply(200,{object:{sha:refs.main}}):reply(409,{message:'empty'});
 if(method==='GET'&&path.startsWith('/contents/')){const p=decodeURIComponent(path.slice(10).split('?')[0]);const s=trees[commits[refs.main].tree][p];return s?reply(200,{sha:s}):reply(404,{message:'Not Found'});}
 if(method==='PUT'){const t=Buffer.from(data.content,'base64').toString();blobs[sha(t)]=t;refs.main=put(commits,{tree:put(trees,{'README.md':sha(t)})});return reply(201,{});}
 if(method==='GET'&&path.startsWith('/git/commits/'))return reply(200,{tree:{sha:commits[path.split('/').pop()].tree}});
 if(method==='GET'&&path.startsWith('/git/trees/')){const list=Object.entries(trees[path.split('/').pop().split('?')[0]]).map(([p,s])=>({path:p,type:'blob',sha:s}));
  return reply(200,cut.after==null?{tree:list}:{tree:list.slice(0,cut.after),truncated:list.length>cut.after});}
 if(method==='GET'&&path.startsWith('/git/blobs/'))return reply(200,{content:Buffer.from(blobs[path.split('/').pop()]).toString('base64')});
 if(path==='/git/blobs'){const t=Buffer.from(data.content,'base64').toString();blobs[sha(t)]=t;return reply(201,{sha:sha(t)});}
 if(path==='/git/trees'){const tree={...trees[data.base_tree]};for(const e of data.tree){if(e.sha===null)delete tree[e.path];else if(e.content!==undefined){blobs[sha(e.content)]=e.content;tree[e.path]=sha(e.content);}else tree[e.path]=e.sha;}return reply(201,{sha:put(trees,tree)});}
 if(path==='/git/commits')return reply(201,{sha:put(commits,{tree:data.tree,parent:data.parents[0]})});
 if(method==='PATCH'){if(commits[data.sha].parent!==refs.main)return reply(422,{});refs.main=data.sha;stat.commits++;return reply(200,{});}
 return reply(404,{message:path});
};
export const raw=(p)=>{const t=trees[commits[refs.main].tree];return t[p]&&blobs[t[p]];};
export const file=(p)=>raw(p)&&JSON.parse(raw(p));
export const paths=()=>Object.keys(trees[commits[refs.main].tree]);
/** Commit fait hors de Mia (à la main sur GitHub, autre outil) : { chemin: texte, ou null pour supprimer }. */
export const handCommit=(changes)=>{const t={...trees[commits[refs.main].tree]};for(const [p,text] of Object.entries(changes)){if(text===null)delete t[p];else{blobs[sha(text)]=text;t[p]=sha(text);}}refs.main=put(commits,{tree:put(trees,t),parent:refs.main});};
export const head=()=>refs.main;
const SEC=['settings','customSkills','memories','shortcuts'];
/** `store.conversations` : lecture et écriture de la liste rangée une clé par conversation (lib/convstore.js), invisible de chrome.storage. */
export const withConvs=(store)=>{
 const seed=store.conversations;delete store.conversations;
 Object.defineProperty(store,'conversations',{enumerable:false,configurable:true,get:()=>store.convIndex?.map((id)=>store['conv:'+id]),
  set:(list)=>{for(const k of Object.keys(store))if(k.startsWith('conv:'))delete store[k];for(const c of list)store['conv:'+c.id]=c;store.convIndex=list.map((c)=>c.id);}});
 if(seed)store.conversations=seed;
 return store;
};
export const device=(gh={},data={})=>{
 const store={settings:{sync:{github:{repo:'me/mia-data',token:'t',chatDays:0,...gh}}},...structuredClone(data)};
 withConvs(store);
 const local={get:async(k)=>k==null?structuredClone(store):Object.fromEntries((typeof k==='object'&&!Array.isArray(k)?Object.keys(k):[k].flat()).filter(x=>Object.keys(store).includes(x)).map(x=>[x,structuredClone(store[x])])),
  set:async(o)=>{const ch=Object.keys(o).filter(k=>JSON.stringify(store[k])!==JSON.stringify(o[k]));Object.assign(store,structuredClone(o));
   // recopie de background.js:676-685
   if(!ch.includes('syncStamps')){const ed=SEC.filter(k=>ch.includes(k));if(ed.length){const s={...(store.syncStamps||{})};for(const k of ed)s[k]=Date.now();store.syncStamps=s;}}},
  remove:async(k)=>{for(const x of [k].flat())delete store[x];}};
 return {store,runtime:{getURL:(p='')=>'chrome-extension://x/'+p},storage:{local,session:{get:async()=>({}),set:async()=>{}}}};
};
export const on=async(d,f)=>{globalThis.chrome=d;return f();};
export const wait=(ms=5)=>new Promise(r=>setTimeout(r,ms));
