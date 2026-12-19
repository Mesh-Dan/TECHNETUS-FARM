(function(root){
'use strict';
const DB='technestus-layer-outbox-v1', TABLE='daily';
const classify=e=>typeof e?.code==='string'&&/^(?:22|23|28|42|P0001|PT40[0139])/.test(e.code)?'review':'pending';
function store(db,key,run){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(TABLE,key), table=tx.objectStore(TABLE), req=run(table);
  tx.oncomplete=()=>resolve(req.result);
  tx.onabort=()=>reject(tx.error||Error('Device storage unavailable'));
  tx.onerror=()=>reject(tx.error||Error('Device storage unavailable'));
 });
}
function repository(indexedDB,scope){
 if(!indexedDB||!scope)throw Error('Device storage unavailable');
 const connection=new Promise((resolve,reject)=>{
  const req=indexedDB.open(DB,1);
  req.onupgradeneeded=()=>{const t=req.result.createObjectStore(TABLE,{keyPath:['scope','id']});t.createIndex('scope','scope');t.createIndex('flockDate',['scope','entry.flock','entry.d.entry_on'],{unique:true});};
  req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();resolve(req.result);};
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(Error('Device storage unavailable'));
 });
 return {
  async list(){return (await store(await connection,'readonly',t=>t.index('scope').getAll(scope))).sort((a,b)=>a.entry.d.entry_on.localeCompare(b.entry.d.entry_on)||a.created-b.created);},
  async add(record){return store(await connection,'readwrite',t=>t.add({...record,scope}));},
  async put(record){return store(await connection,'readwrite',t=>t.put({...record,scope}));},
  async drop(id){return store(await connection,'readwrite',t=>t.delete([scope,id]));},
  async close(){try{(await connection).close();}catch{}}
 };
}
function create({repo,send,active,online,notify=()=>{},synced=()=>{},now=()=>Date.now()}){
 let flushing=null;
 async function current(){return repo.list();}
 async function enqueue(entry){
  if(!active())throw Error('Access unavailable');
  const record={id:entry.id,entry,created:now(),status:'pending',attempted:false};
  await repo.add(record);
  if(active())notify();
  return record;
 }
 function drain(){
  if(flushing)return flushing;
  if(!active()||!online())return Promise.resolve();
  flushing=(async()=>{
   let sent=0;
   try{
    const blocked=new Set();
    for(const r of await current()){
     if(!active()||!online())return;
     const flock=String(r.entry.flock);
     if(r.status==='review'){blocked.add(flock);continue;}
     if(blocked.has(flock))continue;
     await repo.put({...r,attempted:true});
     if(!active()||!online())return;
     try{
      await send(r.entry);
      await repo.drop(r.id);
      sent++;
     }catch(e){
      const status=classify(e), reason=status==='review'?String(e.message||'Check this entry.'):'';
      await repo.put({...r,status,reason,attempted:true});
      if(status==='pending')return;
      blocked.add(flock);
     }
    }
   }finally{if(active()){notify();if(sent)synced();}}
  })().finally(()=>{flushing=null;});
  return flushing;
 }
 return {enqueue,current,drain,
  async drop(id){if(!active()||flushing)return false;await repo.drop(id);notify();return true;},
  close:()=>repo.close?.()};
}
const api={create,repository,classify};
if(typeof module!=='undefined')module.exports=api;else root.TechnestusLayersOutbox=api;
})(typeof window==='undefined'?null:window);
