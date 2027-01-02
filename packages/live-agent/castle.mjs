// Lakeward is local -Z. Rotate the entire estate, including stairs and cameras,
// so the water-facing gate and the keep use the same navigable axis.
const {abs,max,min,round,floor,hypot,ceil}=Math;
const directions=['north','east','south','west'],sides=[-1,1];
const stone='stone_bricks',trim='chiseled_stone_bricks',slate='deepslate_tiles',dark='deepslate_bricks',
  timber='dark_oak_log[axis=y]',boards='spruce_planks',oak='dark_oak_planks',gold='gold_block',
  glow='glowstone',glass='yellow_stained_glass',chain='chain[axis=y,waterlogged=false]',
  lamp='lantern[hanging=false,waterlogged=false]',hedge='oak_leaves[distance=7,persistent=true,waterlogged=false]';
const marble='yuushya:marble_bricks_0',plaster='yuushya:pale_bricks',black='yuushya:black_bricks',
  border='yuushya:embbed_marble_bricks',tile='yuushya:gray_tile',outline='yuushya:embbed_dark_bricks',
  blue='yuushya:dark_square_bricks',paving='mcwpaths:blackstone_diamond_paving',path='mcwpaths:cobbled_deepslate_honeycomb_paving';
const slab=(id,half='bottom')=>id+'_slab[type='+half+',waterlogged=false]';
const noise=(x,y,z)=>abs((x*733+y*191+z*541)^(x*17+z*29+y*y))%37;
const rock=(x,y,z)=>[trim,'cracked_stone_bricks','mossy_stone_bricks','cobblestone',tile][noise(x,y,z)]??stone;
const water=s=>s?.split('[')[0]==='minecraft:water'||s==='water';
function terrain(site){
  const {min:lo,max:hi,columns}=site,n=hi[0]-lo[0]+1,m=hi[2]-lo[2]+1;
  if(min(n,m)<212)throw Error('Castle requires a plot of at least 212 × 212');
  const cx=lo[0]+floor((n-1)/2),cz=lo[2]+floor((m-1)/2);
  const key=(x,z)=>x-lo[0]+n*(z-lo[2]),grid=new Map(columns.map(b=>[key(b[0],b[2]),b]));
  const rotations=[(x,z)=>[cx+x,cz+z],(x,z)=>[cx-z,cz+x],(x,z)=>[cx-x,cz-z],(x,z)=>[cx+z,cz-x]];
  const scores=rotations.map(turn=>{
    let score=0;
    for(let x=-86;x<=86;x+=3)for(let z=8;z<=205;z+=3){
      const b=grid.get(key(...turn(x,z-111)));
      if(b)score+=(water(b[3])?(z<52?100:-150):b[1]*(z<52?-1:1))/(1+abs(x)/60);
    }
    return score;
  });
  const rotation=site.facing?directions.indexOf(site.facing):scores.indexOf(max(...scores));
  if(rotation<0)throw Error('Invalid lake direction');
  // Slide laterally along the contour to minimize the highest foundation
  // corner. Penalize moving the main pier out of the lake.
  let shift=0,best=Infinity;
  for(let dx=-22;dx<=22;dx++){
    let high=-Infinity;
    for(let i=-19;i<=19;i++)for(let j=139;j<=181;j++)
      high=max(high,grid.get(key(...rotations[rotation](dx+i,j-111)))?.[1]??Infinity);
    const loss=high+abs(dx)*.2+(water(grid.get(key(...rotations[rotation](dx,-80)))?.[3])?0:8);
    if(loss<best){best=loss;shift=dx}
  }
  const turn=(x,z)=>rotations[rotation](x+shift,z-111);
  function sample(x,z){
    const p=turn(x,z);
    if(p[0]<lo[0]||p[0]>hi[0]||p[1]<lo[2]||p[1]>hi[2])return;
    return grid.get(key(...p));
  }
  return {turn,sample,rotation};
}

export function castle(site){
  const {turn,sample,rotation}=terrain(site),cells=new Map(),landmarks={},poses=[];
  const position=(x,y,z)=>{const [a,b]=turn(x,z);return [a,y,b]};
  const ground=(x,z)=>sample(x,z)?.[1]??-Infinity;
  const key=(x,y,z)=>((y+512)*256+z)*256+x+128;
  const get=(x,y,z)=>cells.get(key(x,y,z));
  function set(x,y,z,state){
    if(!state){cells.delete(key(x,y,z));return}
    if(!Number.isInteger(x+y+z))throw Error('Invalid castle coordinate '+[x,y,z]);
    const surface=ground(x,z);
    if(y<=surface||!Number.isFinite(surface))return;
    cells.set(key(x,y,z),state);
  }
  function post(x,z,low,high,state){if(Number.isFinite(low))for(let y=low;y<=high;y++)set(x,y,z,state)}
  function rect(x,z,w,d,fn){for(let i=-w;i<=w;i++)for(let j=-d;j<=d;j++)fn(x+i,z+j,i,j)}
  function level(x,z,w,d){
    let y=-Infinity;
    rect(x,z,w,d,(a,b)=>{y=max(y,ground(a,b)+3)});
    if(!Number.isFinite(y))throw Error('Incomplete castle surface');
    return y;
  }
  const stair=(id,facing,half='bottom')=>id+'_stairs[facing='+directions[(directions.indexOf(facing)+rotation)%4]+',half='+half+',shape=straight,waterlogged=false]';
  function landmark(name,x,y,z){landmarks[name]=position(x,y,z)}
  const cameras=[];
  function view(label,night,x,y,z,a,b,c){cameras.push({label,night,x,y,z,a,b,c})}
  function foot(x,z,y,edge,material){
    const g=ground(x,z);
    if(edge||g>=y-3||(x%6===0&&z%6===0))post(x,z,g+1,y-1,dark);
    set(x,y,z,material);
  }
  function plinth(x,z,w,d,y,mat){
    rect(x,z,w,d,(a,b,i,j)=>{
      const edge=abs(i)===w||abs(j)===d;
      if(water(sample(a,b)?.[3])&&w<10){
        if(abs(i)%3===0&&abs(j)%3===0)post(a,b,ground(a,b)+1,y-1,timber);
        set(a,y-1,b,oak);set(a,y,b,edge?timber:mat);return;
      }
      foot(a,b,y,edge,edge?outline:mat);
      if(edge){
        const g=ground(a,b);
        if(Number.isFinite(g))for(let t=g+1;t<y;t++)set(a,t,b,t===y-1||t%9===0?dark:rock(a,t,b));
      }
    });
  }
  function torch(x,y,z){
    post(x,z,y+1,y+3,timber);set(x,y+4,z,trim);set(x,y+5,z,lamp);
  }
  function flag(x,y,z,size){
    post(x,z,y,y+size+3,timber);
    for(let i=1;i<=size+2;i++)for(let j=0;j<size-(i>size?1:0);j++)
      set(x+i,y+size+2-j-floor(i/4),z,j===0||j===size-1||i===2?gold:'red_wool');
    set(x,y+size+4,z,gold);
  }
  function chandelier(x,y,z,ceiling,r=2){
    post(x,z,y+1,ceiling-1,chain);
    for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
      const d=abs(i)+abs(j);
      if(d===r||i*j===0&&d<r)set(x+i,y,z+j,d===r?gold:oak);
      if(d===r&&i*j===0){set(x+i,y+1,z+j,glow);set(x+i,y+2,z+j,lamp)}
    }
    set(x,y-1,z,glow);
  }
  function table(x,y,z,length){
    for(let j=-length;j<=length;j++){
      const t=z+j;
      set(x,y+1,t,j%3===0?timber:furniture('dark_oak_table','east'));
      if(j%3===0)set(x,y+2,t,lamp);
      for(const s of sides)if(j%3!==0)set(x+s,y+1,t,furniture('spruce_chair',s<0?'east':'west'));
    }
  }
  function cone(x,z,start,r,rise,royal){
    let previous=r+1;
    for(let j=0;j<=rise;j++){
      const radius=round(r*(1-j/rise)**1.32);
      rect(x,z,radius,radius,(a,b,u,v)=>{
        const d=hypot(u,v);
        if(d>radius+.48||d<radius-1.04)return;
        const color=j===0||j===2||j===floor(rise*.52)?black:
          (u===0||v===0||abs(u)===abs(v))?blue:slate;
        set(a,start+j,b,color);
        if(radius<previous&&j)set(a,start+j-1,b,color);
      });
      previous=radius;
    }
    if(royal)flag(x,start+rise,z,4);
    else {post(x,z,start+rise,start+rise+2,black);set(x,start+rise+3,z,gold)}
  }
  function tower(x,z,r,y,h,royal=false){
    const top=y+h;
    rect(x,z,r+1,r+1,(a,b,i,j)=>{
      const d=hypot(i,j),axis=min(abs(i),abs(j)),g=ground(a,b);
      if(d>r+1.4)return;
      if(d<=r+.48){
        foot(a,b,y,d>=r-1.1,dark);
        for(let t=1;t<=h;t++){
          const belt=t===1||t===h-4||t%10===0;
          if(d>=r-1.03){
            const win=axis<=(r>6?1:0)&&t%10>=3&&t%10<=6&&t<h-4;
            set(a,y+t,b,win?(t%10===6?glow:glass):belt?outline:royal&&t>h-12?plaster:rock(a,y+t,b));
          }else if(t%10===0||t===h)set(a,y+t,b,boards);
        }
      }else{
        if(axis===0||abs(i)===abs(j))post(a,b,g+1,top-5,dark);
        if((i+j)%2===0)post(a,b,top-4,top-2,trim);
        post(a,b,top-1,top,outline);
      }
    });
    for(let t=0;t<=h-10;t+=10)chandelier(x,y+t+6,z,y+min(t+10,h),1);
    cone(x,z,top+1,r+2,royal?r*3+7:r*2+4,royal);
  }

  const face=f=>directions[(directions.indexOf(f)+rotation)%4];
  const furniture=(name,f)=>'another_furniture:'+name+'[facing='+face(f)+']';
  const slope=(name,f)=>'framedblocks:framed_slope[camo='+name+',facing='+face(f)+',half=bottom]';
  // Pick the pier end closest to a beach in front of the gate.
  let pierX=0,pierZ=12,best=Infinity;
  for(let x=-86;x<=86;x++)for(let z=9;z<=39;z++){
    if(!water(sample(x,z)?.[3]))continue;
    let distance=abs(x)*.65+abs(z-33);
    rect(x,z,3,4,(a,b)=>{if(!water(sample(a,b)?.[3]))distance+=2});
    if(distance<best){best=distance;pierX=x;pierZ=z}
  }
  const houses=[[-39,86,10,16,19,'chapel'],[-16,79,6,8,10],[-16,105,6,7,8],
    [17,77,7,8,9],[17,103,6,7,11],[42,79,7,9,10],[43,99,7,7,9],
    [-38,143,7,9,12],[38,143,7,9,12],[0,160,18,20,33,'keep']];
  // A connected elevation field: every road has unit slope, every doorway
  // shares the street level, and no grading cuts into the hillside.
  const roads=new Map(),id=(x,z)=>z*256+x+128;
  function road(x,z,r){
    const k=id(x,z);
    if(roads.has(k))return roads.get(k);
    const node={x,z,r,y:level(x,z,r,0),links:[]};
    roads.set(k,node);return node;
  }
  function join(a,b){a.links.push(b);b.links.push(a)}
  let last;
  for(let z=pierZ;z<=130;z++){
    const x=round(pierX*max(0,(46-z)/(46-pierZ)));
    const start=last?last.x:x;
    for(let u=start;;u+=Math.sign(x-start)){
      const node=road(u,z,z<49?2:3);
      if(last)join(last,node);
      last=node;
      if(u===x)break;
    }
  }
  // Twin switchbacks climb to the keep without an immense wedge of fill.
  for(const sign of sides){
    let prev=last;
    const extend=(x,z)=>{
      const node=road(x,z,1);
      node.y=max(node.y,level(x,z,1,1));
      join(prev,node);prev=node;
    };
    for(let i=1;i<=21;i++)extend(sign*i,130);
    for(let z=131;z<=136;z++)extend(sign*21,z);
    for(let i=20;i>=0;i--)extend(sign*i,136);
    for(let z=137;z<=139;z++)extend(0,z);
  }
  for(const house of houses){
    const [x,z,w,d]=house,entry=z-d-1,sign=Math.sign(x);
    const start=entry===133?21:0;
    let prev=road(start*sign,entry,3);
    for(let i=start+1;i<=abs(x);i++){
      const node=road(sign*i,entry,1);
      node.y=max(node.y,level(sign*i,entry,0,1));
      join(prev,node);prev=node;
    }
    prev.y=max(prev.y,level(x,z,w+1,d+1));
    house.push(prev);
  }
  const quay=road(pierX,pierZ,2);
  quay.y=max(quay.y,level(pierX,pierZ,8,3));
  const queue=[...roads.values()];
  for(let i=0;i<queue.length;i++){
    const node=queue[i];
    for(const near of node.links)if(near.y<node.y-1){near.y=node.y-1;queue.push(near)}
  }
  function wall(p,q){
    const [a,b]=p,[c,d]=q,n=max(abs(a-c),abs(b-d)),side=abs(b-d)>abs(a-c);
    for(let i=0;i<=n;i++){
      const x=round(a+(c-a)*i/n),z=round(b+(d-b)*i/n);
      if(abs(x)<5&&(z===51||z===121))continue;
      const y=level(x,z,1,1)+(z>=120?11:8);
      for(let u=-1;u<=1;u++){
        const X=x+(side?u:0),Z=z+(side?0:u),g=ground(X,Z);
        if(!Number.isFinite(g))continue;
        if(u!==0)for(let t=g+1;t<y;t++)set(X,t,Z,t===y-2||i%7===0?dark:rock(X,t,Z));
        set(X,y,Z,outline);
        if(u&&i%4<2)post(X,Z,y+1,y+2,stone);
        if(u&&i%12===0)set(X,y+3,Z,lamp);
      }
    }
  }
  const perimeter=[[-10,51],[10,51],[54,58],[71,91],[62,126],[59,171],[41,195],[-41,195],[-59,171],[-62,126],[-71,91],[-54,58]];
  const inner=[[-62,126],[-10,121],[10,121],[62,126]];
  for(const line of [perimeter,inner])for(let i=1;i<line.length;i++)wall(line[i-1],line[i]);
  wall(perimeter.at(-1),perimeter[0]);
  for(const [x,z] of [...perimeter,...inner.slice(1,3)]){
    const r=abs(x)===10?5:4;
    tower(x,z,r,level(x,z,r,r),z>=121?24:19);
  }
  for(const z of [51,121]){
    const y=road(0,z,3).y;
    for(let x=-6;x<=6;x++)for(let j=-2;j<=2;j++){
      post(x,z+j,y+11-floor(x*x/5),y+15,abs(j)===2?stone:dark);
      if(abs(j)===2&&x%3!==0)post(x,z+j,y+16,y+17,trim);
    }
    for(const s of sides)for(const j of [-3,3]){
      post(s*4,z+j,y+9,y+14,'red_wool');set(s*4,y+8,z+j,gold);
    }
    landmark(z===51?'gate':'bailey',0,y,z);
  }
  // Bridge and procession way. The deck floats above water between piers.
  const pavingPlan=new Map();
  for(const node of roads.values()){
    const {x,z,r,y}=node;
    const vertical=r===1&&node.links.some(other=>other.z!==z);
    rect(x,z,vertical?1:r===1?0:r,r===1&&!vertical?1:0,(a,b,i,j)=>{
      const k=id(a,b);
      if((pavingPlan.get(k)?.y??-Infinity)<=y)pavingPlan.set(k,{a,b,y,edge:abs(i+j)===r});
    });
  }
  for(const {a,b,y,edge} of pavingPlan.values()){
    const bridge=b<48||water(sample(a,b)?.[3]);
    if(bridge?(edge&&(a+b)%5===0):edge||a%4===0&&b%4===0)post(a,b,ground(a,b)+1,y-1,bridge?timber:dark);
    if(!bridge)set(a,y-1,b,dark);
    if(bridge)set(a,y-1,b,oak);
    set(a,y,b,bridge?boards:edge?paving:(a+b)%5?tile:path);
    if(edge&&bridge&&b%6===0)torch(a,y,b);
    if(edge&&!bridge&&a!==0&&abs(a)===3&&b%12===0&&abs(b-121)>3&&abs(b-51)>3)torch(a,y,b);
  }
  rect(pierX,pierZ,8,3,(x,z,i,j)=>{
    set(x,quay.y,z,boards);
    if(abs(j)===3&&abs(i)%4===0&&i!==0){post(x,z,ground(x,z)+1,quay.y+1,timber);set(x,quay.y+2,z,lamp)}
  });
  landmark('pier',pierX,quay.y,pierZ);
  // Moor a small sailing cog only where the keel has clear water.
  for(const side of [1,-1]){
    const x=pierX+side*12,z=pierZ;
    let wet=true;
    rect(x,z,3,8,(a,b)=>{if(!water(sample(a,b)?.[3]))wet=false});
    if(!wet)continue;
    const y=ground(x,z)+1;
    for(let j=-9;j<=8;j++){
      const w=min(3,9+j,10-j);
      for(let i=-w;i<=w;i++){
        post(x+i,z+j,y,y+1,abs(i)===w?oak:boards);
        if(abs(i)===w||j===8)post(x+i,z+j,y+2,y+(abs(j)>=7?3:2),timber);
      }
    }
    post(x,z,y+2,y+17,timber);
    for(let i=-5;i<=5;i++){
      set(x+i,y+14,z,timber);
      for(let j=5+floor(abs(i)/2);j<14;j++){
        const bend=min(2,14-j,j-4);
        post(x+i,z-bend,y+j,y+j+1,i===0||j===10?'red_wool':'white_wool');
      }
    }
    for(const s of sides){
      set(x+s*2,y+4,z+8,lamp);
      set(x+s*2,y+4,z-7,lamp);
    }
    flag(x,y+15,z,3);
    landmark('ship',x,y,z);
    break;
  }
  function roof(x,z,w,d,y,rise,red){
    const material=red?'bricks':slate;
    for(let i=0;i<=w+2;i++){
      const low=round(rise*i/(w+2)),high=round(rise*(i+1)/(w+2));
      for(const s of sides)for(let j=-d-2;j<=d+2;j++){
        const a=x+s*(w+2-i),b=z+j;
        const rib=abs(j)>=d+1||j%8===0;
        post(a,b,y+low,y+high-1,rib?black:material);
        set(a,y+high,b,i===w+2?outline:slope(rib?'deepslate_bricks':material,s<0?'east':'west'));
        if(abs(j)===d&&i>=2){
          post(a,b,y,y+low,red?plaster:stone);
          if(!((a-x)%4))post(a,b,y,y+low,timber);
          if(i>w-1&&low>4)post(a,b,y+2,y+low-2,glass);
        }
      }
    }
  }
  function shell(x,z,w,d,y,h,type){
    const keep=type==='keep',church=type==='chapel',large=keep||church;
    plinth(x,z,w+1,d+1,y,large?marble:boards);
    rect(x,z,w,d,(a,b,i,j)=>{
      const front=j===-d,side=abs(i)===w;
      if(!side&&abs(j)!==d)return;
      const along=side?j:i,period=large?6:4,p=abs(along)%period;
      const corner=abs(j)===d&&side;
      for(let t=1;t<=h;t++){
        if(front&&abs(i)<=(large?3:1)&&t<=(large?10-floor(i*i/2):4))continue;
        const band=t===1||t===h||(!church&&t%(keep?11:6)===0);
        const pier=corner||p===0;
        const bay=keep?t%11:t;
        const win=large?abs(p-3)<=1&&bay>=3&&bay<=(church?15:9)-abs(p-3)*2:p===2&&t%6>=2&&t%6<=4;
        let mat=band||pier?large?outline:timber:win?glass:large?rock(a,t,b):plaster;
        if(win&&!pier&&!band&&church)mat=['red','blue','orange','cyan','yellow'][(t+p)%5]+'_stained_glass';
        if(!large&&!win&&!pier&&t<5&&(p===t||4-p===t))mat=timber;
        set(a,y+t,b,mat);
        if(large&&(pier||band)){
          const A=a+(side?Math.sign(i):0),B=b+(side?0:Math.sign(j));
          set(A,y+t,B,band?trim:stone);
        }
      }
    });
    roof(x,z,w,d,y+h,large?w+5:w+2,!large&&z%3!==0);
  }

  for(const house of houses){
    const [x,z,w,d,h]=house,type=house[5],y=house.at(-1).y;
    if(type==='keep'||type==='chapel')continue;
    shell(x,z,w,d,y,h);
    // Inn or guildhall: glowing fireplace, book wall, bar and rafters.
    for(let j=-d+2;j<d;j+=4)for(let i=-w+1;i<w;i++)set(x+i,y+h-1,z+j,timber);
    chandelier(x,y+h-4,z-d+2,y+h-1,1);
    table(x+2,y,z,3);
    for(let i=-2;i<=2;i++){
      post(x+i,z+d-1,y+1,y+5,abs(i)<2?'bricks':dark);
      if(abs(i)<2)post(x+i,z+d-1,y+1,y+2,glow);
      set(x+i,y+4,z+d-2,oak);
      if(abs(i)===2)set(x+i,y+5,z+d-2,lamp);
    }
    for(let j=-3;j<=3;j++)post(x-w+1,z+j,y+1,y+5,'bookshelf');
    for(let j=-3;j<=3;j++){
      set(x-w+3,y+1,z+j,oak);
      if(j%2===0)set(x-w+3,y+2,z+j,j===0?lamp:'red_terracotta');
    }
    for(const s of sides){
      const a=x+s*3;
      set(a,y+1,z-d-1,timber);set(a,y+2,z-d-1,lamp);
      for(let j=-d+2;j<d;j+=4){
        set(x+s*(w+1),y+1,z+j,hedge);
        set(x+s*(w+1),y+2,z+j,'red_wool');
      }
    }
    post(x-w+2,z+3,y+1,y+h+8,'bricks');
    set(x-w+2,y+h+9,z+3,outline);
    if(x===17&&z===77){
      landmark('inn',x,y,z);
      view('旅店壁炉与书吧',true,x,y+1,z-d+1,x+1,y+3,z+3);
    }
  }
  const chapel=houses[0],cy=chapel.at(-1).y,[cx,cz]=chapel;
  shell(...chapel.slice(0,4),cy,19,'chapel');
  landmark('chapel',cx,cy,cz);
  // Rose tracery in a paired steeple facade.
  for(const s of sides)tower(cx+s*9,cz-13,3,cy,26,true);
  for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++){
    const r=hypot(i,j);
    if(r<5.3)set(cx+i,cy+17+j,cz-16,r>=4.4?border:r<1?glow:
      abs(i)===abs(j)||i*j===0?gold:r<3?'red_stained_glass':'blue_stained_glass');
  }
  for(let j=-12;j<14;j++)for(let i=-2;i<=2;i++)set(cx+i,cy,cz+j,abs(i)===2?border:'red_wool');
  for(const s of sides){
    for(let j=-8;j<=6;j+=3)for(let i=3;i<=7;i++)
      set(cx+s*i,cy+1,cz+j,furniture('oak_bench','south'));
    for(let j=-12;j<=12;j+=6){
      post(cx+s*8,cz+j,cy+1,cy+13,'quartz_pillar[axis=y]');
      for(let i=0;i<=8;i++){
        const ymax=round(6*Math.sqrt(1-(i/8)**2));
        post(cx+s*i,cz+j,cy+13+ymax,cy+19,trim);
      }
    }
    for(let j=-12;j<=12;j+=3){
      set(cx+s*8,cy+1,cz+j+1,outline);set(cx+s*8,cy+2,cz+j+1,lamp);
    }
  }
  for(let j=-6;j<=6;j+=6)chandelier(cx,cy+10,cz+j,cy+19);
  for(let i=-4;i<=4;i++){
    post(cx+i,cz+11,cy+1,cy+2,border);
    if(abs(i)===4)set(cx+i,cy+3,cz+11,lamp);
  }
  post(cx,cz+12,cy+1,cy+12,gold);
  for(let i=-3;i<=3;i++)set(cx+i,cy+9,cz+12,glow);
  view('彩窗礼拜堂',false,cx,cy+1,cz-11,cx,cy+7,cz+9);
  const ky=houses.at(-1).at(-1).y;
  landmark('keep',0,ky,160);
  shell(0,160,18,20,ky,33,'keep');
  // Four flanking bartizans and the taller rear donjon.
  for(const s of sides){
    tower(s*19,143,6,ky,41,true);
    tower(s*19,178,7,ky,46,true);
  }
  tower(0,186,8,max(ky,level(0,186,8,8)),58,true);
  for(let i=-6;i<=6;i++){
    const lintel=ky+14-round(i*i/7);
    post(i,138,lintel,lintel+2,border);
    if(abs(i)===6)post(i,138,ky-1,lintel,trim);
    if(abs(i)===5)post(i,138,ky,lintel,outline);
  }
  for(const s of sides){
    for(const i of [9,10,11])for(let t=8;t<=28;t++)
      set(i*s,ky+t,139,i===10&&t<19||t===16?gold:'red_wool');
    for(let j=148;j<=172;j+=6){
      const x=s*10;
      post(x,j,ky+1,ky+24,'quartz_pillar[axis=y]');
      for(let t of [1,2,10,12,22,23])rect(x,j,1,1,(a,b)=>set(a,ky+t,b,t===12||t===22?gold:outline));
      for(let i=0;i<10;i++){
        const t=round(10*Math.sqrt(1-(i/10)**2));
        post(s*i,j,ky+23+t,ky+33,trim);
        if(i===9)post(s*i,j,ky+23,ky+27,trim);
      }
      set(s*9,ky+3,j,lamp);
    }
    // Accessible side galleries with a continuous stair from either aisle.
    rect(s*14,166,3,12,(a,b)=>set(a,ky+11,b,oak));
    for(let j=154;j<=178;j++){
      set(s*11,ky+12,j,oak);
      if(j%3===0)set(s*11,ky+13,j,lamp);
      if(j>=151&&j<=170)post(s*17,j,ky+12,ky+16,'bookshelf');
    }
    for(let i=0;i<=10;i++)for(let x=11;x<=13;x++){
      post(s*x,143+i,ky+1,ky+i,dark);
      set(s*x,ky+i+1,143+i,stair('spruce','south'));
    }
    for(let j of [151,160,169])table(s*6,ky,j,3);
    for(let j=150;j<172;j+=4){
      post(s*16,j,ky+1,ky+3,oak);set(s*16,ky+4,j,glow);
      post(s*16,j,ky+5,ky+8,'bookshelf');
    }
  }
  for(let j=140;j<=179;j++)for(let i=-4;i<=4;i++)
    set(i,ky,j,abs(i)===4?outline:abs(i)===3?gold:j%6===0&&abs(i)===2?border:'red_wool');
  for(let j=148;j<=172;j+=6)chandelier(0,ky+14,j,ky+33,3);
  // Three-stepped dais, carved canopy, backlit wall and a high-backed throne.
  for(let i=-8;i<=8;i++){
    for(let j=172;j<=179;j++){
      const h=min(3,j-171,9-abs(i));
      post(i,j,ky+1,ky+h,abs(i)<=2?'red_wool':marble);
    }
    post(i,179,ky+4,ky+21,i%4===0?gold:i%2===0?glow:'red_stained_glass');
    set(i,ky+16,178,gold);
    if(i%4===0){
      post(i,177,ky+1,ky+15,outline);
      post(i,176,ky+4,ky+7,gold);set(i,ky+8,176,glow);
    }
  }
  for(let i=-2;i<=2;i++){
    post(i,176,ky+4,ky+11-abs(i),abs(i)===2?gold:'red_wool');
    post(i,175,ky+4,ky+(abs(i)===2?6:4),abs(i)===2?gold:'red_wool');
    set(i,ky+12-abs(i),176,gold);
  }
  landmark('throne',0,ky+4,175);
  // Clock in the great gable, arched dormers along both roof slopes.
  for(let i=-7;i<=7;i++)for(let j=-7;j<=7;j++){
    const d=hypot(i,j);
    if(d>7.45)continue;
    const rim=d>6.45,mark=d>5&&(!i||!j||abs(i)===abs(j));
    set(i,ky+41+j,139,rim?gold:mark?glow:blue);
    if((i===0&&j>=-1&&j<=5)||(i===j&&j>=-3&&j<=0))set(i,ky+41+j,138,gold);
  }
  for(const s of sides)for(const j of [151,160,169]){
    for(let i=-2;i<=2;i++){
      const h=8-abs(i);
      post(s*17,j+i,ky+37,ky+36+h,abs(i)===2?trim:i?glass:glow);
      for(let u=10;u<=18;u++)set(s*u,ky+37+h,j+i,black);
    }
  }
  for(const s of sides)for(const z of [80,106]){
    const x=s*7,y=level(x,z,2,3);
    plinth(x,z,2,3,y,boards);
    for(let j=-3;j<=3;j++){
      for(let i=-2;i<=2;i++)
        set(x+i,y+5-floor(abs(i)/2),z+j,j%2?'white_wool':s===1?'red_wool':'blue_wool');
      if(abs(j)===3)for(const i of sides){
        post(x+i*2,z+j,y+1,y+4,timber);
        set(x+i,y+4,z+j,timber);
      }
      set(x,y+1,z+j,oak);
      if(j%2===0)set(x,y+2,z+j,j===0?lamp:'orange_terracotta');
    }
  }
  view('大宴会厅',false,0,ky+1,142,0,ky+9,166);
  view('王座与金饰',true,0,ky+2,164,0,ky+8,176);
  view('宴席家具',true,-3,ky+1,155,-7,ky+2,161);
  view('藏书回廊',false,13,ky+12,155,14,ky+14,168);
  view('城门仰望',false,0,ky+8,108,0,ky+27,143);
  view('村落街市',false,2,road(0,63,3).y+7,63,-18,cy+7,84);
  view('港口与长桥',false,pierX-19,quay.y+9,pierZ-13,pierX,quay.y+5,pierZ+13);
  view('湖畔全景',false,54,ky+49,3,0,ky+8,121);
  view('山巅城堡',false,-84,ky+59,59,0,ky+27,153);
  view('内庭鸟瞰',false,55,ky+79,88,0,cy,103);
  view('暮色长桥',true,-15,quay.y+16,pierZ-11,0,ky+15,131);
  view('星夜灯火',true,-59,ky+53,7,0,ky+8,118);
  const blocks=[];
  for(const [k,raw] of cells){
    const x=k%256-128,z=floor(k/256)%256,y=floor(k/65536)-512;
    const state=raw.includes(':')?raw:'minecraft:'+raw;
    blocks.push([...position(x,y,z),state]);
  }
  for(const {label,night,x,y,z,a,b,c} of cameras){
    const [X,,Z]=position(x,y,z),[A,,C]=position(a,b,c);
    let feet=y;
    while(get(x,feet,z)||get(x,feet+1,z)||feet<=ground(x,z))feet++;
    poses.push({label,night,x:X+.5,y:feet,z:Z+.5,
      yaw:round(Math.atan2(X-A,C-Z)*18000/Math.PI)/100,
      pitch:round(Math.atan2(feet+1.62-b,hypot(X-A,C-Z))*18000/Math.PI)/100});
  }
  return {blocks,landmarks,poses,facing:directions[rotation]};
}
