import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,appendFile,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import {encodeTrials} from './trials.mjs';
import {equalState} from './block-states.mjs';

const air='minecraft:air';
const xyz=([x,y,z])=>x+','+y+','+z;
const inside=({min,max},p)=>min.every((v,i)=>p[i]>=v&&p[i]<=max[i]);
const order=(a,b)=>a[1]-b[1]||a[2]-b[2]||a[0]-b[0];
const hanging=s=>/^minecraft:(soul_)?lantern\[.*hanging=true/.test(s);
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');

// Group 4 × 4 chunks by 64-block lifts. Even a solid hillside gives at most
// 262144 scanned cells. Subdivide dense jobs horizontally for short tick budgets.
export function splitMega(blocks){
  if(!Array.isArray(blocks)||!blocks.length)throw Error('Expected nonempty blocks');
  const seen=new Set();
  let x0=Infinity,z0=Infinity,y0=Infinity;
  for(const p of blocks){
    if(!Array.isArray(p)||p.length!==4||!p.slice(0,3).every(Number.isSafeInteger)||
       Math.abs(p[0]+.5)>30000000||Math.abs(p[2]+.5)>30000000||p[1]<-64||p[1]>319||
       typeof p[3]!=='string'||p[3].length>128||!p[3]||/^(?:minecraft:)?(?:cave_|void_)?air$/.test(p[3]))
      throw Error('Invalid placement '+JSON.stringify(p));
    const k=xyz(p);
    if(seen.has(k))throw Error('Duplicate placement '+k);
    seen.add(k);
    x0=Math.min(x0,p[0]);z0=Math.min(z0,p[2]);y0=Math.min(y0,p[1]);
  }
  const groups=new Map(),out=[];
  x0=Math.floor(x0/16)*16;z0=Math.floor(z0/16)*16;
  for(const p of blocks){
    const [x,y,z,s]=p;
    // A pendant on the last row of a lift must wait for the chain above.
    const later=hanging(s)&&(y-y0)%64===63;
    const k=[(x-x0)>>6,(y-y0)>>6,(z-z0)>>6,later].join();
    if(!groups.has(k))groups.set(k,{blocks:[],later});
    groups.get(k).blocks.push(p);
  }
  function partition(rows,later){
    const min=[Infinity,Infinity,Infinity],max=min.map(v=>-v);
    for(const p of rows)for(let i=0;i<3;i++){
      min[i]=Math.min(min[i],p[i]);max[i]=Math.max(max[i],p[i]);
    }
    if(rows.length>32768){
      const axis=max[0]-min[0]>=max[2]-min[2]?0:2;
      const mid=Math.floor((min[axis]+max[axis])/2);
      partition(rows.filter(p=>p[axis]<=mid),later);
      partition(rows.filter(p=>p[axis]>mid),later);
    }else out.push({min,max,blocks:rows.sort(order),later});
  }
  for(const group of groups.values())partition(group.blocks,group.later);
  return out.sort((a,b)=>a.later-b.later||order(a.min,b.min));
}

async function load(path){
  try{return JSON.parse(await readFile(path,'utf8'))}
  catch(e){if(e.code!=='ENOENT')throw e}
}
async function save(path,value){
  const tmp=path+'.'+randomUUID()+'.tmp';
  await writeFile(tmp,JSON.stringify(value),{flag:'wx',flush:true});
  await rename(tmp,path);
}

// One writer per project. After a crash, reclaim only a dead local PID's lock.
export async function runMega(options){
  const {dir}=options;
  await mkdir(dir,{recursive:true});
  const lock=join(dir,'mega.lock');
  const pid=await load(lock);
  if(pid){
    try{process.kill(pid,0);throw Error('Project busy')}
    catch(e){if(e.code!=='ESRCH')throw e}
    await unlink(lock);
  }
  await writeFile(lock,String(process.pid),{flag:'wx'});
  try{return await run(options)}
  finally{await unlink(lock)}
}

async function run({blocks,request,dir,dimension='minecraft:overworld',action='simulate',
                    limit=Infinity,progress=()=>{},region}){
  if(!['build','simulate','verify','undo','repair'].includes(action))throw Error('Invalid action');
  if(limit!==Infinity&&(!Number.isSafeInteger(limit)||limit<1))throw Error('Invalid batch limit');
  if(region&&(!['min','max'].every(k=>Array.isArray(region[k])&&region[k].length===3&&region[k].every(Number.isSafeInteger))||
     !inside(region,region.min)||!['verify','repair'].includes(action)))throw Error('Invalid local region');
  const batches=splitMega(blocks),file=join(dir,'project.json');
  const fingerprint=digest([dimension,batches.map(b=>digest(b.blocks))]);
  const project=await load(file)??{fingerprint,dimension,total:blocks.length,batches:batches.length,done:[]};
  if(project.fingerprint!==fingerprint)throw Error('Project mismatch: use the original dimension and blueprint');
  const {done}=project;
  const log=async event=>appendFile(join(dir,'events.jsonl'),JSON.stringify({time:new Date().toISOString(),action,...event})+'\n');
  const checkpoint=async event=>{await save(file,project);await log(event)};
  const result={total:blocks.length,batches:batches.length,completed:0,placed:0,skipped:0,
    mismatches:0,examples:[],receipts:[],simulated:0,repaired:0,undone:0,checked:0};
  const example=row=>{if(result.examples.length<12)result.examples.push(row)};
  const scan=async box=>{
    const data=await request('scan',box);
    const [x0,y0,z0]=box.min;
    const [w,h,d]=box.max.map((n,i)=>n-box.min[i]+1);
    const offset=([x,y,z])=>x-x0+w*(z-z0+d*(y-y0));
    const index=new Array(w*h*d);
    for(const row of data.blocks)index[offset(row)]=row[3];
    return {...box,...data,get:p=>index[offset(p)]??air,
      protected:p=>data.protectedBoxes?.some(r=>inside(r,p))};
  };
  async function validate(box,changes){
    const valid=await request('validate',{...box,changes});
    if(!valid.valid||valid.count!==changes.length)throw Error('Validation failed');
  }
  async function apply(box,changes,id){
    const receipt=await request('build',{...box,changes,id});
    if(receipt.id!==id||receipt.count!==changes.length)throw Error('Receipt mismatch '+id);
  }
  async function simulate(snapshot,changes){
    if(!changes.length)return;
    const {trials,engine}=await request('simulate',encodeTrials(snapshot,[{changes}]));
    const t=trials[0];
    if(!t?.verified||!t.undone||t.count!==changes.length)throw Error('Simulation failed');
    result.simulated+=t.count;
    result.engine=engine;
  }
  async function owned(batch,entry){
    if(!entry.skipped)return batch.blocks;
    const skipped=await load(join(dir,entry.key+'.skipped.json'));
    if(!skipped||digest(skipped)!==entry.skipDigest)throw Error('Missing or corrupted conflict list');
    const excluded=new Set(skipped.map(xyz));
    return batch.blocks.filter(p=>!excluded.has(xyz(p)));
  }
  const boxFor=({min,max})=>({dimension,min,max});
  const check=(snapshot,rows,undo=false)=>{
    let bad=0;
    for(const p of rows){
      const actual=snapshot.get(p);
      if(!equalState(undo?air:p[3],actual)){
        bad++;example([...p,actual]);
      }
    }
    result.checked+=rows.length;
    result.mismatches+=bad;
    return bad;
  };
  // A lost HTTP reply has unknown outcome. Reconcile the exact attempted set;
  // never adopt a partial edit or any originally skipped cell.
  if(project.pending){
    const {index,entry,undo}=project.pending;
    const batch=batches[index],rows=await owned(batch,entry);
    const snapshot=await scan(boxFor(batch));
    if(rows.every(p=>snapshot.get(p)===air)){
      if(undo)done.pop();
    }else if(rows.every(p=>equalState(p[3],snapshot.get(p)))){
      if(!undo)done.push(entry);
    }else throw Error('Ambiguous interrupted edit, inspect server journal '+entry.id);
    delete project.pending;
    await checkpoint({event:'reconciled',index,id:entry.id,completed:done.length});
  }
  if(action==='build'){
    for(const [index,entry] of done.entries())if(entry.needsCheck){
      const batch=batches[index];
      if(check(await scan(boxFor(batch)),await owned(batch,entry)))
        throw Error('Readback failed, inspect and repair batch '+index);
      delete entry.needsCheck;
      await checkpoint({event:'rechecked',index});
    }
  }
  const start=action==='build'?done.length:0;
  const stop=['simulate','build'].includes(action)?batches.length:done.length;
  let processed=0;
  for(let i=start;i<stop&&processed<limit;i++){
    const index=action==='undo'?stop-1-i:i;
    const batch=batches[index],box=boxFor(batch);
    if(region&&box.max.some((v,k)=>v<region.min[k]||box.min[k]>region.max[k]))continue;
    let entry=done[index];
    const previous=result.mismatches;
    if(action==='undo'){
      if(entry.id){
        const rows=await owned(batch,entry);
        const before=await scan(box);
        if(!rows.every(p=>equalState(p[3],before.get(p))))throw Error('Undo conflict '+entry.id);
        project.pending={index,entry,undo:true};
        await checkpoint({event:'undo-start',index,id:entry.id});
        await request('undo',{id:entry.id});
        if(check(await scan(box),rows,true))throw Error('Undo readback failed '+entry.id);
        result.undone+=rows.length;
        delete project.pending;
      }
      done.pop();
    }else if(action==='verify'||action==='repair'){
      const rows=(await owned(batch,entry)).filter(p=>!region||inside(region,p));
      if(!rows.length)continue;
      let snapshot=await scan(box);
      if(action==='repair'){
        const changes=rows.filter(p=>snapshot.get(p)===air&&!snapshot.protected(p))
          .map(([x,y,z,s])=>[x,y,z,air,s]);
        if(changes.length){
          await simulate(snapshot,changes);
          const id=randomUUID();
          await validate(box,changes);
          await log({event:'repair-start',index,id,count:changes.length});
          await apply(box,changes,id);
          // Identical replacement is covered by the original undo receipt.
          snapshot=await scan(box);
          result.repaired+=changes.length;
          await log({event:'repair-finish',index,id,count:changes.length});
        }
      }
      if(check(snapshot,rows))entry.needsCheck=true;
      else if(!region)delete entry.needsCheck;
    }else{
      let before=await scan(box);
      const changes=[],skips=[],rows=[];
      for(const p of batch.blocks){
        const actual=before.get(p),protectedCell=before.protected(p);
        if(actual!==air||protectedCell){
          skips.push([...p,actual,protectedCell?'protected':'occupied']);
          example(skips.at(-1));
        }else{
          rows.push(p);changes.push([p[0],p[1],p[2],air,p[3]]);
        }
      }
      const key=randomUUID();
      entry={key,count:changes.length,skipped:skips.length};
      if(skips.length){
        entry.skipDigest=digest(skips);
        await save(join(dir,key+'.skipped.json'),skips);
      }
      await simulate(before,changes);
      before=null;
      if(action==='simulate')result.skipped+=skips.length;
      else{
        if(changes.length){
          await validate(box,changes);
          entry.id=key;
          project.pending={index,entry};
          await checkpoint({event:'build-start',index,...entry});
          await apply(box,changes,key);
          if(check(await scan(box),rows))entry.needsCheck=true;
          delete project.pending;
        }
        done.push(entry);
      }
    }
    processed++;
    const event={event:'batch',action,index,batches:batches.length,...box,...entry,
      mismatches:result.mismatches-previous,completed:done.length};
    await checkpoint(event);
    await progress(event);
    if(action==='build'&&event.mismatches)throw Error('Readback failed, inspect and repair batch '+index);
  }
  result.completed=done.length;
  for(const entry of done){
    if(entry.id)result.receipts.push(entry.id);
    result.placed+=entry.count;
    if(action!=='simulate')result.skipped+=entry.skipped;
  }
  result.verified=!result.mismatches&&(action==='undo'?done.length===0:
    action==='simulate'?processed===batches.length:
    done.length===batches.length&&(action==='build'||limit===Infinity||processed===stop));
  await log({event:'result',...result});
  return result;
}
