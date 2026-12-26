// Un même corps de transaction, écrit une fois : d’un trait sous SQLite, avec attente sous PostgreSQL.
import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import pg from 'pg';
const ask=function*(sql,...args){return yield{sql,args}};
// Domaine converti (notifications) appelé dans la transaction du domaine converti (déplacement).
const notify=function*(tx,user){yield*ask('INSERT INTO notes(user_id,rev) VALUES(?,?)',user,tx.rev)};
const move=function*(tx,board,user,x){const[row]=yield*ask('SELECT rev FROM b WHERE id=?'+tx.lock,board);tx.rev=row.rev+1;for(let i=0;i<10;i++)yield*ask('SELECT rev FROM b WHERE id=?',board);
  if(x<0)throw new Error('refus');yield*ask('UPDATE b SET rev=?,x=? WHERE id=?',tx.rev,x,board);yield*notify(tx,user);return tx.rev};
const schema='CREATE TABLE b(id TEXT PRIMARY KEY,rev BIGINT,x BIGINT);CREATE TABLE notes(user_id TEXT,rev BIGINT)';
const lite=new DatabaseSync(':memory:');lite.exec(schema);const cache=new Map();const stmt=s=>cache.get(s)??(cache.set(s,lite.prepare(s)),cache.get(s));
function runSync(body){lite.exec('BEGIN IMMEDIATE');try{const g=body({lock:''});let s=g.next();while(!s.done){let rows;try{rows=stmt(s.value.sql).all(...s.value.args)}catch(e){s=g.throw(e);continue}s=g.next(rows)}lite.exec('COMMIT');return s.value}catch(e){lite.exec('ROLLBACK');throw e}}
pg.types.setTypeParser(20,Number);const pool=new pg.Pool({connectionString:'postgres://canevif@127.0.0.1:5544/canevif',max:8});
async function runAsync(body){const c=await pool.connect();try{await c.query('BEGIN');const g=body({lock:' FOR UPDATE'});let s=g.next();while(!s.done){let n=0;let rows;try{rows=(await c.query(s.value.sql.replace(/\?/g,()=>'$'+ ++n),s.value.args)).rows}catch(e){s=g.throw(e);continue}s=g.next(rows)}await c.query('COMMIT');return s.value}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}}
await pool.query(`DROP TABLE IF EXISTS b,notes;${schema}`);
for(const id of['b1','b2']){lite.prepare('INSERT INTO b VALUES(?,0,0)').run(id);await pool.query('INSERT INTO b VALUES($1,0,0)',[id])}
// Du code synchrone non converti appelle le corps converti tel quel.
const legacy=x=>runSync(tx=>move(tx,'b1','u1',x));
assert.equal(legacy(5),1);assert.throws(()=>legacy(-1),/refus/);
assert.equal(await runAsync(tx=>move(tx,'b1','u1',5)),1);await assert.rejects(runAsync(tx=>move(tx,'b1','u1',-1)),/refus/);
await Promise.all(Array.from({length:100},(_,i)=>runAsync(tx=>move(tx,i%2?'b1':'b2','u'+i,i))));
for(let i=0;i<100;i++)runSync(tx=>move(tx,i%2?'b1':'b2','u'+i,i));
const q='SELECT b.id,b.rev,(SELECT count(*) FROM notes) n FROM b ORDER BY id';
const a=lite.prepare(q).all().map(x=>({...x})),z=(await pool.query(q)).rows;assert.deepEqual(a,z);console.log('même état final, 100 transactions entrelacées sur deux tableaux :',JSON.stringify(z));
const direct=()=>{lite.exec('BEGIN IMMEDIATE');const r=stmt('SELECT rev FROM b WHERE id=?').all('b1')[0].rev+1;for(let i=0;i<10;i++)stmt('SELECT rev FROM b WHERE id=?').all('b1');stmt('UPDATE b SET rev=?,x=? WHERE id=?').all(r,1,'b1');stmt('INSERT INTO notes(user_id,rev) VALUES(?,?)').all('u',r);lite.exec('COMMIT')};
for(const [n,f]of[['appel direct',direct],['corps à deux modes',()=>legacy(1)]]){for(let i=0;i<3000;i++)f();const t=performance.now();for(let i=0;i<20000;i++)f();console.log(n,((performance.now()-t)/20).toFixed(1),'µs par transaction sous SQLite')}
await pool.query('DROP TABLE b,notes');await pool.end();
