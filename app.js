{
const VERSION='1.1';
const IMG='https://image.tmdb.org/t/p/';
const LS='achepunto:v1';
const PREVIEW=!!window.PREVIEW_ONLY;

/* ---------- utilità ---------- */
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const today=()=>ymd(new Date());
const parse=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const plus=n=>{const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()+n);return ymd(d)};
const daysTo=s=>Math.round((parse(s)-parse(today()))/864e5);
const pl=(n,a,b)=>n.toLocaleString('it-IT')+' '+(n===1?a:b);
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
const fmt=(d,o)=>d.toLocaleDateString('it-IT',o);
const when=s=>{const n=daysTo(s);return n===0?'Oggi':n===1?'Domani':n===-1?'Ieri':cap(fmt(parse(s),{weekday:'long',day:'numeric',month:'long',...(s.slice(0,4)!==today().slice(0,4)&&{year:'numeric'})}))};
const store={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
const CHECK='<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

/* ---------- stato ----------
   titles: chiave "tv_123" / "movie_123"
   serie: eps {"1x3": quando} (0 = vista in passato, data ignota), seasons [{n,c}], air {s,n}, up [{s,e,name,d}]
   film:  seen null | 0 | quando, pos minuto a cui e' fermo, posT quando l'ha segnato
   tutti: dir registi o ideatori, cast attori, nat codici nazione, fold id delle cartelle, re volte in piu' [{w quando, n episodi}]
   folders: [{id,name}] nelle impostazioni */
const S={titles:{},key:'',services:[],folders:[],nope:[],push:null,color:'',omdb:'',friends:{},inbox:{},tog:{},togErr:'',user:null,demo:false,sync:null};
const U={tab:'now',q:'',res:null,trend:null,lt:'tv',lf:'all',ls:'recent',lq:'',year:null,lv:'all',kind:'dir',grp:null,pick:false,tidy:false,gt:'',gf:'',gs:store.get('achepunto:gs')||'recent',tn:{time:0,k:'',mine:true,src:'list',shown:[],pick:null},f:{p:'',k:'tv',s:'popularity.desc',g:'',hide:true,page:0,pages:1,items:null,err:null}};
const cloudOn=!!window.FIREBASE_CONFIG&&!!window.Cloud&&!PREVIEW;
let ready=!cloudOn;

function readLocal(){try{return JSON.parse(store.get(LS)||'{}')||{}}catch(e){return{}}}
function writeLocal(){if(!S.demo&&!S.user)store.set(LS,JSON.stringify({titles:S.titles,key:S.key,services:S.services,folders:S.folders,nope:S.nope,color:S.color,omdb:S.omdb}))}
const syncErr=e=>{console.warn(e);toast(e&&e.code==='permission-denied'?'Salvataggio online rifiutato: controlla le regole Firebase':'Salvataggio online non riuscito')};
const kOf=t=>t.type+'_'+t.id;
function save(t,fields){
  t.u=Date.now();S.titles[kOf(t)]=t;
  if(S.demo)return;
  if(S.user)Cloud.save(kOf(t),t,fields?[...fields,'u']:null).catch(syncErr);else writeLocal();
}
function remove(k){delete S.titles[k];if(S.demo)return;if(S.user)Cloud.remove(k).catch(syncErr);else writeLocal()}
function saveSettings(){if(S.demo)return;if(S.user)Cloud.saveSettings({key:S.key,services:S.services,folders:S.folders,nope:S.nope,color:S.color,omdb:S.omdb}).catch(syncErr);else writeLocal()}

/* ---------- logica delle serie ---------- */
function airedIn(t,s){
  let n=t.ended||!t.air?s.c:s.n<t.air.s?s.c:s.n===t.air.s?t.air.n:0;
  for(const u of t.up||[])if(u.s===s.n&&u.d<=today())n=Math.max(n,u.e);
  return Math.min(n,s.c);
}
function info(t){
  let aired=0,seen=0,next=null,total=0;
  for(const s of t.seasons||[]){const a=airedIn(t,s);total+=s.c;
    for(let e=1;e<=s.c;e++){const on=(s.n+'x'+e)in t.eps;if(on)seen++;if(e<=a){aired++;if(!on&&!next)next={s:s.n,e}}}}
  let last=0;for(const k in t.eps)last=Math.max(last,t.eps[k]);
  const left=next?aired-Object.keys(t.eps).filter(k=>isAired(t,k)).length:0;
  return{aired,seen,next,total,last,left};
}
function isAired(t,k){const[s,e]=k.split('x').map(Number);const x=(t.seasons||[]).find(z=>z.n===s);return!!x&&e<=airedIn(t,x)}
function state(t){
  if(t.type==='movie')return t.seen!=null?'done':t.pos>0?'doing':'todo';
  if(t.stop)return'stop';
  const i=info(t);
  if(!i.seen)return'todo';
  if(i.next)return'doing';
  return t.ended?'done':'par';
}
const LABEL={todo:'Da vedere',doing:'In corso',par:'In pari',done:'Finita',stop:'Lasciata'};
const reps=t=>Array.isArray(t.re)?t.re.length:0;
const label=t=>{const s=state(t);return(t.type==='movie'&&s==='done'?'Visto':LABEL[s])+(reps(t)&&(s==='done'||s==='par')?' ×'+(reps(t)+1):'')};
const code=n=>'S'+n.s+' E'+n.e;
const mins=t=>t.run||(t.type==='tv'?45:105);

/* ---------- TMDB ---------- */
async function api(path,params={}){
  const u=new URL('https://api.themoviedb.org/3'+path),bearer=S.key.length>40;
  const p={language:'it-IT',...params};if(!bearer)p.api_key=S.key;
  for(const k in p)u.searchParams.set(k,p[k]);
  let r;try{r=await fetch(u,{headers:{accept:'application/json',...(bearer&&{Authorization:'Bearer '+S.key})}})}catch(e){throw new Error('Non riesco a collegarmi al catalogo. Controlla la connessione.')}
  if(!r.ok)throw new Error(r.status===401?'La chiave TMDB non è valida: controllala nelle impostazioni.':'Il catalogo non risponde ('+r.status+'). Riprova tra poco.');
  return r.json();
}
const norm=(r,type)=>({id:r.id,type,title:r.title||r.name||'',year:(r.release_date||r.first_air_date||'').slice(0,4),poster:r.poster_path||null});
const provs=a=>{const m=new Map();for(const x of a||[]){if(!x.provider_name||/with ads|con pubblicit/i.test(x.provider_name))continue;m.set(x.provider_id,{i:x.provider_id,n:x.provider_name,l:x.logo_path||null})}return[...m.values()]};
async function search(q){
  if(S.demo)return DEMO.filter(d=>d.title.toLowerCase().includes(q.toLowerCase()));
  const d=await api('/search/multi',{query:q,include_adult:'false'});
  return d.results.filter(r=>r.media_type==='tv'||r.media_type==='movie').map(r=>norm(r,r.media_type));
}
async function trending(){
  if(S.demo)return DEMO;
  const d=await api('/trending/all/week');return d.results.filter(r=>r.media_type==='tv'||r.media_type==='movie').map(r=>norm(r,r.media_type));
}
/* catalogo di una piattaforma, o di tutte le proprie (p='mine') */
const wanted=p=>p==='mine'?S.services:[+p];
async function discover(f,page){
  const ids=wanted(f.p);
  if(S.demo){let l=DEMO.filter(d=>d.type===f.k&&ids.includes(d.p)&&(!f.g||d.g.includes(f.g)));return{items:l.map(d=>({...d,genres:d.g})),pages:1}}
  const day=f.k==='tv'?'first_air_date':'primary_release_date',q={watch_region:'IT',with_watch_providers:ids.join('|'),with_watch_monetization_types:'flatrate|free|ads',include_adult:'false',sort_by:f.s==='new'?day+'.desc':f.s,page};
  if(f.g)q.with_genres=f.g;
  if(f.s==='vote_average.desc')q['vote_count.gte']=f.k==='tv'?150:300;
  if(f.s==='new'){q[day+'.lte']=today();q['vote_count.gte']=5}
  const d=await api('/discover/'+f.k,q);return{items:d.results.map(x=>norm(x,f.k)),pages:Math.min(d.total_pages||1,500)};
}
const GEN={};
async function genreList(k){
  if(S.demo)return[...new Set(DEMO.filter(d=>d.type===k).flatMap(d=>d.g))].map(n=>({id:n,name:n}));
  return GEN[k]||(GEN[k]=(await api('/genre/'+k+'/list')).genres||[]);
}
const onCache=new Map();
async function streamsOn(t){
  if(S.demo)return[(DEMO.find(d=>d.id===t.id)||{}).p];
  const k=t.type+t.id;if(onCache.has(k))return onCache.get(k);
  const w=((await api('/'+t.type+'/'+t.id+'/watch/providers')).results||{}).IT||{},l=[...(w.flatrate||[]),...(w.free||[]),...(w.ads||[])].map(x=>x.provider_id);
  onCache.set(k,l);return l;
}
const seasonCache=new Map();
async function season(id,n){
  const k=id+':'+n;if(seasonCache.has(k))return seasonCache.get(k);
  let l;
  if(S.demo){const d=demoMeta(DEMO.find(x=>x.type==='tv'&&x.id===id)),s=d.seasons.find(x=>x.n===n);
    l=Array.from({length:s.c},(_,i)=>({e:i+1,name:EPN[(i*3+n*5+id)%EPN.length],d:(d.up.find(u=>u.s===n&&u.e===i+1)||{}).d||''}))}
  else l=((await api('/tv/'+id+'/season/'+n)).episodes||[]).map((x,i)=>({e:i+1,name:x.name||'',d:x.air_date||'',r:x.runtime||0}));
  seasonCache.set(k,l);return l;
}
/* scheda completa: "meta" sono i campi salvati nel titolo, il resto serve solo a video */
async function details(type,id){
  if(S.demo){const d=DEMO.find(x=>x.type===type&&x.id===id);return{meta:demoMeta(d),over:d.o,rent:[],link:''}}
  const d=await api('/'+type+'/'+id,{append_to_response:'watch/providers,credits,external_ids'});
  const w=(d['watch/providers']&&d['watch/providers'].results||{}).IT||{};
  const m={...norm(d,type),genres:(d.genres||[]).map(g=>g.name),back:d.backdrop_path||null,prov:provs([...(w.flatrate||[]),...(w.free||[]),...(w.ads||[])]),m:Date.now()};
  const cr=d.credits||{},names=a=>[...new Set((a||[]).map(x=>x.name).filter(Boolean))];
  m.dir=(type==='movie'?names((cr.crew||[]).filter(x=>x.job==='Director')):names(d.created_by)).slice(0,4);
  m.cast=names(cr.cast).slice(0,6);
  m.nat=(d.origin_country&&d.origin_country.length?d.origin_country:(d.production_countries||[]).map(x=>x.iso_3166_1)).slice(0,3);
  if(type==='movie'){m.run=d.runtime||0;m.rel=d.release_date||''}
  else{
    const last=d.last_episode_to_air,next=d.next_episode_to_air,t0=today(),from=plus(-14);
    m.seasons=(d.seasons||[]).filter(s=>s.season_number>0&&s.episode_count>0).map(s=>({n:s.season_number,c:s.episode_count}));
    m.ended=d.status==='Ended'||d.status==='Canceled';
    m.run=(d.episode_run_time||[])[0]||(last&&last.runtime)||0;m.up=[];m.air=null;
    if(!m.ended){
      m.air={s:0,n:0};
      const past=(d.seasons||[]).filter(s=>s.season_number>0&&s.air_date&&s.air_date<=t0).map(s=>s.season_number);
      const ls=last&&last.season_number>0?last.season_number:past.length?Math.max(...past):0;
      for(const n of new Set([ls,next&&next.season_number].filter(x=>x>0))){
        seasonCache.delete(id+':'+n);const l=await season(id,n),s=m.seasons.find(x=>x.n===n);
        if(s)s.c=Math.max(s.c,l.length);else if(l.length)m.seasons.push({n,c:l.length});
        if(n===ls){m.air={s:n,n:l.reduce((a,x)=>x.d&&x.d<=t0?x.e:a,0)};if(!m.run)m.run=(l.find(x=>x.r)||{}).r||0}
        for(const x of l)if(x.d&&x.d>=from)m.up.push({s:n,e:x.e,name:x.name,d:x.d});
      }
      m.seasons.sort((a,b)=>a.n-b.n);m.up.sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:a.e-b.e);m.up=m.up.slice(0,40);
    }
  }
  const rent=provs([...(w.rent||[]),...(w.buy||[])]);
  return{meta:m,over:d.overview||'',rent,link:w.link||'',votes:{avg:d.vote_average||0,n:d.vote_count||0,imdb:d.imdb_id||(d.external_ids||{}).imdb_id||''},lastAir:d.last_air_date||'',starts:(d.seasons||[]).map(x=>({n:x.season_number,d:x.air_date||''}))};
}
const META=['back','dir','cast','nat','title','year','poster','genres','prov','m','run','rel','seasons','ended','up','air'];
function applyMeta(k,meta){const t=S.titles[k];if(!t)return;const f=META.filter(x=>meta[x]!==undefined);for(const x of f)t[x]=meta[x];save(t,f)}
let refreshing=false;
async function refresh(){
  if(refreshing||S.demo||!S.key||!navigator.onLine)return;refreshing=true;
  const now=Date.now(),old=Object.values(S.titles).filter(t=>now-(t.m||0)>(t.type==='tv'&&!t.ended||t.type==='movie'&&(!t.rel||t.rel>today())?20*36e5:14*864e5));
  let n=0;
  const work=async()=>{while(old.length){const t=old.shift(),k=kOf(t);try{applyMeta(k,(await details(t.type,t.id)).meta);n++}catch(e){if(/chiave|collegarmi/.test(e.message))old.length=0}}};
  await Promise.all([work(),work(),work()]);refreshing=false;
  if(n)soft();
}

/* ---------- pezzi ---------- */
/* locandine disegnate per i titoli di esempio */
function scene(t){
  const n=+t.id,P=[['#f4a259','#8c2f39','#3a1430'],['#1d3557','#457b9d','#0b1b30'],['#e9c46a','#2a7f79','#17383d'],['#cfe8ef','#6d98ab','#2b4a5c'],['#f28482','#84506e','#30213f'],['#9ad1a5','#3f7d5b','#173a2c'],['#ffd6a5','#d9704a','#5b2333']][n%7],k=n%5;
  const art=['<circle cx="142" cy="92" r="34" fill="#fff" opacity=".85"/>','<path d="M88 215V96l12-20 12 20v119z" fill="#fff" opacity=".9"/><path d="m112 100 88-34v62z" fill="#fff" opacity=".25"/>','<circle cx="100" cy="120" r="62" fill="#fff" opacity=".22"/><circle cx="100" cy="120" r="40" fill="#fff" opacity=".45"/>',[20,62,104,146].map((x,i)=>`<rect x="${x}" y="${110-(i%2)*34}" width="34" height="160" fill="#fff" opacity="${.25+i*.12}"/>`).join(''),'<path d="M30 60h140v96H30z" fill="#fff" opacity=".3"/><path d="M100 60v96M30 108h140" stroke="#fff" stroke-width="5" opacity=".7"/>'][k];
  const y=165+n%3*14,sv=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300" preserveAspectRatio="none"><rect width="200" height="300" fill="${P[0]}"/>${art}<path d="M0 ${y}Q50 ${y-44} 104 ${y+6}T200 ${y-16}V300H0z" fill="${P[1]}"/><path d="M0 ${y+48}Q70 ${y+14} 130 ${y+44}T200 ${y+34}V300H0z" fill="${P[2]}"/></svg>`;
  return`<span class="po t" style="background:url('data:image/svg+xml,${encodeURIComponent(sv).replace(/'/g,'%27')}') center/100% 100%">${esc(t.title)}</span>`;
}
const TINT=['#8e1d4f','#1f5c63','#8a4b08','#3d3a8c','#2f6b3a','#7a2e2e'];
function poster(t,w=342){
  if(t.poster)return`<img class="po" loading="lazy" src="${IMG}w${w}${esc(t.poster)}" alt="">`;
  if(S.demo)return scene(t);
  return`<span class="po t" style="background:${TINT[(+t.id||0)%TINT.length]}">${esc(t.title)}</span>`;
}
const logo=p=>p.l?`<img class="lg" src="${IMG}w92${esc(p.l)}" alt="">`:`<span class="lg t">${esc(p.n.replace(/[^A-Za-z0-9+ ]/g,'').slice(0,2))}</span>`;
/* S.services è anche l'ordine scelto */
const rank=p=>S.services.indexOf(p.i),byRank=(a,b)=>rank(a)-rank(b);
const mine=t=>(t.prov||[]).filter(p=>S.services.includes(p.i)).sort(byRank);
const onWhat=t=>{const p=mine(t)[0]||(t.prov||[])[0];return p?p.n:''};
function strip(t,n){
  const s=(t.seasons||[]).find(x=>x.n===n);if(!s||s.c>60)return'';
  const a=airedIn(t,s);let nx=false;
  return`<div class="strip" aria-hidden="true">${Array.from({length:s.c},(_,i)=>{const on=(n+'x'+(i+1))in t.eps;if(on)return'<i class="s"></i>';if(i+1>a)return'<i class="f"></i>';if(!nx){nx=true;return'<i class="k"></i>'}return'<i></i>'}).join('')}</div>`;
}
/* cartelle del titolo, sotto la locandina; dentro una cartella mostra solo le altre */
const FOLDER='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.500A2.500 2.500 0 0 1 5.500 4h3.600c.6 0 1.200.3 1.600.7l1.500 1.800h6.300A2.500 2.500 0 0 1 21 9v8.500a2.500 2.500 0 0 1-2.500 2.500h-13A2.500 2.500 0 0 1 3 17.500z"/></svg>';
function foldLine(t){
  const here=U.tab==='lib'&&U.grp&&U.grp.kind==='fold'?U.grp.v:'',f=S.folders.filter(x=>x.id!==here&&(t.fold||[]).includes(x.id));
  return f.length?`<span class="fl" title="${esc(f.map(x=>x.name).join(', '))}">${FOLDER}<span>${esc(f[0].name)}</span>${f.length>1?`<b>+${f.length-1}</b>`:''}</span>`:'';
}
/* film lasciati a meta' */
const left=t=>t.run?(t.run>t.pos?'Mancano '+dur(t.run-t.pos):'Siamo ai titoli di coda'):'Durata non disponibile';
const bar=t=>t.run?`<div class="pb" aria-hidden="true"><i style="width:${Math.min(100,t.pos/t.run*100)}%"></i></div>`:'';
const filmLine=t=>{const k=kOf(t),p=onWhat(t);return`<div class="it"><button data-act="open" data-v="${k}" aria-label="Apri ${esc(t.title)}">${poster(t,154)}</button><button data-act="open" data-v="${k}"><h3>${esc(t.title)}</h3><span class="small mut"><b style="color:var(--ink)">${dur(t.pos)}</b> · ${left(t).toLowerCase()}${p?' · '+esc(p):''}</span>${bar(t)}</button><button class="tick" data-act="endfilm" data-v="${k}" aria-label="Segna finito ${esc(t.title)}">${CHECK}</button></div>`};
const clock=m=>Math.floor(m/60)+':'+pad(m%60)+':00';
const posText=(m,run)=>m?`<b>${dur(m)}</b><span class="mut">sul lettore ${clock(m)}${run&&run>m?' · mancano '+dur(run-m):''}</span>`:'<b>Non iniziato</b><span class="mut">Trascina o tocca i pulsanti</span>';
function timeline(t){const run=t.run||180,m=Math.min(t.pos||0,run);
  return`<h2>A che minuto sei</h2><div class="tl"><p id="ptx" aria-live="polite">${posText(m,t.run)}</p><input type="range" id="pos" min="0" max="${run}" step="1" value="${m}" aria-label="Minuto a cui sei arrivato" style="--v:${m/run*100}%"><div class="tb">${[-10,-1,1,10].map(d=>`<button class="btn g" data-act="nudge" data-v="${d}">${d>0?'+':'−'}${Math.abs(d)}</button>`).join('')}</div></div>`}
let posW;
/* aggiorna a video subito, salva quando ci si ferma */
function setPos(v,now){const t=cur(),el=$('#pos');if(!t||!el)return;const run=+el.max,m=Math.max(0,Math.min(run,Math.round(v)));el.value=m;el.style.setProperty('--v',m/run*100+'%');$('#ptx').innerHTML=posText(m,t.run);
  t.pos=m;t.posT=m?Date.now():0;clearTimeout(posW);const k=kOf(t),go=()=>{const z=S.titles[k];if(!z)return;posW=0;save(z,['pos','posT']);if(z.run&&m>=z.run-6&&z.seen==null)toast('Sei alla fine?','L\'ho finito',()=>ACT.endfilm(k))};
  if(now)go();else posW=setTimeout(go,600)}
function card(t){
  const mineT=S.titles[t.type+'_'+t.id],st=mineT&&label(mineT);
  return`<button class="c" data-act="open" data-v="${t.type}_${t.id}">${poster(t)}${st?`<span class="tag ${['par','done'].includes(state(mineT))?'ok':''}">${st}</span>`:''}<h3>${esc(t.title)}</h3><span class="small mut">${t.type==='tv'?'Serie':'Film'}${t.year?' · '+esc(t.year):''}${mineT&&mineT.rating?' · '+mineT.rating+'★':''}</span>${mineT?foldLine(mineT):''}</button>`;
}
function line(t){
  const i=info(t),k=kOf(t),p=onWhat(t);
  return`<div class="it"><button data-act="open" data-v="${k}" aria-label="Apri ${esc(t.title)}">${poster(t,154)}</button><button data-act="open" data-v="${k}"><h3>${esc(t.title)}</h3><span class="small mut"><b style="color:var(--ink)">${code(i.next)}</b> · ${i.left===1?'ne manca 1':'ne mancano '+i.left}${p?' · '+esc(p):''}</span>${strip(t,i.next.s)}</button><button class="tick" data-act="tick" data-v="${k}:${i.next.s}x${i.next.e}" aria-label="Segna visto ${code(i.next)} di ${esc(t.title)}">${CHECK}</button></div>`;
}
let tt,tact;
function toast(m,btn,fn){const el=$('#toast');el.innerHTML=`<span>${esc(m)}</span>${btn?`<button data-act="toast">${esc(btn)}</button>`:''}`;tact=fn;el.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>el.classList.remove('on'),btn?6000:2400)}
let askF=[];
function ask(title,opts){askF=opts.map(o=>o[1]);$('#ask').innerHTML=`<div role="dialog" aria-modal="true"><h3>${esc(title)}</h3>${opts.map((o,i)=>`<button class="btn ${i?'g':''}" data-act="ask" data-v="${i}">${esc(o[0])}</button>`).join('')}<button class="btn g" data-act="ask">Annulla</button></div>`;$('#ask').hidden=false;$('#ask button').focus()}
const errBox=(e,act)=>`<div class="empty"><p>${esc(e.message||e)}</p><button class="btn g" style="margin-top:14px" data-act="${act}">Riprova</button></div>`;

/* ---------- categorie e cartelle ---------- */
const SORT={recent:(a,b)=>lastSeen(b)-lastSeen(a)||b.added-a.added,added:(a,b)=>b.added-a.added,vote:(a,b)=>(b.rating||0)-(a.rating||0)||a.title.localeCompare(b.title,'it'),az:(a,b)=>a.title.localeCompare(b.title,'it'),year:(a,b)=>(+b.year||0)-(+a.year||0),old:(a,b)=>(+a.year||9999)-(+b.year||9999)};
const GF={todo:['todo'],doing:['doing'],done:['done','par'],stop:['stop']};
let RN=null;try{RN=new Intl.DisplayNames(['it'],{type:'region'})}catch(e){}
const nation=c=>{try{return cap(RN.of(c)||c)}catch(e){return c}};
const same=x=>x;
const KIND={
  dir:{n:'Regia',f:t=>t.dir||[],l:same},
  nat:{n:'Nazione',f:t=>t.nat||[],l:nation},
  gen:{n:'Genere',f:t=>t.genres||[],l:same},
  cast:{n:'Attori',f:t=>t.cast||[],l:same},
  dec:{n:'Decennio',f:t=>/^\d{4}$/.test(t.year)?[t.year.slice(0,3)+'0']:[],l:x=>x<'2000'?"Anni '"+x.slice(2):'Anni '+x},
  prov:{n:'Piattaforma',f:t=>(t.prov||[]).map(p=>p.n),l:same},
  fold:{n:'Cartelle',f:t=>t.fold||[],l:id=>(S.folders.find(f=>f.id===id)||{name:'Cartella'}).name}
};
const count=l=>{const a=l.filter(t=>t.type==='tv').length,b=l.length-a;return[a?pl(a,'serie','serie'):'',b?pl(b,'film','film'):''].filter(Boolean).join(' e ')||'Vuota'};
const byRecent=(a,b)=>lastSeen(b)-lastSeen(a)||b.added-a.added;
function groups(kind){const m=new Map();for(const t of Object.values(S.titles))for(const v of KIND[kind].f(t)){if(!m.has(v))m.set(v,[]);m.get(v).push(t)}return m}
const groupRow=(kind,v,l)=>`<button class="gr" data-act="grp" data-k="${kind}" data-v="${esc(v)}"><span><h3>${esc(KIND[kind].l(v))}</h3><span class="small mut">${count(l)}</span></span><span class="fan">${[...l].sort(byRecent).slice(0,3).map(t=>poster(t,154)).join('')}</span></button>`;
function enter(kind,v,replace){U.tab='lib';U.lv=kind==='fold'?'fold':'cat';if(kind!=='fold')U.kind=kind;U.grp={kind,v};U.pick=false;U.gt=U.gf='';try{history[replace?'replaceState':'pushState']({grp:1},'')}catch(e){}render()}
function leaveGroup(){if(history.state&&history.state.grp)history.back();else{U.grp=null;U.pick=false;render()}}
function setFold(t,id,on){const f=(t.fold||[]).filter(x=>x!==id);t.fold=on?[...f,id]:f;save(t,['fold'])}
function askName(title,val,fn){
  $('#ask').innerHTML=`<div role="dialog" aria-modal="true"><h3>${esc(title)}</h3><input id="fname" maxlength="40" autocomplete="off" aria-label="Nome della cartella" placeholder="Es. Da rivedere" value="${esc(val)}"><button class="btn" data-act="name">Salva</button><button class="btn g" data-act="ask">Annulla</button></div>`;
  askF=[fn];$('#ask').hidden=false;$('#fname').focus();
}
function newFolder(done){askName('Nuova cartella','',n=>{const f={id:'c'+Date.now().toString(36),name:n};S.folders=[...S.folders,f];saveSettings();done(f)})}

/* ---------- viste ---------- */
/* pagine interne: scheda a cui appartengono */
const SUB={tonight:'now',tips:'find',pal:'now',recap:'stats'};
function render(keep){
  const v=$('#view'),y=scrollY;
  const gate=!ready?'load':cloudOn&&!S.user&&!S.demo?'login':!S.key&&!S.demo&&!Object.keys(S.titles).length?'key':'';
  $('#tabs').hidden=$('#gear').hidden=!!gate||U.tab==='imp';palButton(!!gate||U.tab==='imp');
  document.querySelectorAll('#tabs button').forEach(b=>{const on=b.dataset.v===(SUB[U.tab]||U.tab);b.classList.toggle('on',on);on?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current')});
  if(gate==='load')v.innerHTML='<p class="load">Carico…</p>';
  else if(gate==='login')v.innerHTML=`<div class="hero none"><h1>Riprendi da dove eri</h1><p style="margin:12px 0 0">Segna ogni episodio e ogni film. Al resto pensa l'app: qual è il prossimo, quando esce, dove vederlo.</p><button class="btn" data-act="login">Entra con Google</button></div><p class="small mut" style="margin-top:18px">L'accesso serve a non perdere lo storico se cambi telefono.</p><div class="row"><button class="btn g" data-act="demo">Prova con dati di esempio</button></div>`;
  else if(gate==='key')v.innerHTML=keyView();
  else VIEW[U.tab](v);
  scrollTo(0,keep?y:0);
}
/* ridisegna senza disturbare chi sta scrivendo */
function soft(){
  if(U.tab==='imp')return;
  const a=document.activeElement;if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return;
  render(true);if(CUR&&!$('#sheet').hidden)drawDetail();
}
const keyView=()=>`<h2>Manca solo il catalogo</h2><p>Titoli, locandine ed episodi arrivano da TMDB, che chiede una chiave gratuita. Si inserisce una volta sola${S.user?' e resta nel tuo account':''}. Puoi usare la stessa di «Che guardo?».</p>
  <label class="field">Chiave TMDB<input id="key" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
  <div class="row"><button class="btn" data-act="savekey">Collega</button>${S.user?'':'<button class="btn g" data-act="demo">Prova con dati di esempio</button>'}</div>
  <p class="small mut" style="margin-top:14px">La trovi su <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">themoviedb.org</a>, in Impostazioni, API.</p>`;
const demoNote=()=>S.demo?`<p class="note">Titoli e dati di esempio, inventati.${PREVIEW?'':' <button data-act="exitdemo" style="font-weight:700;color:var(--acc);min-height:44px">Esci dalla prova</button>'}</p>`:'';

/* ogni visione: quando (0 = in passato), minuti, quanti episodi o film */
function events(){
  const ev=[];
  for(const t of Object.values(S.titles)){const m=mins(t);
    if(t.type==='movie'){if(t.seen!=null)ev.push({t,w:t.seen,m,c:1})}else for(const k in t.eps)ev.push({t,w:t.eps[k],m,c:1});
    for(const x of t.re||[])ev.push({t,w:x.w||0,m:m*(x.n||1),c:x.n||1,re:1});
  }
  return ev;
}
const VIEW={
now(v){
  const all=Object.values(S.titles),tv=all.filter(t=>t.type==='tv');
  const doing=tv.filter(t=>state(t)==='doing').map(t=>({t,i:info(t)})).sort((a,b)=>b.i.last-a.i.last);
  const old=Date.now()-60*864e5,hot=doing.filter(x=>x.i.last>old),cold=doing.filter(x=>x.i.last<=old);
  const half=all.filter(t=>t.type==='movie'&&state(t)==='doing').sort((a,b)=>b.posT-a.posT),film=half.length&&(!hot.length||half[0].posT>hot[0].i.last)?half.shift():null;
  const h=film?null:(hot.length?hot:cold).shift();
  const todo=tv.filter(t=>state(t)==='todo'&&info(t).next).sort((a,b)=>b.added-a.added),films=all.filter(t=>t.type==='movie'&&state(t)==='todo'&&(!t.rel||t.rel<=today())).sort((a,b)=>b.added-a.added);
  let top;
  if(film){const t=film,k=kOf(t),p=onWhat(t);
    top=`<section class="hero"><div class="top"><button data-act="open" data-v="${k}" aria-label="Apri ${esc(t.title)}">${t.back?`<img class="po" src="${IMG}w780${esc(t.back)}" alt="">`:poster(t,780)}</button><div><h1>${esc(t.title)}</h1><p class="n">${dur(t.pos)}</p><p class="small">${left(t)}${p?'. Su '+esc(p):''}</p></div></div>${bar(t)}<div class="row"><button class="btn" style="flex:1;margin:0" data-act="open" data-v="${k}">Segna minuto</button><button class="btn g" style="flex:1;margin:0" data-act="endfilm" data-v="${k}">L'ho finito</button></div></section>`}
  else if(h){const{t,i}=h,k=kOf(t),p=onWhat(t);
    top=`<section class="hero"><div class="top"><button data-act="open" data-v="${k}" aria-label="Apri ${esc(t.title)}">${t.back?`<img class="po" src="${IMG}w780${esc(t.back)}" alt="">`:poster(t,780)}</button><div><h1>${esc(t.title)}</h1><p class="n">${code(i.next)}</p><p class="small">${i.left===1?'Ne manca 1 per essere in pari':'Ne mancano '+i.left+' per essere in pari'}${p?'. Su '+esc(p):''}</p></div></div>${strip(t,i.next.s)}<button class="btn" data-act="tick" data-v="${k}:${i.next.s}x${i.next.e}">Visto!</button></section>`}
  else top=`<section class="hero none"><h1>${all.length?'Sei in pari con tutto':'Cosa stai guardando?'}</h1><p style="margin-top:10px">${all.length?'Nessun episodio in sospeso. Inizia qualcosa di nuovo?':'Aggiungi la prima serie e segna a che episodio sei.'}</p><button class="btn" data-act="tab" data-v="find">Cerca un titolo</button></section>`;
  v.innerHTML=top+(all.length?'<button class="btn g tonight" data-act="sub" data-v="tonight"><svg viewBox="0 0 24 24"><path d="M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z"/></svg>Cosa guardo stasera?</button>':'')+demoNote()
    +(hot.length||half.length?'<h2>Continua</h2>'+[...hot.map(x=>[x.i.last,line(x.t)]),...half.map(t=>[t.posT||0,filmLine(t)])].sort((a,b)=>b[0]-a[0]).map(x=>x[1]).join(''):'')
    +(cold.length?'<h2>Ferme da più di due mesi</h2>'+cold.map(x=>line(x.t)).join(''):'')
    +(todo.length?`<h2>Serie da iniziare</h2><div class="scroll lane">${todo.map(card).join('')}</div>`:'')
    +(films.length?`<h2>Film da vedere</h2><div class="scroll lane">${films.map(card).join('')}</div>`:'');
},
cal(v){
  const ev=[],t0=today();
  for(const t of Object.values(S.titles)){
    if(t.type==='movie'){if(t.rel&&t.rel>=t0&&t.seen==null)ev.push({d:t.rel,t,film:1});continue}
    if(t.stop)continue;for(const u of t.up||[])if(!((u.s+'x'+u.e)in t.eps))ev.push({d:u.d,t,u});
  }
  ev.sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:0);
  const block=l=>{const g=new Map();for(const e of l){const k=e.d+kOf(e.t);if(!g.has(k))g.set(k,{...e,all:[]});g.get(k).all.push(e.u)}
    let day='',o='';for(const e of g.values()){if(e.d!==day){day=e.d;const n=daysTo(day);o+=`<h2 class="day">${when(day)}<span>${n>1?'tra '+n+' giorni':n<-1?-n+' giorni fa':fmt(parse(day),{day:'numeric',month:'long'})}</span></h2>`}
      const a=e.all,f=a[0],z=a[a.length-1],p=onWhat(e.t);
      o+=`<button class="it" style="width:100%;grid-template-columns:58px 1fr" data-act="open" data-v="${kOf(e.t)}">${poster(e.t,154)}<span><h3>${esc(e.t.title)}</h3><span class="small mut">${e.film?'Uscita del film':a.length>1?`<b style="color:var(--ink)">${code(f)}–${z.e}</b> · ${a.length} episodi`:`<b style="color:var(--ink)">${code(f)}</b>${f.name?' · '+esc(f.name):''}`}${p?'<br>'+esc(p):''}</span></span></button>`}return o};
  const past=ev.filter(e=>e.d<t0),next=ev.filter(e=>e.d>=t0);
  v.innerHTML=demoNote()+(next.length?block(next):'<div class="empty">Nessuna uscita in programma per i titoli che segui.</div>')
    +(past.length?`<h2 style="margin-top:44px">Usciti da poco, ancora da vedere</h2>${block(past.reverse())}`:'');
},
find(v){
  v.innerHTML=`<h2>Cerca una serie o un film</h2><input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="Titolo" aria-label="Titolo" data-in="q" value="${esc(U.q)}"><div class="scroll" id="fp" style="margin-top:12px;min-height:48px"></div>${demoNote()}<div id="res"></div>`;drawPlat();drawFind();
},
lib(v){
  if(U.grp)return groupView(v);
  const top=`<div class="tri-tab">${[['all','Titoli'],['cat','Categorie'],['fold','Cartelle']].map(([k,x])=>`<button class="${U.lv===k?'on':''}" aria-pressed="${U.lv===k}" data-act="lv" data-v="${k}">${x}</button>`).join('')}</div>`;
  if(U.lv==='cat'){v.innerHTML=top+`<div class="scroll" style="margin-top:14px">${Object.entries(KIND).filter(([k])=>k!=='fold').map(([k,x])=>`<button class="chip ${U.kind===k?'on':''}" data-act="kind" data-v="${k}">${x.n}</button>`).join('')}</div><input type="search" data-in="lq" placeholder="Filtra" aria-label="Filtra le categorie" value="${esc(U.lq)}" style="margin-top:12px"><div id="lg"></div>`;return drawCats()}
  if(U.lv==='fold'){
    const g=groups('fold'),n=S.folders.length,up='<svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg>',dn='<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
    if(U.tidy&&n>1){v.innerHTML=top+`<div class="row"><button class="btn" data-act="tidy">Fatto</button><button class="btn g" data-act="foldsort" data-v="az">Dalla A alla Z</button><button class="btn g" data-act="foldsort" data-v="big">Più piene prima</button></div><div style="margin-top:12px">${S.folders.map((f,k)=>`<div class="ord nl"><b>${esc(f.name)}<br><span class="small mut" style="font-weight:400">${count(g.get(f.id)||[])}</span></b><button data-act="foldmove" data-v="${f.id}" data-d="-1" aria-label="Sposta su ${esc(f.name)}" ${k?'':'disabled'}>${up}</button><button data-act="foldmove" data-v="${f.id}" data-d="1" aria-label="Sposta giù ${esc(f.name)}" ${k<n-1?'':'disabled'}>${dn}</button></div>`).join('')}</div>`;return}
    v.innerHTML=top+`<div class="row"><button class="btn" data-act="newfold">Nuova cartella</button>${n>1?'<button class="btn g" data-act="tidy">Cambia ordine</button>':''}</div><div style="margin-top:10px">${S.folders.map(f=>groupRow('fold',f.id,g.get(f.id)||[])).join('')||'<div class="empty">Raggruppa i titoli come vuoi: «Da rivedere», «Natale», «Con le amiche». Uno stesso titolo può stare in più cartelle.</div>'}</div>`;return}
  const st=U.lt==='tv'?[['all','Tutte'],['doing','In corso'],['par','In pari'],['todo','Da vedere'],['done','Finite'],['stop','Lasciate']]:[['all','Tutti'],['doing','In corso'],['todo','Da vedere'],['done','Visti']];
  const l=Object.values(S.titles).filter(t=>t.type===U.lt),n=k=>k==='all'?l.length:l.filter(t=>state(t)===k).length;
  v.innerHTML=top+`<div class="row"><button class="chip ${U.lt==='tv'?'on':''}" data-act="lt" data-v="tv">Serie</button><button class="chip ${U.lt==='movie'?'on':''}" data-act="lt" data-v="movie">Film</button><select data-ch="ls" aria-label="Ordina" style="width:auto;flex:1">${[['recent','Ultimi guardati'],['added','Ultimi aggiunti'],['vote','Voto più alto'],['az','Titolo A-Z']].map(([k,x])=>`<option value="${k}" ${U.ls===k?'selected':''}>${x}</option>`).join('')}</select></div>
  <div class="scroll" style="margin-top:12px">${st.map(([k,x])=>`<button class="chip ${U.lf===k?'on':''}" data-act="lf" data-v="${k}">${x} ${n(k)}</button>`).join('')}</div>
  <input type="search" data-in="lq" placeholder="Filtra per titolo" aria-label="Filtra per titolo" value="${esc(U.lq)}" style="margin-top:12px"><div id="lg"></div>`;drawLib();
},
stats(v){
  const ev=events(),cnt=a=>a.reduce((x,e)=>x+e.c,0);
  const yr=w=>new Date(w).getFullYear(),years=[...new Set(ev.filter(e=>e.w).map(e=>yr(e.w)))].sort((a,b)=>b-a);
  if(!ev.length){v.innerHTML='<div class="empty">Qui vedrai ore, generi preferiti e il riepilogo dell\'anno, appena segni il primo episodio o film.</div>';return}
  if(U.year==null||U.year!=='all'&&!years.includes(U.year))U.year=years[0]||'all';
  const Y=U.year,E=ev.filter(e=>Y==='all'||e.w&&yr(e.w)===Y),sum=a=>a.reduce((x,e)=>x+e.m,0)/60,H=x=>x<10?x.toLocaleString('it-IT',{maximumFractionDigits:1}):Math.round(x).toLocaleString('it-IT');
  const group=f=>{const m=new Map();for(const e of E)for(const g of f(e))m.set(g,(m.get(g)||0)+e.m/60);return[...m].sort((a,b)=>b[1]-a[1]).slice(0,5)};
  const tally=f=>{const m=new Map();for(const t of new Set(E.map(e=>e.t)))for(const g of f(t))m.set(g,(m.get(g)||0)+1);return[...m].filter(x=>x[1]>1).sort((a,b)=>b[1]-a[1]).slice(0,5)};
  const hc=l=>l.map(([k,n])=>`<div class="hb"><p>${esc(k)}<span>${n} titoli</span></p><i style="width:${n/l[0][1]*100}%"></i></div>`).join('');
  const hb=(l,name)=>{const mx=l.length?l[0][1]:1;return l.map(([k,h])=>`<div class="hb"><p>${esc(name(k))}<span>${H(h)} ore</span></p><i style="width:${Math.max(1,h/mx*100)}%"></i></div>`).join('')};
  const fin=Object.values(S.titles).filter(t=>t.type==='tv'&&state(t)==='done'&&(Y==='all'||yr(info(t).last)===Y)).length;
  const tot=sum(E),cols=Y==='all'?[...years].reverse().map(y=>[String(y),sum(E.filter(e=>e.w&&yr(e.w)===y))]):Array.from({length:12},(_,m)=>[fmt(new Date(2026,m,1),{month:'long'}),sum(E.filter(e=>new Date(e.w).getMonth()===m))]);
  const mx=Math.max(...cols.map(c=>c[1]),.1),seenT=new Set(E.map(e=>e.t)),best=[...seenT].filter(t=>t.rating).sort((a,b)=>b.rating-a.rating||b.u-a.u).slice(0,8);
  const gen=group(e=>e.t.genres||[]),nat=group(e=>e.t.nat||[]),dirs=tally(KIND.dir.f),cast=tally(KIND.cast.f),ser=group(e=>e.t.type==='tv'?[e.t]:[]),blind=cnt(ev.filter(e=>!e.w));
  v.innerHTML=`<div class="scroll" style="margin-top:14px">${years.map(y=>`<button class="chip ${Y===y?'on':''}" data-act="year" data-v="${y}">${y}</button>`).join('')}<button class="chip ${Y==='all'?'on':''}" data-act="year" data-v="all">Sempre</button></div>
  <section class="big"><b>${H(tot)}</b>ore davanti allo schermo${Y==='all'?'':' nel '+Y}${tot>=48?`, cioè ${pl(Math.round(tot/24),'giorno','giorni')} interi`:''}<div class="tri"><div><b>${cnt(E.filter(e=>e.t.type==='tv')).toLocaleString('it-IT')}</b>episodi</div><div><b>${cnt(E.filter(e=>e.t.type==='movie'))}</b>film</div><div><b>${fin}</b>${fin===1?'serie finita':'serie finite'}</div></div></section>
  <button class="btn" style="width:100%;margin-top:18px" data-act="sub" data-v="recap">Crea il riepilogo da condividere</button>
  ${cols.length>1?`<h2>Ore ${Y==='all'?'per anno':'per mese'}</h2><p class="mut small" id="colinfo" style="min-height:22px">Tocca una colonna per il dettaglio.</p><div class="cols">${cols.map(([n,h])=>`<button data-act="col" data-v="${esc(cap(n))}: ${H(h)} ore" aria-label="${esc(n)}: ${H(h)} ore">${h===mx?H(h):''}<i style="height:${h?Math.max(2,h/mx*82):0}%"></i></button>`).join('')}</div><div class="lab" aria-hidden="true">${cols.map(([n])=>`<span>${Y==='all'?n:n[0].toUpperCase()}</span>`).join('')}</div>`:''}
  ${gen.length?`<h2>Generi più visti</h2>${hb(gen,x=>x)}`:''}
  ${ser.length?`<h2>Serie che ti hanno preso di più</h2>${hb(ser,t=>t.title)}`:''}
  ${nat.length?`<h2>Nazioni più viste</h2>${hb(nat,nation)}`:''}
  ${dirs.length?`<h2>Registi e autori ricorrenti</h2>${hc(dirs)}`:''}
  ${cast.length?`<h2>Attori che ritrovi più spesso</h2>${hc(cast)}`:''}
  ${best.length?`<h2>I tuoi voti più alti</h2><div class="scroll lane">${best.map(card).join('')}</div>`:''}
  <p class="small mut" style="margin-top:26px">Ore calcolate sulla durata tipica di ogni titolo. Un titolo può contare in più generi o nazioni.${blind?` ${pl(blind,'visione segnata','visioni segnate')} «in passato» ${blind===1?'conta':'contano'} solo in Sempre.`:''}</p>${demoNote()}`;
},
me(v){
  v.innerHTML=`<h2>Il tuo account</h2>${S.demo?'<p>Stai usando la prova con dati di esempio.</p>'+(PREVIEW?'':'<div class="row"><button class="btn" data-act="exitdemo">Esci dalla prova</button></div>')
    :S.user?`<p>${esc(S.user.name||S.user.email)}<br><span class="mut small">${esc(S.user.email)}</span></p><p class="note">${S.sync&&S.sync.pending?'Ci sono modifiche in attesa di essere salvate online: succederà appena torna la connessione.':S.sync&&S.sync.cache?'Sei offline: vedi l\'ultima copia salvata sul telefono.':'Tutto salvato online.'}</p><div class="row"><button class="btn g" data-act="logout">Esci</button></div>`
    :'<p class="note">Il salvataggio online non è ancora attivo: lo storico è solo su questo telefono. Quando verrà attivato, passerà da solo nell\'account.</p>'}
  <h2>Le tue piattaforme</h2><p class="mut small">Tocca quelle che hai. Con le frecce scegli in che ordine compaiono.</p><div id="so"></div><input type="search" data-in="pq" autocomplete="off" placeholder="Cerca una piattaforma" aria-label="Cerca una piattaforma" value="${esc(U.pq||'')}" style="margin:12px 0 4px"><div class="logos" id="sv"><span class="mut">Carico…</span></div>
  ${S.demo?'':colorBox()}
  ${pushBox()}
  ${S.demo?'':`<h2>Catalogo</h2><label class="field" style="margin:0">Chiave TMDB<input id="key" type="password" value="${esc(S.key)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label><div class="row"><button class="btn g" data-act="savekey">Salva chiave</button></div>
  ${omBox()}
  <h2>Copia di sicurezza</h2><p>Scarica tutto lo storico in un file, senza la chiave TMDB. Con Importa puoi caricare anche un elenco di titoli già visti.</p><div class="row"><button class="btn g" data-act="export">Esporta</button><button class="btn g" data-act="import">Importa</button></div>
  <h2>Mettila tra le app</h2><p>In Chrome tocca i tre puntini in alto a destra, poi «Aggiungi a schermata Home» o «Installa app».</p>`}
  <p class="small mut" style="margin-top:30px">Questo prodotto usa le API di TMDB ma non è approvato né certificato da TMDB. Disponibilità in streaming fornita da JustWatch. Voti di IMDb, Rotten Tomatoes e Metacritic tramite OMDb. Versione ${VERSION}.</p>`;
  drawServices();
}};
function drawCats(){
  const el=$('#lg');if(!el)return;const K=KIND[U.kind],q=U.lq.trim().toLowerCase();
  let l=[...groups(U.kind)].filter(([v])=>!q||K.l(v).toLowerCase().includes(q));
  l.sort((a,b)=>U.kind==='dec'?(a[0]<b[0]?1:-1):b[1].length-a[1].length||K.l(a[0]).localeCompare(K.l(b[0]),'it'));
  const all=l.length;let hint='';
  if(U.kind==='cast'&&!q&&l.some(x=>x[1].length>1)){l=l.filter(x=>x[1].length>1);if(l.length<all)hint='Qui vedi chi compare in almeno due titoli. Per gli altri scrivi il nome.'}
  if(l.length>80){l=l.slice(0,80);hint='Mostro i primi 80. Per gli altri scrivi il nome.'}
  el.innerHTML=(U.kind==='dir'&&l.length?'<p class="small mut" style="margin-top:12px">Regista per i film, chi l\'ha creata per le serie.</p>':'')+(l.map(([v,t])=>groupRow(U.kind,v,t)).join('')||'<div class="empty">Niente qui, per ora.</div>')+(hint?`<p class="small mut" style="margin-top:14px">${hint}</p>`:'');
}
function groupView(v){
  const{kind,v:val}=U.grp,K=KIND[kind],fold=kind==='fold';
  const l=Object.values(S.titles).filter(t=>K.f(t).includes(val)).sort(byRecent),seen=l.filter(t=>['done','par'].includes(state(t))).length;
  const head=`<button class="backb" data-act="ungrp">‹ ${fold?'Cartelle':esc(K.n)}</button><h1 class="gt">${esc(K.l(val))}</h1><p class="mut">${count(l)}${l.length?` · ${seen} ${seen===1?'completato':'completati'}`:''}</p>`;
  if(U.pick){const all=Object.values(S.titles).sort((a,b)=>a.title.localeCompare(b.title,'it'));
    v.innerHTML=head+`<div class="row"><button class="btn" data-act="pick">Fatto</button></div><p class="small mut" style="margin-top:12px">Tocca i titoli da mettere nella cartella o da togliere.</p>${all.length?'':'<div class="empty">Prima aggiungi qualche titolo da Cerca.</div>'}<div class="grid">${all.map(t=>{const on=(t.fold||[]).includes(val);return`<button class="c ${on?'sel':''}" aria-pressed="${on}" data-act="topick" data-v="${kOf(t)}">${poster(t)}<span class="mk">${CHECK}</span><h3>${esc(t.title)}</h3></button>`}).join('')}</div>`;return}
  const show=l.filter(t=>(!U.gt||t.type===U.gt)&&(!U.gf||GF[U.gf].includes(state(t)))).sort(SORT[U.gs]||SORT.recent),op=(a,x)=>a.map(([k,n])=>`<option value="${k}" ${k===x?'selected':''}>${n}</option>`).join('');
  const bar=l.length>1?`<div class="row" style="flex-wrap:nowrap;margin-top:18px">${[['','Tutti'],['tv','Serie'],['movie','Film']].map(([k,n])=>`<button class="chip ${U.gt===k?'on':''}" aria-pressed="${U.gt===k}" data-act="gt" data-v="${k}">${n}</button>`).join('')}</div><div class="row" style="flex-wrap:nowrap;margin-top:10px"><select data-ch="gf" aria-label="Stato">${op([['','Visti e non'],['todo','Da vedere'],['doing','In corso'],['done','Visti o in pari'],['stop','Lasciati']],U.gf)}</select><select data-ch="gs" aria-label="Ordina">${op([['recent','Ultimi guardati'],['added','Ultimi aggiunti'],['vote','Voto più alto'],['az','Titolo A-Z'],['year','Più recenti'],['old','Più vecchi']],U.gs)}</select></div>`:'';
  v.innerHTML=head+(fold?'<div class="row"><button class="btn" data-act="pick">Aggiungi o togli titoli</button><button class="btn g" data-act="renfold">Rinomina</button><button class="btn g" data-act="delfold">Elimina</button></div>':'')+bar+(show.length?`<div class="grid">${show.map(card).join('')}</div>`:`<div class="empty">${l.length?'Nessun titolo con questi filtri.':'Nessun titolo qui, per ora.'}</div>`);
}
let findErr=null;
async function drawPlat(){
  if(!PL)try{await loadPlat()}catch(e){return}
  const el=$('#fp');if(!el)return;const x=el.scrollLeft,my=PL.filter(p=>S.services.includes(p.i)).sort(byRank),l=[...my,...mainPlat().filter(p=>!my.includes(p))];
  const b=(v,h)=>`<button class="chip pc ${String(U.f.p)===String(v)?'on':''}" aria-pressed="${String(U.f.p)===String(v)}" data-act="plat" data-v="${v}">${h}</button>`;
  el.innerHTML=b('','Tutte')+(my.length>1?b('mine','Le mie'):'')+l.map(p=>b(p.i,logo(p)+esc(p.n))).join('');el.scrollLeft=x;
}
let browseN=0;
async function browse(more){
  const f=U.f,n=++browseN;if(!more){f.items=null;f.page=0;f.pages=1}f.err=null;f.busy=true;if(!more)drawFind();
  const add=[],seen=new Set((f.items||[]).map(t=>t.id));
  try{for(let i=0;i<5&&add.length<15&&f.page<f.pages;i++){const d=await discover(f,f.page+1);if(n!==browseN)return;f.page++;f.pages=d.pages;for(const t of d.items)if(!seen.has(t.id)&&!(f.hide&&S.titles[t.type+'_'+t.id])){seen.add(t.id);add.push(t)}}}
  catch(e){if(n!==browseN)return;f.err=e}
  f.items=[...(f.items||[]),...add];f.busy=false;drawFind();
}
const platName=p=>p==='mine'?'le tue piattaforme':((PL||[]).find(x=>x.i===+p)||{n:'questa piattaforma'}).n;
async function drawBrowse(el){
  const f=U.f;let g=[];try{g=await genreList(f.k)}catch(e){}
  if(!el.isConnected||U.q.trim()||!f.p)return;
  const opt=(l,v)=>l.map(([k,x])=>`<option value="${esc(k)}" ${String(v)===String(k)?'selected':''}>${esc(x)}</option>`).join('');
  el.innerHTML=`<div class="row"><button class="chip ${f.k==='tv'?'on':''}" data-act="fk" data-v="tv">Serie</button><button class="chip ${f.k==='movie'?'on':''}" data-act="fk" data-v="movie">Film</button><button class="chip ${f.hide?'on':''}" aria-pressed="${f.hide}" data-act="fhide">Solo nuovi per me</button></div>
  <div class="row" style="flex-wrap:nowrap"><select data-ch="fs" aria-label="Ordina">${opt([['popularity.desc','Più popolari'],['vote_average.desc','Più votati'],['new','Ultime uscite']],f.s)}</select><select data-ch="fg" aria-label="Genere">${opt([['','Tutti i generi'],...g.map(x=>[x.id,x.name])],f.g)}</select></div>
  ${!f.items?'<p class="load">Carico…</p>':f.items.length?`<div class="grid">${f.items.map(card).join('')}</div>`:f.err?'':`<div class="empty">Niente da mostrare con questi filtri.</div>`}
  ${f.err?errBox(f.err,'fmore'):f.items&&f.page<f.pages?`<button class="btn g" style="width:100%;margin-top:20px" data-act="fmore">${f.busy?'Carico…':'Mostra altri'}</button>`:''}`;
}
async function drawFind(){
  const el=$('#res');if(!el)return;
  if(!U.q.trim()&&U.f.p)return drawBrowse(el);
  if(findErr){el.innerHTML=errBox(findErr,'refind');return}
  if(U.q.trim()){el.innerHTML=!U.res?'<p class="load">Cerco…</p>':U.res.length?`${U.f.p?`<p class="small mut" style="margin-top:14px">Solo titoli su ${esc(platName(U.f.p))}.</p>`:''}<div class="grid">${U.res.map(card).join('')}</div>`:`<div class="empty">${U.f.p&&U.cut?`Trovato, ma non su ${esc(platName(U.f.p))}.<br><button class="btn g" style="margin-top:14px" data-act="plat" data-v="">Cerca su tutte</button>`:'Nessun titolo trovato. Prova con il titolo originale.'}</div>`;return}
  if(!U.trend){el.innerHTML='<p class="load">Carico…</p>';try{U.trend=await trending()}catch(e){findErr=e}return drawFind()}
  el.innerHTML=`<div id="foryou">${forYou()}</div><h2>Di cui si parla questa settimana</h2><div class="grid">${U.trend.map(card).join('')}</div>`;
}
/* ---------- consigli ---------- */
let REC=null,recErr=null,recBusy=false,recSig='';
const best=/preferit|best|miglior/i;
/* da dove partire: i voti alti; valgono anche le cartelle tipo «Preferiti» */
function seeds(){
  const fav=S.folders.filter(f=>best.test(f.name)).map(f=>f.id);
  return Object.values(S.titles).map(t=>({t,w:t.rating?[0,-2,-1,0,1.500,3][t.rating]:(t.fold||[]).some(x=>fav.includes(x))&&state(t)!=='todo'?1.500:0})).filter(x=>x.w>0).sort((a,b)=>b.w-a.w||b.t.u-a.t.u).slice(0,24);
}
/* quanto le piace ogni genere, dai voti: da -1 a 1 */
function tastes(){const m={};for(const t of Object.values(S.titles))if(t.rating)for(const g of t.genres||[]){m[g]=m[g]||[0,0];m[g][0]+=t.rating-3;m[g][1]++}const o={};for(const g in m)if(m[g][1]>2)o[g]=m[g][0]/m[g][1]/2;return o}
async function loadRec(){
  const sd=seeds(),sig=sd.map(x=>kOf(x.t)+x.w).join();
  if(REC&&sig===recSig||recBusy)return REC;
  if(S.demo||!sd.length){recSig=sig;return REC=[]}
  recBusy=true;recErr=null;
  try{
    const names={};for(const k of['tv','movie'])if(sd.some(x=>x.t.type===k))for(const g of await genreList(k).catch(()=>[]))names[k+g.id]=g.name;
    const m=new Map(),ta=tastes();let bad=0,last;
    await pool(sd,5,async({t,w})=>{let l;try{l=(await api('/'+t.type+'/'+t.id+'/recommendations')).results||[]}catch(e){bad++;last=e;return}
      l.forEach((x,n)=>{if(x.media_type&&x.media_type!==t.type||(x.vote_count||0)<40||(x.vote_average||0)<6)return;
        const k=t.type+'_'+x.id,v=w*(1/(n+4)),o=m.get(k)||{...norm(x,t.type),g:(x.genre_ids||[]).map(i=>names[t.type+i]).filter(Boolean),avg:x.vote_average,v:0,why:[]};o.v+=v;o.why.push([v,t.title]);m.set(k,o)})});
    if(bad===sd.length)throw last;
    for(const o of m.values()){const a=o.g.map(g=>ta[g]).filter(x=>x!=null);o.v*=1+(a.length?a.reduce((x,y)=>x+y,0)/a.length*.6:0)+(o.avg-7)*.1;o.why=o.why.sort((a,b)=>b[0]-a[0]).slice(0,2).map(x=>x[1])}
    REC=[...m.values()].sort((a,b)=>b.v-a.v).slice(0,120);recSig=sig;
  }catch(e){recErr=e}
  recBusy=false;return REC;
}
const fresh=()=>(REC||[]).filter(x=>{const k=x.type+'_'+x.id;return!S.titles[k]&&!S.nope.includes(k)});
const why=x=>'Perché ti è piaciuto '+x.why.join(' e ');
const tipCard=x=>`<div class="tip">${card(x)}<button class="no" data-act="nope" data-v="${x.type}_${x.id}" aria-label="Non mi interessa ${esc(x.title)}">×</button><p class="small mut">${esc(why(x))}</p></div>`;
const needVotes=()=>'<p class="note">Dai 4 o 5 stelle ai titoli che hai amato: più voti metti, più i consigli ti somigliano.</p>';
function forYou(){
  if(S.demo||!Object.keys(S.titles).length)return'';
  const h='<h2>Consigliati per te</h2>';
  if(!seeds().length)return h+needVotes();
  if(recErr)return'';
  const sig=seeds().map(x=>kOf(x.t)+x.w).join();
  if(!REC||sig!==recSig){const old=fresh();loadRec().then(()=>{const el=$('#foryou');if(el&&U.tab==='find')el.innerHTML=forYou()});if(!old.length)return h+'<p class="load">Cerco titoli adatti a te…</p>'}
  const l=fresh().slice(0,12);if(!l.length)return'';
  return`<div class="hh">${h}<button class="lk" data-act="sub" data-v="tips">Vedi tutti</button></div><div class="scroll lane">${l.map(tipCard).join('')}</div>`;
}
VIEW.tips=v=>{
  v.innerHTML=`<button class="backb" data-act="unsub">‹ Cerca</button><h1 class="gt">Consigliati per te</h1><div class="row">${[['','Tutti'],['tv','Serie'],['movie','Film']].map(([k,n])=>`<button class="chip ${(U.tipk||'')===k?'on':''}" data-act="tipk" data-v="${k}">${n}</button>`).join('')}${S.services.length?`<button class="chip" id="tm" data-act="tipmine">Le mie piattaforme</button>`:''}</div><div id="tl"><p class="load">Cerco titoli adatti a te…</p></div>`;drawTips();
};
let tipN=0;
async function drawTips(){
  const n=++tipN,b=$('#tm');if(b){b.classList.toggle('on',!!U.tipmine);b.setAttribute('aria-pressed',!!U.tipmine)}
  while(recBusy)await new Promise(f=>setTimeout(f,150));await loadRec();
  let l=fresh().filter(x=>!U.tipk||x.type===U.tipk);
  if(U.tipmine&&l.length){const ok=new Set();await pool(l,6,async x=>{if((await streamsOn(x).catch(()=>[])).some(i=>S.services.includes(i)))ok.add(x)});l=l.filter(x=>ok.has(x))}
  const el=$('#tl');if(!el||n!==tipN)return;
  el.innerHTML=recErr?errBox(recErr,'retips'):!seeds().length?needVotes():l.length?`<div class="grid">${l.slice(0,60).map(tipCard).join('')}</div><p class="small mut" style="margin-top:22px">Partono dai tuoi voti più alti e dai generi che apprezzi. Con × un titolo non torna più.</p>`:'<div class="empty">Nessun consiglio con questi filtri.</div>';
}

/* ---------- cosa guardo stasera ---------- */
const dur=m=>m<60?m+' min':Math.floor(m/60)+'h'+(m%60?' '+m%60+'m':'');
let tnN=0;
function listPool(){
  const old=Date.now()-60*864e5,o=[];
  for(const t of Object.values(S.titles)){
    if(t.type==='movie'){if(t.seen==null&&(!t.rel||t.rel<=today())){const on=t.pos>0;o.push({t,m:on&&t.run?Math.max(5,t.run-t.pos):mins(t),w:on?3:1.500,why:on?'L\'avevi fermato a '+dur(t.pos):'È tra i film da vedere'})}continue}
    const st=state(t);if(st!=='doing'&&st!=='todo')continue;const i=info(t);if(!i.next)continue;
    o.push({t,m:mins(t),next:i.next,w:st==='todo'?1.500:i.last>old?3:2,why:st==='todo'?'È tra le serie da iniziare':i.last>old?'La stai guardando':i.left===1?'Ti manca un solo episodio':'L\'avevi lasciata in sospeso'});
  }
  return o;
}
const fits=(x,n)=>(!n.k||x.t.type===n.k)&&(!n.time||x.m<=n.time+(x.t.type==='movie'?10:5));
const draw1=l=>{let z=Math.random()*l.reduce((a,x)=>a+x.w,0);for(const x of l)if((z-=x.w)<=0)return x;return l[l.length-1]};
async function rollTonight(){
  const n=U.tn,me=++tnN;n.err=null;n.busy=true;if(U.tab==='tonight')render(true);
  let p=null;
  try{
    if(n.src==='new'){
      while(recBusy)await new Promise(f=>setTimeout(f,150));await loadRec();if(recErr)throw recErr;
      for(let pass=0;pass<2&&!p;pass++){
        const l=fresh().filter(x=>(!n.k||x.type===n.k)&&!n.shown.includes(x.type+'_'+x.id)).slice(0,40);
        for(let j=0;j<14&&l.length&&!p;j++){
          const x=l.splice(Math.floor(Math.random()*Math.min(l.length,12)),1)[0];if(me!==tnN)return;
          if(n.mine&&S.services.length&&!(await streamsOn(x)).some(i=>S.services.includes(i)))continue;
          const d=await details(x.type,x.id),t={...d.meta,eps:{}},c={t,m:mins(t),next:x.type==='tv'?{s:1,e:1}:null,why:why(x)};if(fits(c,n))p=c;
        }
        if(!p){if(!n.shown.length)break;n.shown=[]}
      }
    }else if(n.src==='tog'){
      ensurePal();ensureTog();for(let j=0;j<30&&!P.titles&&!P.err;j++)await new Promise(f=>setTimeout(f,100));
      let l=[];for(const[k,x]of Object.entries(S.tog)){if(x.done||n.k&&x.type!==n.k)continue;
        const t=S.titles[k]||(P.titles||{})[k]||{...(await details(x.type,x.id)).meta,eps:{}},i=x.type==='tv'?info(S.titles[k]||{...t,eps:{}}):null;if(i&&!i.next)continue;
        const c={t,m:mins(t),next:i&&i.next,w:1,why:'È nella vostra lista'};if(fits(c,n)&&(!n.mine||!S.services.length||mine(t).length))l.push(c)}
      let f=l.filter(x=>!n.shown.includes(kOf(x.t)));if(!f.length&&l.length){n.shown=[];f=l.length>1&&n.pick?l.filter(x=>kOf(x.t)!==kOf(n.pick.t)):l}
      p=f.length?draw1(f):null;
    }else{
      let l=listPool().filter(x=>fits(x,n)&&(!n.mine||!S.services.length||mine(x.t).length)),f=l.filter(x=>!n.shown.includes(kOf(x.t)));
      if(!f.length&&l.length){n.shown=[];f=l.length>1&&n.pick?l.filter(x=>kOf(x.t)!==kOf(n.pick.t)):l}
      p=f.length?draw1(f):null;
    }
  }catch(e){n.err=e}
  if(me!==tnN)return;n.pick=p;if(p)n.shown.push(kOf(p.t));n.busy=false;if(U.tab==='tonight')render(true);
}
VIEW.tonight=v=>{
  const n=U.tn,c=(k,x,t)=>`<button class="chip ${n[k]===x?'on':''}" aria-pressed="${n[k]===x}" data-act="tn" data-k="${k}" data-v="${x}">${t}</button>`;
  if(!n.pick&&!n.busy&&!n.err&&!n.shown.length&&!n.none){n.none=true;rollTonight();return}
  const p=n.pick,k=p&&kOf(p.t),pr=p?mine(p.t).concat((p.t.prov||[]).filter(x=>!S.services.includes(x.i))).slice(0,2):[];
  v.innerHTML=`<button class="backb" data-act="unsub">‹ Ora</button><h1 class="gt">Cosa guardo stasera?</h1>
  <div class="scroll" style="margin-top:14px">${c('time',30,'Mezz\'ora')}${c('time',60,'Un\'ora')}${c('time',120,'Due ore')}${c('time',0,'Tutto il tempo')}</div>
  <div class="scroll" style="margin-top:8px">${c('k','','Serie e film')}${c('k','tv','Serie')}${c('k','movie','Film')}${S.services.length?`<button class="chip ${n.mine?'on':''}" aria-pressed="${n.mine}" data-act="tn" data-k="mine">Le mie piattaforme</button>`:''}</div>
  <div class="scroll" style="margin-top:8px">${c('src','list','Dalla mia lista')}${c('src','new','Qualcosa di nuovo')}${pal()&&S.user&&Cloud.watchTog?c('src','tog','Insieme a '+esc(pal().name)):''}</div>
  <div id="pick">${n.busy?'<p class="load">Scelgo…</p>':n.err?errBox(n.err,'again'):p?`<button class="pk" data-act="open" data-v="${k}">${p.t.back?`<img class="po" src="${IMG}w780${esc(p.t.back)}" alt="">`:poster(p.t,780)}<span><h2>${esc(p.t.title)}</h2><b>${p.next?code(p.next)+' · ':''}${p.t.type==='movie'&&p.t.pos>0?'Ancora ':''}${dur(p.m)}</b><span class="mut">${esc(p.why)}</span>${pr.length?`<span class="pvs">${pr.map(x=>`<span class="pv">${logo(x)}${esc(x.n)}</span>`).join('')}</span>`:''}</span></button><div class="row"><button class="btn" style="flex:1" data-act="open" data-v="${k}">Guardo questo</button><button class="btn g" style="flex:1" data-act="again">Un altro</button></div>`
    :`<div class="empty">${n.src==='new'&&!seeds().length?'Per proporti qualcosa di nuovo mi servono i tuoi voti: dai 4 o 5 stelle ai titoli che hai amato.':n.src==='tog'&&!Object.values(S.tog).some(x=>!x.done)?'La vostra lista è vuota: apri un titolo e tocca «Da vedere insieme».':'Niente che vada bene con queste scelte. Prova ad allungare il tempo o a cambiare filtro.'}</div>`}</div>`;
};

/* ---------- per Fina ---------- */
const DED={
  compleanno:{g:'11-23',t:'di tutte le storie che ho visto, la mia preferita resta la tua. Buon compleanno.'},
  anniversario:{g:'12-28',dal:2007,t:'se mi chiedono a che punto siamo, rispondo: ancora all\'inizio, e non vedo l\'ora di vedere il resto.'},
  anno:{g:'12-31',t:'grazie per tutte le sere sullo stesso divano. L\'anno prossimo, stesso posto, stessa persona.'}};
let DEDP='';try{DEDP=new URLSearchParams(location.search).get('dedica')||''}catch(e){}
const dedToday=()=>S.user&&/^federica\b/i.test(S.user.name)?Object.values(DED).find(x=>x.g===today().slice(5)):null;
function showDed(d){
  if($('#ded'))return;const n=d.dal?new Date().getFullYear()-d.dal:0,el=document.createElement('div');
  el.id='ded';el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','Per Fina');
  el.innerHTML=`<div>${$('.mark').outerHTML}<h1>Per Fina,</h1><p>${esc(d.t)}</p>${n>0?`<p class="an"><b>${n}</b> ${n===1?'anno':'anni'} insieme</p>`:''}<p class="fi">Gì</p><button class="btn g" data-act="dedx">Chiudi</button></div>`;
  document.body.append(el);el.querySelector('button').focus({preventScroll:true});
}
/* una volta al giorno, alla prima apertura; poi si rilegge toccando il segnalibro */
function dedica(){
  const b=$('.brand');if(DEDP&&Object.hasOwn(DED,DEDP)){const d=DED[DEDP];DEDP='';return showDed(d)}
  const d=dedToday();if(d){b.dataset.act='ded';b.style.cursor='pointer'}else{delete b.dataset.act;b.style.cursor=''}
  if(d&&ready&&!document.hidden&&store.get('achepunto:ded')!==today()){store.set('achepunto:ded',today());showDed(d)}
}

/* ---------- riepilogo ---------- */
const RC={url:'',file:null,n:0,y:null};
const yearOf=w=>new Date(w).getFullYear();
function recapData(Y){
  const E=events().filter(e=>Y==='all'||e.w&&yearOf(e.w)===Y),h=E.reduce((a,e)=>a+e.m,0)/60,ts=[...new Set(E.map(e=>e.t))];
  const top=(f,by)=>{const m=new Map();for(const e of by?ts.map(t=>({t,m:60})):E)for(const g of f(e.t))m.set(g,(m.get(g)||0)+e.m/60);return[...m].sort((a,b)=>b[1]-a[1])};
  const ser=top(t=>t.type==='tv'?[t]:[]),gen=top(t=>t.genres||[]),dir=top(KIND.dir.f,1).filter(x=>x[1]>1),nat=top(KIND.nat.f,1);
  const c=k=>E.filter(e=>e.t.type===k).reduce((a,e)=>a+e.c,0),best=ts.filter(t=>t.rating>=4).sort((a,b)=>b.rating-a.rating||b.u-a.u);
  return{Y,h,eps:c('tv'),films:c('movie'),titles:ts.length,fin:ts.filter(t=>t.type==='tv'&&state(t)==='done').length,ser,gen,dir,nat,best,ts};
}
const loadImg=u=>new Promise(f=>{const i=new Image();i.crossOrigin='anonymous';const t=setTimeout(()=>f(null),9000);i.onload=()=>{clearTimeout(t);f(i)};i.onerror=()=>{clearTimeout(t);f(null)};i.src=u});
async function drawRecap(Y){
  const d=recapData(Y),W=1080,H=1920,c=document.createElement('canvas');c.width=W;c.height=H;const g=c.getContext('2d'),A=(COLORS[S.color]||COLORS[''])[1],INK='#f2f6f5',MUT='#a5b3b2',BG='#0f1417';
  await Promise.all(['500','800'].map(w=>document.fonts.load(w+' 60px Figtree').catch(()=>{})));
  const T=(s,x,y,z,w,col,max,al)=>{g.font=w+' '+z+'px Figtree,sans-serif';g.fillStyle=col;g.textAlign=al||'left';let t=String(s);if(max&&g.measureText(t).width>max){while(t.length>1&&g.measureText(t+'…').width>max)t=t.slice(0,-1);t=t.trimEnd()+'…'}g.fillText(t,x,y)};
  g.fillStyle=BG;g.fillRect(0,0,W,H);
  const pics=[...new Set([...d.best,...d.ser.map(x=>x[0]),...d.ts])].filter(t=>t.poster).slice(0,3),im=(await Promise.all(pics.map(t=>loadImg(IMG+'w500'+t.poster+'?r=1')))).filter(Boolean);
  if(im.length){const w=W/im.length,h=600;im.forEach((i,n)=>{const s=Math.max(w/i.width,h/i.height),sw=w/s,sh=h/s;g.drawImage(i,(i.width-sw)/2,(i.height-sh)*.2,sw,sh,n*w,0,w+1,h)});const q=g.createLinearGradient(0,160,0,h);q.addColorStop(0,'#0f141700');q.addColorStop(1,BG);g.fillStyle=q;g.fillRect(0,160,W,h-159)}
  const who=firstName(),x=80,R=W-160,h=d.h<10?d.h.toLocaleString('it-IT',{maximumFractionDigits:1}):Math.round(d.h).toLocaleString('it-IT');
  T(Y==='all'?(who?'La collezione di '+who:'La mia collezione'):(who?'Il '+Y+' di '+who:'Il mio '+Y),x,680,66,'800',INK,R);
  let z=250;g.font='800 '+z+'px Figtree';while(g.measureText(h).width>R)g.font='800 '+(z-=10)+'px Figtree';T(h,x-8,900,z,'800',A);
  T('ore davanti allo schermo'+(d.h>=48?', '+pl(Math.round(d.h/24),'giorno','giorni')+' interi':''),x,968,42,'500',MUT,R);
  [[d.eps,d.eps===1?'episodio':'episodi'],[d.films,'film'],[d.fin,d.fin===1?'serie finita':'serie finite']].forEach(([n,l],i)=>{const X=x+i*(R/3);T(n.toLocaleString('it-IT'),X,1108,84,'800',INK,R/3-20);T(l,X,1158,36,'500',MUT)});
  const F=[];if(d.ser[0])F.push([Y==='all'?'La serie di sempre':'La serie dell\'anno',d.ser[0][0].title]);if(d.best[0])F.push(['Tra i preferiti',d.best.slice(0,2).map(t=>t.title).join(', ')]);if(d.gen[0])F.push(['Generi',d.gen.slice(0,3).map(x=>x[0]).join(', ')]);if(d.dir[0])F.push(['Chi ritorna più spesso',d.dir.slice(0,2).map(x=>x[0]).join(', ')]);if(d.nat[0]&&F.length<4)F.push(['Nazioni',d.nat.slice(0,3).map(x=>nation(x[0])).join(', ')]);
  F.slice(0,4).forEach(([l,v],i)=>{const y=1262+i*136;g.fillStyle='#2f3b41';g.fillRect(x,y-52,R,2);T(l,x,y,34,'500',A);T(v,x,y+54,48,'800',INK,R)});
  g.save();g.translate(x,1806);g.scale(.21,.21);g.translate(-156,-110);g.fillStyle=A;g.fill(new Path2D('M182 112H330Q354 112 354 136V392Q354 412 337 400L256 340L175 400Q158 412 158 392V136Q158 112 182 112Z'));g.fillStyle=BG;g.fill(new Path2D('M222 170L312 222L222 274Z'));g.restore();
  T('A che punto ero?',x+62,1852,42,'800',INK);
  const b=await new Promise(f=>c.toBlob(f,'image/png'));if(!b)throw new Error('Non riesco a creare l\'immagine');return b;
}
VIEW.recap=v=>{
  const ys=[...new Set(events().filter(e=>e.w).map(e=>yearOf(e.w)))].sort((a,b)=>b-a),Y=U.year!=null&&(U.year==='all'||ys.includes(U.year))?U.year:ys[0]||'all',old=events().filter(e=>!e.w).length,few=Y!=='all'&&old>recapData(Y).eps+recapData(Y).films;
  const same1=RC.y===Y&&RC.url;
  v.innerHTML=`<button class="backb" data-act="unsub">‹ Numeri</button><h1 class="gt">Il tuo riepilogo</h1><div class="scroll" style="margin-top:12px">${ys.map(y=>`<button class="chip ${Y===y?'on':''}" data-act="year" data-v="${y}">${y}</button>`).join('')}<button class="chip ${Y==='all'?'on':''}" data-act="year" data-v="all">Sempre</button></div>${few?'<p class="note">La maggior parte dei tuoi titoli è segnata «in passato», senza una data: per ora il riepilogo più ricco è «Sempre».</p>':''}<div id="rc">${same1?`<img class="rimg" src="${RC.url}" alt="Riepilogo ${Y==='all'?'di sempre':Y}">`:'<p class="load">Preparo l\'immagine…</p>'}</div><div class="row"><button class="btn" style="flex:1" data-act="share">Condividi</button><button class="btn g" style="flex:1" data-act="dl">Scarica</button></div>`;
  if(same1)return;const n=++RC.n;RC.file=null;if(RC.url)URL.revokeObjectURL(RC.url);RC.url='';RC.y=null;
  drawRecap(Y).then(b=>{if(n!==RC.n)return;RC.file=new File([b],'riepilogo-'+(Y==='all'?'di-sempre':Y)+'.png',{type:'image/png'});RC.url=URL.createObjectURL(b);RC.y=Y;const el=$('#rc');if(el)el.innerHTML=`<img class="rimg" src="${RC.url}" alt="Riepilogo ${Y==='all'?'di sempre':Y}">`},e=>{if(n===RC.n&&$('#rc'))$('#rc').innerHTML=errBox(e,'rcagain')});
};

/* ---------- colore ---------- */
const COLORS={'':['Verde acqua','#6fe3c4'],corallo:['Corallo','#ff957f'],sole:['Giallo','#ffd166'],cielo:['Azzurro','#7cc4ff'],lilla:['Lilla','#c3a9ff'],rosa:['Rosa','#ff9ecb']};
function paint(){const c=(COLORS[S.color]||COLORS[''])[1];for(const v of['--acc','--num','--cta','--sun','--pink'])document.documentElement.style.setProperty(v,c);store.set('achepunto:color',S.color||'')}
const colorBox=()=>`<h2>Colore</h2><div class="logos">${Object.entries(COLORS).map(([k,[n,c]])=>`<button class="pv p ${S.color===k?'m':''}" aria-pressed="${S.color===k}" data-act="color" data-v="${k}"><i style="width:20px;height:20px;border-radius:50%;background:${c}"></i>${n}</button>`).join('')}</div>`;

/* ---------- insieme ---------- */
const P={id:'',titles:null,err:'',stop:null,tab:'feed',lt:'',lf:'',q:'',sort:'recent',inv:null,invStop:null};
const firstName=()=>((S.user&&(S.user.name||S.user.email.split('@')[0]))||'').split(' ')[0].slice(0,40);
const pals=()=>Object.entries(S.friends).map(([id,f])=>({id,name:String(f&&f.name||'').slice(0,40)||'L\'altra persona'}));
const pal=()=>pals().find(x=>x.id===P.id)||pals()[0];
const tipsIn=()=>Object.entries(S.inbox).map(([k,x])=>({k,...x})).filter(x=>(x.type==='tv'||x.type==='movie')&&Number.isInteger(x.id)&&typeof x.title==='string'&&S.friends[x.from]).map(x=>({...x,poster:/^\/[\w.-]+$/.test(x.poster||'')?x.poster:null})).sort((a,b)=>(b.t||0)-(a.t||0));
function palButton(hide){const b=$('#pal');b.hidden=hide||!S.user||!Cloud.watchFriends;const n=tipsIn().length;b.classList.toggle('dot',n>0||togNew()>0);b.setAttribute('aria-label',n?'Insieme, '+pl(n,'consiglio ricevuto','consigli ricevuti'):'Insieme')}
/* lista in comune */
let togOff=null,togId='';
function togStop(){if(togOff)togOff();togOff=null;togId='';S.tog={};S.togErr=''}
function ensureTog(){
  const f=pal();if(!f||!S.user||!Cloud.watchTog)return;if(togId===f.id&&(togOff||S.togErr))return;togStop();togId=f.id;
  togOff=Cloud.watchTog(f.id,d=>{S.tog={};S.togErr='';for(const k in d){const x=d[k];if(x&&(x.type==='tv'||x.type==='movie')&&Number.isInteger(x.id)&&k===x.type+'_'+x.id&&typeof x.title==='string')S.tog[k]={...x,poster:/^\/[\w.-]+$/.test(x.poster||'')?x.poster:null}}palButton($('#gear').hidden);palRedraw()},e=>{togOff=null;S.togErr=e&&e.code==='permission-denied'?'rules':'net';palRedraw()});
}
const togNew=()=>{const s=+store.get('achepunto:tog')||0;return Object.values(S.tog).filter(x=>S.user&&x.by!==S.user.uid&&!x.done&&x.t>s).length};
const togItem=(m,x)=>({type:m.type,id:m.id,title:String(m.title).slice(0,300),year:m.year||'',poster:m.poster||null,by:S.user.uid,t:Date.now(),done:null,doneBy:null,...x});
function putTog(k,o,msg){const old=S.tog[k];if(o)S.tog[k]=o;else delete S.tog[k];slow(o?Cloud.setTog(togId,k,o):Cloud.delTog(togId,k)).then(()=>msg&&toast(msg),e=>{if(e&&e.code){if(old)S.tog[k]=old;else delete S.tog[k];palRedraw()}palErr(e)});after()}
const where1=t=>{if(!t)return'non in raccolta';if(t.type==='movie')return state(t)==='doing'?'a '+dur(t.pos):label(t).toLowerCase();const i=info(t);return i.next?(i.seen?'a '+code(i.next):'da iniziare'):label(t).toLowerCase()};
/* episodi segnati dall'altra persona e non da me */
const behind=k=>{const a=S.titles[k],b=(P.titles||{})[k];if(!b||b.type!=='tv')return[];return Object.keys(b.eps).filter(e=>!a||!(e in a.eps))};
function togRow(k,x,f){
  const me=S.titles[k],her=(P.titles||{})[k],n=x.done?[]:behind(k),mySeen=x.type==='movie'?me&&me.seen!=null:me&&['done','par'].includes(state(me));
  return`<div class="rc"><button data-act="open" data-v="${k}" aria-label="Apri ${esc(x.title)}">${poster(x,154)}</button><div><button data-act="open" data-v="${k}"><h3>${esc(x.title)}</h3><span class="small mut">${x.done?'Visto insieme · '+agoDay(ymd(new Date(x.done))).toLowerCase():(x.type==='tv'?'Serie':'Film')+(x.year?' · '+esc(x.year):'')+' · '+(x.by===S.user.uid?'aggiunto da te':'aggiunto da '+esc(f.name))}${x.done?'':`<br>Tu: ${where1(me)}${P.titles?' · '+esc(f.name)+': '+where1(her):''}`}</span></button>
  <div class="row" style="margin-top:8px;gap:4px 16px">${x.done?(mySeen?'':`<button class="lk" data-act="togme" data-v="${k}">Segna anche per me</button>`):`<button class="lk" data-act="togdone" data-v="${k}">${x.type==='tv'?'Finita insieme':'Visto insieme'}</button>`}${n.length?`<button class="lk" data-act="togeps" data-v="${k}">Segna anche per me ${pl(n.length,'episodio','episodi')}</button>`:''}<button class="lk mut" data-act="togdel" data-v="${k}">Togli</button></div></div></div>`;
}
function togView(f){
  ensureTog();if(S.togErr)return`<div class="empty">${S.togErr==='rules'?'Per la lista in comune vanno aggiornate le regole di Firebase, oppure manca la conferma di '+esc(f.name)+'.':'Non riesco a leggere la lista.'}<br><button class="btn g" style="margin-top:16px" data-act="togretry">Controlla di nuovo</button></div>`;
  store.set('achepunto:tog',String(Date.now()));palButton($('#gear').hidden);
  const l=Object.entries(S.tog),a=l.filter(x=>!x[1].done).sort((x,y)=>y[1].t-x[1].t),b=l.filter(x=>x[1].done).sort((x,y)=>y[1].done-x[1].done).slice(0,40);
  return(a.length?a.map(([k,x])=>togRow(k,x,f)).join('')+'<button class="btn" style="width:100%;margin-top:18px" data-act="togpick">Scegli per noi stasera</button>':`<div class="empty">Qui tenete i titoli da vedere in due.<br><br>Per aggiungerne uno, apri la sua scheda e tocca «Da vedere insieme».</div>`)+(b.length?`<h2>Visti insieme</h2>${b.map(([k,x])=>togRow(k,x,f)).join('')}`:'');
}
async function mineNow(k,w,all){
  let t=S.titles[k];if(!t){const b=(P.titles||{})[k],i=k.indexOf('_'),d=b?null:await details(k.slice(0,i),+k.slice(i+1)),m={};if(b)for(const f of['id','type',...META])if(b[f]!==undefined)m[f]=b[f];t=clean(newTitle(b?m:d.meta))}
  if(t.type==='movie'){if(t.seen==null)t.seen=w;t.pos=0;t.posT=0}else if(all)for(const e of airedKeys(t))if(!(e in t.eps))t.eps[e]=w;return t;
}
function palStop(){if(P.stop)P.stop();if(P.invStop)P.invStop();P.stop=P.invStop=null;P.titles=null;P.err='';P.id='';P.inv=null}
/* i titoli dell'altra persona: si leggono solo quando servono */
function ensurePal(){
  const f=pal();if(!f||!S.user)return;if(P.id===f.id&&(P.stop||P.err))return;
  if(P.stop)P.stop();P.id=f.id;P.titles=null;P.err='';
  P.stop=Cloud.watchPal(f.id,d=>{P.titles={};for(const k in d)if(valid(d[k])&&k===kOf(d[k]))P.titles[k]=d[k];P.err='';if(S.togErr){S.togErr='';togId=''}ensureTog();palRedraw()},e=>{P.stop=null;P.titles=null;P.err=e&&e.code==='permission-denied'?'wait':'Non riesco a leggere la raccolta di '+f.name+'. Riprova tra poco.';palRedraw()});
}
function palRedraw(){if(U.tab==='pal')soft();else if(CUR&&!$('#sheet').hidden&&!(document.activeElement&&/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)))drawDetail()}
const slow=p=>Promise.race([p,new Promise((_,f)=>setTimeout(()=>f(new Error('Connessione lenta: riprova tra poco')),12000))]);
const palErr=e=>toast(e&&e.code==='permission-denied'?'Non consentito: le regole di Firebase vanno aggiornate, oppure il collegamento non è più attivo':e&&e.message||'Non riuscito. Riprova.');
/* cosa ha fatto l'altra persona negli ultimi due mesi */
function feed(){
  const from=Date.now()-60*864e5,m=new Map(),day=w=>ymd(new Date(w)),add=(w,k,t,f)=>{const id=day(w)+k+t.type+t.id;if(!m.has(id))m.set(id,{d:day(w),w,k,t,eps:[]});const e=m.get(id);e.w=Math.max(e.w,w);f&&e.eps.push(f)};
  for(const t of Object.values(P.titles||{})){
    if(t.added>from)add(t.added,'add',t);
    for(const x of t.re||[])if(x.w>from)add(x.w,'again',t);
    if(t.type==='movie'){if(t.seen>from)add(t.seen,'seen',t);else if(state(t)==='doing'&&t.posT>from)add(t.posT,'half',t)}
    else for(const k in t.eps)if(t.eps[k]>from){const[s,e]=k.split('x').map(Number);add(t.eps[k],'seen',t,{s,e})}
  }
  const l=[...m.values()],n={};for(const e of l)if(e.k==='add')n[e.d]=(n[e.d]||0)+1;
  const out=l.filter(e=>!(e.k==='add'&&(n[e.d]>8||['seen','half'].some(z=>m.has(e.d+z+e.t.type+e.t.id)))));
  for(const d in n)if(n[d]>8)out.push({d,w:parse(d).getTime(),k:'many',n:n[d]});
  return out.sort((a,b)=>b.d<a.d?-1:b.d>a.d?1:b.w-a.w).slice(0,80);
}
const did=e=>{if(e.k==='half')return'Iniziato, fermo a '+dur(e.t.pos);if(e.k==='again')return e.t.type==='movie'?'Rivisto':'Rivista tutta';if(e.k==='add')return'Aggiunto · '+label(e.t);if(e.t.type==='movie')return'Visto il film';
  const x=e.eps.sort((a,b)=>a.s-b.s||a.e-b.e),a=x[0],z=x[x.length-1];return'Visto '+code(a)+(x.length>1?(a.s===z.s?'–'+z.e:' – '+code(z))+' · '+pl(x.length,'episodio','episodi'):'')};
const agoDay=d=>{const n=-daysTo(d);return n===0?'Oggi':n===1?'Ieri':cap(fmt(parse(d),{weekday:'long',day:'numeric',month:'long'}))};
const palCard=t=>{const k=kOf(t);return`<button class="c" data-act="open" data-v="${k}">${poster(t)}<span class="tag ${['par','done'].includes(state(t))?'ok':''}">${label(t)}</span><h3>${esc(t.title)}</h3><span class="small mut">${t.type==='tv'?'Serie':'Film'}${t.year?' · '+esc(t.year):''}${t.rating?' · '+t.rating+'★':''}</span>${S.titles[k]?'<span class="fl">Anche tua</span>':''}</button>`};
VIEW.pal=v=>{
  const f=pal(),back='<button class="backb" data-act="unsub">‹ Ora</button>';
  if(!f){v.innerHTML=back+inviteView();return}
  ensurePal();const tips=tipsIn(),l=pals();
  const tn=togNew(),T=[['feed','Novità'],['tog','Insieme'+(tn&&P.tab!=='tog'?' '+tn:'')],['lib','Raccolta'],['tips','Per te'+(tips.length?' '+tips.length:'')]];
  v.innerHTML=back+`<h1 class="gt">${esc(f.name)}</h1>${l.length>1?`<div class="scroll">${l.map(x=>`<button class="chip ${x.id===f.id?'on':''}" data-act="palsel" data-v="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>`:''}<div class="tri-tab four" style="margin-top:6px">${T.map(([k,n])=>`<button class="${P.tab===k?'on':''}" aria-pressed="${P.tab===k}" data-act="paltab" data-v="${k}">${n}</button>`).join('')}</div><div id="pb"></div><div class="row" style="margin-top:36px"><button class="btn g" data-act="unlink" data-v="${esc(f.id)}">Scollega ${esc(f.name)}</button></div>`;
  drawPal();
};
function drawPal(){
  const el=$('#pb'),f=pal();if(!el||!f)return;
  if(P.tab==='tog'){el.innerHTML=togView(f);return}
  if(P.tab==='tips'){const l=tipsIn().filter(x=>x.from===f.id);
    el.innerHTML=l.length?l.map(x=>`<div class="rc"><button data-act="open" data-v="${x.type}_${x.id}" aria-label="Apri ${esc(x.title)}">${poster(x,154)}</button><div><button data-act="open" data-v="${x.type}_${x.id}"><h3>${esc(x.title)}</h3><span class="small mut">${x.type==='tv'?'Serie':'Film'}${x.year?' · '+esc(x.year):''}${S.titles[x.type+'_'+x.id]?' · '+label(S.titles[x.type+'_'+x.id]):''}</span></button>${x.msg?`<p class="say">${esc(x.msg)}</p>`:''}<button class="lk" data-act="tipdel" data-v="${esc(x.k)}">Togli</button></div></div>`).join(''):`<div class="empty">Qui arrivano i titoli che ${esc(f.name)} ti consiglia.<br><br>Per consigliarne uno tu, apri la scheda di un titolo e tocca «Consiglia a ${esc(f.name)}».</div>`;return}
  /* in attesa della conferma: ricontrolla da sola, per qualche minuto */
  if(P.err==='wait'){clearTimeout(P.tick);if((P.tries=(P.tries||0)+1)<40)P.tick=setTimeout(()=>{if(U.tab==='pal'&&P.err==='wait'&&!document.hidden){P.err='';ensurePal()}},6000)}else P.tries=0;
  if(!P.titles){el.innerHTML=P.err==='wait'?`<div class="empty">${esc(f.name)} non ha ancora confermato il collegamento, o lo ha tolto.<br><br>Per confermare deve aprire la sua app: comparirà la richiesta.<br><button class="btn g" style="margin-top:16px" data-act="palretry">Controlla di nuovo</button></div>`:P.err?errBox(P.err,'palretry'):'<p class="load">Carico…</p>';return}
  if(P.tab==='feed'){const l=feed();let d='';el.innerHTML=l.length?l.map(e=>{const h=e.d!==d?`<h2 class="day">${agoDay(d=e.d)}</h2>`:'';return h+(e.k==='many'?`<p style="padding:14px 0">Ha aggiunto ${e.n} titoli alla raccolta.</p>`:`<button class="it" style="width:100%;grid-template-columns:58px 1fr" data-act="open" data-v="${kOf(e.t)}">${poster(e.t,154)}<span><h3>${esc(e.t.title)}</h3><span class="small mut">${did(e)}${e.t.rating?' · '+e.t.rating+'★':''}</span></span></button>`)}).join(''):`<div class="empty">Nessuna novità negli ultimi due mesi.</div>`;return}
  const q=P.q.trim().toLowerCase(),l=Object.values(P.titles).filter(t=>(!P.lt||t.type===P.lt)&&(!P.lf||(P.lf==='new'?!S.titles[kOf(t)]:GF[P.lf].includes(state(t))))&&(!q||t.title.toLowerCase().includes(q))).sort(SORT[P.sort]),op=(a,x)=>a.map(([k,n])=>`<option value="${k}" ${k===x?'selected':''}>${n}</option>`).join('');
  const grid=l.length?`<div class="grid">${l.slice(0,P.max||90).map(palCard).join('')}</div>${l.length>(P.max||90)?'<button class="btn g" style="width:100%;margin-top:20px" data-act="palmore">Mostra altri</button>':''}`:'<div class="empty">Nessun titolo con questi filtri.</div>';
  if($('#pg')&&document.activeElement&&document.activeElement.dataset.in==='palq'){$('#pg').innerHTML=grid;return}
  el.innerHTML=`<div class="row">${[['','Tutti'],['tv','Serie'],['movie','Film']].map(([k,n])=>`<button class="chip ${P.lt===k?'on':''}" data-act="pallt" data-v="${k}">${n}</button>`).join('')}</div><div class="row" style="flex-wrap:nowrap"><select data-ch="pallf" aria-label="Stato">${op([['','Ogni stato'],['new','Che tu non hai'],['doing','In corso'],['done','Visti o in pari'],['todo','Da vedere'],['stop','Lasciati']],P.lf)}</select><select data-ch="palsort" aria-label="Ordina">${op([['recent','Ultimi guardati'],['added','Ultimi aggiunti'],['vote','Voto più alto'],['az','Titolo A-Z']],P.sort)}</select></div><input type="search" data-in="palq" placeholder="Filtra per titolo" aria-label="Filtra per titolo" value="${esc(P.q)}" style="margin-top:12px"><div id="pg">${grid}</div>`;
}
/* invito */
const WHAT='Vi vedrete a vicenda titoli, episodi visti, voti e note personali.';
const ABC='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode=()=>[...crypto.getRandomValues(new Uint8Array(8))].map(x=>ABC[x%32]).join('');
const show=c=>c.slice(0,4)+' '+c.slice(4);
const inviteView=()=>`<h1 class="gt">Guardate insieme</h1><p>Collega la tua app a quella di un'altra persona. ${WHAT} Potete anche consigliarvi titoli, con un messaggio.</p>
  ${P.inv?`<h2>Il tuo codice</h2><p class="codice">${show(P.inv)}</p><p class="mut small">Vale un giorno e una volta sola. L'altra persona apre la sua app, tocca la stessa icona e lo scrive. Poi qui comparirà la richiesta di conferma.</p><div class="row"><button class="btn" data-act="invcopy">Copia</button><button class="btn g" data-act="invdel">Annulla invito</button></div>`
  :`<h2>Invita</h2><button class="btn" data-act="invnew">Crea un codice</button><h2>Hai ricevuto un codice?</h2><input id="incode" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="12" placeholder="ABCD 2345" aria-label="Codice ricevuto"><div class="row"><button class="btn g" data-act="invuse">Collega</button></div>`}`;
function followInvite(){
  const c=store.get('achepunto:inv')||'';if(!c||!S.user||P.invStop)return;P.inv=c;
  P.invStop=Cloud.watchInvite(c,x=>{
    if(!x||x.from!==S.user.uid||x.exp<Date.now()&&!x.by){endInvite(!!x);return}
    if(!x.by||P.asked)return;P.asked=true;const name=String(x.byName||'').slice(0,40)||'L\'altra persona';
    ask(name+' ha usato il tuo codice. Vuoi collegarti? '+WHAT,[['Collega '+name,async()=>{try{await slow(Cloud.addFriend(x.by,{name,t:Date.now()}));endInvite(true);P.id=x.by;U.tab='pal';render();toast('Collegati!')}catch(e){P.asked=false;palErr(e)}}],['Rifiuta',()=>endInvite(true)]]);
  });
}
function endInvite(del){const c=P.inv;if(P.invStop)P.invStop();P.invStop=null;P.inv=null;P.asked=false;store.set('achepunto:inv','');if(del&&c)Cloud.delInvite(c).catch(()=>{});if(U.tab==='pal')render(true)}
/* nella scheda di un titolo */
function palBox(k,m){
  const f=pal();if(!f)return'';ensurePal();const t=P.titles&&P.titles[k];let h='';
  if(t){const i=t.type==='tv'?info(t):null;h=`<p><b>${label(t)}</b>${state(t)==='doing'&&!i?' · fermo a '+dur(t.pos):''}${i&&i.seen?` · ${i.seen} di ${pl(i.total,'episodio','episodi')}${i.next?', prossimo '+code(i.next):''}`:''}${t.rating?` · <span style="color:var(--acc)">${'★'.repeat(t.rating)}</span>`:''}</p>${t.note?`<p class="say">${esc(t.note)}</p>`:''}`}
  else if(P.titles)h=`<p class="mut">Non è nella sua raccolta.</p>`;
  ensureTog();const on=S.tog[k]&&!S.tog[k].done;
  return`<h2>${esc(f.name)}</h2>${h}<div class="row">${Cloud.watchTog?`<button class="btn ${on?'':'g'}" aria-pressed="${!!on}" data-act="tog">${on?'✓ In lista insieme':'Da vedere insieme'}</button>`:''}<button class="btn g" data-act="tell">Consiglia a ${esc(f.name)}</button></div>`;
}

/* ---------- avvisi ---------- */
const canPush='serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;
const devId=()=>{let i=store.get('achepunto:dev');if(!i){i='d'+Date.now().toString(36)+Math.random().toString(36).slice(2,10);store.set('achepunto:dev',i)}return i};
const b64=x=>Uint8Array.from(atob(x.replace(/-/g,'+').replace(/_/g,'/')+'==='.slice((x.length+3)%4)),c=>c.charCodeAt(0));
const pushIs=()=>canPush&&Notification.permission==='granted'&&store.get('achepunto:push')==='1';
async function subscribe(){
  const g=await navigator.serviceWorker.ready,key=b64(S.push.vapid);let s=await g.pushManager.getSubscription();
  if(s){const o=s.options.applicationServerKey,a=o&&new Uint8Array(o);if(!a||a.length!==key.length||a.some((x,i)=>x!==key[i])){await s.unsubscribe();s=null}}
  if(!s)s=await g.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  const j=JSON.stringify(s.toJSON());await Promise.race([Cloud.saveDevice(devId(),{sub:j,t:Date.now()}),new Promise((_,f)=>setTimeout(()=>f(new Error('Connessione lenta: riprova tra poco')),12000))]);store.set('achepunto:push','1');
}
async function pushOn(){
  if(await Notification.requestPermission()!=='granted')throw new Error('Il telefono ha bloccato gli avvisi: consentili dalle impostazioni del sito');
  await subscribe();toast('Avvisi attivi');
}
async function pushOff(){
  if(!canPush||store.get('achepunto:push')!=='1')return;store.set('achepunto:push','0');
  Cloud.saveDevice(devId(),null).catch(()=>{});const g=await navigator.serviceWorker.getRegistration(),s=g&&await g.pushManager.getSubscription();if(s)await s.unsubscribe();
}
const pushBox=()=>!S.user?'':`<h2>Avvisi</h2><p>Un messaggio la mattina, quando esce un episodio delle serie con cui sei in pari o quasi, o un film che aspetti.</p>${!canPush?'<p class="note">Questo browser non permette gli avvisi. Apri l\'app con Chrome o dalla schermata Home.</p>'
  :pushIs()?'<p class="note">Attivi su questo telefono.</p><div class="row"><button class="btn g" data-act="pushtest">Fai una prova</button><button class="btn g" data-act="pushoff">Disattiva</button></div>'
  :Notification.permission==='denied'?'<p class="note">Il telefono li ha bloccati. In Chrome: tre puntini, Impostazioni, Impostazioni sito, Notifiche, e consenti questo sito.</p>'
  :S.push&&S.push.vapid?'<div class="row"><button class="btn" data-act="pushon">Attiva gli avvisi</button></div>'
  :'<p class="note">Manca ancora l\'ultimo passaggio di configurazione: appena è fatto, qui compare il pulsante per attivarli.</p>'}`;
/* aperta da un avviso */
let GO=null;try{GO=new URLSearchParams(location.search).get('apri');if(GO)history.replaceState(null,'',location.pathname)}catch(e){}
function follow(){if(!GO||!ready)return;const k=GO;GO=null;if(k==='cal')ACT.tab('cal');else if(k.startsWith('dedica-')){const d=Object.hasOwn(DED,k.slice(7))&&DED[k.slice(7)];if(d){store.set('achepunto:ded',today());showDed(d)}}else if(/^(tv|movie)_\d+$/.test(k)&&S.titles[k]&&!(CUR&&CUR.k===k))openDetail(k)}

let qt;
function onQ(q){U.q=q;U.res=null;findErr=null;clearTimeout(qt);if(!q.trim())return drawFind();qt=setTimeout(async()=>{drawFind();try{const fp=U.f.p;let r=await search(q.trim());if(fp){const n=r.length,ids=wanted(fp);r=(await Promise.all(r.map(async t=>(await streamsOn(t).catch(()=>[])).some(i=>ids.includes(i))?t:null))).filter(Boolean);U.cut=n>r.length}if(U.q!==q||U.f.p!==fp)return;U.res=r}catch(e){if(U.q!==q)return;findErr=e}drawFind()},350)}
const lastSeen=t=>Math.max(t.type==='movie'?t.seen||(t.seen==null&&t.pos>0?t.posT||0:0):info(t).last,...(t.re||[]).map(x=>x.w||0));
function drawLib(){
  if(U.lv==='cat')return drawCats();
  const el=$('#lg');if(!el)return;const q=U.lq.trim().toLowerCase();
  const l=Object.values(S.titles).filter(t=>t.type===U.lt&&(U.lf==='all'||state(t)===U.lf)&&(!q||t.title.toLowerCase().includes(q)));
  l.sort(SORT[U.ls]);
  el.innerHTML=l.length?`<div class="grid">${l.map(card).join('')}</div>`:'<div class="empty">Niente qui, per ora.</div>';
}
let PL=null;
async function drawServices(){
  const put=h=>{const el=$('#sv');if(el)el.innerHTML=h};
  if(!PL)try{await loadPlat()}catch(e){return put(`<span class="mut">${esc(e.message)}</span>`)}
  const so=$('#so'),my=PL.filter(p=>S.services.includes(p.i)).sort(byRank);
  if(so)so.innerHTML=my.map((p,n)=>`<div class="ord">${logo(p)}<b>${esc(p.n)}</b><button data-act="svcmove" data-v="${p.i}" data-d="-1" aria-label="Sposta su ${esc(p.n)}" ${n?'':'disabled'}><svg viewBox="0 0 24 24"><path d="m6 15 6-6 6 6"/></svg></button><button data-act="svcmove" data-v="${p.i}" data-d="1" aria-label="Sposta giù ${esc(p.n)}" ${n<my.length-1?'':'disabled'}><svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button></div>`).join('');
  const q=(U.pq||'').trim().toLowerCase(),l=q?PL.filter(p=>p.n.toLowerCase().includes(q)):mainPlat();
  put(l.map(p=>`<button class="pv ${S.services.includes(p.i)?'m':''}" aria-pressed="${S.services.includes(p.i)}" data-act="svc" data-v="${p.i}">${logo(p)}${esc(p.n)}</button>`).join('')||'<span class="mut">Nessuna piattaforma con questo nome in Italia.</span>');
}
/* le principali, piu' quelle scelte e alcune che nell'ordine di TMDB finiscono in fondo */
const mainPlat=()=>PL.filter((p,i)=>i<36||S.services.includes(p.i)||/^(crunchyroll|now( tv)?|mubi|raiplay|rai play|mediaset infinity|discovery ?\+|timvision|sky go|hbo max|animation digital network|plex|pluto tv|rakuten tv|infinity.*)$/i.test(p.n));
async function loadPlat(){
    if(S.demo)PL=DP;else{const[a,b]=await Promise.all(['tv','movie'].map(t=>api('/watch/providers/'+t,{watch_region:'IT'})));
      const pr=x=>(x.display_priorities&&x.display_priorities.IT)??999;PL=provs([...a.results,...b.results].sort((x,y)=>pr(x)-pr(y)))}
}

/* ---------- importa elenco ----------
   file: {app:'achepunto-elenco', date, items:[{t titolo, y anno, k tv|movie, s done|par|p|todo|?, p quota vista, f [cartelle]}]} */
let IMP=null;
const flat=x=>String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const isDay=d=>/^\d{4}-\d\d-\d\d$/.test(d||'');
function startImport(d){
  const items=d.items.filter(i=>i&&typeof i.t==='string'&&(i.k==='tv'||i.k==='movie')).slice(0,3000).map(i=>({t:i.t,y:+i.y||0,k:i.k,s:['done','par','p','todo','?'].includes(i.s)?i.s:'todo',p:Math.min(1,Math.max(0,+i.p||0)),f:Array.isArray(i.f)?i.f.filter(x=>typeof x==='string'):[],chk:!!i.c,hit:null,sure:false,skip:false,err:''}));
  if(!items.length)return toast('L\'elenco è vuoto');
  if(!S.key)return toast('Prima collega il catalogo TMDB');
  IMP={items,date:isDay(d.date)&&d.date<today()?d.date:today(),lists:'',step:'find',n:0,bad:0};U.tab='imp';U.grp=null;render();findAll();
}
async function pool(l,n,fn){const q=[...l];await Promise.all(Array.from({length:n},async()=>{while(q.length)await fn(q.shift())}))}
const lookup=async(k,q,y)=>(await api('/search/'+k,{query:q,include_adult:'false',...(y&&{[k==='tv'?'first_air_date_year':'year']:y})})).results.map(x=>({...norm(x,k),orig:x.original_title||x.original_name||''}));
async function match(i){
  i.err='';
  try{
    let l=i.y?await lookup(i.k,i.t,i.y):[];const eq=x=>flat(x.title)===flat(i.t)||flat(x.orig)===flat(i.t),yd=x=>i.y&&x.year?Math.abs(x.year-i.y):9;
    if(!l.some(x=>yd(x)<=1))l=[...l,...await lookup(i.k,i.t)];
    const best=l.map((x,n)=>({x,v:(eq(x)?3:0)+(yd(x)===0?3:yd(x)===1?2:0)-Math.min(n,20)/20})).sort((a,b)=>b.v-a.v)[0];
    i.hit=best?best.x:null;i.sure=!!best&&best.v>2.9&&!i.chk;
  }catch(e){i.hit=null;i.err=e.message}
}
function progress(txt){const el=$('#impn');if(el&&IMP){el.textContent=txt;$('#impb').style.width=IMP.n/IMP.tot*100+'%'}}
async function findAll(){
  const I=IMP;I.tot=I.items.length;I.n=0;
  await pool(I.items,5,async i=>{if(IMP!==I)return;await match(i);I.n++;progress(I.n+' di '+I.tot)});
  if(IMP!==I)return;I.step='check';if(U.tab==='imp')render();
}
const DOES={done:'Vista tutta',par:'In pari',todo:'Da vedere'};
const does=i=>i.k==='movie'?(i.s==='?'?'Solo nelle liste':i.s==='todo'?'Da vedere':'Visto'):i.s==='p'?'Vista circa al '+Math.round(i.p*100)+'%':DOES[i.s]||'Da vedere';
const impRow=(i,n)=>`<div class="it ${i.skip?'off':''}">${i.hit?poster(i.hit,154):'<span class="po t" style="background:#273036">?</span>'}<span><h3>${esc(i.hit?i.hit.title:i.t)}</h3><span class="small mut">${i.hit?esc(i.hit.year)+' · ':''}${does(i)}${i.hit&&flat(i.hit.title)!==flat(i.t)?'<br>Cercato: '+esc(i.t):''}${i.err?'<br>'+esc(i.err):!i.hit?'<br>Non trovato':''}</span><br><button class="lk" data-act="impfix" data-v="${n}">${i.hit?'Non è questo':'Cerca a mano'}</button></span><button class="tick ${i.skip||!i.hit?'':'on'}" data-act="impskip" data-v="${n}" aria-pressed="${!i.skip}" aria-label="Importa ${esc(i.t)}" ${i.hit?'':'disabled'}>${CHECK}</button></div>`;
VIEW.imp=v=>{
  const I=IMP;if(!I){U.tab='me';return render()}
  if(I.step!=='check'){v.innerHTML=`<h2>${I.step==='find'?'Cerco i titoli nel catalogo':'Aggiungo alla raccolta'}</h2><p class="mut" id="impn">${I.n} di ${I.tot}</p><div class="hb"><i id="impb" style="width:${I.n/I.tot*100}%;transition:width .2s"></i></div><p class="note">Lascia aperta questa pagina finché non ha finito.</p>`;return}
  const all=I.items.map((x,n)=>[x,n]),chk=all.filter(([x])=>!x.sure),ok=all.filter(([x])=>x.sure),n=I.items.filter(x=>x.hit&&!x.skip).length,q=I.items.filter(x=>x.k==='movie'&&x.s==='?'&&x.hit&&!x.skip).length;
  v.innerHTML=`<h2>Controlla l'elenco</h2><p>${pl(I.items.length,'titolo letto','titoli letti')}. Quello che hai già in raccolta non viene toccato: si aggiungono solo le parti mancanti.</p>
  <label class="field">Le schermate sono di circa<input type="date" id="impdate" data-ch="impdate" max="${today()}" value="${I.date}"></label><p class="small mut" style="margin-top:6px">Gli episodi usciti dopo questa data resteranno da vedere.</p>
  ${q?`<p class="field">${pl(q,'film compare','film compaiono')} solo nelle tue liste. Come li segno?</p><div class="row" style="margin-top:8px"><button class="chip ${I.lists==='done'?'on':''}" data-act="implist" data-v="done">Già visti</button><button class="chip ${I.lists==='todo'?'on':''}" data-act="implist" data-v="todo">Da vedere</button></div>`:''}
  ${chk.length?`<h2>Da controllare (${chk.length})</h2>${chk.map(([x,k])=>impRow(x,k)).join('')}`:''}
  <h2>Riconosciuti (${ok.length})</h2>${ok.map(([x,k])=>impRow(x,k)).join('')}
  <div class="impgo"><button class="btn" data-act="impgo">Aggiungi ${pl(n,'titolo','titoli')}</button><button class="btn g" data-act="impno">Annulla</button></div>`;
};
/* episodi usciti fino a una certa data */
async function keysUntil(d,date){
  const m=d.meta,t={...m,eps:{}};if(d.lastAir&&d.lastAir<=date)return airedKeys(t);
  const st=d.starts.filter(x=>x.n>0&&x.d&&x.d<=date).map(x=>x.n),last=st.length?Math.max(...st):0,out=[];
  for(const x of m.seasons){if(x.n>last)continue;if(x.n<last)for(let e=1;e<=x.c;e++)out.push(x.n+'x'+e);else for(const e of await season(m.id,x.n))if(e.d&&e.d<=date)out.push(x.n+'x'+e.e)}
  return out;
}
async function addOne(i,I){
  const d=await details(i.k,i.hit.id),k=i.k+'_'+i.hit.id;let keys=[];
  if(i.k==='tv'&&i.s!=='todo'&&i.s!=='?'){keys=await keysUntil(d,I.date);if(i.s==='p'&&keys.length>1)keys=keys.slice(0,Math.min(keys.length-1,Math.max(1,Math.round(i.p*keys.length))))}
  const t=S.titles[k]||clean(newTitle(d.meta));
  if(i.k==='tv')for(const e of keys)if(!(e in t.eps))t.eps[e]=0;
  if(i.k==='movie'&&t.seen==null&&(i.s==='done'||i.s==='?'&&I.lists==='done'))t.seen=0;
  t.fold=[...new Set([...(t.fold||[]),...i.f.map(n=>I.ids[n])])];save(t);
}
async function runImport(){
  const I=IMP,l=I.items.filter(i=>i.hit&&!i.skip);I.step='add';I.n=0;I.tot=l.length;I.ids={};
  const names=[...new Set(l.flatMap(i=>i.f))];names.forEach((n,x)=>{let f=S.folders.find(z=>z.name===n);if(!f){f={id:'c'+Date.now().toString(36)+x,name:n};S.folders=[...S.folders,f]}I.ids[n]=f.id});
  if(names.length)saveSettings();render();
  const user=S.user;
  await pool(l,4,async i=>{if(S.user!==user)return;try{await addOne(i,I);i.ok=true}catch(e){i.sure=false;i.err='Non aggiunto: '+e.message}I.n++;progress(I.n+' di '+I.tot)});
  const left=I.items.filter(i=>!i.ok&&!i.skip);
  if(left.length){I.items=left;I.step='check';toast(pl(l.length-l.filter(i=>!i.ok).length,'titolo aggiunto','titoli aggiunti')+'. Restano questi.');U.tab='imp';return render()}
  IMP=null;U.tab='lib';U.lv='all';U.lf='all';U.lt='tv';render();toast('Fatto: '+pl(l.length,'titolo aggiunto','titoli aggiunti'));
}
let fixT;
function openFix(n){
  const i=IMP.items[n];
  $('#ask').innerHTML=`<div role="dialog" aria-modal="true"><h3>Qual è quello giusto?</h3><input id="fixq" type="search" autocomplete="off" aria-label="Titolo" value="${esc(i.t)}"><div id="fixr" class="fix"></div><button class="btn g" data-act="ask">Annulla</button></div>`;$('#ask').hidden=false;
  const go=async()=>{const q=$('#fixq').value.trim(),el=$('#fixr');if(!q)return;el.innerHTML='<p class="mut">Cerco…</p>';
    try{const l=(await lookup(i.k,q)).slice(0,12);if(!$('#fixq')||$('#fixq').value.trim()!==q)return;i.opt=l;el.innerHTML=l.map((x,m)=>`<button class="gr" data-act="imppick" data-k="${n}" data-v="${m}">${''}<span><h3>${esc(x.title)}</h3><span class="small mut">${esc(x.year)}${x.orig&&x.orig!==x.title?' · '+esc(x.orig):''}</span></span><span class="fan">${poster(x,154)}</span></button>`).join('')||'<p class="mut">Nessun risultato.</p>'}catch(e){el.innerHTML=`<p class="mut">${esc(e.message)}</p>`}};
  $('#fixq').addEventListener('input',()=>{clearTimeout(fixT);fixT=setTimeout(go,400)});go();
}

/* ---------- voti della critica e del pubblico ----------
   TMDB arriva col catalogo; IMDb, Rotten Tomatoes e Metacritic da OMDb, con una chiave a parte */
const OM=new Map();
async function omdb(id,key=S.omdb){
  if(!/^tt\d+$/.test(id)||!key)return null;if(OM.has(id))return OM.get(id);
  const c=JSON.parse(store.get('achepunto:om')||'{}'),o=c[id];if(o&&Date.now()-o.t<14*864e5){OM.set(id,o.v);return o.v}
  const u=new URL('https://www.omdbapi.com/');u.searchParams.set('i',id);u.searchParams.set('apikey',key);
  let r,d;try{r=await fetch(u);d=await r.json()}catch(e){throw new Error('Voti di IMDb non raggiungibili.')}
  if(r.status===401||/api key/i.test(d.Error||''))throw new Error(/limit/i.test(d.Error||'')?'Limite giornaliero dei voti raggiunto: tornano domani.':'La chiave OMDb non è valida o non è ancora attivata.');
  const g=n=>((d.Ratings||[]).find(x=>x.Source===n)||{}).Value||'',ok=x=>x&&x!=='N/A'?x:'';
  const v=d.Response==='False'?{}:{imdb:ok(d.imdbRating),n:ok(d.imdbVotes),rt:ok(g('Rotten Tomatoes')),mc:ok(d.Metascore)};
  OM.set(id,v);c[id]={t:Date.now(),v};const ks=Object.keys(c);if(ks.length>600)for(const k of ks.sort((a,b)=>c[a].t-c[b].t).slice(0,200))delete c[k];store.set('achepunto:om',JSON.stringify(c));return v;
}
const it1=x=>String(x).replace('.',',');
function votesBox(c){
  const v=c.d&&c.d.votes;if(!v)return'';const o=c.om||{},b=(n,x,of,sub)=>`<div class="vt"><b>${esc(x)}<small>${of}</small></b><span>${n}</span>${sub?`<span class="mut">${esc(sub)}</span>`:''}</div>`,l=[];
  if(o.imdb)l.push(b('IMDb',it1(o.imdb),'/10',o.n?o.n.replace(/,/g,'.')+' voti':''));
  if(o.rt)l.push(b('Rotten Tomatoes',o.rt.replace('%',''),'%','critica'));
  if(o.mc)l.push(b('Metacritic',o.mc,'/100','critica'));
  if(v.n>=5)l.push(b('TMDB',it1(v.avg.toFixed(1)),'/10',v.n.toLocaleString('it-IT')+' voti'));
  return l.length||c.omErr?`<h2>Cosa ne pensano gli altri</h2><div class="vts">${l.join('')}</div>${c.omErr?`<p class="small mut" style="margin-top:8px">${esc(c.omErr)}</p>`:''}`:'';
}
const omBox=()=>`<h2>Voti di IMDb e Rotten Tomatoes</h2><p>Nelle schede c'è già il voto di TMDB. Con una chiave gratuita di OMDb si aggiungono IMDb, Rotten Tomatoes e Metacritic.</p><label class="field">Chiave OMDb<input id="omkey" type="password" value="${esc(S.omdb)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label><div class="row"><button class="btn g" data-act="saveom">Salva chiave</button></div><p class="small mut" style="margin-top:12px">Si chiede su <a href="https://www.omdbapi.com/apikey.aspx" target="_blank" rel="noopener">omdbapi.com</a>: arriva per email e va attivata dal link che contiene.</p>`;

/* ---------- scheda ---------- */
let CUR=null,noteT;
const cur=()=>CUR&&S.titles[CUR.k];
async function openDetail(k){
  const i=k.indexOf('_'),type=k.slice(0,i),id=+k.slice(i+1),c=CUR={k,type,id,d:null,err:null,open:new Set(),eps:{}};
  const t=S.titles[k];if(t&&type==='tv'){const n=info(t).next;if(n)openSeason(n.s,true)}
  const was=$('#sheet').hidden;$('#sheet').hidden=false;document.body.style.overflow='hidden';
  if(was)try{history.pushState({sheet:1},'')}catch(e){}
  drawDetail();$('#panel').scrollTop=0;$('#panel').focus({preventScroll:true});
  try{const d=await details(type,id);if(CUR!==c)return;c.d=d;if(S.titles[k])applyMeta(k,d.meta)}catch(e){if(CUR!==c)return;c.err=e}
  if(document.activeElement&&document.activeElement.id==='note')return;
  drawDetail();
  const im=c.d&&c.d.votes&&c.d.votes.imdb;
  if(im&&S.omdb){try{c.om=await omdb(im)}catch(e){c.omErr=e.message}const a=document.activeElement;if(CUR===c&&!(a&&/^(TEXTAREA|INPUT)$/.test(a.tagName)))drawDetail()}
}
function hideSheet(){flushNote();flushPos();CUR=null;$('#sheet').hidden=true;document.body.style.overflow='';if(U.tab==='find')drawFind();else render(true)}
function closeSheet(){if(history.state&&history.state.sheet)history.back();else hideSheet()}
addEventListener('popstate',()=>{if(!$('#sheet').hidden)hideSheet();else if(U.grp){U.grp=null;U.pick=false;if(U.tab==='lib')render()}else if(SUB[U.tab]){U.tab=SUB[U.tab];render()}});
async function openSeason(n,quiet){const c=CUR;c.open.add(n);if(!c.eps[n])try{c.eps[n]=await season(c.id,n)}catch(e){c.eps[n]=[]}if(CUR===c&&!quiet)drawDetail();else if(CUR===c&&c.d)drawDetail()}
function flushPos(){if(!posW)return;clearTimeout(posW);posW=0;const t=cur();if(t)save(t,['pos','posT'])}
function flushNote(){clearTimeout(noteT);const el=$('#note'),t=cur();if(el&&t&&(t.note||'')!==el.value){t.note=el.value;save(t,['note'])}}
function drawDetail(){
  const c=CUR;if(!c)return;flushNote();
  const p=$('#panel'),y=p.scrollTop,t=cur(),m=(c.d&&c.d.meta)||t;
  const X='<button class="x" data-act="close" aria-label="Chiudi">×</button>';
  if(!m){p.innerHTML=X+(c.err?`<div class="empty" style="padding-top:90px">${esc(c.err.message)}</div>`:'<p class="load" style="padding-top:90px">Carico…</p>');return}
  const tv=c.type==='tv',sub=[m.year,(m.genres||[]).slice(0,2).join(', '),tv?pl((m.seasons||[]).length,'stagione','stagioni'):m.run?Math.floor(m.run/60)+'h '+m.run%60+'m':''].filter(Boolean).join(' · ');
  const nr=t?reps(t):0,when1=nr&&t.re[nr-1].w,again=t?`<div class="row"><button class="btn g" data-act="redo">${tv?'L\'ho rivista tutta':'L\'ho rivisto'}</button>${nr?'<button class="btn g" data-act="unredo">Togli una visione</button>':''}</div>${nr?`<p class="small mut" style="margin-top:10px">Vist${tv?'a':'o'} ${nr+1} volte${when1?', l\'ultima '+agoDay(ymd(new Date(when1))).toLowerCase():''}.</p>`:''}`:'';
  let act='';
  if(!t)act=c.d?`<div class="row"><button class="btn" data-act="add">${tv?'Aggiungi alle mie serie':'Voglio vederlo'}</button><button class="btn g" data-act="addseen">${tv?'L\'ho già vista tutta':'L\'ho visto'}</button>${tv?'':'<button class="btn g" data-act="startfilm">L\'ho iniziato</button>'}</div>`:'';
  else if(tv){const i=info(t),st=state(t);
    act=`<div class="note"><b>${label(t)}</b> · ${i.seen} di ${pl(i.total,'episodio','episodi')}${i.next&&i.seen?`<br>Prossimo: ${code(i.next)}`:''}${st==='par'?`<br>${(t.up||[]).some(u=>u.d>today())?'Nuovo episodio: '+when(t.up.find(u=>u.d>today()).d).toLowerCase():'Nessuna data per i nuovi episodi'}`:''}</div>
    <div class="row">${i.next?'<button class="btn" data-act="allseen">Segna tutta come vista</button>':''}<button class="btn g" data-act="stop">${t.stop?'Riprendi la serie':'Smetto di guardarla'}</button></div>${(st==='done'||st==='par')?again:''}`}
  else act=t.seen==null?`<div class="row"><button class="btn" data-act="film">${t.pos>0?'L\'ho finito':'L\'ho visto'}</button></div>${!t.rel||t.rel<=today()?timeline(t):''}`
    :`<div class="row" style="align-items:end"><label class="field" style="margin:0;flex:1">Visto il<input type="date" data-ch="seen" max="${today()}" value="${t.seen?ymd(new Date(t.seen)):''}"></label><button class="btn g" data-act="unfilm">Non l'ho visto</button></div>${again}`;
  const pv=m.prov||[],my=mine(m),ot=pv.filter(x=>!my.includes(x));
  const lg=l=>`<div class="logos">${l.map(x=>`<span class="pv ${S.services.includes(x.i)?'m':''}">${logo(x)}${esc(x.n)}</span>`).join('')}</div>`;
  const where=`<h2>Dove vederlo</h2>${my.length?'<p class="small mut">Nei tuoi abbonamenti</p>'+lg(my):''}${ot.length?`<p class="small mut" style="margin-top:12px">${my.length?'Anche su':'Incluso o gratis su'}</p>`+lg(ot):''}${c.d&&c.d.rent.length?'<p class="small mut" style="margin-top:12px">Noleggio o acquisto</p>'+lg(c.d.rent):''}${!pv.length&&c.d&&!c.d.rent.length?'<p class="mut">Al momento non risulta in streaming in Italia.</p>':''}${c.d&&c.d.link?`<p class="small" style="margin-top:10px"><a href="${esc(c.d.link)}" target="_blank" rel="noopener">Vedi le offerte</a></p>`:''}`;
  const vote=t?`<h2>Il tuo voto</h2><div class="stars">${[1,2,3,4,5].map(n=>`<button class="${t.rating>=n?'on':''}" data-act="rate" data-v="${n}" aria-label="${n} su 5" aria-pressed="${t.rating===n}">★</button>`).join('')}</div><label class="field">Note<textarea id="note" rows="3" placeholder="Cosa ne pensi, con chi l'hai visto…">${esc(t.note||'')}</textarea></label>`:'';
  const who=(k,x)=>{const v=KIND[k].f(m);return v.length?`<p class="small mut" style="margin-top:12px">${x}</p><div class="logos">${v.map(z=>t?`<button class="pv p" data-act="goto" data-k="${k}" data-v="${esc(z)}">${esc(KIND[k].l(z))}</button>`:`<span class="pv p">${esc(KIND[k].l(z))}</span>`).join('')}</div>`:''};
  const people=who('dir',tv?'Creata da':'Regia')+who('cast','Con')+who('nat','Nazione'),cards=people?`<h2>Chi e dove</h2>${people}`:'';
  const folds=t?`<h2>Cartelle</h2><div class="logos">${S.folders.map(f=>{const on=(t.fold||[]).includes(f.id);return`<button class="pv p ${on?'m':''}" aria-pressed="${on}" data-act="fold" data-v="${f.id}">${on?'✓ ':''}${esc(f.name)}</button>`}).join('')}<button class="pv p" data-act="foldnew">+ Nuova cartella</button></div>`:'';
  const T=t||{...m,eps:{}},eps=tv?`<h2>Episodi</h2>${(m.seasons||[]).map(s=>{const a=airedIn(T,s),n=Array.from({length:s.c},(_,i)=>s.n+'x'+(i+1)).filter(k=>k in T.eps).length,l=c.eps[s.n];
    return`<details data-s="${s.n}" ${c.open.has(s.n)?'open':''}><summary>Stagione ${s.n}<span>${a?(t?n+' di '+s.c:pl(s.c,'episodio','episodi')):'non ancora uscita'}</span></summary>${!c.open.has(s.n)?'':!l?'<p class="load">Carico…</p>':
      (t&&a?`<button class="btn g" style="width:100%" data-act="season" data-v="${s.n}">${n>=a?'Togli tutta la stagione':'Segna tutta la stagione'}</button>`:'')+Array.from({length:s.c},(_,i)=>{const e=i+1,x=l[i]||{},on=(s.n+'x'+e)in T.eps,ok=e<=a;return`<button class="ep" data-act="ep" data-v="${s.n}x${e}" ${ok&&t?'':'disabled'} aria-pressed="${on}"><b>${e}</b><span>${esc(x.name||'Episodio '+e)}${ok?'':`<br><span class="small">${x.d?'Esce: '+when(x.d).toLowerCase():'Data da definire'}</span>`}</span>${ok&&t?`<span class="tick ${on?'on':''}">${CHECK}</span>`:''}</button>`}).join('')}</details>`}).join('')}`:'';
  p.innerHTML=X+`<div class="hd">${poster(m)}<div><h1>${esc(m.title)}</h1><p>${esc(sub)}</p></div></div><div class="bd">${c.err?`<p class="note">${esc(c.err.message)} Vedi i dati già salvati.</p>`:''}${act}${where}${votesBox(c)}${palBox(c.k)}${eps}${vote}${folds}${c.d&&c.d.over?`<h2>Trama</h2><p>${esc(c.d.over)}</p>`:''}${cards}${t?`<div class="row" style="margin-top:30px"><button class="btn g" data-act="rm">Elimina dalla raccolta</button></div>`:''}</div>`;
  p.scrollTop=y;
}
document.addEventListener('toggle',e=>{const d=e.target;if(!CUR||!d.dataset||!d.dataset.s)return;const n=+d.dataset.s;if(d.open&&!CUR.open.has(n))openSeason(n);else if(!d.open)CUR.open.delete(n)},true);

/* ---------- azioni ---------- */
function newTitle(m){return{...m,eps:m.type==='tv'?{}:undefined,seen:m.type==='movie'?null:undefined,stop:false,rating:0,note:'',fold:[],added:Date.now()}}
function clean(t){for(const k in t)if(t[k]===undefined)delete t[k];return t}
const airedKeys=(t,only)=>(t.seasons||[]).filter(s=>!only||s.n===only).flatMap(s=>Array.from({length:airedIn(t,s)},(_,i)=>s.n+'x'+(i+1)));
function mark(t,keys,w){for(const k of keys)if(!(k in t.eps))t.eps[k]=w;t.stop=false;save(t,['eps','stop'])}
const whenAsk=(title,fn)=>ask(title,[['Adesso',()=>fn(Date.now())],['In passato',()=>fn(0)]]);
function after(){if(CUR)drawDetail();else render(true)}
const ACT={
tab(v){U.tab=v;U.tidy=false;U.pq='';U.grp=null;U.pick=false;findErr=null;render()},
color(v){S.color=v;paint();saveSettings();render(true)},
paltab(v){P.tab=v;render(true)},palsel(v){palStop();P.id=v;ensureTog();render()},pallt(v){P.lt=v;drawPal()},palmore(){P.max=(P.max||90)+90;drawPal()},
palretry(){P.err='';if(P.stop)P.stop();P.stop=null;render(true)},
tipdel(k){const x=S.inbox[k];delete S.inbox[k];Cloud.delTip(k).catch(()=>{if(x)S.inbox[k]=x});render(true)},
async invnew(b,el){el.disabled=true;const c=newCode();try{await slow(Cloud.makeInvite(c,{name:firstName(),exp:Date.now()+864e5}));store.set('achepunto:inv',c);P.asked=false;followInvite();render(true)}catch(e){el.disabled=false;palErr(e)}},
invcopy(){const t='Colleghiamo le nostre app «A che punto ero?». Apri '+location.origin+location.pathname+' , tocca l\'icona con le due persone in alto e scrivi questo codice: '+show(P.inv);navigator.clipboard.writeText(t).then(()=>toast('Copiato: ora incollalo in un messaggio'),()=>toast('Non riesco a copiare: scrivi il codice a mano'))},
invdel(){endInvite(true)},
async invuse(b,el){const c=$('#incode').value.toUpperCase().replace(/[^A-Z0-9]/g,'');if(c.length!==8)return toast('Il codice ha 8 caratteri');el.disabled=true;
  try{const x=await slow(Cloud.getInvite(c));el.disabled=false;if(!x||x.exp<Date.now()||x.by)return toast('Codice non valido o scaduto: fattene dare uno nuovo');if(x.from===S.user.uid)return toast('Questo è il tuo codice: va usato dall\'altra persona');
    const name=String(x.name||'').slice(0,40)||'L\'altra persona';
    ask('Collegarti a '+name+'? '+WHAT,[['Collega '+name,async()=>{try{await slow(Cloud.addFriend(x.from,{name,t:Date.now()}));try{await slow(Cloud.acceptInvite(c,firstName()))}catch(e){Cloud.delFriend(x.from).catch(()=>{});throw e}P.id=x.from;render();toast('Fatto! Ora '+name+' deve confermare dalla sua app')}catch(e){palErr(e)}}]]);
  }catch(e){el.disabled=false;palErr(e)}},
unlink(id){const f=pals().find(x=>x.id===id);if(!f)return;ask('Scollegarti da '+f.name+'? Non vedrà più la tua raccolta e tu non vedrai più la sua.',[['Scollega',()=>{palStop();delete S.friends[id];Cloud.delFriend(id).catch(palErr);render()}]])},
tog(){const k=CUR.k,m=(CUR.d&&CUR.d.meta)||S.titles[k]||(P.titles||{})[k],f=pal(),x=S.tog[k];if(!m)return;if(x&&!x.done)putTog(k,null,'Tolto dalla lista insieme');else putTog(k,togItem(m),'Aggiunto: lo vede anche '+f.name)},
togdel(k){const x=S.tog[k];putTog(k,null);toast('Tolto dalla lista','Annulla',()=>putTog(k,x))},
togretry(){S.togErr='';togId='';render(true)},
togdone(k){const x=S.tog[k];if(!x)return;const go=async all=>{try{const t=await mineNow(k,Date.now(),all);if(x.type==='movie'||all)save(t);putTog(k,{...x,done:Date.now(),doneBy:S.user.uid},'Segnato come visto insieme')}catch(e){toast(e.message)}};
  if(x.type==='movie')return go();ask('Avete finito la serie?',[['Sì, segna tutta come vista',()=>go(true)],['Sì, i miei episodi vanno già bene',()=>go(false)]])},
async togme(k){const x=S.tog[k];if(!x)return;try{const t=await mineNow(k,x.done,true);save(t);after();toast('Segnato anche per te')}catch(e){toast(e.message)}},
async togeps(k){const l=behind(k),b=(P.titles||{})[k];if(!l.length)return;try{const t=await mineNow(k,0,false),old={...t.eps},was=!!S.titles[k];for(const e of l)t.eps[e]=b.eps[e];save(t);after();toast(pl(l.length,'episodio segnato','episodi segnati'),'Annulla',()=>{if(!was)remove(k);else{t.eps=old;save(t,['eps'])}after()})}catch(e){toast(e.message)}},
togpick(){Object.assign(U.tn,{src:'tog',time:0,k:'',pick:null,err:null,none:false,shown:[]});U.tab='tonight';render()},
async share(){const f=RC.file;if(!f)return;try{if(navigator.canShare&&navigator.canShare({files:[f]}))await navigator.share({files:[f]});else ACT.dl()}catch(e){if(e.name!=='AbortError')ACT.dl()}},
dl(){if(!RC.url)return;const a=document.createElement('a');a.href=RC.url;a.download=RC.file.name;document.body.append(a);a.click();a.remove()},
tell(){const f=pal(),k=CUR.k,m=(CUR.d&&CUR.d.meta)||S.titles[k]||(P.titles||{})[k];if(!f||!m)return;
  $('#ask').innerHTML=`<div role="dialog" aria-modal="true"><h3>Consiglia «${esc(m.title)}» a ${esc(f.name)}</h3><textarea id="tellmsg" rows="3" maxlength="300" aria-label="Messaggio" placeholder="Aggiungi un messaggio, se vuoi"></textarea><button class="btn" data-act="tellgo">Invia</button><button class="btn g" data-act="ask">Annulla</button></div>`;$('#ask').hidden=false;$('#tellmsg').focus();
  askF=[async()=>{const msg=$('#tellmsg').value.trim().slice(0,300);$('#ask').hidden=true;try{await slow(Cloud.sendTip(f.id,(S.user.uid+'_'+k).slice(0,200),{type:m.type,id:m.id,title:String(m.title).slice(0,300),year:m.year||'',poster:m.poster||null,msg,t:Date.now()}));toast('Inviato a '+f.name)}catch(e){palErr(e)}}]},
tellgo(){askF[0]()},
ded(){const d=dedToday();if(d)showDed(d)},dedx(){const e=$('#ded');if(e)e.remove()},
sub(v){U.tab=v;if(v==='recap'){RC.y=null}if(v==='pal')P.err='';if(v==='tonight')Object.assign(U.tn,{pick:null,err:null,none:false,shown:[]});try{history.pushState({sub:1},'')}catch(e){}render()},
unsub(){if(history.state&&history.state.sub)history.back();else{U.tab=SUB[U.tab]||'now';render()}},
tn(v,b){const n=U.tn,k=b.dataset.k;n[k]=k==='time'?+v:k==='mine'?!n.mine:v;n.shown=[];rollTonight()},
again(){rollTonight()},tipk(v){U.tipk=v;render(true)},
tipmine(){U.tipmine=!U.tipmine;drawTips()},
nope(v){S.nope=[...S.nope.filter(x=>x!==v),v].slice(-600);saveSettings();REC=REC&&REC.filter(x=>x.type+'_'+x.id!==v);U.tab==='tips'?render(true):drawFind();toast('Non te lo consiglio più','Annulla',()=>{S.nope=S.nope.filter(x=>x!==v);saveSettings();REC=null;U.tab==='tips'?render(true):drawFind()})},
retips(){REC=null;recErr=null;U.tab==='tips'?render(true):drawFind()},
pushon(b,el){el.disabled=true;pushOn().catch(e=>toast(e.message||'Non riesco ad attivare gli avvisi')).finally(()=>render(true))},
pushoff(){pushOff().catch(()=>{}).finally(()=>render(true))},
async pushtest(){try{const g=await navigator.serviceWorker.ready;await g.showNotification('Gli avvisi funzionano',{body:'Quando esce un nuovo episodio lo saprai così.',icon:'logo-192.png',badge:'badge.png',tag:'prova'})}catch(e){toast('Il telefono non mostra avvisi: controlla i permessi')}},
lv(v){U.lv=v;U.tidy=false;U.lq='';render()},kind(v){U.kind=v;U.lq='';render(true)},
grp(v,b){enter(b.dataset.k,v)},ungrp:leaveGroup,
goto(v,b){const k=b.dataset.k;hideSheet();U.lq='';enter(k,v,!!(history.state&&history.state.sheet))},
name(){const n=$('#fname').value.trim();if(!n)return $('#fname').focus();$('#ask').hidden=true;askF[0](n)},
tidy(){U.tidy=!U.tidy;render()},gt(v){U.gt=v;render(true)},
foldsort(v){const g=groups('fold'),n=f=>(g.get(f.id)||[]).length;S.folders=[...S.folders].sort(v==='az'?(a,b)=>a.name.localeCompare(b.name,'it'):(a,b)=>n(b)-n(a)||a.name.localeCompare(b.name,'it'));saveSettings();render(true)},
foldmove(v,b){const a=[...S.folders],n=a.findIndex(f=>f.id===v),m=n+ +b.dataset.d;if(n<0||m<0||m>=a.length)return;[a[n],a[m]]=[a[m],a[n]];S.folders=a;saveSettings();render(true);const q=d=>$(`[data-act=foldmove][data-v="${v}"][data-d="${d}"]:not([disabled])`),e=q(b.dataset.d)||q(-b.dataset.d);e&&e.focus({preventScroll:true})},
newfold(){newFolder(f=>{enter('fold',f.id);U.pick=Object.keys(S.titles).length>0;render()})},
foldnew(){const id=CUR.k;newFolder(f=>{const t=S.titles[id];if(t)setFold(t,f.id,true);after()})},
fold(id){const t=cur();setFold(t,id,!(t.fold||[]).includes(id));drawDetail()},
pick(){U.pick=!U.pick;render()},
topick(k){const t=S.titles[k],id=U.grp.v;setFold(t,id,!(t.fold||[]).includes(id));render(true)},
renfold(){const f=S.folders.find(x=>x.id===U.grp.v);askName('Rinomina la cartella',f.name,n=>{S.folders=S.folders.map(x=>x.id===f.id?{...x,name:n}:x);saveSettings();render(true)})},
delfold(){const id=U.grp.v;ask('Eliminare la cartella? I titoli restano nella raccolta.',[['Elimina',()=>{S.folders=S.folders.filter(x=>x.id!==id);saveSettings();for(const t of Object.values(S.titles))if((t.fold||[]).includes(id))setFold(t,id,false);leaveGroup()}]])},
open:openDetail,close:closeSheet,
toast(){$('#toast').classList.remove('on');tact&&tact()},
ask(v){$('#ask').hidden=true;if(v!=null)askF[+v]()},
tick(v){const i=v.lastIndexOf(':'),k=v.slice(0,i),e=v.slice(i+1),t=S.titles[k];mark(t,[e],Date.now());after();const d=state(t);
  toast(d==='done'?t.title+': finita!':d==='par'?'Sei in pari con '+t.title:'Segnato '+code({s:e.split('x')[0],e:e.split('x')[1]}),'Annulla',()=>{const z=S.titles[k];if(z){delete z.eps[e];save(z,['eps']);after()}})},
ep(k){const t=cur();if(k in t.eps){delete t.eps[k];save(t,['eps']);return drawDetail()}
  const all=airedKeys(t),prev=all.slice(0,all.indexOf(k)).filter(x=>!(x in t.eps)),id=kOf(t);mark(t,[k],Date.now());drawDetail();
  if(prev.length)toast('Episodio segnato','Anche '+(prev.length===1?'il precedente':'i '+prev.length+' prima'),()=>whenAsk('Quando li hai visti?',w=>{const z=S.titles[id];if(z){mark(z,prev,w);after()}}))},
season(n){const t=cur(),ks=airedKeys(t,+n);if(ks.every(k=>k in t.eps)){for(const k of ks)delete t.eps[k];save(t,['eps']);return drawDetail()}whenAsk('Quando hai visto la stagione '+n+'?',w=>{mark(t,ks,w);after()})},
allseen(){const t=cur();whenAsk('Quando l\'hai vista?',w=>{mark(t,airedKeys(t),w);after()})},
add(){save(clean(newTitle(CUR.d.meta)));const n=CUR.type==='tv'&&info(cur()).next;if(n)openSeason(n.s);drawDetail();toast(CUR.type==='tv'?'Aggiunta: ora segna a che punto sei':'Aggiunto ai film da vedere')},
addseen(){const m=CUR.d.meta;whenAsk('Quando?',w=>{const t=clean(newTitle(m));if(t.type==='tv')for(const k of airedKeys(t))t.eps[k]=w;else t.seen=w;save(t);after()})},
film(){const t=cur();if(t.pos>0)return ACT.endfilm(kOf(t));whenAsk('Quando l\'hai visto?',w=>{t.seen=w;t.pos=0;save(t,['seen','pos']);after()})},
endfilm(k){const t=S.titles[k];if(!t)return;clearTimeout(posW);const o=[t.pos,t.posT];t.seen=Date.now();t.pos=0;t.posT=0;save(t,['seen','pos','posT']);after();toast(t.title+': finito!','Annulla',()=>{const z=S.titles[k];if(!z)return;z.seen=null;[z.pos,z.posT]=o;save(z,['seen','pos','posT']);after()})},
startfilm(){save(clean(newTitle(CUR.d.meta)));drawDetail();const e=$('#pos');if(e)e.scrollIntoView({block:'center'});toast('Aggiunto: segna a che minuto sei')},
nudge(v){const e=$('#pos');if(e)setPos(+e.value+ +v)},
unfilm(){const t=cur();t.seen=null;t.re=[];save(t,['seen','re']);drawDetail()},
redo(){const t=cur();whenAsk(t.type==='tv'?'Quando l\'hai rivista?':'Quando l\'hai rivisto?',w=>{t.re=[...(t.re||[]),{w,n:t.type==='tv'?Object.keys(t.eps).length:1}].sort((a,b)=>a.w-b.w).slice(-50);save(t,['re']);after()})},
unredo(){const t=cur();t.re=(t.re||[]).slice(0,-1);save(t,['re']);drawDetail()},
stop(){const t=cur();t.stop=!t.stop;save(t,['stop']);drawDetail()},
rate(v){const t=cur();t.rating=t.rating===+v?0:+v;save(t,['rating']);drawDetail()},
rm(){const t=cur(),k=CUR.k;ask('Eliminare «'+t.title+'» con episodi, voto e note?',[['Elimina',()=>{const el=$('#note');if(el)t.note=el.value;remove(k);if(el)el.remove();closeSheet();toast('Eliminato','Annulla',()=>{save(t);render(true)})}]])},
lt(v){U.lt=v;U.lf='all';render()},lf(v){U.lf=v;render(true)},
year(v){U.year=v==='all'?v:+v;render(U.tab==='recap')},rcagain(){render(true)},
col(v){$('#colinfo').textContent=v},
svcmove(v,b){const d=+b.dataset.d,known=S.services.filter(i=>PL.some(p=>p.i===i)),n=known.indexOf(+v),m=n+d;if(n<0||m<0||m>=known.length)return;
  [known[n],known[m]]=[known[m],known[n]];S.services=[...known,...S.services.filter(i=>!known.includes(i))];saveSettings();drawServices().then(()=>{const same=$(`#so [data-v="${v}"][data-d="${d}"]:not([disabled])`)||$(`#so [data-v="${v}"]:not([disabled])`);same&&same.focus({preventScroll:true})})},
svc(v){const i=+v,a=S.services;S.services=a.includes(i)?a.filter(x=>x!==i):[...a,i];saveSettings();if(U.f.p==='mine'){U.f.p='';U.f.items=null}drawServices()},
plat(v){U.f.p=v==='mine'?v:v?+v:'';findErr=null;U.f.g='';drawPlat();if(U.q.trim())onQ(U.q);else if(U.f.p)browse();else drawFind()},
fk(v){U.f.k=v;U.f.g='';browse()},fhide(){U.f.hide=!U.f.hide;browse()},fmore(b,el){el.textContent='Carico…';browse(!!U.f.items)},
refind(){findErr=null;U.q.trim()?onQ(U.q):drawFind()},
async saveom(b,el){const k=$('#omkey').value.trim();if(!k){S.omdb='';saveSettings();return toast('Chiave tolta')}el.disabled=true;OM.delete('tt0111161');
  try{const c=JSON.parse(store.get('achepunto:om')||'{}');delete c.tt0111161;store.set('achepunto:om',JSON.stringify(c));await omdb('tt0111161',k);S.omdb=k;saveSettings();toast('Voti collegati')}catch(e){toast(e.message)}el.disabled=false},
async savekey(b,el){const k=$('#key').value.trim();if(!k)return toast('Incolla la chiave TMDB');const old=S.key;S.key=k;el.disabled=true;
  try{await api('/configuration');saveSettings();PL=null;U.trend=null;U.f.p='';U.f.items=null;toast('Catalogo collegato');render();refresh()}catch(e){S.key=old;el.disabled=false;toast(e.message)}},
login(){Cloud.signIn().catch(e=>{if(!/popup-closed|cancelled/.test(e.code||''))toast(e.code==='auth/popup-blocked'?'Il browser ha bloccato la finestra di Google: consentila e riprova':e.code==='auth/unauthorized-domain'?'Questo indirizzo va autorizzato in Firebase':'Accesso non riuscito. Riprova.')})},
logout(){ask('Uscire dall\'account?',[['Esci',()=>pushOff().catch(()=>{}).then(()=>Cloud.leave())]])},
demo(){startDemo();render()},
exitdemo(){S.demo=false;S.titles={};S.services=[];S.folders=[];S.nope=[];S.omdb='';S.push=null;S.friends={};S.inbox={};palStop();togStop();REC=null;U.grp=null;seasonCache.clear();PL=null;U.trend=null;U.f.p='';U.f.items=null;U.q='';U.tab='now';if(!cloudOn)Object.assign(S,localState());render()},
export(){const b=new Blob([JSON.stringify({app:'achepunto',v:1,date:today(),services:S.services,folders:S.folders,titles:S.titles},null,1)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='a-che-punto-ero-'+today()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),6e4)},
import(){$('#file').click()},
impskip(n){const i=IMP.items[n];i.skip=!i.skip;render(true)},
implist(v){IMP.lists=v;render(true)},
impfix(n){openFix(+n)},
imppick(m,b){const i=IMP.items[+b.dataset.k];i.hit=i.opt[+m];i.sure=true;i.skip=false;i.err='';$('#ask').hidden=true;render(true)},
impno(){ask('Annullare l\'importazione? Non è stato aggiunto nulla di questi titoli.',[['Annulla l\'importazione',()=>{IMP=null;U.tab='me';render()}]])},
impgo(){const q=IMP.items.some(x=>x.k==='movie'&&x.s==='?'&&x.hit&&!x.skip);if(q&&!IMP.lists){scrollTo(0,0);return toast('Prima scegli come segnare i film delle liste')}if(!IMP.items.some(x=>x.hit&&!x.skip))return toast('Non c\'è niente da aggiungere');runImport()}
};
document.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b&&ACT[b.dataset.act]){e.preventDefault();ACT[b.dataset.act](b.dataset.v,b)}});
document.addEventListener('input',e=>{const t=e.target;if(t.id==='pos')setPos(+t.value);else if(t.dataset.in==='q')onQ(t.value);else if(t.dataset.in==='palq'){P.q=t.value;P.max=0;drawPal()}else if(t.dataset.in==='pq'){U.pq=t.value;drawServices()}else if(t.dataset.in==='lq'){U.lq=t.value;drawLib()}else if(t.id==='note'){clearTimeout(noteT);noteT=setTimeout(flushNote,700)}});
document.addEventListener('change',e=>{const t=e.target,c=t.dataset.ch;if(t.id==='pos'){setPos(+t.value,true);t.blur();return}if(c==='impdate'){if(isDay(t.value)&&t.value<=today())IMP.date=t.value}else if(c==='pallf'||c==='palsort'){P[c==='pallf'?'lf':'sort']=t.value;P.max=0;t.blur();drawPal()}else if(c==='gf'||c==='gs'){U[c]=t.value;if(c==='gs')store.set('achepunto:gs',t.value);t.blur();render(true)}else if(c==='fs'||c==='fg'){U.f[c[1]]=t.value;t.blur();browse()}else if(c==='ls'){U.ls=t.value;drawLib()}else if(c==='seen'){const f=cur();if(!f)return;if(t.value>today()){t.value=today()}f.seen=t.value?parse(t.value).getTime()+432e5:0;save(f,['seen'])}});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='fname'){e.preventDefault();return ACT.name()}if(e.key!=='Escape')return;if($('#ded'))return ACT.dedx();if(!$('#ask').hidden)$('#ask').hidden=true;else if(!$('#sheet').hidden)closeSheet()});
document.addEventListener('visibilitychange',()=>{if(document.hidden){flushNote();flushPos()}else{refresh();dedica()}});
$('#file').addEventListener('change',async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{const d=JSON.parse(await f.text());if(d.app==='achepunto-elenco'&&Array.isArray(d.items))return S.demo?toast('Prima esci dalla prova'):startImport(d);if(d.app!=='achepunto'||!d.titles)throw 0;let n=0;
    for(const k in d.titles){const t=d.titles[k],o=S.titles[k];if(!valid(t)||k!==kOf(t))continue;if(!o||(t.u||0)>(o.u||0)){save(t);n++}}
    const nf=folderList(d.folders).filter(f=>!S.folders.some(x=>x.id===f.id));if(nf.length){S.folders=[...S.folders,...nf];saveSettings()}
    toast(n?pl(n,'titolo importato','titoli importati'):'Era già tutto aggiornato');render(true)}
  catch(x){toast('Questo file non è adatto a questa app')}});
const keyList=a=>Array.isArray(a)?a.filter(x=>typeof x==='string'):[];
const folderList=a=>Array.isArray(a)?a.filter(f=>f&&typeof f.id==='string'&&typeof f.name==='string'):[];
const valid=t=>!!t&&(t.type==='tv'&&!!t.eps&&typeof t.eps==='object'||t.type==='movie')&&Number.isInteger(t.id)&&typeof t.title==='string';

/* ---------- dati di esempio ---------- */
const DP=[{i:8,n:'Netflix',l:null},{i:119,n:'Prime Video',l:null},{i:337,n:'Disney+',l:null},{i:222,n:'RaiPlay',l:null},{i:350,n:'Apple TV+',l:null},{i:1899,n:'HBO Max',l:null}];
const EPN=['Il ritorno','Una vecchia lettera','Sotto la neve','Il testimone','Fuori orario','La cena','Due verità','Acqua alta','Il patto','Senza rete','L\'ultima corsa','A porte chiuse','Casa'];
const DEMO=[
 {id:101,type:'tv',title:'I custodi del faro',year:'2022',g:['Fantasy','Mistero'],run:52,s:[8,8,10],ended:true,p:8,o:'Il faro protegge la costa da cose che non si vedono.'},
 {id:102,type:'tv',title:'Notturno a Napoli',year:'2023',g:['Crime'],run:55,s:[8,8],air:[2,5],next:2,p:222,o:'Un commissario che lavora soltanto di notte.'},
 {id:103,type:'tv',title:'Casa Ferraris',year:'2021',g:['Dramma'],run:48,s:[10,10,8],air:[3,3],next:0,p:1899,o:'Tre generazioni e una fabbrica di famiglia.'},
 {id:104,type:'tv',title:'Startup a Lambrate',year:'2025',g:['Commedia'],run:28,s:[12],ended:true,p:119,o:'Quattro amici e un\'app che non funziona.'},
 {id:105,type:'tv',title:'Ghiaccio sottile',year:'2024',g:['Sport','Dramma'],run:44,s:[6,6],air:[2,6],p:337,o:'Una squadra di hockey di provincia verso la finale.'},
 {id:106,type:'tv',title:'Le stanze di Villa Orsi',year:'2020',g:['Mistero','Dramma'],run:50,s:[6,6,6],ended:true,p:8,o:'Una villa con una stanza per ogni segreto.'},
 {id:107,type:'tv',title:'Il turno di Marta',year:'2026',g:['Commedia','Dramma'],run:32,s:[10],ended:true,p:350,o:'Un pronto soccorso visto dal bancone del bar.'},
 {id:201,type:'movie',title:'Ultimo treno per Bardonecchia',year:'2023',g:['Thriller'],run:104,p:119,o:'Una notte di neve e un treno fermo.'},
 {id:202,type:'movie',title:'Pasta e fantasmi',year:'2024',g:['Animazione','Commedia'],run:92,p:337,o:'Un piccolo fantasma vuole imparare a cucinare.'},
 {id:203,type:'movie',title:'Orbita bassa',year:'2025',g:['Fantascienza'],run:131,p:350,o:'Due astronauti e una stazione che perde quota.'},
 {id:204,type:'movie',title:'La rotta delle lanterne',year:'2027',g:['Avventura'],run:118,p:8,rel:9,o:'Una mappa di lanterne lungo la costa ligure.'}];
const DX={101:[['Elena Tarsi'],['Marco Vannini','Irene Sala'],['GB']],102:[['Ciro Amitrano'],['Dario Esposti','Irene Sala'],['IT']],103:[['Elena Tarsi'],['Lucia Ferrante','Marco Vannini'],['IT']],104:[['Paolo Brivio'],['Tommaso Riva'],['IT']],105:[['Anna Lindgren'],['Nils Berger'],['SE']],106:[['Ciro Amitrano'],['Lucia Ferrante','Dario Esposti'],['IT','FR']],107:[['Paolo Brivio'],['Irene Sala'],['IT']],201:[['Giulia Montaldi'],['Marco Vannini','Tommaso Riva'],['IT']],202:[['Haruka Senda'],['Irene Sala'],['JP']],203:[['Giulia Montaldi'],['Nils Berger'],['FR']],204:[['Haruka Senda'],['Lucia Ferrante'],['JP','IT']]};
function demoMeta(d){
  const m={id:d.id,type:d.type,title:d.title,year:d.year,poster:null,genres:d.g,dir:DX[d.id][0],cast:DX[d.id][1],nat:DX[d.id][2],run:d.run,prov:DP.filter(p=>p.i===d.p),m:Date.now()};
  if(d.type==='movie'){m.rel=d.rel?plus(d.rel):d.year+'-03-01';return m}
  m.seasons=d.s.map((c,i)=>({n:i+1,c}));m.ended=!!d.ended;m.air=d.air?{s:d.air[0],n:d.air[1]}:null;m.up=[];
  if(d.next!=null)for(let e=d.air[1];e<=d.s[d.air[0]-1];e++)m.up.push({s:d.air[0],e,name:EPN[((e-1)*3+d.air[0]*5+d.id)%EPN.length],d:plus(d.next+7*(e-d.air[1]-1))});
  return m;
}
function startDemo(){
  S.demo=true;S.titles={};S.services=[8,222,1899];seasonCache.clear();PL=null;U.trend=null;U.f.p='';U.f.items=null;U.year=null;U.tab='now';
  const day=864e5,now=Date.now(),put=(id,fn)=>{const t=clean(newTitle(demoMeta(DEMO.find(d=>d.id===id))));t.added=now-id*1e6;fn&&fn(t);t.u=now;S.titles[kOf(t)]=t};
  const eps=(n,ago,step,r=0,note='')=>t=>{const all=t.seasons.flatMap(s=>Array.from({length:s.c},(_,i)=>s.n+'x'+(i+1))).slice(0,n);all.forEach((k,i)=>t.eps[k]=now-(ago+(n-1-i)*step)*day);t.rating=r;t.note=note};
  put(101,eps(20,1,4));put(102,eps(11,3,9));put(103,eps(22,8,12,5,'Da vedere solo insieme.'));put(104,eps(5,95,3));put(105,eps(12,30,6,4));put(106,eps(18,140,5,5));put(107);
  const film=(ago,r)=>t=>{t.seen=now-ago*day;t.rating=r};put(201,film(20,4));put(202,film(75,3));put(203);put(204);
  S.folders=[{id:'c1',name:'Da vedere insieme'},{id:'c2',name:'Da rivedere'}];U.grp=null;U.lv='all';
  for(const[k,f]of[['tv_103','c1'],['movie_203','c1'],['tv_107','c1'],['tv_106','c2'],['movie_201','c2'],['tv_103','c2']])S.titles[k].fold.push(f);
}

/* ---------- avvio ---------- */
function localState(){const d=readLocal(),titles={};for(const k in d.titles||{})if(valid(d.titles[k]))titles[k]=d.titles[k];return{titles,key:d.key||'',services:Array.isArray(d.services)?d.services:[],folders:folderList(d.folders),nope:keyList(d.nope),color:d.color||'',omdb:d.omdb||''}}
function dropLocal(...ks){const d=readLocal();for(const k of ks)delete d[k];store.set(LS,JSON.stringify(d))}
function onUser(u){
  Cloud.unwatch();S.user=u;S.sync=null;
  if(!u){S.titles={};S.key='';S.services=[];S.folders=[];S.nope=[];S.omdb='';S.push=null;S.friends={};S.inbox={};palStop();togStop();REC=null;U.grp=null;ready=true;if(CUR)hideSheet();return render()}
  S.demo=false;S.titles={};S.key='';S.services=[];S.folders=[];S.nope=[];S.omdb='';S.push=null;S.friends={};S.inbox={};palStop();togStop();REC=null;U.grp=null;ready=false;render();
  let gotT=false,gotS=false,moved=false,movedS=false;
  const check=()=>{if(gotT&&gotS&&!ready){ready=true;render();refresh();follow();dedica()}};
  Cloud.watch((ch,meta)=>{
    let ext=false;S.sync=meta;
    for(const c of ch){if(c.data===null){if(S.titles[c.k]){delete S.titles[c.k];ext=true}}else if(valid(c.data)&&!(c.mine&&S.titles[c.k])){S.titles[c.k]=c.data;ext=true}}
    /* quello che era salvato solo sul telefono passa nell'account, una volta letto il server */
    if(!meta.cache&&!moved){moved=true;const l=localState();for(const k in l.titles)if(!S.titles[k]||(l.titles[k].u||0)>(S.titles[k].u||0)){save(l.titles[k]);ext=true}dropLocal('titles')}
    if(!meta.cache||ch.length)gotT=true;
    if(ready&&ext)soft();check();
  },(d,cache)=>{
    const was=JSON.stringify(S.folders);if(d){S.key=d.key||'';S.services=d.services||[];S.folders=folderList(d.folders);S.nope=keyList(d.nope);S.color=d.color||'';S.omdb=d.omdb||'';paint()}
    if(!cache&&!movedS){movedS=true;const l=localState();const nf=l.folders.filter(f=>!S.folders.some(x=>x.id===f.id));if(!S.key&&l.key||nf.length){if(!S.key){S.key=l.key;S.services=l.services}S.folders=[...S.folders,...nf];saveSettings()}dropLocal('folders','key','services')}
    if(d||!cache)gotS=true;if(ready&&was!==JSON.stringify(S.folders)){if(U.grp&&U.grp.kind==='fold'&&!S.folders.some(f=>f.id===U.grp.v))U.grp=null;soft()}check();
  },syncErr);
  if(Cloud.watchFriends){
    Cloud.watchFriends(d=>{const a=JSON.stringify(S.friends);S.friends=d;if(a===JSON.stringify(d))return;if(P.id&&!d[P.id]){const inv=P.inv;palStop();P.inv=inv}if(!Object.keys(d).length)togStop();else ensureTog();palButton($('#gear').hidden);if(ready&&U.tab==='pal')soft()});
    Cloud.watchInbox(d=>{S.inbox=d;palButton($('#gear').hidden);if(ready&&U.tab==='pal'&&P.tab==='tips')soft()});followInvite();
  }
  if(Cloud.watchPush)Cloud.watchPush(d=>{const a=S.push&&S.push.vapid;S.push=d;if(d&&d.vapid!==a){if(pushIs())subscribe().catch(()=>{});if(ready&&U.tab==='me')soft()}});
  setTimeout(()=>{if(S.user===u&&!ready){ready=true;render()}},8000);
}
S.color=store.get('achepunto:color')||'';paint();
if(PREVIEW)startDemo();
else if(cloudOn)Cloud.init(window.FIREBASE_CONFIG,onUser,window.FIREBASE_EMULATOR);
else Object.assign(S,localState());
render();
if(!cloudOn){refresh();follow()}
if(DEDP)dedica();
if('serviceWorker'in navigator&&isSecureContext&&!PREVIEW){
  /* controlla gli aggiornamenti all'apertura e ogni volta che si torna sull'app */
  let had=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>document.addEventListener('visibilitychange',()=>{if(!document.hidden)r.update().catch(()=>{})})).catch(()=>{});
  navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&typeof e.data.apri==='string'){GO=e.data.apri;follow()}});
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!had){had=true;return}toast('Nuova versione pronta','Aggiorna',()=>location.reload());clearTimeout(tt)});
}
}
