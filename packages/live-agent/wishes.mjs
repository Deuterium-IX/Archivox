import {researchModels} from './research.mjs';
import { resolve,join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { createAgent,request } from './live.mjs';
import { codexDesign } from './architect.mjs';
import {designMaterials} from './materials.mjs';
import { compete } from './trials.mjs';
import { report } from './report.mjs';
import { isometric } from './isometric.mjs';

export function createWorker({call=request,generate,review=codexDesign,capture,dir=resolve(process.env.ARCHIVOX_HOME||'.archivox-live')}={}) {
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
      const terrain=task.terrain===true;
      let policy,guide;
      if(call===request&&player!=='console'){
        policy=await call('palette',{player});
        try{
          const {available,...context}=await designMaterials(policy,wish);
          policy={...policy,supported:available};
          guide=context;
        }catch{
          guide={disabledMods:policy.disabledMods,disabledBlocks:policy.disabledBlocks,notice:'客户端目录不可用，仅使用服务器允许的基础材料'};
          policy={...policy,supported:policy.supported.filter(id=>id.startsWith('minecraft:'))};
        }
      }
      const models=await researchModels(wish,dir,generate,review);
      const competition=await compete(scan,wish,{call,terrain,policy,guide,previous,...models,capture,progress:message=>reply(message,{done:false})});
      competition.policy=policy;
      const {best,attempt,engine}=competition;
      const {design,score}=best;
      if(models.research)design.research=models.research;
      let ghost,site;
      const preview=await live('generate_plan',box,(blocks,fresh)=>{ghost=blocks.filter(b=>b[3]!=='minecraft:air');site=fresh},competition);
      await live('validate_build',{id:preview.id});
      await writeFile(join(dir,preview.id+'.json'),JSON.stringify(design,null,2));
      const modelView=join(dir,preview.id+'.iso.svg');
      const [x0,y0,z0]=preview.origin;
      const terrainView=join(dir,preview.id+'.site.svg');
      const {reportPath,trials,view}=await report(dir,preview.id,site,competition);
      await writeFile(modelView,ghost.length?isometric(ghost.map(([x,y,z,state])=>[x-x0,y-y0,z-z0,state])):view);
      await writeFile(terrainView,view);
      const detail=preview.type==='brush'?' · 放置 '+preview.stamped+'/'+preview.requested+' 件':
        preview.type==='district'?' · '+preview.plots.length+' 栋，沿路 '+preview.stamped+' 件':
        preview.type==='bridge'?' · 跨水 '+preview.waterSpan+' 格':'';
      const message=design.title+detail+' · '+preview.size.join('×')+' · '+preview.count+' 格 · 起点 '+preview.origin.join(', ')+
        ' · 试建评分 '+trials.map(t=>t.score).join('/')+ (best.visual?' · 视觉迭代 '+competition.rounds+' 轮 · 美观 '+best.visual.beauty+' · 融合 '+best.visual.fit:'')+
        (task.auto?'，即将自动施工。':'。/wish preview 显隐，/wish build 施工，/wish cancel 取消。');
      await reply(message,{planId:preview.id,terrain,ghost:terrain?best.changes:ghost});
      state.preview={...preview,design};
      return {action,...preview,modelView,terrainView,attempt,engine,rounds:competition.rounds,score,trials,reportPath,title:design.title};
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
