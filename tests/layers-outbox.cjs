const {create}=require('../public/layers-outbox.js');
const assert=require('node:assert/strict');
(async()=>{
  const data=new Map(), applied=new Set(), sent=[];
  const repo={list:async()=>[...data.values()],add:async r=>{assert(!data.has(r.id));data.set(r.id,r)},put:async r=>data.set(r.id,r),drop:async id=>data.delete(id)};
  let online=false,active=true,lose=true;
  const a=create({repo,active:()=>active,online:()=>online,send:async e=>{
    sent.push(e.id);
    if(e.id==='bad')throw Object.assign(Error('Stock changed'),{code:'P0001'});
    applied.add(e.id);
    if(lose){lose=false;throw Error('Lost response');}
  }});
  const entry=(id,flock,d='2026-12-19')=>({id,flock,d:{entry_on:d}});
  await a.enqueue(entry('x','f'));await a.drain(); assert.equal(sent.length,0); assert.equal((await a.current()).length,1);
  online=true; await a.drain();assert.equal((await a.current())[0].attempted,true);
  await a.drain();assert.deepEqual(sent,['x','x']);assert.equal(applied.size,1);assert.equal(data.size,0);
  await a.enqueue(entry('bad','f'));await a.enqueue(entry('after','f','2026-12-20'));await a.enqueue(entry('other','b'));
  await a.drain();assert([...data.values()].some(r=>r.status==='review'));assert(!applied.has('after'));assert(applied.has('other'));
  active=false;await a.drain();assert.equal(data.size,2);
  active=true;assert(await a.drop('bad'));await a.drain();assert(applied.has('after'));
  console.log('Layer outbox: offline enqueue, ambiguous receipt retry, chronological conflict, ongoing permission guard pass');
})().catch(e=>{console.error(e);process.exitCode=1});
