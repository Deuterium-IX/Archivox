import {buildSurface} from '../packages/live-agent/client-models.mjs';
import {load} from '../packages/live-agent/materials.mjs';

let last;
export async function surface(rows){
  const client=await load(),unique=new Set();
  for(const row of rows){
    if(unique.size>=4096)break;
    if(typeof row[3]==='string'&&row[3].length<=512)unique.add(row[3]);
  }
  const states=[...unique].sort(),key=JSON.stringify([client.scan.fingerprint,states]);
  if(last?.key===key)return last.promise;
  const promise=buildSurface(states,client);
  last={key,promise};
  try{return await promise}catch(e){if(last?.promise===promise)last=undefined;throw e}
}
