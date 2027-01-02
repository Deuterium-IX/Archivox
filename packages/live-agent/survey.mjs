const deg=180/Math.PI, eye=1.62, round=n=>Math.round(n*100)/100;

// North-facing buildings on an isolated flat test plot. Exterior orbits may
// leave the scan. Interior visibility treats even transparent voxels as solid.
export function survey({blocks,origin,min,max},{fov=70,aspect=16/9}={}){
  const base=origin[1],occupied=new Set(),columns=new Map();
  const width=max[0]-min[0]+1,depth=max[2]-min[2]+1;
  const index=(x,y,z)=>((y-min[1])*depth+z-min[2])*width+x-min[0];
  let high=base;
  for(const [x,y,z,state] of blocks){
    if(/^minecraft:(air|cave_air|void_air)$/.test(state))continue;
    occupied.add(index(x,y,z));
    if(y<=base||/_leaves|_log/.test(state))continue;
    const k=index(x,base,z);
    if((columns.get(k)?.[1]??base)<y+1)columns.set(k,[x,y+1,z]);
    high=Math.max(high,y+1);
  }
  const h=high-base,rows=new Map(),points=[];
  let left=Infinity,right=-Infinity;
  for(const [x,top,z] of columns.values()){
    if(top<base+h*.15)continue;
    left=Math.min(left,x);right=Math.max(right,x);
    const row=rows.get(z)??[Infinity,-Infinity];
    rows.set(z,[Math.min(row[0],x),Math.max(row[1],x)]);
    for(const dx of [0,1])for(const dz of [0,1])for(const y of [base,top])points.push([x+dx,y,z+dz]);
  }
  if(!points.length)return [];
  const front=Math.min(...rows.keys()),length=Math.max(...rows.keys())+1-front;
  const cx=(left+right+1)/2,w=right-left+1;
  const wide=[...rows].filter(([z,[a,b]])=>z>front+.4*length&&b-a+1>=w*.91).map(([z])=>z).sort((a,b)=>a-b);
  const cross=(wide[Math.floor(wide.length/2)]??Math.floor(front+.6*length))+.5;
  const views=[];
  function exterior(angle,rise,night,label){
    const sx=Math.sin(angle/deg),cz=Math.cos(angle/deg);
    const y=base+Math.round(h*rise),tz=front+.22*length;
    const tan=Math.tan(fov/2/deg)*.89;
    // Project all column extrema into a pitched frustum, including near spires.
    for(let r=Math.max(h,w,length)*.5;r<Math.max(h,w,length)*10;r*=1.03){
      const x=round(cx+sx*r),z=round(tz-cz*r);
      let lo=Infinity,hi=-Infinity;
      for(const [a,b,c] of points){
        const d=(c-z)*cz-(a-x)*sx;
        if(d<=0){hi=Infinity;break}
        const elevation=Math.atan2(b-y-eye,d);
        lo=Math.min(lo,elevation);hi=Math.max(hi,elevation);
      }
      if(hi-lo>2*Math.atan(tan))continue;
      const tilt=(lo+hi)/2;
      if(points.some(([a,b,c])=>Math.abs((a-x)*cz+(c-z)*sx)>aspect*tan*
          (((c-z)*cz-(a-x)*sx)*Math.cos(tilt)+(b-y-eye)*Math.sin(tilt))))continue;
      views.push({x,y,z,yaw:angle,pitch:round(-tilt*deg),night,label});return;
    }
  }
  exterior(36,.51,false,'白天东北全景');
  exterior(0,.18,true,'夜晚正立面');
  const solid=(x,y,z)=>x>=min[0]&&x<max[0]+1&&z>=min[2]&&z<max[2]+1&&
    occupied.has(index(Math.floor(x),Math.floor(y),Math.floor(z)));
  function enclosed(x,y,z){
    let walls=0;
    for(const [dx,dz] of [[0,1],[0,-1],[1,0],[-1,0]]){
      for(let i=1;i<=Math.max(length,w);i++){
        if(solid(x+i*dx,y+1,z+i*dz)){walls++;break}
      }
    }
    return walls>=3;
  }
  function clear(x,y,z,a,b,c){
    const n=Math.ceil(5*Math.hypot(a-x,b-y,c-z));
    for(let i=0;i<n;i++){
      const k=i/n;
      if(solid(x+k*(a-x),y+k*(b-y),z+k*(c-z)))return false;
    }
    return true;
  }
  // Search around each desired viewpoint. Reject blocked central rays, then
  // favor views with open space around the subject and minimal displacement.
  function inside(label,night,px,py,pz,a,b,c){
    let best,score=-Infinity;
    for(let dx=-3;dx<=3;dx++)for(let dz=-4;dz<=4;dz++)for(let dy=-2;dy<=2;dy++){
      const x=Math.floor(px)+dx+.5,y=base+Math.round(py)+dy,z=Math.floor(pz)+dz+.5;
      if(y<=base||x<left||x>=right+1||z<front||z>=front+length)continue;
      const roof=columns.get(index(Math.floor(x),base,Math.floor(z)))?.[1];
      if(!(roof>y+3)||solid(x,y,z)||solid(x,y+1,z)||solid(x,y+2,z)||!enclosed(x,y,z))continue;
      const distance=Math.hypot(a-x,c-z);
      if(distance<4||!clear(x,y+eye,z,a,base+b,c))continue;
      let value=-Math.hypot(dx,dy,dz);
      for(const side of [-1,1])for(const up of [-1,1]){
        if(clear(x,y+eye,z,a+side*(c-z)*.13,base+b+up*distance*.1,c-side*(a-x)*.13))value+=1.1;
      }
      if(value>score){
        score=value;
        best={x,y,z,yaw:round(Math.atan2(x-a,c-z)*deg),pitch:round(Math.atan2(y+eye-base-b,distance)*deg),night,label};
      }
    }
    if(best)views.push(best);
  }
  inside('白天室内中殿',false,cx,1,front+.15*length,cx,h*.10,cross);
  inside('白天室内祭台',false,cx,2,cross+.09*length,cx,h*.09,front+.855*length);
  inside('白天室内横厅',false,cx+.26*w,2,cross-.05*length,cx+.31*w,h*.085,cross+.068*length);
  inside('白天室内花窗',false,cx,2,front+.31*length,cx,h*.22,front+.066*length);
  inside('夜晚室内中殿',true,cx,1,front+.2*length,cx,h*.105,cross);
  // A broad solid deck with occupied space above it identifies an upper
  // storey. Disregard thin vault ribs, hanging lamps and the roof itself.
  const decks=new Map();
  for(const [x,y,z] of blocks){
    if(y<base+4||!solid(x,y,z)||columns.get(index(x,base,z))?.[1]<=y+4)continue;
    if(!solid(x-1,y,z)||!solid(x+1,y,z)||!solid(x,y,z-1)||!solid(x,y,z+1))continue;
    if(!solid(x,y+1,z)&&!solid(x,y+2,z)&&!solid(x,y+3,z))decks.set(y,(decks.get(y)??0)+1);
  }
  const deck=[...decks].filter(([,n])=>n>w*length*.2).sort(([a],[b])=>a-b)[0];
  const before=views.length;
  if(deck){
    const level=deck[0]-base+1;
    inside('夜晚室内楼上',true,cx,level,front+.25*length,cx,level+1.62,cross);
  }
  if(views.length===before)inside('夜晚室内高廊',true,cx-.23*w,h*.10,cross,cx+.28*w,h*.075,cross);
  return views;
}
