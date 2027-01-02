import {createAgent,request} from './live.mjs';
import {compete} from './trials.mjs';
import {researchModels} from './research.mjs';
import {resolve} from 'node:path';

export function webCommands(call=request,dir=resolve(process.env.ARCHIVOX_HOME||'.archivox-live','web'),models=researchModels){
  const live=createAgent(call,dir);
  let running=false,preview,receipt;
  return async ({action,player,id,dimension,min,max,wish})=>{
    if(action==='status'){
      try{const palette=await call('palette',{});return {online:true,message:running?'处理中':'桥接在线',...palette}}
      catch{return {online:false,message:'未连接本机桥接，展示本地存档'}}
    }
    if(action==='selection'){
      if(!/^[a-zA-Z0-9_]{1,16}$/.test(player||''))throw Error('请输入玩家名称');
      return live('get_selection',{player});
    }
    if(running)throw Error('已有任务正在运行');
    running=true;
    try{
      if(action==='scan'){
        const box={dimension,min,max};
        return {...box,...await call('scan',box)};
      }
      if(action==='plan'){
        preview=null;
        if(typeof wish!=='string'||!wish.trim()||wish.length>256||typeof dimension!=='string'||![min,max].every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isSafeInteger)))throw Error('无效的选区或愿望');
        const box={dimension,min,max},scan={...box,...await call('scan',box)};
        const opts=await models(wish,dir);
        const trials=await compete(scan,wish,{call,...opts});
        let blocks;
        const plan=await live('generate_plan',box,b=>blocks=b,trials);
        await live('validate_build',{id:plan.id});
        preview=plan.id;
        const cells=new Map(scan.blocks.map(b=>[b.slice(0,3).join(),b]));
        for(const b of blocks)cells.set(b.slice(0,3).join(),b);
        return {...box,id:preview,blocks,sceneBlocks:[...cells.values()],summary:trials.best.summary,research:opts.research,message:'模拟通过，等待确认施工'};
      }
      if(action==='build'&&id&&id===preview){
        await live('validate_build',{id});
        preview=null;
        const result=await live('execute_build',{id});
        receipt=result.id;
        return result;
      }
      if(action==='undo'&&id&&id===receipt){
        const result=await live('undo_build',{id});
        receipt=null;
        return result;
      }
      throw Error('请使用本次工作台会话的有效方案或施工回执');
    }finally{running=false}
  };
}
export const command=webCommands();
