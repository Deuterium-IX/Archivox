// Offline-only overlay for the west-facing Alpine survey. No server hooks.
// Coordinates are absolute. The survey's street axis is +X toward the keep.
const H=512*512,key=(x,y,z)=>x+512*z+H*y;
function point(k){
  const y=Math.round(k/H),z=Math.round((k-y*H)/512);
  return [k-y*H-z*512,y,z];
}
const dirs={east:1,south:512,west:-1,north:-512};
const stairs=(f,stone)=>'minecraft:'+stone+'_stairs[facing='+f+',half=bottom,shape=straight,waterlogged=false]';
const nonsolid=/leaves|lamp|lantern|chain|another_furniture:|framedblocks:|water|snow$|_fence/;
const road=/gray_tile|paving|_planks|stone_bricks|deepslate_bricks/;
const entries=rows=>rows.map(row=>[key(...row),row[3]]);
function survey(world,placed,landmarks,noJump){
  const surfaces=new Map();
  for(const k of placed.keys()){
    if(world.has(k+H)||world.has(k+2*H))continue;
    const state=world.get(k);
    if(nonsolid.test(state.split('[')[0]))continue;
    const stair=state.match(/_stairs\[facing=(\w+),half=bottom,shape=straight/);
    if(!stair&&state.includes('_stairs'))continue;
    surfaces.set(k,stair?dirs[stair[1]]:0);
  }
  const start=key(...landmarks.pier),parent=new Map();
  if(surfaces.has(start))parent.set(start,null);
  // Model the two half-block treads. A straight stair can only be traversed
  // lengthwise. Treat furniture as an obstacle and require two full air cells.
  for(const k of parent.keys())for(const d of Object.values(dirs))for(const dy of [0,H,-H]){
    const j=k+d+dy;
    if(parent.has(j)||!surfaces.has(j))continue;
    const from=surfaces.get(k),to=surfaces.get(j);
    if(from&&Math.abs(from)!==Math.abs(d)||to&&Math.abs(to)!==Math.abs(d))continue;
    const step=2*dy/H+(from===-d?1:0)-(to===d?1:0);
    if(Math.abs(step)>(noJump?1:2))continue;
    if(dy>0&&world.has(k+3*H)||dy<0&&world.has(j+3*H))continue;
    parent.set(j,k);
  }
  const report={},routes={};
  for(const [name,p] of Object.entries(landmarks)){
    const goal=key(...p),route=[];
    if(parent.has(goal))for(let k=goal;k!==null;k=parent.get(k))route.push(k);
    let rises=0,drops=0,stairs=0;
    route.reverse();
    for(let i=0;i<route.length;i++){
      const k=route[i],prev=route[i-1];
      if(surfaces.get(k))stairs++;
      if(!i||surfaces.get(k)||surfaces.get(prev))continue;
      if(k-prev>H/2)rises++;
      if(prev-k>H/2)drops++;
    }
    report[name]={reachable:route.length>0,steps:route.length?route.length-1:null,rises,drops,stairs};
    routes[name]=route.map(point);
  }
  return {report,routes};
}

export function alpineRoads({built,natural,plan,prune=[]}){
  // A mast and throne are not standing positions. Target the adjacent deck
  // and audience platform rather than instructing a player to stand inside them.
  const landmarks={...plan.landmarks,ship:[-158,64,-85],throne:[-18,114,-73]};
  if(landmarks?.pier?.join()!=='-159,65,-73'||landmarks.keep.join()!=='-32,111,-73')
    throw Error('Alpine road profile requires the surveyed west-facing plot');
  const terrain=new Map(entries(natural));
  for(const b of prune)terrain.delete(key(...b));
  const placed=new Map(entries(built.blocks)),world=new Map([...terrain,...placed]);
  const before=survey(world,placed,landmarks,false),baseline=survey(world,placed,landmarks,true);
  const delta=new Map(),skipped=[];
  function put(x,y,z,state,replace=false){
    const k=key(x,y,z);
    if(delta.get(k)===state||placed.get(k)===state)return;
    if(world.has(k)&&(!replace||!placed.has(k)||!road.test(placed.get(k)))){
      skipped.push([x,y,z,world.get(k),state]);return;
    }
    delta.set(k,state);
  }
  // Sample fixed grade control points measured from the frozen build. Insert
  // level landings on bends and retain the inn, both gates and chapel sill.
  function run(x,z,dx,dz,controls,material='stone_brick',radius=1,bridge=false){
    const facing=dx===1?'east':dx===-1?'west':dz===1?'south':'north';
    const profile=[];
    for(let i=1;i<controls.length;i++){
      const [a,low]=controls[i-1],[b,high]=controls[i];
      if(high<low||high-low>b-a)throw Error('Grade exceeds one block');
      for(let t=a;t<=b;t++)profile[t]=low+Math.round((high-low)*(t-a)/(b-a));
    }
    for(let t=controls[0][0];t<profile.length;t++){
      const y=profile[t],up=profile[t+1]>y;
      for(let u=-radius;u<=radius;u++){
        const X=x+dx*t+dz*u,Z=z+dz*t+dx*u;
        const k=key(X,y,Z),deck=bridge?'minecraft:spruce_planks':Math.abs(u)===radius?'yuushya:gray_tile':'minecraft:stone_bricks';
        if(!world.has(k)&&!delta.has(k)){
          put(X,y,Z,deck);
          // Fill small irregularities on the existing road. The chapel
          // viaduct instead uses piers, so it doesn't dam the inlet.
          const limit=bridge?(t%6===0&&u!==0?36:1):5;
          for(let j=1;j<=limit&&!world.has(k-j*H)&&!delta.has(k-j*H);j++)
            put(X,y-j,Z,bridge?'minecraft:dark_oak_log[axis=y]':'minecraft:deepslate_bricks');
        }
        if(up)put(X,y+1,Z,stairs(facing,material),true);
      }
    }
  }
  run(-192,-73,1,0,[[74,65],[76,65],[83,72],[85,73],[88,73],[92,75],[94,76],
    [105,76],[110,80],[112,81],[114,81]]);
  run(-192,-73,1,0,[[115,80],[121,80],[126,81],[129,82],[131,82]]);
  for(let z=-74;z<=-72;z++)put(-77,81,z,stairs('west','stone_brick'));
  // Work around the old narrow path underneath the guildhall's eaves.
  run(-128,-73,0,1,[[2,65],[4,65],[13,74],[15,74],[24,83],[26,83],[35,92],[40,92]],'spruce',1,true);
  run(-129,-34,1,0,[[0,92],[6,92]],'spruce',1,true);
  // South return ramp: the first landing is below the upper gallery.
  run(-62,-73,0,1,[[1,82],[5,82],[14,91],[21,91]]);
  run(-62,-52,1,0,[[0,91],[1,91],[4,94],[7,94]]);
  run(-56,-52,0,-1,[[0,94],[4,94],[19,109],[22,109]]);
  run(-56,-73,1,0,[[0,109],[1,109],[3,111]]);
  run(-192,-73,1,0,[[171,111],[174,114]],'dark_oak');
  for(const x of [-158,-157])put(x,65,-83,stairs('south','spruce'));
  const updated=new Map([...placed,...delta]);
  const after=survey(new Map([...terrain,...updated]),updated,landmarks,true);
  const unpack=m=>Array.from(m,([k,s])=>[...point(k),s]);
  return {blocks:unpack(updated),changes:unpack(delta),before:before.report,after:after.report,
    beforeWithoutJump:baseline.report,routes:after.routes,skipped,
    notes:['仅离线预览，原建筑、存档与自然方块不变。','起点为码头，原路允许整格跳跃，修正后按不跳跃检查。',
      '按方块网格估算两格净空与直梯半格台阶，未模拟碰撞箱、动态楼梯转角、树叶更新或玩家移动。',
      'ship 指桅杆旁的甲板，throne 指王座前平台。']};
}
