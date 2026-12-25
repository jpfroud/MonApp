import {DatabaseSync} from 'node:sqlite';import {writeFileSync} from 'node:fs';import {threadId} from 'node:worker_threads';import {createHash} from 'node:crypto';
const seen=new Map(),tx=[],api={};const st=new WeakMap();const S=process.env.SQLOUT;
const norm=s=>s.replace(/\s+/g,' ').trim();
const op=DatabaseSync.prototype.prepare,oe=DatabaseSync.prototype.exec;
function hit(db,sql,kind){const e=seen.get(sql)||{n:0,kind};e.n++;seen.set(sql,e);const t=st.get(db);if(t)t.n++;globalThis.__count=(globalThis.__count||0)+1;globalThis.__log?.push(sql)}
const from=()=>{Error.stackTraceLimit=6;const l=new Error().stack.split('\n').slice(3).find(x=>!x.includes('hook.mjs'));return l&&l.includes('/Canevif/server/')};const srv=new Set();
DatabaseSync.prototype.prepare=function(sql,...a){if(from())srv.add(norm(sql));const s=op.call(this,sql,...a),db=this,k=norm(sql);if(!seen.has(k))seen.set(k,{n:0});
 for(const m of ['get','all','run','iterate']){const o=s[m];s[m]=function(...x){hit(db,k,m);return o.apply(s,x)}}return s};
DatabaseSync.prototype.exec=function(sql){const k=norm(sql);if(/^BEGIN/i.test(k))st.set(this,{n:0});else if(/^(COMMIT|END)/i.test(k)){const t=st.get(this);if(t){tx.push(t.n);st.delete(this)}}else if(/^ROLLBACK$/i.test(k))st.delete(this);
 if(k.length<4000)hit(this,k,'exec');return oe.call(this,sql)};
if(S)process.on('exit',()=>{try{if(seen.size)writeFileSync(`${S}/${process.pid}-${threadId}.json`,JSON.stringify({sql:[...seen].filter(([k])=>srv.has(k)).map(([k,v])=>[k,v.n]),tx}))}catch{}});
