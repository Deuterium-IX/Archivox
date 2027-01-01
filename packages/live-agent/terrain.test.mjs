import { test } from "node:test";
import assert from "node:assert/strict";
import { planBridge, plan, renderPlan } from "./planner.mjs";

function region(w,d,get) {
  const min=[-12,56,39],max=[w-13,85,d+38],blocks=[];
  for(let x=0;x<w;x++)for(let z=0;z<d;z++){
    const [y,state="stone"]=get(x,z);
    blocks.push([x+min[0],y,z+min[2],"minecraft:"+state]);
  }
  return {min,max,blocks,dimension:"minecraft:overworld"};
}
function river(axis,bankHeight=63){
  return region(24,24,(x,z)=>{
    const [i,j]=axis==="x"?[x,z]:[z,x];
    if (i<6+j%2) return [63];
    if (i>=17+j%3) return [bankHeight];
    return [64,"water[level=0]"];
  });
}

for (const axis of ["x","z"]) test(axis+" bridge spans uneven shores with one-block step access",()=>{
  const scan=river(axis,68);
  const {changes,summary,svg}=planBridge(scan,{width:6,style:"chinese",material:"minecraft:oak_planks"});
  assert.equal(summary.axis,axis);
  assert.equal(summary.width,6);
  assert.equal(svg,renderPlan(scan,changes,summary));
  assert.equal(new Set(changes.map(c=>c.slice(0,3).join())).size,changes.length);
  assert.equal(summary.count,changes.length);
  const ground=new Map(scan.blocks.map(([x,y,z])=>[[x,z].join(),y]));
  for(const [x,y,z,before] of changes){
    assert.equal(before,"minecraft:air");
    assert(y>ground.get([x,z].join()));
    assert([x,y,z].every((v,i)=>v>=scan.min[i]&&v<=scan.max[i]));
  }
  const [a,b]=summary.entrances;
  const primary=axis==="x"?0:2, cross=2-primary;
  const walk=changes.filter(c=>c[cross]===a[cross]&&c[4]==="minecraft:oak_planks")
    .sort((u,v)=>u[primary]-v[primary]);
  assert.equal(walk.length,b[primary]-a[primary]-1);
  let last=a[1];
  for(const cell of [...walk,b]){
    assert(Math.abs(last-cell[1])<=1);
    assert(!changes.some(c=>c[0]===cell[0]&&c[2]===cell[2]&&c[1]>cell[1]));
    last=cell[1];
  }
});

test("Bridges cannot pass through a protected footprint, even over water",()=>{
  const scan=river("x");
  scan.protectedBoxes=[{min:[-1,65,48],max:[0,80,55]}];
  const {changes}=planBridge(scan);
  assert(changes.every(c=>c[2]<48||c[2]>55));
  scan.protectedBoxes[0]={min:[-1,65,39],max:[0,80,62]};
  assert.throws(()=>planBridge(scan),/保护区/);
});

test("Requires clear access, genuine banks and allowed materials",()=>{
  const scan=river("x");
  assert.throws(()=>planBridge(scan,{axis:"z"}),/两岸/);
  assert.throws(()=>planBridge(scan,{width:2}),/宽度/);
  assert.throws(()=>planBridge(scan,{material:"chest"}),/材料/);
  assert.throws(()=>planBridge(scan,{material:"air"}));
  assert.throws(()=>planBridge(region(12,12,()=>[63])),/两岸/);
  assert.throws(()=>planBridge(region(12,12,()=>[63,"water"])),/两岸/);
  assert.throws(()=>planBridge(river("x",81)),/两岸/);
  scan.max[1]=66;
  assert.throws(()=>planBridge(scan),/净空/);
});

test("Large gradual slopes are supported, abrupt cliffs and steep terrain remain excluded",()=>{
  const slope=region(7,7,(x,z)=>[60+x+z]);
  const result=plan(slope,"中式凉亭");
  assert.equal(result.summary.origin[1],73);
  assert.equal(result.summary.foundation,6*49);
  assert.throws(()=>plan(region(7,7,(x,z)=>[60+x*2+z]),"中式凉亭"),/地基/);
  assert.throws(()=>plan(region(7,7,x=>[x===0?60:66]),"中式凉亭"),/地基/);
});

test("Planning a house respects the whole protected XZ footprint and rejects bad bounds",()=>{
  const scan=region(16,7,()=>[60]);
  scan.protectedBoxes=[{min:[-7,63,41],max:[-4,64,43]}];
  assert(plan(scan,"中式凉亭").changes.every(c=>c[0]>-4));
  scan.protectedBoxes=[{min:[-7,63,41],max:[-8,64,43]}];
  assert.throws(()=>plan(scan,"中式凉亭"),/保护区/);
});

test("Isolated diagonal pools are not mistaken for a continuous waterway",()=>{
  const diagonal=region(12,5,(x,z)=>[62,x===z+3?"water":"stone"]);
  assert.throws(()=>planBridge(diagonal,{axis:"x"}),/连续水面/);
});

test("A flat 32×32 channel supports both approaches without modifying the river bed",()=>{
  const scan=region(32,32,x=>x>=10&&x<=21?[64,"water"]:[63]);
  const result=planBridge(scan,{style:"modern"});
  assert.equal(result.summary.axis,"x");
  assert.equal(result.summary.waterSpan,12);
  assert(result.changes.every(([x,y])=>y>(x>=-2&&x<=9?64:63)));
});
