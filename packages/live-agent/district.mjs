import {compileDesign} from './geometry.mjs';
import {analyze,plan,renderPlan} from './planner.mjs';

export const districtGuide = [
  '若需求是建筑群、聚落或多座独立建筑，输出 {"title":"名称","district":{"lots":[{"name":"建筑名","copies":2,"ops":[...]}],"road":"stone_bricks","brush":{"spacing":6,"ops":[...]}}}，无需顶层 ops。',
  '每个 lot 各自设计，copies 表示重复实例，合计 2–16 座。系统分配地块并自动绕障碍连接北侧入口，北面最小 Z 中点留两格高门洞，地板位于 y=0。建筑尽量紧凑，每块地四周需留一格空隙。road 是道路材料名。',
  'brush 可省略，是沿路每隔 spacing 格盖印的小型路灯或花坛，宽深最多 3 格，高度最多 8 格，同样使用 ops。'
].join('\n');

const key=(x,z)=>x+','+z;
const steps=[[1,0],[0,1],[-1,0],[0,-1]];
const footprint=blocks=>{
  const axis=i=>blocks.map(b=>b[i]);
  const min=[0,1,2].map(i=>Math.min(...axis(i)));
  const size=min.map((v,i)=>Math.max(...axis(i))-v+1);
  return {size,min};
};

// Try several rectangular subdivisions. Each building is grounded independently.
function subdivide(scan,buildings){
  const {min,max}=scan;
  const width=max[0]-min[0]+1,depth=max[2]-min[2]+1;
  const layouts=[];
  for(let cols=1;cols<=buildings.length;cols++){
    const rows=Math.ceil(buildings.length/cols);
    const w=Math.floor(width/cols),d=Math.floor(depth/rows);
    if(buildings.every(b=>b.size[0]+2<=w && b.size[2]+2<=d))
      layouts.push({cols,rows,score:Math.abs(Math.log(w/d))+(cols*rows-buildings.length)/buildings.length});
  }
  if(!layouts.length)throw Error('聚落过密，请缩小每栋的宽深或减少栋数，每个地块四周至少空一格');
  let error;
  for(const {cols,rows} of layouts.sort((a,b)=>a.score-b.score).slice(0,4)){
    const placed=[];
    try {
      for(let i=0;i<buildings.length;i++){
        const col=i%cols,row=Math.floor(i/cols);
        const x=min[0]+Math.floor(col*width/cols),z=min[2]+Math.floor(row*depth/rows);
        const X=min[0]+Math.floor((col+1)*width/cols)-1,Z=min[2]+Math.floor((row+1)*depth/rows)-1;
        const sub={...scan,min:[x+1,min[1],z+1],max:[X-1,max[1],Z-1],
          blocks:scan.blocks.filter(([a,,b])=>a>x&&a<X&&b>z&&b<Z)};
        const p=plan(sub,'',buildings[i]);
        placed.push({name:buildings[i].name,changes:p.changes,...p.summary});
      }
      return placed;
    } catch(e) {error=e}
  }
  throw error;
}

// Shortest walkable connection to the existing street network. No diagonal cuts.
function streets(plots,ground) {
  const network=new Set();
  for(const {origin:[x,y,z],size:[w]} of plots){
    const start=key(x+Math.floor(w/2),z-1);
    const entrance=ground.get(start);
    if(!entrance || Math.abs(entrance[1]-y)>1)throw Error('建筑北门外无法安全连接道路，请调整建筑尺寸或地块');
    const queue=[start],parent=new Map([[start,null]]);
    let hit=null;
    for(let i=0;i<queue.length;i++){
      const k=queue[i];
      if(!network.size||network.has(k)){hit=k;break}
      const [a,b,c]=ground.get(k);
      for(const [dx,dz] of steps){
        const n=key(a+dx,c+dz),v=ground.get(n);
        if(!v||parent.has(n)||Math.abs(v[1]-b)>1)continue;
        parent.set(n,k);queue.push(n);
      }
    }
    if(hit===null)throw Error('道路被水体、保护区或陡坡隔断，请缩小聚落或改变选区');
    for(let k=hit;k!==null;k=parent.get(k))network.add(k);
  }
  return network;
}

export function planDistrict(scan,spec){
  if(!Array.isArray(spec?.lots)||!spec.lots.length||spec.lots.length>16)throw Error('需要 1–16 组建筑');
  const buildings=[];
  let total=0;
  for(const lot of spec.lots){
    const copies=lot.copies??1;
    if(!Number.isInteger(copies)||copies<1||buildings.length+copies>16)throw Error('最多 16 座建筑');
    const {blocks}=compileDesign(lot);
    total+=blocks.length*copies;
    if(total>98304)throw Error('聚落建筑合计超过 98304 格');
    const {size}=footprint(blocks);
    for(let i=0;i<copies;i++)buildings.push({name:String(lot.name||'建筑').slice(0,32),blocks,size});
  }
  if(buildings.length<2)throw Error('聚落至少需要两座建筑');
  const plots=subdivide(scan,buildings);
  const ground=new Map();
  for(const [x,y,z,kind] of analyze(scan).columns){
    if(kind!=='terrain'||y+3>scan.max[1])continue;
    if(scan.protectedBoxes?.some(({min,max})=>x>=min[0]&&x<=max[0]&&z>=min[2]&&z<=max[2]))continue;
    ground.set(key(x,z),[x,y+1,z]);
  }
  const changes=plots.flatMap(p=>p.changes);
  for(const {origin:[x,,z],size:[w,,d]} of plots){
    for(let a=x;a<x+w;a++)for(let b=z;b<z+d;b++)ground.delete(key(a,b));
  }
  const network=streets(plots,ground);
  const road=compileDesign({ops:[['box',spec.road??'stone_bricks',0,0,0,0,0,0]]}).blocks[0][3];
  for(const k of network)changes.push([...ground.get(k),'minecraft:air',road]);
  let stamped=0,skipped=0;
  if(spec.brush){
    const spacing=spec.brush.spacing??6;
    if(!Number.isInteger(spacing)||spacing<2||spacing>64)throw Error('沿路间隔需为 2–64 格');
    const {blocks}=compileDesign(spec.brush);
    const {size:[w,h,d],min:[x0,,z0]}=footprint(blocks);
    if(w>3||d>3||h>8)throw Error('沿路结构最多为 3×8×3 格');
    let i=0;
    for(const k of network){
      if(i++%spacing)continue;
      const [x,,z]=ground.get(k);
      let placed=false;
      for(const [dx,dz] of steps){
        const a=x+dx*Math.ceil((w+1)/2)-Math.floor(w/2),b=z+dz*Math.ceil((d+1)/2)-Math.floor(d/2);
        const cells=Array.from({length:w*d},(_,j)=>key(a+j%w,b+Math.floor(j/w)));
        const y=ground.get(cells[0])?.[1];
        if(y===undefined||y+h-1>scan.max[1]||cells.some(c=>ground.get(c)?.[1]!==y||network.has(c)))continue;
        for(const [u,v,t,s] of blocks)changes.push([a+u-x0,y+v,b+t-z0,'minecraft:air',s]);
        for(const c of cells)ground.delete(c);
        placed=true;stamped++;break;
      }
      if(!placed)skipped++;
      if(changes.length>98304)throw Error('含道路与沿线结构超过 98304 格');
    }
  }
  if(changes.length>98304)throw Error('总施工量超过 98304 格');
  changes.sort((a,b)=>a[1]-b[1]||a[2]-b[2]||a[0]-b[0]);
  const {size,min:origin}=footprint(changes);
  const summary={type:'district',style:'custom',count:changes.length,size,origin,
    foundation:plots.reduce((n,p)=>n+p.foundation,0),roadCells:network.size,stamped,skipped,
    plots:plots.map(({name,origin,size})=>({name,origin,size}))};
  return {changes,summary,svg:renderPlan(scan,changes,summary)};
}
