// Section indexing, palette, fork and first-write section copying adapted from
// WorldSmith 0.5.1, worldsmith-sim/.../SimWorld.java (MIT, (c) 2026 LanStarD).
// This simulator models only the selected volume and static block state.
const AIR='minecraft:air';
const point=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isSafeInteger);
const key=(x,y,z)=>x+','+y+','+z;
const slot=(x,y,z)=>((y&15)<<8)|((z&15)<<4)|(x&15);
import {equalState} from './block-states.mjs';
const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
const natural=s=>/^minecraft:(?:grass_block|dirt|coarse_dirt|stone|andesite|granite|deepslate|clay|sandstone)(?:\[|$)/.test(s);
const earth=s=>/^minecraft:(?:grass_block(?:\[snowy=false\])?|dirt|stone)$/.test(s);
const solid=s=>s!==undefined&&s!==AIR&&!/^minecraft:(?:water|lava|cave_air|void_air|short_grass|tall_grass|snow|fire|powder_snow)(?:\[|$)/.test(s);

export class SimWorld {
  #scan; #palette; #ids; #head; #initial; #delta; #inherited;
  constructor(scan) {
    if(scan instanceof SimWorld){
      this.#scan=scan.#scan;
      this.#head=this.#initial=scan.#head;
      this.#palette=scan.#palette;
      this.#ids=scan.#ids;
      this.#delta=this.#inherited=scan.#delta;
      return;
    }
    const {blocks,...metadata}=scan;
    const {min,max,protectedBoxes=[]}=metadata;
    if(!point(min)||!point(max)||min.some((v,i)=>v>max[i])||
       min.reduce((n,v,i)=>n*(max[i]-v+1),1)>2097152||!Array.isArray(blocks)||
       !Array.isArray(protectedBoxes)||protectedBoxes.length>256||
       protectedBoxes.some(b=>!point(b?.min)||!point(b?.max)||b.min.some((v,i)=>v>b.max[i])))
      throw Error('无效的模拟选区或保护区');
    this.#scan=structuredClone(metadata);
    this.#palette=[AIR];
    this.#ids=new Map([[AIR,0]]);
    this.#head=this.#initial=new Map();
    this.#delta=this.#inherited=new Map();
    for(const [x,y,z,s] of blocks){
      if(!this.contains(x,y,z)||typeof s!=='string'||!s)throw Error('扫描方块无效或超出选区');
      if(s===AIR)continue;
      const id=this.#section(x,y,z),index=slot(x,y,z);
      let section=this.#head.get(id);
      if(!section)this.#head.set(id,section=new Uint32Array(4096));
      if(section[index])throw Error('扫描含重复位置 '+key(x,y,z));
      section[index]=this.#id(s);
    }
  }
  // Immutable section arrays are shared between snapshots; palette is append-only.
  branch(){return new SimWorld(this)}
  #section(x,y,z){return key(Math.floor(x/16),Math.floor(y/16),Math.floor(z/16))}
  #id(s){
    if(!this.#ids.has(s))this.#ids.set(s,this.#palette.push(s)-1);
    return this.#ids.get(s);
  }
  contains(x,y,z){
    const {min,max}=this.#scan;
    return Number.isSafeInteger(x)&&Number.isSafeInteger(y)&&Number.isSafeInteger(z)&&
      x>=min[0]&&x<=max[0]&&y>=min[1]&&y<=max[1]&&z>=min[2]&&z<=max[2];
  }
  protected(x,y,z){
    return this.#scan.protectedBoxes?.some(({min,max})=>
      x>=min[0]&&x<=max[0]&&y>=min[1]&&y<=max[1]&&z>=min[2]&&z<=max[2])??false;
  }
  get(x,y,z){
    if(!this.contains(x,y,z))return undefined;
    return this.#palette[this.#head.get(this.#section(x,y,z))?.[slot(x,y,z)]??0];
  }
  apply(rows){
    if(!Array.isArray(rows)||rows.length>98304)throw Error('模拟变更超过 98304 格');
    const seen=new Set(),edits=new Map(),delta=new Map(this.#delta);
    for(const row of rows){
      if(!Array.isArray(row)||row.length!==5)throw Error('模拟变更格式错误');
      const [x,y,z,before,after]=row,k=key(x,y,z);
      if(!this.contains(x,y,z))throw Error('模拟越界 '+k);
      if(this.protected(x,y,z))throw Error('命中保护区 '+k);
      if(seen.has(k))throw Error('重复写入 '+k);
      seen.add(k);
      if(this.get(x,y,z)!==before)throw Error('方块冲突 '+k);
      if(typeof after!=='string'||!after||after.length>256)throw Error('目标状态无效 '+k);
      if(before===after)continue;
      const id=this.#section(x,y,z);
      if(!edits.has(id))edits.set(id,this.#head.get(id)?.slice()??new Uint32Array(4096));
      edits.get(id)[slot(x,y,z)]=this.#id(after);
      const original=delta.get(k)?.[3]??before;
      if(original===after)delta.delete(k);
      else delta.set(k,[x,y,z,original,after]);
    }
    if(delta.size>98304)throw Error('模拟合计超过 98304 格');
    this.#head=new Map([...this.#head,...edits]);
    this.#delta=delta;
    return this;
  }
  // Diff is against the initial scan; rollback is to the exact fork point.
  diff(){return [...this.#delta.values()].map(row=>row.slice())}
  rollback(){this.#head=this.#initial;this.#delta=this.#inherited;return this}
  snapshot(){
    const blocks=[];
    for(const [id,section] of this.#head){
      const [a,b,c]=id.split(',').map(n=>Number(n)*16);
      for(let i=0;i<4096;i++)if(section[i])
        blocks.push([a+(i&15),b+(i>>8),c+((i>>4)&15),this.#palette[section[i]]]);
    }
    blocks.sort((a,b)=>a[1]-b[1]||a[2]-b[2]||a[0]-b[0]);
    return {...structuredClone(this.#scan),blocks};
  }
  verify(actual){
    const other=Array.isArray(actual)?new SimWorld({...this.#scan,blocks:actual}):new SimWorld(actual);
    for(const p of ['dimension','min','max'])if(JSON.stringify(this.#scan[p])!==JSON.stringify(other.#scan[p]))
      throw Error('回读选区与模拟不符');
    let mismatches=0;
    const examples=[];
    for(const id of new Set([...this.#head.keys(),...other.#head.keys()])){
      const left=this.#head.get(id),right=other.#head.get(id);
      const [a,b,c]=id.split(',').map(n=>Number(n)*16);
      for(let i=0;i<4096;i++){
        const expected=this.#palette[left?.[i]??0],found=other.#palette[right?.[i]??0];
        if(equalState(expected,found))continue;
        mismatches++;
        if(examples.length<5)examples.push([a+(i&15),b+(i>>8),c+((i>>4)&15),expected,found]);
      }
    }
    return {verified:mismatches===0,mismatches,examples};
  }
}

// Six-face components of new material must have a load path to existing ground.
// A missing footing can be extended downward, never through a protected cell.
function foundations(world,rows,repair){
  const cells=new Map(),supports=[];
  let floating=0,fixed=0;
  for(const row of rows)if(solid(row[4]))cells.set(key(...row),row);
  const offsets=[[0,-1,0],[0,1,0],[1,0,0],[-1,0,0],[0,0,-1],[0,0,1]];
  const seen=new Set();
  for(const [id,row] of cells){
    if(seen.has(id))continue;
    const queue=[row];seen.add(id);
    let grounded=false;
    for(let i=0;i<queue.length;i++){
      const [x,y,z]=queue[i];
      if(!cells.has(key(x,y-1,z))&&solid(world.get(x,y-1,z)))grounded=true;
      for(const [dx,dy,dz] of offsets){
        const k=key(x+dx,y+dy,z+dz);
        if(cells.has(k)&&!seen.has(k)){seen.add(k);queue.push(cells.get(k))}
      }
    }
    if(grounded)continue;
    let best;
    if(repair&&supports.length<64)for(const [x,y,z] of queue){
      let b=y-1;
      while(y-b<=12&&world.get(x,b,z)===AIR&&!world.protected(x,b,z))b--;
      const depth=y-b-1;
      if(depth>0&&natural(world.get(x,b,z))&&(!best||depth<best.depth))best={x,b,z,depth};
      if(best?.depth===1)break;
    }
    if(!best||supports.length+best.depth>64||rows.length+supports.length+best.depth>98304){
      floating+=queue.length;
      continue;
    }
    for(let i=1;i<=best.depth;i++)supports.push([best.x,best.b+i,best.z,AIR,'minecraft:cobblestone']);
    fixed++;
  }
  return {floating,supports,fixed};
}

function plotsFor(summary){
  if(summary.type==='district')return summary.plots??[];
  if(summary.habitable||['house','tower','castle','pavilion'].includes(summary.type))return [summary];
  return [];
}
function clear(world,x,y,z){
  return solid(world.get(x,y,z))&&world.get(x,y+1,z)===AIR&&world.get(x,y+2,z)===AIR;
}

function entrance({origin:[x,y,z],size:[w],landscape}){
  const [a,b,c]=landscape?.entry??[x+Math.floor(w/2),y,z];
  const [dx,dz]=({south:[0,-1],east:[-1,0],west:[1,0]})[landscape?.facing]??[0,1];
  return i=>[a+dx*i,b,c+dz*i];
}

// Open only an explicit entrance on a new building, not an arbitrary
// sculpture. A second candidate is evaluated before accepting the edit.
function clearDoors(world,rows,plots){
  const proposed=new Set(rows.filter(r=>r[3]===AIR).map(r=>key(...r)));
  const cut=new Set();
  for(const plot of plots){
    const {size:[w,,d]}=plot;
    const at=entrance(plot),[px,py,pz]=at(-1),pending=[];
    if(w<3||d<3||![-1,0,1].some(dy=>clear(world,px,py+dy,pz)))continue;
    for(let i=0;i<Math.min(5,(plot.landscape?.rotation%180?w:d)-1);i++){
      const [a,y,c]=at(i);
      if(!solid(world.get(a,y,c)))break;
      if(clear(world,a,y,c)){
        if(pending.length&&i>=1&&clear(world,...at(i+1))){
          for(const k of pending)cut.add(k);
        }
        if(pending.length)break;
      }
      for(const h of [y+1,y+2])if(world.get(a,h,c)!==AIR)pending.push(key(a,h,c));
      if(pending.length>4||pending.some(k=>!proposed.has(k)))break;
    }
  }
  return cut;
}

// Cells identify the floor supporting the feet. A legal one-block step requires
// two cells of free space above both surfaces and clearance above the lower side.
function inspect(world,rows,summary,plots){
  const floors=new Map(),inside=new Set(),doors=[],roads=new Set();
  let cramped=0;
  for(const [x,y,z,,s] of rows){
    if(!solid(s))continue;
    const k=key(x,y,z);
    if(clear(world,x,y,z))floors.set(k,[x,y,z]);
    else if(world.get(x,y+1,z)===AIR&&solid(world.get(x,y+2,z)))cramped++;
  }
  if(summary.type==='bridge'){
    for(const p of summary.entrances??[]){
      doors.push(key(...p));
      if(clear(world,...p))floors.set(key(...p),p);
    }
  }
  for(const plot of plots){
    const {origin:[x,y,z],size:[w,,d]}=plot;
    const at=entrance(plot);
    for(const offset of [-1,0,1]){
      const [a,,c]=at(offset);
      const p=key(a,y,c);
      if(offset===-1){
        const h=[y,y-1,y+1].find(v=>clear(world,a,v,c));
        if(h===undefined)doors.push(null);
        else {
          const k=key(a,h,c);
          doors.push(k);floors.set(k,[a,h,c]);roads.add(k);
        }
      }else inside.add(p);
    }
    for(let i=x+1;i<x+w-1;i++)for(let j=z+1;j<z+d-1;j++){
      const k=key(i,y,j);
      if(floors.has(k))inside.add(k);
    }
  }
  const start=doors[0];
  const visited=new Set();
  let connected=0,surfaces=0;
  // Measure the largest connected surface for free-form sculpture, not a
  // random first component which could vary with the drawing order.
  for(const seed of doors.length?[start]:floors.keys()){
    if(!floors.has(seed)||visited.has(seed))continue;
    const queue=[seed];
    visited.add(seed);surfaces++;
    for(let i=0;i<queue.length;i++){
      const [x,y,z]=floors.get(queue[i]);
      for(const [dx,dz] of dirs)for(const dy of [0,1,-1]){
        const n=key(x+dx,y+dy,z+dz);
        if(!floors.has(n)||visited.has(n))continue;
        if(dy===1&&world.get(x,y+3,z)!==AIR)continue;
        if(dy===-1&&world.get(x+dx,y+2,z+dz)!==AIR)continue;
        queue.push(n);visited.add(n);
      }
    }
    connected=Math.max(connected,queue.length);
  }
  const reached=doors.filter(k=>visited.has(k)).length;
  const usable=[...inside].filter(k=>visited.has(k)).length;
  const ratio=inside.size?usable/inside.size:doors.length?reached/doors.length:connected/(floors.size||1);
  const entrances=plots.length?plots.filter((plot,i)=>
    visited.has(doors[i])&&[0,1].every(k=>visited.has(key(...entrance(plot)(k))))).length:reached;
  return {walkable:floors.size,connected,surfaces,reachableRatio:+ratio.toFixed(3),
    entrances:doors.length,reachableEntrances:entrances,interior:inside.size,reachableInterior:usable,
    headroom:floors.size,cramped,roadAccess:roads.size};
}

// Include the transition from the brush to unchanged neighbours. A sharp
// ledge is measured only if created or worsened by this particular edit.
function edgeQuality(scan,world,rows,style){
  const heights=new Map();
  function height(x,z){
    const k=x+','+z;
    if(!heights.has(k)){
      let h=scan.max[1];
      while(h>=scan.min[1]&&world.get(x,h,z)===AIR)h--;
      heights.set(k,natural(world.get(x,h,z))?h:null);
    }
    return heights.get(k);
  }
  const before=new Map();
  for(const [x,y,z,s] of scan.blocks){
    const k=x+','+z;
    if(s!==AIR&&y>(before.get(k)??-Infinity))before.set(k,y);
  }
  const examined=new Set();
  let steepened=0,smoothed=0,roughness=0,edges=0;
  for(const [x,,z] of rows){
    const here=x+','+z;
    if(examined.has(here))continue;
    examined.add(here);
    for(const [dx,dz] of dirs){
      const there=(x+dx)+','+(z+dz);
      if(examined.has(there)||!before.has(here)||!before.has(there))continue;
      const a=height(x,z),b=height(x+dx,z+dz);
      if(a===null||b===null)continue;
      const old=Math.abs(before.get(here)-before.get(there)),now=Math.abs(a-b);
      if(now>1&&now>old)steepened++;
      if(now<old)smoothed++;
      roughness+=Math.max(0,now-1);
      edges++;
    }
  }
  const loss=edges?Math.min(16,(style==='terrace'?5:30)*(steepened+roughness*0.4)/edges):0;
  return {steepened,smoothed,edges,loss};
}

export function assess(scan,changes,summary={}, {repair=true}={}){
  if(!changes.length)throw Error('无可模拟变更');
  const terrain=['terrain','sculpt'].includes(summary.type);
  if(!terrain&&changes.some(c=>c[3]!==AIR||c[4]===AIR))throw Error('建筑试建只允许向空气中新增方块');
  if(terrain&&changes.some(c=>[c[3],c[4]].some(s=>s!==AIR&&!earth(s))))throw Error('雕刻包含非自然地表');
  const base=new SimWorld(scan);
  let world=base.branch().apply(changes);
  const repairs=[],issues=[],plots=plotsFor(summary);
  const {floating,supports,fixed}=terrain?{floating:0,supports:[]}:foundations(world,changes,repair);
  if(supports.length){
    changes=[...supports,...changes];
    world=base.branch().apply(changes);
    repairs.push('为 '+fixed+' 个悬空结构补齐 '+supports.length+' 格支撑');
  }
  let paths=inspect(world,changes,summary,plots);
  if(repair&&plots.length&&(paths.reachableEntrances<plots.length||paths.reachableRatio<0.9)){
    const cut=clearDoors(world,changes,plots);
    if(cut.size){
      const repaired=changes.filter(row=>!cut.has(key(...row)));
      const candidate=base.branch().apply(repaired);
      const next=inspect(candidate,repaired,summary,plots);
      // A deep porch can be reachable while the room behind it is sealed.
      const improves=next.reachableEntrances>paths.reachableEntrances||
        (next.reachableEntrances===paths.reachableEntrances&&next.reachableRatio>paths.reachableRatio);
      if(improves&&foundations(candidate,repaired,false).floating<=floating){
        world=candidate;changes=repaired;paths=next;
        repairs.push('取消 '+cut.size+' 格拟建方块，疏通入口并复查支撑');
      }
    }
  }
  const materials=new Set(changes.map(row=>row[4]).filter(s=>s!==AIR)).size;
  const foundation=(summary.foundation??0)+supports.length;
  const levels=new Set(changes.map(c=>c[1])).size;
  const peaks=new Map();
  for(const [x,y,z] of changes)peaks.set(x+','+z,Math.max(y,peaks.get(x+','+z)??-Infinity));
  const silhouette=new Set(peaks.values()).size;
  const slope=terrain?edgeQuality(scan,world,changes,summary.style):null;
  const metrics={...paths,levels,silhouette,changes:changes.length,volume:summary.size?.reduce((a,b)=>a*b,1)??changes.length,
    ...(slope&&{steepened:slope.steepened,smoothed:slope.smoothed,edges:slope.edges}),
    foundation,floating,materials};
  if(floating)issues.push('存在 '+floating+' 格未连接地面的新结构');
  if(paths.reachableEntrances<paths.entrances)issues.push('入口或道路未连通：'+paths.reachableEntrances+'/'+paths.entrances);
  if(paths.interior&&paths.reachableRatio<0.9)issues.push('可达室内地面不足 90%');
  if(plots.length&&paths.cramped)issues.push('存在 '+paths.cramped+' 处单格净空');
  if(slope?.steepened)issues.push('新增或加剧 '+slope.steepened+' 处较陡边坡');
  const access=paths.entrances?paths.reachableEntrances/paths.entrances:1;
  const deductions={
    support:floating?55:0,access:40*(1-access),
    interior:paths.interior?20*(1-paths.reachableRatio):0,
    clearance:plots.length?Math.min(8,paths.cramped*0.5):0,
    foundation:Math.min(12,30*foundation/changes.length),
    earthwork:terrain?Math.min(6,changes.length/700):0,
    slope:slope?.loss??0,
    // Small tie-breakers only. Flat paths and isolated decorative stamps are intentional.
    silhouette:terrain||summary.type==='brush'?0:Math.max(0,4-silhouette),
    fragmentation:terrain||summary.type==='brush'||paths.entrances?0:4*(1-paths.reachableRatio),
    materials:terrain?0:Math.max(0,4-materials)
  };
  const score=Math.max(0,Math.round(1000-10*Object.values(deductions).reduce((a,b)=>a+b,0))/10);
  return {changes:world.diff(),score,metrics,issues,repairs,deductions};
}
