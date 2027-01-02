import {surface,renderPlan} from './terrain.mjs';
import {compileDesign} from './geometry.mjs';

export const brushGuide='独立种植、成排路灯或散布小品时输出 {"title":"名称","brush":{"spacing":5,"ops":[...],"path":[[2,3],[12,3],[12,20]]}}，path 是相对选区西北角的 XZ 折线，按路程间隔盖印；散布模式改用 count 数量代替 path。单件宽深高不超过 15，避让障碍与保护区。';

function targets({path,count,spacing,seed=23},width,depth){
  if(!Number.isInteger(spacing)||spacing<1||spacing>128)throw Error('笔刷间距须为 1–128');
  if(path!==undefined){
    if(count!==undefined||!Array.isArray(path)||path.length<2||path.length>128||
       path.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isInteger)||
         p[0]<0||p[1]<0||p[0]>=width||p[1]>=depth))throw Error('沿线笔刷需要选区内的 2–128 个相对 XZ 点，不要同时指定 count');
    const points=[];
    let offset=0;
    for(let i=1;i<path.length;i++){
      const [x,z]=path[i-1],dx=path[i][0]-x,dz=path[i][1]-z,len=Math.hypot(dx,dz);
      if(!len)continue;
      while(offset<=len){
        if(points.length>=256)throw Error('沿线结构超过 256 个，请增大间距');
        points.push([Math.round(x+offset*dx/len),Math.round(z+offset*dz/len)]);
        offset+=spacing;
      }
      offset-=len;
    }
    return points;
  }
  if(!Number.isInteger(count)||count<1||count>256||!Number.isSafeInteger(seed))throw Error('散布数量为 1–256，seed 须为整数');
  const cells=Array.from({length:width*depth},(_,i)=>[i%width,Math.floor(i/width)]);
  for(let i=cells.length-1;i>0;i--){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const j=Math.floor((seed/4294967296)*(i+1));
    [cells[i],cells[j]]=[cells[j],cells[i]];
  }
  return cells.slice(0,4096);
}

// Skip whole instances on conflict. We never clip a structure at an obstacle.
export function planBrush(scan,brush){
  const {blocks}=compileDesign(brush);
  const {width,depth,top}=surface(scan);
  const lo=[0,1,2].map(i=>Math.min(...blocks.map(b=>b[i])));
  const [w,h,d]=lo.map((v,i)=>Math.max(...blocks.map(b=>b[i]))-v+1);
  if(Math.max(w,h,d)>15)throw Error('单个笔刷的宽深高均不能超过 15 格');
  const points=targets(brush,width,depth);
  const changes=[],centers=[],taken=new Set();
  let skipped=0;
  candidate:for(const [x,z] of points){
    if(centers.length===brush.count)break;
    const a=x-Math.floor(w/2),b=z-Math.floor(d/2);
    if(a<0||b<0||a+w>width||b+d>depth||
      (brush.count&&centers.some(([cx,cz])=>Math.hypot(x-cx,z-cz)<brush.spacing))){skipped++;continue}
    const y=top[z*width+x]?.[1]+1;
    const ids=[];
    for(let i=0;i<w;i++)for(let j=0;j<d;j++){
      const id=(b+j)*width+a+i,c=top[id];
      if(!c||c[3]!=='terrain'||c[1]+1!==y||taken.has(id)||y+h-1>scan.max[1]){skipped++;continue candidate}
      ids.push(id);
    }
    if(changes.length+blocks.length>98304)throw Error('笔刷总量超过 98304 格，请减少数量');
    centers.push([x,z]);
    for(const id of ids)taken.add(id);
    for(const [u,v,t,s] of blocks)changes.push([scan.min[0]+a+u-lo[0],y+v,scan.min[2]+b+t-lo[2],'minecraft:air',s]);
  }
  if(!changes.length)throw Error('无可用笔刷落点，请避开障碍物并留足边距');
  changes.sort((a,b)=>a[1]-b[1]||a[2]-b[2]||a[0]-b[0]);
  const origin=[0,1,2].map(i=>Math.min(...changes.map(c=>c[i])));
  const size=origin.map((v,i)=>Math.max(...changes.map(c=>c[i]))-v+1);
  const summary={origin,size,count:changes.length,type:'brush',style:brush.path?'path':'scatter',
    foundation:0,requested:brush.count??points.length,stamped:centers.length,skipped};
  return {summary,changes,svg:renderPlan(scan,changes,summary)};
}
