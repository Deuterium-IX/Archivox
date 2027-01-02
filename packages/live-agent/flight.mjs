import {SimWorld} from './simulator.mjs';

const AIR='minecraft:air',EYE=1.62,DEG=180/Math.PI;
const key=(x,y,z)=>[x,y,z].join(',');
const directions=[[1,0],[-1,0],[0,1],[0,-1]];
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(n,lo));
const round=n=>Math.round(n*100)/100;

// Minecraft coordinates are feet, positive Z is south and positive pitch looks down.
function look([x,y,z],[tx,ty,tz],night,label){
  const dx=tx-x,dz=tz-z;
  return {x,y,z,yaw:round(Math.atan2(-dx,dz)*DEG),
    pitch:round(Math.atan2(y+EYE-ty,Math.hypot(dx,dz))*DEG),night,label};
}

// Require a new floor, new roof and walls on at least three sides. Glass counts
// as a wall, but an open doorway and the remaining three walls still form a room.
function room(world,built,mask){
  const seats=new Map();
  for(const [x,floor,z] of built){
    const y=floor+1;
    if(world.get(x,y,z)!==AIR||world.get(x,y+1,z)!==AIR)continue;
    let roof=y+2;
    while(roof-y<32&&world.get(x,roof,z)===AIR)roof++;
    if(!mask.has(key(x,roof,z)))continue;
    let walls=0;
    for(const [dx,dz] of directions){
      for(let i=1;i<=32;i++){
        const a=x+dx*i,b=z+dz*i;
        if(world.get(a,y+1,b)===AIR)continue;
        if(mask.has(key(a,y+1,b)))walls++;
        break;
      }
    }
    if(walls>=3)seats.set(key(x,y,z),[x,y,z]);
  }
  // Longest unobstructed chord, viewed from both ends. Check both sides of
  // diagonal steps so a gap at the shared corner of two walls isn't a sightline.
  let pair,score=-Infinity;
  for(const start of [...seats.values()].sort((a,b)=>a[1]-b[1]||a[2]-b[2]||a[0]-b[0])){
    const [x,y,z]=start;
    for(const [dx,dz] of [[1,1],[1,-1],[1,0],[0,1]]){
      for(let i=1;i<=32;i++){
        const a=x+i*dx,b=z+i*dz;
        if(world.get(a,y+1,b)!==AIR)break;
        if(dx&&dz&&(world.get(a-dx,y+1,b)!==AIR||world.get(a,y+1,b-dz)!==AIR))break;
        const end=seats.get(key(a,y,b));
        if(!end)continue;
        const value=i*Math.hypot(dx,dz)+(dx&&dz?1:0)-0.1*y;
        if(value>score){score=value;pair=[start,end]}
      }
    }
  }
  if(!pair)return;
  return pair.map(([x,y,z],i)=>{
    const [a,,b]=pair[1-i];
    return look([x+.5,y,z+.5],[a+.5,y+1.4,b+.5],!!i,i?'夜晚室内':'白天室内');
  });
}

export function flight(scan,trial){
  const {changes,summary}=trial;
  if(!changes.length)throw Error('没有可取景的方块');
  const world=new SimWorld(scan).apply(changes);
  const built=changes.filter(b=>!/^minecraft:(air|grass_block|dirt)(\[|$)/.test(b[4]));
  const focus=built.length?built:changes;
  const mask=new Set(focus.map(([x,y,z])=>key(x,y,z)));
  const lo=[0,1,2].map(i=>Math.min(...focus.map(b=>b[i])));
  const size=lo.map((v,i)=>Math.max(...focus.map(b=>b[i]))+1-v);
  const [cx,cy,cz]=lo.map((v,i)=>v+size[i]/2);
  const [w,h,d]=size;
  const {min,max}=scan;
  const interior=built.length&&!['bridge','sculpt'].includes(summary?.type)?room(world,built,mask):null;

  function exterior(night,close){
    const side=night?1:-1;
    const range=close?Math.max(4,Math.max(w,d)*.74):Math.max(7,h*1.32,Math.hypot(w,d)*1.16);
    const target=[cx,cy-(close ? .22 : .06)*h,cz];
    const ideal=target[1]+(close?1.5:range*.38);
    let best,loss=Infinity;
    // Slide around the desired azimuth and rise above intervening trees.
    // Require both the feet and the camera to be in air inside the scan.
    for(const angle of (close?[15,30,45]:[35,50,20,65])){
      for(const factor of [1,.84,1.18,.66]){
        const x=clamp(Math.floor(cx+side*range*factor*Math.sin(angle/DEG)),min[0],max[0])+.5;
        const z=clamp(Math.floor(cz-range*factor*Math.cos(angle/DEG)),min[2],max[2])+.5;
        for(const rise of [0,2,4,7,11,16,24]){
          const y=clamp(Math.round(ideal-EYE)+rise,min[1],max[1]-1);
          if(world.get(x-.5,y,z-.5)!==AIR||world.get(x-.5,y+1,z-.5)!==AIR)continue;
          const distance=Math.hypot(cx-x,cz-z);
          if(distance<1)continue;
          let cost=Math.abs(distance-range)+Math.abs(y+EYE-ideal)*.7;
          for(const dy of [-h*.3,0,h*.3]){
            const steps=Math.ceil(2*Math.hypot(distance,target[1]+dy-y-EYE));
            for(let i=1;i<steps;i++){
              const t=i/steps;
              const a=Math.floor(x+(cx-x)*t),b=Math.floor(y+EYE+(target[1]+dy-y-EYE)*t),c=Math.floor(z+(cz-z)*t);
              if(mask.has(key(a,b,c)))break;
              if(world.get(a,b,c)!==AIR){cost+=range;break}
            }
          }
          if(cost<loss){best=[x,y,z];loss=cost}
        }
      }
    }
    if(!best)throw Error('取景空间不足，请扩大选区或增加上方净空');
    return look(best,target,night,close?(night?'夜晚近景':'白天近景'):(night?'夜晚东北外景':'白天西北外景'));
  }
  return [exterior(false,false),interior?.[0]??exterior(false,true),
    exterior(true,false),interior?.[1]??exterior(true,true)];
}
