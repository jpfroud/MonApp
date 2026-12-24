// Appel synchrone par-dessus PostgreSQL : le fil appelant dort, un fil annexe parle à la base.
import {Worker,isMainThread,workerData,parentPort,MessageChannel,receiveMessageOnPort} from 'node:worker_threads';import pg from 'pg';import {DatabaseSync} from 'node:sqlite';
const DB='postgres://canevif@127.0.0.1:5544/canevif';
if(!isMainThread){const c=new pg.Client(DB);await c.connect();const{port,flag}=workerData;port.on('message',async([s,a])=>{let r;try{r={rows:(await c.query(s,a)).rows}}catch(e){r={error:e.message}}port.postMessage(r);Atomics.store(flag,0,1);Atomics.notify(flag,0)});parentPort.postMessage('ok')}
else{const{port1,port2}=new MessageChannel();const flag=new Int32Array(new SharedArrayBuffer(4));const w=new Worker(new URL(import.meta.url),{workerData:{port:port2,flag},transferList:[port2]});await new Promise(r=>w.once('message',r));
 const sync=(s,a)=>{Atomics.store(flag,0,0);port1.postMessage([s,a]);Atomics.wait(flag,0,0,5000);const r=receiveMessageOnPort(port1).message;if(r.error)throw Error(r.error);return r.rows};
 const c=new pg.Client(DB);await c.connect();const q="SELECT payload FROM objects WHERE board=$1 AND id=$2",a=['b0','o1'];const l=new DatabaseSync(':memory:');l.exec("CREATE TABLE objects(board TEXT,id TEXT,payload TEXT,PRIMARY KEY(board,id));INSERT INTO objects VALUES('b0','o1','{}')");const p=l.prepare('SELECT payload FROM objects WHERE board=? AND id=?');
 const run=async(name,n,f)=>{for(let i=0;i<500;i++)await f();const t=performance.now();for(let i=0;i<n;i++)await f();console.log(name,((performance.now()-t)/n*1000).toFixed(1),'µs par requête')};
 await run('SQLite synchrone',50000,()=>p.get(...a));await run('PostgreSQL asynchrone',5000,()=>c.query(q,a));await run('PostgreSQL, pont synchrone',5000,()=>sync(q,a));process.exit(0)}
