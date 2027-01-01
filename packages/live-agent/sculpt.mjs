// Portions ported from WorldSmith v0.5.1 (MIT), Copyright (c) 2026 LanStarD.
// TerrainSculptService.brush / erode / shapeColumn, NoiseField.smoothstep,
// TerrainMath.anchoredHeight (one anchor). Operates on immutable scan data.
import {surface} from './terrain.mjs';

export const sculptGuide=[
  '地形雕刻使用 sculpt 对象，例如 {"mode":"raise","center":[15,15],"radius":9,"amount":2,"feather":0.6}。',
  'mode 可选 raise 抬升、lower 降低、flatten 平整、smooth 平滑、terrace 梯田、erode 热力侵蚀。',
  'center 为相对选区西北角的整数 XZ，默认居中。radius 为 1–32，feather 为 0–1 的外圈羽化比例，0 为硬边。',
  '抬升/降低 amount 为 1–4；平整/梯田 target 是相对选区最低 Y 的整数，默认取中心表面，梯田 step 为 2–4。侵蚀 iterations 为 1–8。',
  '只修改内部连续泥土、草地、石面。每列高度变化最多 4 格，每次最多 4096 格，最低变更点下方需有两格土石，不会挖穿或排水。'
].join('\n');

const air='minecraft:air', dirt='minecraft:dirt';
const natural=new Set([dirt,'minecraft:stone','minecraft:grass_block','minecraft:grass_block[snowy=false]']);
const modes=new Set(['raise','lower','flatten','smooth','terrace','erode']);
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function integer(value,min,max,key){
  if(!Number.isInteger(value)||value<min||value>max)throw Error(key+' 需要 '+min+'–'+max+' 的整数');
  return value;
}

// WorldSmith's cubic falloff with an optional flat inner disk. At full
// feather this is the original single-anchor blend at unit strength.
function weight(distance,radius,feather){
  if(!feather)return distance<=radius?1:0;
  const t=clamp((distance-radius*(1-feather))/(radius*feather),0,1);
  return 1-t*t*(3-2*t);
}

// WorldSmith thermal erosion. Move one cell to the steepest lower neighbour
// per pass. Limit the domain to the brush and exclude blocked columns.
function erode(terrain,active,iterations){
  const {width,top}=terrain;
  const heights=Int32Array.from(top,c=>c?.[1]??0);
  const delta=new Int16Array(heights.length);
  for(let pass=0;pass<iterations;pass++){
    for(const i of active.keys()){
      let drop=1,recipient=-1;
      for(const n of [i-1,i+1,i-width,i+width]){
        if(!active.has(n))continue;
        const difference=heights[i]+delta[i]-heights[n]-delta[n];
        if(difference>drop){drop=difference;recipient=n}
      }
      if(recipient>=0){delta[i]--;delta[recipient]++}
    }
    for(const i of active.keys()){heights[i]+=delta[i];delta[i]=0}
  }
  return heights;
}

export function sculpt(scan,spec){
  if(!modes.has(spec?.mode))throw Error('未知地形雕刻模式');
  const terrain=surface(scan),{width,depth,top}=terrain;
  const {min,max}=scan, area=width*depth;
  const {mode,center=[Math.floor(width/2),Math.floor(depth/2)],feather=0.5}=spec;
  if(!Array.isArray(center)||center.length!==2)throw Error('center 应为局部 [x,z]');
  const cx=integer(center[0],0,width-1,'center.x'), cz=integer(center[1],0,depth-1,'center.z');
  const radius=integer(spec.radius??8,1,32,'radius');
  const amount=integer(spec.amount??2,1,4,'amount');
  const step=integer(spec.step??2,2,4,'step');
  const iterations=integer(spec.iterations??4,1,8,'iterations');
  if(!Number.isFinite(feather)||feather<0||feather>1)throw Error('feather 须为 0–1 的数');
  const anchor=top[cz*width+cx];
  if((mode==='flatten'||mode==='terrace')&&spec.target===undefined&&anchor?.[3]!=='terrain')
    throw Error('中心地面不可用，请指定局部 target 高度');
  const target=spec.target===undefined?anchor?.[1]:min[1]+integer(spec.target,0,max[1]-min[1],'target');

  // Dense, bounded lookup avoids a string-keyed hash table for every block.
  const cells=new Array(area*(max[1]-min[1]+1));
  for(const [x,y,z,state] of scan.blocks){
    const index=(y-min[1])*area+(z-min[2])*width+x-min[0];
    if(cells[index]!==undefined)throw Error('重复的扫描坐标');
    cells[index]=state;
  }
  const state=(i,y)=>cells[(y-min[1])*area+i]??air;
  const dirs=[-1,1,-width,width];
  const active=new Map();
  let skipped=0;
  for(let x=Math.max(1,cx-radius);x<=Math.min(width-2,cx+radius);x++){
    for(let z=Math.max(1,cz-radius);z<=Math.min(depth-2,cz+radius);z++){
      const i=z*width+x, w=weight(Math.hypot(x-cx,z-cz),radius,feather);
      if(w<=0)continue;
      if(top[i]?.[3]!=='terrain'||!natural.has(state(i,top[i][1]))||
          dirs.some(d=>!top[i+d]||top[i+d][3]!=='terrain')){
        skipped++;
        continue;
      }
      active.set(i,w);
    }
  }
  const eroded=mode==='erode'?erode(terrain,active,iterations):null;
  function desired(i,y){
    switch(mode){
      case 'raise':return y+amount;
      case 'lower':return y-amount;
      case 'flatten':return target;
      case 'terrace':return target+step*Math.round((y-target)/step);
      case 'smooth':return (2*y+dirs.reduce((sum,d)=>sum+top[i+d][1],0))/6;
      case 'erode':return eroded[i];
    }
  }

  // Only edit continuous surface layers. Never bridge an unseen cavity, open
  // a fluid pocket or modify a neighbouring block to make a column eligible.
  function safe(i,low,high){
    if(low-2<min[1]||high>max[1])return false;
    for(let y=low-2;y<=top[i][1];y++)if(!natural.has(state(i,y)))return false;
    for(const d of dirs)for(let y=low;y<=high;y++){
      if(y<=top[i+d][1]&&!natural.has(state(i+d,y)))return false;
    }
    return true;
  }
  const changes=[];
  let columns=0,cut=0,raised=0,replaced=0;
  for(const [i,w] of active){
    const [x,y,z]=top[i],before=state(i,y);
    const after=y+Math.round(clamp(desired(i,y)-y,-4,4)*w);
    if(after===y)continue;
    const grass=before.startsWith('minecraft:grass_block');
    const change=(h,to)=>changes.push([x,h,z,state(i,h),to]);
    if(after>y){
      if(!safe(i,grass?y:y+1,after)){skipped++;continue}
      if(grass){change(y,dirt);replaced++}
      for(let h=y+1;h<=after;h++)change(h,h===after?before:grass?dirt:before);
      raised+=after-y;
    } else {
      if(!safe(i,after+1,y)){skipped++;continue}
      for(let h=y;h>after;h--)change(h,air);
      if(grass&&state(i,after)!==before&&safe(i,after,y)){change(after,before);replaced++}
      cut+=y-after;
    }
    columns++;
    if(changes.length>4096)throw Error('雕刻超过 4096 格，请缩小半径或高度');
  }
  if(!changes.length&&spec.allowNoop!==true)
    throw Error('没有可安全雕刻的高度变化，请检查地面、边界、保护区和下方两层连续土石');
  const origin=changes.length?[0,1,2].map(i=>Math.min(...changes.map(c=>c[i]))):[...min];
  const size=origin.map((v,i)=>changes.length?Math.max(...changes.map(c=>c[i]))-v+1:0);
  return {changes,summary:{type:'sculpt',style:mode,origin,size,count:changes.length,foundation:0,
    columns,cut,raised,replaced,skipped}};
}
