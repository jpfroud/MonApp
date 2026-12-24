// Maquette jetable du lot 44 : routeur, 120 éditeurs, pannes, puis vérification du journal.
import {spawn,execFileSync} from 'node:child_process';import {randomUUID} from 'node:crypto';import {readFileSync,readdirSync} from 'node:fs';import {fileURLToPath} from 'node:url';import net from 'node:net';import pg from 'pg';import {WebSocket} from 'ws';
const mode=process.argv[2],plan=process.argv[3]??'pannes',arg=Object.fromEntries(process.argv.slice(4).map(x=>x.split('=')));
const N=process.env.CLUSTER??'1';const DB=`postgres://canevif@127.0.0.1:${5543+Number(N)}/canevif`;const wait=ms=>new Promise(r=>setTimeout(r,ms));const now=()=>performance.timeOrigin+performance.now();
const base=Number(N)*2000+(mode==='bus'?20000:21000)+(plan==='pannes'?0:500);const boards=Number(arg.boards??1),people=Number(arg.people??120),rate=Number(arg.rate??2);
const pct=(a,p)=>a.length?Math.round(a.sort((x,y)=>x-y)[Math.ceil(a.length*p)-1]*10)/10:null;const three=a=>`p50 ${pct(a,.5)} · p95 ${pct(a,.95)} · max ${pct(a,1)} ms (${a.length})`;
const pgctl=what=>execFileSync('runuser',['-u','postgres','--','/var/tmp/maquette44/base.sh',what,N],{stdio:'ignore'});
let db=new pg.Client(DB);await db.connect();
await db.query(`DROP TABLE IF EXISTS accounts,leases,operations,objects,members,boards;
 CREATE TABLE boards(id text PRIMARY KEY,revision int NOT NULL);CREATE TABLE members(board text,user_id text,role text,PRIMARY KEY(board,user_id));
 CREATE TABLE objects(board text,id text,payload jsonb,revision int,PRIMARY KEY(board,id)) WITH (fillfactor=70);
 CREATE TABLE operations(board text,revision int,user_id text,op_id text,object text,payload jsonb,PRIMARY KEY(board,revision),UNIQUE(board,user_id,op_id));
 CREATE TABLE accounts(id text PRIMARY KEY,active bool NOT NULL);CREATE TABLE leases(board text PRIMARY KEY,pod text,url text,epoch int,expires timestamptz)`);
await db.query(`INSERT INTO boards SELECT 'b'||i,0 FROM generate_series(0,$1-1) i`,[boards]);
await db.query(`INSERT INTO members SELECT 'b'||(i%$1),'u'||i,'editor' FROM generate_series(0,$2-1) i`,[boards,people]);
await db.query(`INSERT INTO accounts SELECT 'u'||i,true FROM generate_series(0,$1-1) i`,[people]);
await db.query(`INSERT INTO objects SELECT 'b'||b,'o'||i,'{}',0 FROM generate_series(0,$1-1) b,generate_series(0,$2-1) i`,[boards,boards>1?100:2000]);
await db.end();
// --- pods et routeur
const pods=[];let serial=0;
/** Passage vers la base propre à un pod : `coupe` le rend muet dans les deux sens, comme un réseau perdu. */
function passage(port){const pairs=new Set(),p={coupe:false};p.set=v=>{p.coupe=v;for(const [a,b]of pairs)for(const x of[a,b])v?x.pause():x.resume()};
  net.createServer(a=>{const b=net.connect(5543+Number(N),'127.0.0.1');const pair=[a,b];pairs.add(pair);const end=()=>{pairs.delete(pair);a.destroy();b.destroy()};
    a.setNoDelay();b.setNoDelay();a.on('data',d=>b.write(d));b.on('data',d=>a.write(d));for(const x of pair){x.on('error',end);x.on('close',end)}if(p.coupe){a.pause();b.pause()}}).listen(port,'127.0.0.1');return p}
function launch(version){const port=base+serial++;const own=plan==='pannes'?passage(port+100):null;const child=spawn(process.execPath,[fileURLToPath(new URL('./pod.mjs',import.meta.url))],{env:{...process.env,MODE:mode,PORT:port,DB:own?DB.replace(/:\d+\/canevif/,`:${port+100}/canevif`):DB},stdio:['ignore','inherit','inherit','ipc']});
  const p={port,child,own,version,ready:false,gone:false};child.on('exit',()=>{p.gone=true;p.ready=false});pods.push(p);return p}
const probe=async p=>{try{return(await fetch(`http://127.0.0.1:${p.port}/ready`,{signal:AbortSignal.timeout(400)})).ok}catch{return false}};
const route=setInterval(()=>{for(const p of pods)if(!p.gone&&!p.probing){p.probing=true;probe(p).then(ok=>{p.ready=ok&&!p.gone;p.probing=false})}},100);
const stat=async p=>{try{return await(await fetch(`http://127.0.0.1:${p.port}/stats`,{signal:AbortSignal.timeout(800)})).json()}catch{return null}};
const live=()=>pods.filter(p=>p.ready);const readied=async p=>{while(!p.ready)await wait(20)};
const pgCpu=()=>{let t=0;for(const d of readdirSync('/proc'))if(/^\d+$/.test(d))try{if(!readFileSync(`/proc/${d}/cmdline`,'utf8').match(/^postgres|postgresql\/16/))continue;const f=readFileSync(`/proc/${d}/stat`,'utf8').split(') ')[1].split(' ');t+=+f[11]+ +f[12]}catch{}return t/100};
setTimeout(()=>{console.log('DÉLAI DE GARDE',phase);for(const p of pods)p.child.kill('SIGKILL');process.exit(2)},100000).unref();
// --- navigateurs
let phase='départ',writing=false,closing=false;const M={};const m=()=>M[phase]??={ack:[],far:[],pres:[],back:[],closes:0,sent:0,refused:0};
const acked=new Map();const faults={gap:0,twice:0,differs:0};const seen=new Map();const revoked=new Map();
function editor(u,b,pin){const c={u,b,last:0,out:new Map(),down:now(),online:false,heard:now()};
  c.connect=()=>{if(closing||c.stop)return;const l=live().filter(p=>p.port!==pin||live().length<2);if(!l.length)return setTimeout(c.connect,60);const p=l[Math.floor(Math.random()*l.length)];
    const ws=c.ws=new WebSocket(`ws://127.0.0.1:${p.port}/`,{handshakeTimeout:1500});c.port=p.port;ws.on('error',()=>{});
    ws.on('open',()=>ws.send(JSON.stringify({b,u,last:c.last})));
    const take=ops=>{for(const o of ops){if(o.r<=c.last){faults.twice++;continue}if(o.r!==c.last+1)faults.gap++;c.last=o.r;const k=b+':'+o.r;const was=seen.get(k);if(was===undefined)seen.set(k,o.id);else if(was!==o.id)faults.differs++}};
    ws.on('message',d=>{if(c.ws!==ws)return;c.heard=now();const x=JSON.parse(d);
      if(x.t==='joined'){take(x.ops);c.online=true;if(c.down){m().back.push(now()-c.down);c.down=0}for(const[,o]of c.out)ws.send(o.raw)}
      else if(x.t==='ops'){take(x.ops);const t=now();if(Math.random()<.1)for(const o of x.ops)if(o.u!==u&&o.p.at)m().far.push(t-o.p.at)}
      else if(x.t==='p'){if(Math.random()<.02){const t=now();for(const[w,v]of x.p)if(w!==u)m().pres.push(t-v[2])}}
      else if(x.t==='ack'){const o=c.out.get(x.id);acked.set(x.id,{b,r:x.r});if(o){m().ack.push(now()-o.at);c.out.delete(x.id)}}
      else if(x.t==='refused')m().refused++});
    ws.on('close',code=>{if(c.ws!==ws)return;c.online=false;if(closing)return;c.closedAt=now();if(code===4003){c.stop=true;return}if(!c.down){c.down=now();m().closes++}setTimeout(c.connect,40+Math.random()*260)})};
  const period=1000/rate;setTimeout(()=>setInterval(()=>{if(!writing||c.stop||c.mute)return;const id=randomUUID(),raw=JSON.stringify({id,o:'o'+Math.floor(Math.random()*(boards>1?100:2000)),p:{x:Math.random()*9000,y:Math.random()*9000,at:now(),text:'Une note écrite pendant la mesure, de longueur ordinaire.',color:'#fff1aa',w:150,h:132}});c.out.set(id,{at:now(),raw});m().sent++;if(c.online)c.ws.send(raw)},period),Math.random()*period);
  setTimeout(()=>setInterval(()=>{if(writing&&c.online&&!c.stop&&!c.mute)c.ws.send(JSON.stringify({t:'p',v:[Math.round(Math.random()*9000),Math.round(Math.random()*9000),now()]}))},boards>1?500:100),Math.random()*100);
  setInterval(()=>{if(c.online&&writing&&now()-c.heard>3000){c.ws.terminate()}},500);return c}
launch(1);for(let i=1;i<Number(arg.pods??2);i++)launch(1);await Promise.all(pods.map(readied));
const all=Array.from({length:people},(_,i)=>editor('u'+i,'b'+(i%boards)));const twins=[];const manques=[];if(plan==='pannes')all[4].mute=true;
for(const [i,c]of all.entries()){c.connect();if(i%20===19)await wait(20)}
while(!all.every(c=>c.online))await wait(20);
if(plan==='pannes')for(const i of[3,4]){const t=editor('u'+i,'b0',all[i].port);t.twin=true;t.mute=i===4;t.connect();twins.push(t)}
while(!twins.every(c=>c.online))await wait(20);
const everyone=[...all,...twins];
async function settled(limit=15000){const t=now();while(now()-t<limit&&everyone.some(c=>!c.stop&&(!c.online||c.out.size)))await wait(20)}
async function steady(name,seconds){phase=name;writing=true;await wait(1000);M[name]={ack:[],far:[],pres:[],back:[],closes:0,sent:0,refused:0};const a=await Promise.all(live().map(stat)),p0=pgCpu(),o=process.cpuUsage(),t=now();await wait(seconds*1000);
  const z=await Promise.all(live().map(stat)),el=(now()-t)/1000;const cpu=z.map((x,i)=>((x.cpu.user+x.cpu.system-a[i].cpu.user-a[i].cpu.system)/1e6/el).toFixed(2));const ops=z.reduce((n,x,i)=>n+x.ops-a[i].ops,0);const v=M[name];
  console.log(`[${name}] ${Math.round(ops/el)} op/s · confirmation ${three(v.ack)} · chez les autres p95 ${pct(v.far,.95)} · curseurs p95 ${pct(v.pres,.95)} · CPU pods ${cpu.join(' ')} · CPU PostgreSQL ${((pgCpu()-p0)/el).toFixed(2)} · CPU banc ${((process.cpuUsage(o).user+process.cpuUsage(o).system)/1e6/el).toFixed(2)} · annonces/s ${Math.round(z.reduce((n,x,i)=>n+x.notifies-a[i].notifies,0)/el)} · connexions ${z.map(x=>x.clients).join('/')}`)}
const report=name=>{const v=M[name];if(v)console.log(`[${name}] envoyées ${v.sent} · confirmation ${three(v.ack)} · coupées ${v.closes} · reprise ${three(v.back)}`)};
if(plan==='ajout'){await steady('avant',4);const n=launch(1);await readied(n);await steady('pod ajouté, rien déplacé',4);const y=await stat(n),x=await stat(pods[0]);phase='cession';
  if(mode==='lease'){for(const b of x.boards.filter((_,i)=>i%2))await fetch(`http://127.0.0.1:${pods[0].port}/ceder?b=${b}&pod=${y.id}&url=${encodeURIComponent(y.url)}`)}else{for(const c of all.filter((_,i)=>i%2))c.ws.close()}
  await wait(1200);report('cession');await steady('après cession de la moitié',4)}
else if(plan!=='pannes'){await steady(`${mode} ${pods.length} pod(s), ${boards} tableau(x)`,Number(arg.seconds??6))}
else{
  await steady('régime, 2 pods',7);
  phase='pod ajouté';const added=launch(1);const t0=now();await readied(added);console.log('pod prêt en',Math.round(now()-t0),'ms');await wait(3000);report(phase);
  phase='pod tué';const s=await Promise.all(pods.map(stat));const victim=pods[s.reduce((best,x,i)=>x&&x.clients>(s[best]?.clients??-1)?i:best,0)];victim.child.kill('SIGKILL');await wait(8500);report(phase);
  phase='droit retiré';
  /** Un pod qui n’a ni l’onglet ni le tableau : sans cela, le canal ne serait pas éprouvé. */
  const loin=async()=>{for(;;){const at=new Set(everyone.filter(c=>['u3','u4','u5'].includes(c.u)).map(c=>c.port));for(const p of live()){const x=await stat(p);if(x&&(mode==='lease'?!x.owned:!x.clients||!at.has(p.port)))return p}
    for(const c of everyone)if(['u3','u4','u5'].includes(c.u)&&!c.stop&&c.port===live()[0].port)c.ws.close();await wait(300)}};
  for(const[i,cas,borne]of[[3,'droit retiré',500],[4,'droit retiré, annonce perdue, onglets muets',2600],[5,'compte suspendu',500]]){const from=await loin();const t=now();
    const rev=Number(await(await fetch(`http://127.0.0.1:${from.port}/${i===5?'suspendre':'revoke'}?b=b0&u=u${i}${i===4?'&silent=1':''}`)).text());revoked.set('u'+i,rev);const done=now();const tabs=everyone.filter(c=>c.u==='u'+i);while(!tabs.every(c=>c.stop)&&now()-done<6000)await wait(5);
    const delais=tabs.map(c=>c.stop?Math.round(c.closedAt-done):Infinity);if(Math.max(...delais)>borne)manques.push(cas);console.log(`[${cas}] décidé en ${Math.round(done-t)} ms sur un pod sans ce tableau ni ces onglets ; onglets fermés après ${delais.join(' et ')} ms (borne ${borne})`)}
  phase='pod figé 7 s';const f=await Promise.all(pods.map(stat));const frozen=pods[f.reduce((best,x,i)=>x&&x.clients>(f[best]?.clients??-1)?i:best,0)];frozen.child.kill('SIGSTOP');await wait(7000);frozen.child.kill('SIGCONT');await wait(2500);const fz=await stat(frozen);report(phase);console.log('   écritures du pod réveillé refusées par le bail :',fz?.fenced);if(mode==='lease'&&!fz?.fenced)manques.push('numéro de bail non éprouvé');
  phase='un pod isolé de la base 8 s';{const x=await Promise.all(pods.map(stat));const seul=pods[x.reduce((best,y,i)=>y&&y.clients>(x[best]?.clients??-1)?i:best,0)];const t=now();seul.own.set(true);let vide=null;while(now()-t<8000){const y=await stat(seul);if(y&&!y.clients&&vide===null)vide=Math.round(now()-t);await wait(50)}const y=await stat(seul);seul.own.set(false);if(vide===null||vide>5600||y?.clients)manques.push('pod isolé resté maître');await wait(1500);report(phase);console.log('   le pod isolé a rendu ses connexions après',vide,'ms')}
  phase='base coupée 2 s';pgctl('crash');await wait(2000);pgctl('start');await wait(4500);report(phase);
  phase='mise à jour roulante';for(const old of live()){const t=now();await readied(launch(2));old.child.kill('SIGTERM');while(!old.gone)await wait(20);console.log('   pod remplacé en',Math.round(now()-t),'ms');await wait(700)}await wait(1500);report(phase);
}
writing=false;phase='fin';await settled();await wait(500);
db=new pg.Client(DB);await db.connect();
const {rows}=await db.query('SELECT board b,revision r,op_id id,user_id u,object o FROM operations ORDER BY board,revision');const by=new Map(),at=new Map();let contiguous=true;const next=new Map();
for(const x of rows){by.set(x.id,(by.get(x.id)??0)+1);at.set(x.id,x);if(x.r!==(next.get(x.b)??1))contiguous=false;next.set(x.b,x.r+1)}
let missing=0,moved=0;for(const[id,{b,r}]of acked){const j=at.get(id);if(!j)missing++;else if(j.r!==r||j.b!==b)moved++}
const active=everyone.filter(c=>!c.stop);const last=await db.query('SELECT id,revision FROM boards');const tip=new Map(last.rows.map(x=>[x.id,x.revision]));
const objects=(await db.query(`SELECT count(*)::int n FROM objects o JOIN (SELECT DISTINCT ON(board,object) board,object,revision,payload FROM operations ORDER BY board,object,revision DESC) l ON l.board=o.board AND l.object=o.id WHERE o.revision<>l.revision OR o.payload<>l.payload`)).rows[0].n;
const check={confirmées:acked.size,journal:rows.length,'confirmées perdues':missing,'révision différente':moved,doublons:[...by.values()].filter(n=>n>1).length,'suite sans trou':contiguous,
 'trous reçus':faults.gap,'reçues deux fois':faults.twice,'contenus divergents':faults.differs+[...seen].filter(([k,id])=>{const i=k.indexOf(':');const j=at.get(id);return !j||j.b!==k.slice(0,i)||j.r!==+k.slice(i+1)}).length,'éditeurs en retard':active.filter(c=>c.last!==tip.get(c.b)).length,'jamais confirmées':active.reduce((n,c)=>n+c.out.size,0),
 'écrites après retrait':rows.filter(x=>revoked.has(x.u)&&x.r>revoked.get(x.u)).length,'objets différents du journal':objects};
console.log(JSON.stringify(check));const bad=missing+moved+check.doublons+faults.gap+faults.twice+check['contenus divergents']+check['éditeurs en retard']+check['jamais confirmées']+check['écrites après retrait']+objects+(contiguous?0:1)+manques.length;if(manques.length)console.log('épreuves manquées :',manques.join(' ; '));
console.log(bad?'ÉCHEC':'CONFORME');closing=true;for(const p of pods)if(!p.gone)p.child.kill('SIGKILL');clearInterval(route);process.exit(bad?1:0);
