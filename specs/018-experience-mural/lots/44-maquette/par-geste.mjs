import {randomUUID} from 'node:crypto';
import {temporaryDatabase,startServer,request,account,connectBoard} from '../../../../tests/product/support.mjs';
const d=await temporaryDatabase(),app=await startServer(d.path);const u=await account(app.url,'Propriétaire');
const b=(await request(app.url,'/api/boards',{cookie:u.cookie,method:'POST',body:{name:'Mesure'}})).data.board.id;
const c=connectBoard(app.url,b,u.cookie);await c.open;const snap=await c.next(m=>m.type==='snapshot');
const sleep=t=>new Promise(r=>setTimeout(r,t));
async function measure(name,f){await sleep(60);globalThis.__log=[];await f();const l=globalThis.__log;globalThis.__log=undefined;
 console.log(name.padEnd(34),String(l.length).padStart(5),'dont lectures',l.filter(x=>/^(SELECT|WITH)/i.test(x)).length,'distinctes',new Set(l).size);return l}
let n=0;const mk=(x={})=>({id:randomUUID(),type:'sticky',x:(n%30)*190,y:Math.floor(n++/30)*170,w:150,h:132,text:'Note',color:'#fff1aa',...x});
async function send(op){const p=c.fresh(m=>(m.type==='op'&&m.op.id===op.id)||m.type==='error');c.send({type:'op',draftScope:snap.draftScope,op});const r=await p;if(r.type==='error')console.log('ERR',r.code,r.message)}
const o=mk();const log=await measure('créer un post-it',()=>send({id:randomUUID(),kind:'create',object:o}));
const up=await measure('déplacer un post-it',()=>send({id:randomUUID(),kind:'update',objectId:o.id,patch:{x:400,y:300}}));
await measure('écrire dans un post-it',()=>send({id:randomUUID(),kind:'update',objectId:o.id,patch:{text:'Bonjour'}}));
const ids=[];for(let i=0;i<200;i++){const x=mk();ids.push(x.id);await sleep(9);await send({id:randomUUID(),kind:"create",object:x})}
for(const type of ['op-batch']){const id=randomUUID();await measure('déplacer 200 post-it (lot)',async()=>{const p=c.fresh(m=>(m.type==='batch-error')||(m.type==='op'&&m.op?.objectId===ids[199])||m.type==='error',8000).catch(e=>console.log(String(e)));
 c.send({type,id,draftScope:snap.draftScope,operations:ids.map((objectId,i)=>({id:randomUUID(),kind:'update',objectId,patch:{x:i*10,y:5}}))});const r=await p;if(r?.code)console.log(r.code,r.message)})}
await measure('supprimer un post-it',()=>send({id:randomUUID(),kind:'delete',objectId:o.id}));
await measure('ouvrir le tableau (200 notes)',async()=>{const k=connectBoard(app.url,b,u.cookie);await k.open;await k.next(m=>m.type==='snapshot');await k.close()});
await measure('accueil GET /api/boards',()=>request(app.url,'/api/boards',{cookie:u.cookie}));
await measure('commenter',async()=>{const r=await request(app.url,`/api/boards/${b}/comments`,{cookie:u.cookie,method:'POST',body:{id:randomUUID(),text:'Un mot',objectId:ids[0]}});if(r.status>299)console.log(r.status,r.data)});
console.log('--- déplacer :');for(const x of up)console.log('  ',x.slice(0,150));
await c.close();await app.close();await d.close();process.exit(0);
