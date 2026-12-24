// Maquette jetable du lot 44 : un pod. MODE=bus (tout pod sert tout tableau) ou lease (un tableau ouvert = un pod).
import http from 'node:http';import {randomUUID} from 'node:crypto';import pg from 'pg';import {WebSocket,WebSocketServer} from 'ws';
const {MODE,PORT,DB,TX='grouped',SABOTAGE='',NETMS='0'}=process.env;const me=randomUUID(),url=`ws://127.0.0.1:${PORT}`;
const ttl=5000,renewMs=1500,sweepMs=2000;let draining=false,listening=false,ready=false;
const wait=ms=>new Promise(r=>setTimeout(r,ms));const net=Number(NETMS);
const conf={connectionString:DB,connectionTimeoutMillis:1500,query_timeout:3000,keepAlive:true};
const pool=new pg.Pool({...conf,max:12,options:'-c idle_in_transaction_session_timeout=2000 -c statement_timeout=5000 -c lock_timeout=4000'});pool.on('error',()=>{});pool.on('connect',c=>c.on('error',()=>{}));
const lost=e=>!e.code||/^(08|57P|55P03|57014|25P|E[A-Z]+)/.test(e.code);
const stats={commits:0,ops:0,retries:0,fenced:0,refused:0,notifies:0,hops:0};
const rooms=new Map(),owned=new Map(),acquiring=new Map();
function send(c,m){if(c.ws.readyState!==1)return;const s=typeof m==='string'?m:JSON.stringify(m);if(c.buffer)c.buffer.push(s);else c.ws.send(s)}
let box=[],boxTimer;
/** Toutes les salles du pod partagent une annonce : NOTIFY est limité à 8 000 octets et coûte par envoi. */
function notify(m){box.push(JSON.stringify(m));boxTimer??=setTimeout(()=>{boxTimer=undefined;const all=box;box=[];let part=[],size=0;const out=()=>{if(part.length){stats.notifies++;pool.query('SELECT pg_notify($1,$2)',['canevif',`{"from":"${me}","m":[${part}]}`]).catch(()=>{})}part=[];size=0};
  for(const x of all){if(size+x.length>7500)out();part.push(x);size+=x.length+1}out()},m.k==='pres'?25:5)}

// --- échéance locale : sans réponse de la base depuis la durée du bail, le pod rend la main de lui-même.
let heardDb=performance.now();const alone=()=>performance.now()-heardDb>ttl;
setInterval(()=>{if(SABOTAGE!=='sans-echeance'&&alone())for(const b of [...rooms.keys()])lose(b)},100);
// --- bail
async function acquire(b,dead={}){
  if(owned.has(b))return{own:true};
  if(!acquiring.has(b))acquiring.set(b,(async()=>{
    if(!draining){const r=await pool.query(`INSERT INTO leases VALUES($1,$2,$3,1,now()+$4*interval '1 ms') ON CONFLICT(board) DO UPDATE
      SET pod=$2,url=$3,epoch=leases.epoch+1,expires=now()+$4*interval '1 ms' WHERE leases.expires<now() OR leases.pod=$2 OR (leases.url=$5 AND leases.epoch=$6) RETURNING epoch`,[b,me,url,ttl,dead.url??'',dead.epoch??-1]);
    if(r.rowCount){owned.set(b,r.rows[0].epoch);return{own:true}}}
    const r=await pool.query('SELECT url,pod,epoch FROM leases WHERE board=$1 AND expires>now()',[b]);
    return r.rowCount&&r.rows[0].pod!==me?{url:r.rows[0].url,epoch:r.rows[0].epoch}:{};
  })().finally(()=>acquiring.delete(b)));
  return acquiring.get(b);
}
function lose(b){owned.delete(b);const room=rooms.get(b);rooms.delete(b);if(room){room.dead=true;for(const c of room.clients)c.ws.close(1012,'bail perdu')}}
if(MODE==='lease')setInterval(async()=>{if(draining)return;try{const held=[...owned.keys()];if(!held.length)return;const asked=performance.now();
  const r=await pool.query(`UPDATE leases SET expires=now()+$2*interval '1 ms' WHERE pod=$1 RETURNING board`,[me,ttl]);heardDb=Math.max(heardDb,asked);const ok=new Set(r.rows.map(x=>x.board));
  for(const b of held)if(!ok.has(b))lose(b)}catch{}},renewMs);

// --- salle
async function getRoom(b){
  let room=rooms.get(b);if(room)return room;
  const r=await pool.query('SELECT revision FROM boards WHERE id=$1',[b]);
  room=rooms.get(b);if(!room){room={b,rev:r.rows[0].revision,clients:new Set(),queue:[],writing:false,pulling:null,dirty:new Map()};rooms.set(b,room)}return room;
}
function deliver(room,ops){if(!ops.length)return;room.rev=ops.at(-1).r;const m=JSON.stringify({t:'ops',ops});for(const c of room.clients)send(c,m)}
/** Suite manquante, dans l’ordre des révisions ; une annonce n’est qu’un indice. */
function pull(room){return room.pulling??=(async()=>{try{for(;;){const from=room.rev;
  const r=await pool.query('SELECT revision r,op_id id,user_id u,payload p FROM operations WHERE board=$1 AND revision>$2 ORDER BY revision LIMIT 500',[room.b,from]);
  if(room.rev!==from)continue;if(!r.rowCount)return;deliver(room,r.rows)}}catch{}finally{room.pulling=null}})()}

async function commit(room,batch){
  const db=await pool.connect();let failed;
  const q=async(s,a)=>{if(net)await wait(net);return db.query(s,a)};
  try{
    await q('BEGIN');
    const {rows:[board]}=await q('SELECT revision FROM boards WHERE id=$1 FOR UPDATE',[room.b]);
    if(MODE==='lease'){const f=await q('SELECT 1 FROM leases WHERE board=$1 AND pod=$2 AND epoch=$3 FOR SHARE',[room.b,me,owned.get(room.b)??-1]);
      if(!f.rowCount&&SABOTAGE!=='sans-numero'){stats.fenced++;await q('ROLLBACK');return null}}
    let rev=board.revision;const out=[],fresh=[];
    if(TX==='chatty'){for(const {c,op} of batch){ // Le produit actuel : 14 appels successifs par geste dans la transaction.
      const role=await q(`SELECT 1 FROM members WHERE board=$1 AND user_id=$2 AND role='editor'`,[room.b,c.u]);
      const seen=await q('SELECT revision FROM operations WHERE board=$1 AND user_id=$2 AND op_id=$3',[room.b,c.u,op.id]);
      for(let i=0;i<8;i++)await q('SELECT payload FROM objects WHERE board=$1 AND id=$2',[room.b,op.o]);
      if(!role.rowCount){out.push({c,op,refused:true});continue}if(seen.rowCount){out.push({c,op,r:seen.rows[0].revision});continue}
      rev++;await q('UPDATE objects SET payload=$3,revision=$4 WHERE board=$1 AND id=$2',[room.b,op.o,op.p,rev]);
      await q('INSERT INTO operations VALUES($1,$2,$3,$4,$5,$6)',[room.b,rev,c.u,op.id,op.o,op.p]);await q('UPDATE boards SET revision=$2 WHERE id=$1',[room.b,rev]);
      const x={r:rev,id:op.id,u:c.u,p:op.p};fresh.push(x);out.push({c,op,r:rev})}
    }else{
      const users=[...new Set(batch.map(x=>x.c.u))],ids=batch.map(x=>x.op.id);
      const active=(await q('SELECT id FROM accounts WHERE id=ANY($1) AND active ORDER BY id FOR SHARE',[users])).rows.map(x=>x.id);
      const {rows:[known]}=await q(`SELECT (SELECT array_agg(user_id) FROM members WHERE board=$1 AND user_id=ANY($2) AND role='editor') editors,
        (SELECT json_object_agg(op_id,revision) FROM operations WHERE board=$1 AND user_id=ANY($2) AND op_id=ANY($3)) seen,
        (SELECT count(payload) FROM objects WHERE board=$1 AND id=ANY($4)) objects`,[room.b,active,ids,batch.map(x=>x.op.o)]);
      const editors=new Set(known.editors),seen=known.seen??{};
      for(const {c,op} of batch){if(!editors.has(c.u)){out.push({c,op,refused:true});continue}
        if(seen[op.id]){out.push({c,op,r:seen[op.id]});continue}
        rev++;seen[op.id]=rev;fresh.push({r:rev,id:op.id,u:c.u,p:op.p,o:op.o});out.push({c,op,r:rev})}
      if(fresh.length)await q(`WITH n AS (SELECT * FROM unnest($2::int[],$3::text[],$4::text[],$5::text[],$6::jsonb[]) AS n(r,u,id,o,p)),
        i AS (INSERT INTO operations SELECT $1,r,u,id,o,p FROM n),
        w AS (UPDATE objects SET payload=l.p,revision=l.r FROM (SELECT DISTINCT ON(o) * FROM n ORDER BY o,r DESC) l WHERE objects.board=$1 AND objects.id=l.o)
        UPDATE boards SET revision=$7 WHERE id=$1`,[room.b,fresh.map(x=>x.r),fresh.map(x=>x.u),fresh.map(x=>x.id),fresh.map(x=>x.o),fresh.map(x=>JSON.stringify(x.p)),rev]);
      for(const x of fresh)delete x.o;
    }
    if(SABOTAGE==='ack-early'){for(const x of out)if(x.r)send(x.c,{t:'ack',id:x.op.id,r:x.r});await wait(15)}
    await q('COMMIT');stats.commits++;stats.ops+=fresh.length;return{out,fresh};
  }catch(e){failed=e;throw e}finally{db.release(failed)}
}
async function flush(room){
  if(room.writing)return;room.writing=true;
  try{while(room.queue.length&&!room.dead){const batch=room.queue.splice(0,32);let done;
    for(;;){try{done=await commit(room,batch);break}catch(e){if(!lost(e)){console.error('maquette',e.code,e.message);done={out:[],fresh:[]};break}
      stats.retries++;if(room.dead)return;await wait(80+Math.random()*80)}}
    if(!done){lose(room.b);return}
    // Même ordre pour tous : direct si la suite est contiguë, sinon relecture du journal.
    if(done.fresh.length){if(done.fresh[0].r===room.rev+1&&!room.pulling)deliver(room,done.fresh);else pull(room);if(MODE==='bus')notify({k:'ops',b:room.b,r:done.fresh.at(-1).r})}
    for(const x of done.out){if(x.refused){stats.refused++;send(x.c,{t:'refused',id:x.op.id});x.c.ws.close(4003,'droit retiré')}else send(x.c,{t:'ack',id:x.op.id,r:x.r})}
  }}finally{room.writing=false}
}
const queue=(room,x)=>{room.queue.push(x);if(!room.timer)room.timer=setTimeout(()=>{room.timer=null;flush(room)},10)};

// --- canal entre pods
function cut(b,u){for(const c of rooms.get(b)?.clients??[])if(c.u===u)c.ws.close(4003,'droit retiré')}
function heard(m){if(m.k==='compte')return cutAll(m.u);const room=rooms.get(m.b);if(!room)return;
  if(m.k==='ops'){if(m.r>room.rev)pull(room)}else if(m.k==='pres'){for(const [u,v] of m.p)room.dirty.set(u,{v,far:true})}else if(m.k==='acl')cut(m.b,m.u)}
function cutAll(u){for(const b of rooms.keys())cut(b,u)}
async function listen(){for(;;){const c=new pg.Client(conf);const end=new Promise(r=>{c.on('error',r);c.on('end',r)});
  try{await c.connect();c.on('notification',n=>{const x=JSON.parse(n.payload);if(x.from!==me)for(const m of x.m)heard(m)});await c.query('LISTEN canevif');listening=true;sweep();await end}catch{}listening=false;c.end().catch(()=>{});await wait(150)}}
/** Filet : une annonce perdue (pod tué entre COMMIT et annonce, canal coupé) ne laisse ni retard ni droit périmé. */
async function sweep(){const open=[...rooms.keys()],asked=performance.now();try{if(!open.length){await pool.query('SELECT 1');heardDb=Math.max(heardDb,asked);return}
  const v=await pool.query('SELECT id,revision FROM boards WHERE id=ANY($1)',[open]);for(const x of v.rows){const room=rooms.get(x.id);if(room&&x.revision>room.rev)pull(room)}
  const m=await pool.query(`SELECT board,array_agg(user_id) users FROM members WHERE board=ANY($1) AND role='editor' AND user_id IN (SELECT id FROM accounts WHERE active) GROUP BY board`,[open]);heardDb=Math.max(heardDb,asked);
  for(const x of m.rows){const ok=new Set(x.users);for(const c of rooms.get(x.board)?.clients??[])if(c.joined&&!ok.has(c.u))c.ws.close(4003,'droit retiré')}}catch{}}
let sweeping=false;setInterval(async()=>{if(sweeping)return;sweeping=true;await sweep();sweeping=false},sweepMs);
setInterval(()=>{for(const room of rooms.values()){if(!room.dirty.size)continue;const all=[...room.dirty];room.dirty.clear();
  const m=JSON.stringify({t:'p',p:all.map(([u,x])=>[u,x.v])});for(const c of room.clients)if(c.ws.bufferedAmount<65536)send(c,m);
  if(MODE==='bus'){const near=all.filter(([,x])=>!x.far).map(([u,x])=>[u,x.v]);for(let i=0;i<near.length;i+=80)notify({k:'pres',b:room.b,p:near.slice(i,i+80)})}}},100);

// --- entrées
const server=http.createServer(async(req,res)=>{const u=new URL(req.url,'http://x');
  if(u.pathname==='/ready'){res.statusCode=ready&&listening&&!draining&&!alone()?200:503;return res.end()}
  if(u.pathname==='/stats'){const mem=process.memoryUsage().rss;return res.end(JSON.stringify({...stats,id:me,url,boards:[...owned.keys()],cpu:process.cpuUsage(),mem,clients:[...rooms.values()].reduce((n,r)=>n+r.clients.size,0),front:wss.clients.size,owned:owned.size}))}
  if(u.pathname==='/revoke'){const b=u.searchParams.get('b'),who=u.searchParams.get('u');const db=await pool.connect();
    await db.query('BEGIN');const r=await db.query('SELECT revision FROM boards WHERE id=$1 FOR UPDATE',[b]);await db.query(`UPDATE members SET role=NULL WHERE board=$1 AND user_id=$2`,[b,who]);await db.query('COMMIT');db.release();
    if(!u.searchParams.has('silent')){cut(b,who);notify({k:'acl',b,u:who})}return res.end(String(r.rows[0].revision))}
  if(u.pathname==='/suspendre'){const who=u.searchParams.get('u');await pool.query('UPDATE accounts SET active=false WHERE id=$1',[who]);const r=await pool.query('SELECT revision FROM boards WHERE id=$1',[u.searchParams.get('b')]);cutAll(who);notify({k:'compte',u:who});return res.end(String(r.rows[0].revision))}
  if(u.pathname==='/ceder'){const b=u.searchParams.get('b'),room=rooms.get(b);if(!owned.has(b))return res.end('non');const epoch=owned.get(b);if(room){room.leaving=true;while(room.queue.length||room.writing||room.timer)await wait(5)}
    await pool.query(`UPDATE leases SET pod=$2,url=$3,epoch=epoch+1,expires=now()+$5*interval '1 ms' WHERE board=$1 AND pod=$4 AND epoch=$6`,[b,u.searchParams.get('pod'),u.searchParams.get('url'),me,ttl,epoch]);lose(b);return res.end('oui')}
  res.statusCode=404;res.end()});
const wss=new WebSocketServer({noServer:true});
server.on('upgrade',(q,s,h)=>{if(draining)return s.destroy();wss.handleUpgrade(q,s,h,ws=>{const inside=q.url==='/interne';ws.on('error',()=>{});ws.once('message',d=>join(ws,JSON.parse(d),inside).catch(()=>ws.close(1013,'réessayer')))})});
async function join(ws,hello,inside){
  const {b,u,last}=hello;
  if(MODE==='lease'){const l=await acquire(b);if(!l.own){if(!l.url||inside)return ws.close(1013,'réessayer');return relay(ws,hello,l)}}
  const room=await getRoom(b);if(room.dead||draining)return ws.close(1012,'réessayer');
  // S’inscrire d’abord, vérifier ensuite : un retrait arrivé entre les deux trouve la connexion.
  const c={ws,u,buffer:[],joined:false},until=room.rev;room.clients.add(c);ws.on('close',()=>{room.clients.delete(c)});
  const role=await pool.query(`SELECT 1 FROM members WHERE board=$1 AND user_id=$2 AND role='editor' AND user_id IN (SELECT id FROM accounts WHERE active)`,[b,u]);if(!role.rowCount)return ws.close(4003,'droit retiré');
  const r=await pool.query('SELECT revision r,op_id id,user_id u,payload p FROM operations WHERE board=$1 AND revision>$2 AND revision<=$3 ORDER BY revision',[b,last,until]);
  const held=c.buffer;c.buffer=null;send(c,{t:'joined',ops:r.rows});for(const m of held)send(c,m);c.joined=true;
  ws.on('message',d=>{if(draining||room.dead||room.leaving)return;const m=JSON.parse(d);if(m.t==='p')room.dirty.set(u,{v:m.v});else queue(room,{c,op:m})});
}
function relay(ws,hello,target){stats.hops++;const far=new WebSocket(target.url+'/interne',{handshakeTimeout:1500});const pending=[];
  far.on('open',()=>{far.send(JSON.stringify(hello));for(const d of pending)far.send(d)});ws.on('message',d=>{const s=d.toString();if(far.readyState===1)far.send(s);else pending.push(s)});
  far.on('message',d=>{if(ws.readyState===1)ws.send(d.toString())});far.on('close',(code,why)=>ws.close([1012,1013,4003].includes(code)?code:1013,why));far.on('error',async e=>{if(process.env.STEAL&&e.code==='ECONNREFUSED')await acquire(hello.b,target).catch(()=>{});ws.close(1013,'réessayer')});ws.on('close',()=>far.close())}
process.on('SIGTERM',async()=>{draining=true;const time=Date.now();
  while([...rooms.values()].some(r=>r.queue.length||r.writing||r.timer)&&Date.now()-time<8000)await wait(10);
  if(MODE==='lease')await pool.query(`UPDATE leases SET expires='-infinity' WHERE pod=$1`,[me]).catch(()=>{});
  for(const c of wss.clients)c.close(1012,'mise à jour');await wait(400);process.exit(0)});
process.on('unhandledRejection',e=>console.error('maquette rejet',e.message));
server.listen(Number(PORT),'127.0.0.1');listen();ready=true;
process.on('disconnect',()=>process.exit(1));
