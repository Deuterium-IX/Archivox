import {inspectWorld as run} from './cathedral-run.mjs';
import {votiv} from './votiv.mjs';
import {study,researchGuide,parseStudy} from './research.mjs';
import {readFile} from 'node:fs/promises';
import {traceCathedral} from './reference.mjs';
import {join} from 'node:path';

export function flight(best,extra=false){
  const [x,y,z]=best.summary.origin;
  const p=(dx,dy,dz,yaw,pitch,night,label)=>({x:x+dx+.5,y:y+dy,z:z+dz+.5,yaw,pitch,night,label});
  return extra?[p(32,4,69,0,-9,false,'祭坛'),p(32,17,-18,0,-12,false,'玫瑰窗'),p(105,48,8,57,17,false,'横厅飞扶壁')]:
   [p(75,31,-66,22,-8,false,'双塔前庭'),p(32,2,20,0,-14,false,'中殿'),
    p(3,34,-66,-16,-8,true,'夜景'),p(32,4,51,180,-19,true,'回望花窗')];
}
const changes={
  rose:s=>({roseRadius:s.roseRadius===7?6:7}),
  motif:s=>({style:s.style==='flamboyant'?'rayonnant':'flamboyant'}),
  lamps:s=>({lighting:s.lighting==='pearl'?'warm':'pearl'}),
  carpet:s=>({carpet:s.carpet==='blue'?'red':'blue'}),
  glass:s=>({glass:s.glass==='blue'?'purple':'blue'}),
  timber:s=>({wood:s.wood==='dark_oak'?'spruce':'dark_oak'})
};
export function revise(base,actions){
  const settings={...base.settings};
  for(const key of actions)Object.assign(settings,changes[key](settings));
  return votiv(settings).blocks;
}
export async function inspectWorld(ctx){
  const {input,request}=ctx;
  const palette=await request('palette',{});
  console.log('VIENNA palette',palette);
  const profile={
    gallery:'../gallery-v2',image:'../gallery/vienna.jpg',
    async design(image,wish,gallery){
      const topic='维也纳还愿教堂 Votivkirche 长宽高、双塔、花窗与三廊平面。'+wish;
      const doc=input.cached?parseStudy(await readFile(join(gallery,'research.json'),'utf8')):await study(topic,gallery);
      const proposal=input.cached?JSON.parse(await readFile('../gallery/brief.json','utf8')):await traceCathedral(image,topic+researchGuide(doc));
      const spec={...proposal.spec,spireHeight:98,roseRadius:6,bays:5,aisleWidth:8,spire:'openwork'};
      return {...proposal,spec,observed:proposal.observed,inferred:'采用 1 米一格，99 层。横厅外宽 55，主墙纵长约 85，沿用试验场北向入口。其余细节推断。',research:doc};
    },
    generate(spec){
      const base=votiv(spec);
      const missing=[...new Set(base.blocks.map(b=>b[3].split('[')[0]).filter(s=>!s.startsWith('minecraft:')&&!palette.installed.includes(s)))];
      if(missing.length)throw Error('缺少模组 '+missing.join());
      return base;
    },
    route:(_,best)=>flight(best),extra:best=>flight(best,true),revise,
    edits:'。仅允许 rose 调整玫瑰窗尺寸、motif 改窗花和屋面纹样、lamps 调整灯具色温、carpet 调整地毯颜色、glass 调整玻璃配色、timber 改变长椅木种。只能选未使用的键。维也纳还愿教堂主体约85×55×99米，避免只因拍摄视角变化扣分。',
    choose(base,actions,suggestions){
      const next=new Set(actions);
      for(const key of [...suggestions,'motif','lamps','rose','timber']){
        if(Object.hasOwn(changes,key))next.add(key);
        if(next.size===actions.length+2)break;
      }
      return [...next];
    }
  };
  await run({...ctx,profile});
  const {photograph}=await import('./retake.mjs');
  await photograph({...ctx,input:{survey:true},gallery:process.env.ARCHIVOX_GALLERY||profile.gallery});
}
