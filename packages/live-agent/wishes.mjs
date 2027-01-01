import { resolve,join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { createAgent,request } from './live.mjs';
import { designForSite } from './architect.mjs';
import { isometric,siteView } from './isometric.mjs';

export function createWorker({call=request,generate,dir=resolve(process.env.ARCHIVOX_HOME||'.archivox-live')}={}) {
  const live=createAgent(call,dir);
  const users=new Map();
  return async task=>{
    const {player,action,job,wish,dimension,min,max}=task;
    const box={dimension,min,max};
    const reply=(message,more={})=>call('reply',{job,message,...more});
    let state=users.get(player);
    if(!state){ state={history:[]}; users.set(player,state); }
    try {
      if(action==='cancel'){
        state.preview=null;
        await reply('已取消待施工方案。');
        return {action};
      }
      if(action==='undo'){
        const id=state.history.at(-1);
        if(!id) throw Error('本次会话没有可撤销的施工。');
        const result=await live('undo_build',{id,job});
        state.history.pop();
        await reply('已撤销 '+result.count+' 格。');
        return {action,...result};
      }
      if(action==='build'){
        const p=state.preview;
        if(!p)throw Error('请先用 /wish 提交愿望。');
        await live('validate_build',{id:p.id});
        await reply('正在施工 '+p.count+' 格…',{done:false});
        state.preview=null;
        const result=await live('execute_build',{id:p.id,job});
        state.history.push(result.id);
        await reply('已施工 '+result.count+' 格，'+(result.verified?'回读一致':'请检查回读差异')+'。/wish undo 撤销。ID '+result.id);
        return {action,...result};
      }
      if(action!=='plan')throw Error('未知请求');
      const previous=state.preview?.design;
      state.preview=null;
      const scan={...box,...await call('scan',box)};
      const {design,blueprint,attempt}=await designForSite(scan,wish,{
        previous,generate,progress:message=>reply(message,{done:false})
      });
      let ghost,site;
      const preview=await live('generate_plan',{...box,blocks:blueprint?.blocks,
        district:design.district,bridge:design.bridge,brush:design.brush},(blocks,fresh)=>{ghost=blocks;site=fresh});
      await live('validate_build',{id:preview.id});
      await writeFile(join(dir,preview.id+'.json'),JSON.stringify(design,null,2));
      const modelView=join(dir,preview.id+'.iso.svg');
      const [x0,y0,z0]=preview.origin;
      await writeFile(modelView,isometric(ghost.map(([x,y,z,state])=>[x-x0,y-y0,z-z0,state])));
      const terrainView=join(dir,preview.id+'.site.svg');
      await writeFile(terrainView,siteView(site,ghost));
      const detail=preview.type==='brush'?' · 放置 '+preview.stamped+'/'+preview.requested+' 件':
        preview.type==='district'?' · '+preview.plots.length+' 栋，沿路 '+preview.stamped+' 件':
        preview.type==='bridge'?' · 跨水 '+preview.waterSpan+' 格':'';
      const message=design.title+detail+' · '+preview.size.join('×')+' · '+preview.count+' 格 · 起点 '+preview.origin.join(', ')+
        '。/wish preview 显隐，/wish build 施工，/wish cancel 取消，或继续 /wish 描述修改。预览 '+preview.id+'.iso.svg';
      await reply(message,{planId:preview.id,ghost});
      state.preview={...preview,design};
      return {action,...preview,modelView,terrainView,attempt,title:design.title};
    } catch(e) {
      await reply('未完成：'+e.message.slice(0,240),{ok:false}).catch(()=>{});
      throw e;
    }
  };
}

export async function serve({signal,worker=createWorker(),onResult=()=>{}}={}) {
  let warned=false;
  while(!signal?.aborted){
    try {
      const task=await request('poll',{});
      warned=false;
      if(task.job) {
        try {onResult(await worker(task))}
        catch(e){console.error('[wish]',e.message);onResult({action:task.action,error:e.message})}
      }
    } catch(e) {
      if(!warned && !signal?.aborted)console.error('[wish] 等待服务端连接：',e.message);
      warned=true;
    }
    await wait(warned?2500:500);
  }
}
if(import.meta.main)await serve();
