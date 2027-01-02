// Votive church in a 65 x 109 lot. Local X is measured from the centre of
// the nave; north is -Z. All surfaces belong to the same buildable model.
const variants={
  stone:['smooth_quartz','smooth_sandstone','stone_bricks'],
  trim:['quartz_block','smooth_sandstone','stone_bricks'],
  roof:['deepslate_tiles','deepslate_bricks','dark_oak_planks'],
  glass:['blue','purple','red','cyan'],
  wood:['dark_oak','spruce'],
  style:['rayonnant','flamboyant','early'],
  spire:['openwork','slate'],
  carpet:['red','blue','purple'],
  lighting:['warm','pearl']
};
const proportions={spireHeight:[94,98,98],roseRadius:[5,7,6],towerOffset:[15,17,16],bays:[4,6,5],aisleWidth:[7,9,8]};
const stairs=(s,facing,half='bottom')=>s+'_stairs[facing='+facing+',half='+half+',shape=straight,waterlogged=false]';
const slab=(s,type='bottom')=>s+'_slab[type='+type+',waterlogged=false]';
const column='quartz_pillar[axis=y]',gold='gold_block',base='smooth_stone',shadow='polished_deepslate';
const relief='chiseled_stone_bricks',chain='chain[axis=y,waterlogged=false]',iron='iron_block';
const lamp='lantern[hanging=false,waterlogged=false]';
const sides=[-1,1],{abs,min,max,sqrt,hypot,round,ceil,floor}=Math;
const glass=c=>c+'_stained_glass';
const leaves=s=>s+'_leaves[distance=7,persistent=true,waterlogged=false]';
// Drop from a Gothic two-centred apex. The end tangent is vertical.
function drop(x,r,h){
  const t=min(1,abs(x)/r);
  return round(h*(1-sqrt((4-(1+t)**2)/3)));
}

export function votiv(options={}){
  const settings={};
  for(const [name,values] of Object.entries(variants)){
    const v=options[name]??values[0];
    if(!values.includes(v))throw Error('Invalid Votiv '+name);
    settings[name]=v;
  }
  for(const [name,[lo,hi,def]] of Object.entries(proportions)){
    const v=options[name]??def;
    if(!Number.isInteger(v)||v<lo||v>hi)throw Error('Invalid Votiv '+name);
    settings[name]=v;
  }
  const {stone,trim,roof,glass:tint,wood,style,spireHeight,roseRadius,towerOffset:T,bays,aisleWidth:N}=settings;
  const light=settings.lighting==='warm'?'glowstone':'sea_lantern';
  const carpet=settings.carpet+'_wool',board=wood+'_planks',log=wood+'_log[axis=y]';
  const roofStep={deepslate_tiles:'deepslate_tile',deepslate_bricks:'deepslate_brick',dark_oak_planks:'dark_oak'}[roof];
  const secondary=tint==='red'?'blue':style==='flamboyant'?'magenta':'red';
  const cells=new Map(),index=(x,y,z)=>(y*109+z)*65+x+32;
  function set(x,y,z,s){
    if(x< -32||x>32||z<0||z>108||y<0||y>98||![x,y,z].every(Number.isInteger))throw Error('Votiv out of bounds '+[x,y,z]);
    const key=index(x,y,z);
    if(s)cells.set(key,s);else cells.delete(key);
  }
  function post(x,z,b,t,s){for(let y=b;y<=t;y++)set(x,y,z,s)}
  function east(x0,x1,y,z,s){for(let x=x0;x<=x1;x++)set(x,y,z,s)}
  function south(z0,z1,x,y,s){for(let z=z0;z<=z1;z++)set(x,y,z,s)}
  function line(p,q,s){
    const delta=q.map((n,i)=>n-p[i]),steps=max(...delta.map(abs)),at=p.slice();
    set(...at,s);
    for(let i=1;i<=steps;i++)for(const j of [0,2,1]){
      const next=round(p[j]+delta[j]*i/steps);
      if(next!==at[j]){at[j]=next;set(...at,s)}
    }
  }
  function ring(x,y,z,r,s){
    for(const k of sides){
      south(z-r,z+r,x+k*r,y,s);east(x-r,x+r,y,z+k*r,s);
    }
  }
  function cross(x,y,z,r,material=gold){
    post(x,z,y,y+2*r+1,material);
    east(x-r,x+r,y+r+1,z,material);
  }
  function pin(x,y,z,h=6){
    post(x,z,y,y+h-1,column);
    for(const k of sides){
      set(x+k,y+1,z,slab('quartz'));
      set(x,y+1,z+k,slab('quartz'));
    }
    set(x,y+h-2,z,relief);
    set(x,y+h,z,gold);
  }
  // Map a local wall drawing to any of the four compass directions. d>0
  // projects mouldings forward and d<0 recesses doors and stained glass.
  const face=(x,z,dx,dz)=>(u,y,d,s)=>set(x-dz*u+dx*d,y,z+dx*u+dz*d,s);
  function arch(w,r,b,spring,h,d,mat){
    for(let u=-r;u<=r;u++){
      const cap=spring+h-drop(u,r,h);
      const low=abs(u)===r?b:spring+h-drop(abs(u)+1,r,h);
      for(let y=low;y<=cap;y++)w(u,y,d,mat);
    }
  }
  function window(w,r,b,spring,h,d=0){
    for(let u=-r;u<=r;u++)for(let y=b;y<=spring+h-drop(u,r,h);y++){
      const a=abs(u),v=y-b;
      const mullion=a===r||!v||y===spring+h-drop(u,r,h);
      const bar=(a===0||a===3&&r>=5)&&y<spring+1;
      const inset=a>0&&a<r&&y===spring+round(h*.35)-drop(a-ceil(r/2),ceil(r/2),round(h*.35));
      const pane=(v+a)%7===0?'yellow':(v-a+14)%6===0?secondary:((v+a)%5===0?'light_blue':tint);
      w(u,y,d,mullion?trim:bar||inset?shadow:glass(pane));
      if(bar&&v%6===2)w(u,y,d,gold);
    }
    arch(w,r,b,spring,h,d+1,trim);
  }
  function rose(w,r,cy,d=0){
    const petals=style==='early'?8:style==='rayonnant'?12:16;
    for(let x=-r-1;x<=r+1;x++)for(let v=-r-1;v<=r+1;v++){
      const a=hypot(x,v),y=cy+v;
      if(a>r+1.35)continue;
      const angle=Math.atan2(v,x);
      const wave=abs(Math.sin(angle*petals/2+(style==='flamboyant'?a*.17:0)));
      const radial=wave<.21&&a>1.8&&a<r;
      const rim=abs(a-r)<.48;
      const color=a<1.65?'yellow':a<r*.54?secondary:wave<.65?'light_blue':tint;
      const border=abs(a-r-1)<.44;
      w(x,y,d,border?stone:rim?shadow:!a?light:glass(color));
      if(border||rim)w(x,y,d+1,border?trim:base);
      if(radial)w(x,y,d+1,trim);
      if(a>r*.48&&a<=r*.57)w(x,y,d,gold);
      if(!a)w(x,y,d+1,gold);
    }
  }
  function portal(w,r,h){
    for(let course=0;course<=2;course++){
      arch(w,r+course,1,h-6,6+course,course+1,course===1?base:trim);
      for(const k of sides){
        const a=k*(r+course);
        for(const y of [1,h-6])w(a,y,course+1,relief);
        w(a,h-5,course+1,gold);
      }
    }
    for(let u=-r;u<=r;u++)for(let y=1;y<=h-drop(u,r,6);y++){
      const jamb=abs(u)===r;
      const tympanum=y>h-5;
      const open=!jamb&&!tympanum&&abs(u)<=r-2;
      w(u,y,0,open?null:jamb?trim:tympanum?(abs(u)+y)%3===0?gold:relief:board);
      if(open)w(u,y,1,null);
      if(!open&&!tympanum&&y%4===2)w(u,y,0,gold);
    }
    for(const k of sides)w(k*r,h-3,1,light);
  }

  const piers=Array.from({length:bays+1},(_,i)=>24+round(30*i/bays)).concat([70,77,84]);
  const aisle=16,crossing=62;
  const roofY=a=>34+round(11*(1-a/N));
  const armY=a=>34+round(11*(1-a/8));
  const halfWidth=z=>z<12?0:z<=24?T+6:z>=54&&z<=70?25:z<84?aisle:
    z<=89?aisle-2:z<=93?11:z<=95?8:5;
  // Floor inlay: alternating stones, processional carpet, a compass rose
  // at the crossing. Paths and hedges leave the rest of the ground intact.
  for(let z=0;z<=108;z++)for(let x=-32;x<=32;x++){
    const a=abs(x),b=abs(z-crossing);
    if(z>=12&&z<=97&&a<=halfWidth(z)){
      let mat=(x+z)%2?trim:base;
      if(a===N||a===aisle||z===24||z===54||z===70)mat=shadow;
      if(a>3&&a<N&&z>=25&&z<53)mat=board;
      if((a<=3&&z<=88)||b<=2)mat=a===3||b===2&&a>3?shadow:carpet;
      if(a<=5&&b<=5){
        const r=hypot(a,b);
        mat=r<1?light:r<2||abs(r-5)<.45?gold:a===b||!a||!b?trim:carpet;
      }
      set(x,0,z,mat);
    }else if((z<=12&&(a<=6||abs(a-T)<=4||z>=6&&a<=26))||
      a>=27&&a<=30||z>=100&&z<=103&&a<30||a>=23&&b<=4){
      const edge=a===30||a===27||a===6&&z<=5||z===100||z===103;
      set(x,0,z,edge?shadow:(x*3+z*5)%11===0?'cobblestone':'stone_bricks');
    }
  }
  for(const k of sides){
    for(const z of [3,22,39,79,94,105]){
      const x=29*k;
      // Split crown, leaving the narrow footpath open beside the tree.
      post(x,z,0,8,'oak_log[axis=y]');
      for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++)for(let h=4;h<=11;h++){
        if(h<=8&&!i&&!j)continue;
        if(i*i+j*j+(h-7)**2*.6<11-abs((i*3+j+h*7)%3))set(x+i,h,z+j,leaves(h>9?'birch':'oak'));
      }
    }
    for(const z of [14,30,47,76,85,98]){
      const x=26*k;
      post(x,z,0,2,shadow);post(x,z,3,4,'iron_bars[east=false,north=false,south=false,waterlogged=false,west=false]');
      set(x,5,z,light);set(x,6,z,slab('deepslate_tile'));
    }
    for(let z=13;z<=88;z++)if(z<52||z>72){
      set(24*k,0,z,leaves('oak'));
      if(z%6!==0)set(24*k,1,z,leaves('oak'));
    }
    for(const [a,b] of [[7,11],[T+5,25]]){
      for(let x=a;x<=b;x++)for(let z=2;z<=4;z++){
        const rim=z!==3||x===a||x===b;
        set(k*x,0,z,rim?slab('stone_brick'):leaves('oak'));
      }
    }
    for(const x of [7,T+5]){
      post(k*x,5,0,2,base);set(k*x,3,5,lamp);
    }
    for(const a of [14,21]){
      south(95,100,a*k,0,'stone_bricks');
      south(96,99,(a+1)*k,0,slab('stone_brick'));
    }
  }

  // Three-aisled body with six-part rib vaults and pitched roofs. Roof
  // height at the crossing is the union of two perpendicular gables.
  for(let z=12;z<=97;z++){
    const b=abs(z-crossing),crossed=b<=8;
    const outer=crossed?25:N;
    for(let x=-outer;x<=outer;x++){
      const a=abs(x),chancel=z>88?max(0,z-89):0;
      if(z>88&&a>halfWidth(z))continue;
      let y=roofY(min(N,max(a,chancel)));
      if(crossed)y=max(y,armY(b));
      let mat=roof;
      if(style!=='early'&&a&&((a+z)%8===0||(z-a)%8===0))mat='polished_deepslate';
      post(x,z,y-2,y-1,roof);
      set(x,y,z,mat);
      if((!a&&z<=89||crossed&&!b)&&y===45)set(x,y+1,z,(a+z)%9===0?gold:slab(roofStep));
    }
    if(z<24||z>84||crossed)continue;
    let lo=piers.findLast(v=>v<=z),hi=piers.find(v=>v>z);
    if(!hi)hi=lo+7;
    const u=z-round((lo+hi)/2),span=round((hi-lo)/2);
    for(const k of sides){
      // Recessed paired windows above each arch, wrapping both aisles.
      post(k*aisle,z,1,18,stone);
      post(k*N,z,22-drop(u,span,8),34,stone);
      post(k*N,z,21-drop(u,span,8),22-drop(u,span,8),trim);
      if(z===round((lo+hi)/2)){
        const pane=(a,y,d,s)=>set((aisle+d)*k,y,z+a,s);
        const high=(a,y,d,s)=>set((N+d)*k,y,z+a,s);
        window(pane,min(3,span-1),4,12,5);
        window(high,min(3,span-1),23,28,5);
      }
      for(let a=N+1;a<=aisle+1;a++){
        const h=18+aisle-a;
        set(k*a,h,z,roof);
        set(k*a,h+1,z,stairs(roofStep,k<0?'east':'west'));
      }
      set(k*(N+1),34,z,stairs('quartz',k<0?'east':'west','top'));
      set(k*(N+1),33,z,base);
      set(k*(aisle+1),17,z,slab('quartz'));
    }
  }
  // Apertures are cut after the base walls so that the next course cannot
  // overwrite the right half of the tracery.
  for(let i=0;i<piers.length-1;i++){
    const p=piers[i],q=piers[i+1];
    if(q-p>10)continue;
    const z=round((p+q)/2),r=min(3,floor((q-p)/2)-1);
    for(const k of sides){
      window(face(k*aisle,z,k,0),r,4,12,5);
      window(face(k*N,z,k,0),r,23,28,5);
    }
  }
  // Transept gables, each with its own processional entrance and rosette.
  for(const k of sides){
    const wall=face(k*25,crossing,k,0);
    for(let u=-8;u<=8;u++)for(let y=1;y<=armY(abs(u));y++){
      wall(u,y,0,y===16||y===32?trim:stone);
      if(y>=armY(abs(u))-1)wall(u,y,1,trim);
    }
    portal(wall,4,10);rose(wall,6,24);
    window(wall,2,33,36,4);
    for(const d of sides){
      for(let a=N;a<=25;a++){
        const inner=a<aisle;
        post(a*k,crossing+8*d,inner?18:1,34,stone);
        set(a*k,33,crossing+9*d,trim);
      }
      for(const a of [12,20])window(face(a*k,crossing+d*8,0,d),3,21,28,5);
      window(face(k*20,crossing+d*8,0,d),3,4,12,6);
      post(26*k,crossing+d*7,0,36,column);
      pin(k*26,36,crossing+d*7,6);
    }
    cross(k*25,46,crossing,1);
  }
  // Polygonal ambulatory and chancel.
  for(const k of sides){
    for(let z=85;z<=97;z++){
      const a=halfWidth(z),prev=halfWidth(z-1);
      for(let i=a;i<=prev;i++)post(i*k,z,1,18,stone);
      const shaft=min(N,a);
      post(shaft*k,z,18,34,stone);
      if(z===96)for(let i=6;i<=N;i++)post(k*i,z,18,34,trim);
      for(let i=shaft+1;i<=a;i++){
        const h=18+a-i;
        post(k*i,z,h-1,h,roof);
        set(k*i,h+1,z,stairs(roofStep,k<0?'east':'west'));
      }
      if(a!==prev){post(a*k,z,1,21,column);pin(a*k,21,z,4)}
    }
    for(const z of [87,92]){
      window(face(k*N,z,k,0),2,21,27,6);
    }
    window(face(k*16,87,k,0),2,4,12,5);
  }
  for(let x=-5;x<=5;x++)post(x,97,1,roofY(min(8,N)),stone);
  window(face(0,97,0,1),4,6,20,9);
  for(const x of [-4,4])pin(x,34,97,4);
  // Clustered arcade shafts, exterior flying buttresses, transverse ribs.
  for(const z of piers){
    for(const k of sides){
      const p=N*k;
      post(p,z,1,34,stone);
      for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
        post(p+dx,z+dz,1,14,column);
        for(const y of [1,2,13,14])set(p+dx,y,z+dz,y===13?gold:base);
      }
      post(p-k,z,15,26,column);
      set(p-k,14,z,light);
      for(const h of [1,14,16])ring(p,h,z,1,h===16?trim:base);
      for(const a of [16,17,20]){
        const top=a===16?20:a===17?17:23;
        post(a*k,z,0,top,column);
        for(const h of [2,10,15,top]){
          set((a+1)*k,h,z,trim);
          if(a===20)for(const d of sides)set(a*k,h,z+d,base);
        }
      }
      post(21*k,z,0,12,stone);
      for(const dz of sides)post(20*k,z+dz,0,9,stone);
      pin(20*k,23,z,6);
      pin(16*k,20,z,6);
      for(let a=N+1;a<=20;a++){
        const h=23+round((20-a)*8/(20-N));
        post(k*a,z,h-1,h,trim);
        set(k*a,h+1,z,stairs('quartz',k<0?'east':'west'));
        if(a>=16){
          post(k*a,z,16-(a-16),16,stone);
        }
      }
      for(let a=N;a<=16;a++){
        const h=17-drop(a-round((N+16)/2),4,5);
        post(k*a,z,h-1,h,trim);
      }
      for(let a=0;a<=N;a++){
        const h=33-drop(a,N,12),low=33-drop(a+1,N,12);
        post(k*a,z,low,h,trim);
        set(k*a,h-1,z,stairs('quartz',k<0?'west':'east','top'));
      }
    }
    post(0,z,33,43,stone);
    set(0,32,z,gold);
  }
  // Diagonal vault webs converge over each bay. A lantern wheel hangs from
  // the centre of alternating webs, leaving the sanctuary axis open.
  for(let i=0;i<piers.length-1;i++){
    const p=piers[i],q=piers[i+1],mid=round((p+q)/2);
    for(const start of [p,q])for(const k of sides){
      let last=[N*k,20,start];
      for(let a=N-1;a>=0;a--){
        const current=[k*a,34-drop(a,N,14),round(mid+(start-mid)*a/N)];
        line(last,current,trim);
        last=current;
      }
    }
    if(i%2===0||mid===crossing)continue;
    post(0,mid,16,34,chain);
    ring(0,16,mid,2,board);
    east(-2,2,16,mid,gold);south(mid-2,mid+2,0,16,gold);
    for(const k of sides)for(const d of sides){
      const x=k*2,z=mid+d*2;
      set(x,16,z,gold);set(x,17,z,lamp);
      set(x,15,z,light);
      set(x,14,z,glass('yellow'));
    }
    set(0,15,mid,'sea_lantern');
  }
  // The crossing flèche is intentionally much smaller than the two towers.
  for(const k of sides)for(const j of sides){
    post(k*2,62+j*2,42,51,column);
    set(k*2,52,62+j*2,gold);
  }
  ring(0,46,62,2,shadow);ring(0,50,62,2,shadow);
  post(0,62,45,56,shadow);
  for(const k of sides){
    post(k,62,49,54,roof);
    post(0,62+k,49,54,roof);
  }
  cross(0,57,62,1);

  // Towers are separate wall drawings at right angles. The square clock
  // level steps back to an open belfry, then to a fretted octagonal lantern.
  function clock(w){
    for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){
      const r=hypot(i,j);
      if(r>3.2)continue;
      const hands=!i&&j>=0||i===j&&i<0;
      w(i,32+j,1,r>2.5?shadow:hands?gold:trim);
    }
    for(const k of sides){
      w(3*k,32,1,gold);w(0,32+3*k,1,gold);
    }
  }
  for(const k of sides){
    const x=k*T,z=18;
    const faces=[face(x,12,0,-1),face(x+k*6,z,k,0),face(x,24,0,1),face(x-k*6,z,-k,0)];
    for(const [i,w] of faces.entries()){
      for(let u=-6;u<=6;u++){
        for(let y=1;y<=36;y++){
          const plate=y===1||y===14||y===28||y===36;
          w(u,y,0,plate?base:stone);
          if(plate)w(u,y,1,trim);
          if(y===15&&u%2===0)w(u,y,1,slab('quartz'));
        }
        for(let y=37;y<=60;y++){
          const a=abs(u),h=58-drop(u,4,10);
          if(a<4&&y<=h){
            if(a===0)w(u,y,-1,column);
            continue;
          }
          if(a<6)w(u,y,-1,stone);
        }
        if(abs(u)<6){
          w(u,60,0,base);w(u,61,0,trim);
          if(u%2===0)w(u,62,0,relief);
        }
      }
      if(i<2){
        window(w,4,16,23,5);
        clock(w);
        if(!i)portal(w,4,10);else window(w,3,4,9,4);
      }else if(i===2){
        for(let u=-3;u<=3;u++)for(let y=1;y<=9-drop(u,4,5);y++)w(u,y,0,null);
        window(w,3,18,23,5);
      }
      arch(w,4,36,48,10,0,trim);
      arch(w,5,36,49,10,1,base);
      for(let a=-5;a<=5;a++){
        const y=60-abs(a)*2;
        w(a,y,2,trim);w(a,y-1,2,trim);w(a,y-2,2,trim);
        if(abs(a)%2===1)w(a,y+1,2,slab('quartz'));
      }
      for(const d of sides){
        for(let h=38;h<=47;h++)w(d*3,h,0,trim);
        for(let h=17;h<=23;h++)w(d*2,h,1,column);
        arch((u,y,e,s)=>w(u+d*2,y,e,s),2,16,22,4,1,trim);
        for(const h of [2,11,13,27,37,49]){
          w(d*5,h,1,trim);
          w(d*5,h,2,relief);
        }
        // Slender shaft and crocketed pinnacle flanking each clock.
        for(let y=28;y<=41;y++)w(d*4,y,2,y%6===0?relief:column);
        w(d*4,42,2,gold);
      }
    }
    // Bell and timber beam, visible through the open gallery.
    east(x-5,x+5,53,z,board);
    post(x,z,47,53,chain);
    for(let a=-1;a<=1;a++){
      east(x-1,x+1,46,z+a,gold);
      east(x-1,x+1,45,z+a,gold);
    }
    ring(x,44,z,2,gold);ring(x,44,z,1,gold);
    set(x,44,z,light);set(x,43,z,shadow);
    for(const h of [14,28,36]){
      for(let a=-5;a<=5;a++)east(x-5,x+5,h,z+a,h===36?base:stone);
      set(x,h,z,light);
    }
    for(const a of sides)for(const b of sides){
      const u=x+a*6,v=z+b*6;
      post(u,v,1,58,column);
      post(u+a,v,1,37,trim);post(u,v+b,1,37,trim);
      post(u+2*a,v,1,10,base);post(u,v+2*b,1,10,base);
      for(const h of [2,10,14,27,36,47,50,58]){
        ring(u,h,v,1,trim);
        if(h>=14){
          set(u+a,h+1,v,slab('quartz'));
          set(u,h+1,v+b,slab('quartz'));
        }
      }
      pin(u,38,v,8);pin(u,53,v,12);
      post(u-a,v-b,36,63,column);
    }
    // Hollow upper spire. Eight independent legs move in by one block
    // at each belt. Bell-shaped openings have no central solid core.
    const upper=settings.spireHeight-5;
    let previous=6;
    for(let y=61;y<=upper;y++){
      const r=max(1,ceil(5*(upper-y)/(upper-61)));
      const belt=r!==previous||y===upper||y===62||y%5===0;
      const e=max(1,round(.61*r));
      if(r!==previous){
        ring(x,y,z,previous,trim);ring(x,y,z,r,trim);
      }
      if(belt||settings.spire==='slate'){
        // Contiguous 45-degree facets, with alternating pale drip courses.
        const material=belt?base:roof;
        for(const a of sides)for(const b of sides){
          line([x+a*r,y,z+b*e],[x+a*e,y,z+b*r],material);
          east(x-e,x+e,y,z+b*r,material);
          south(z-e,z+e,x+a*r,y,material);
        }
      }
      for(const a of sides)for(const b of sides){
        set(x+a*r,y,z+b*e,trim);set(x+a*e,y,z+b*r,trim);
        if(r>=3&&y%5===2){
          set(x+a*(r+1),y,z+b*e,slab('quartz'));
          set(x+a*e,y,z+b*(r+1),slab('quartz'));
        }
        if(!belt&&r>=3){
          const u=max(1,abs(y%5-2));
          set(x+a*u,y,z+b*r,trim);
          set(x+a*r,y,z+b*u,trim);
        }
      }
      if(y===upper)set(x,y,z,trim);
      previous=r;
    }
    post(x,z,upper,upper+2,trim);
    cross(x,upper+2,z,1);
  }

  // Frontispiece. Three recessed doorways, radial tracery, arcaded gallery
  // and a large triangular pediment. Small sunken panels separate courses.
  const front=face(0,12,0,-1);
  for(let x=1-T+6;x<=T-7;x++){
    const a=abs(x),height=45-round(a*1.32);
    for(let h=1;h<=height;h++){
      const ledge=[1,13,15,30,31].includes(h);
      front(x,h,0,ledge?base:stone);
      if(ledge)front(x,h,1,trim);
      if(h>=height-1)front(x,h,2,trim);
      if(h===height)front(x,h,1,stone);
    }
    if(a%2===0)front(x,14,1,column);
  }
  for(const k of sides){
    // Fill the wall return at both tower junctions, not the living nave.
    for(let z=12;z<=24;z++){
      post(k*N,z,22,34,stone);
      post(k*(T-6),z,1,20,trim);
    }
    post(k*(T-6),11,1,35,column);
    post(k*(T-6),10,1,34,trim);
    for(const y of [2,10,15,30])ring(k*(T-6),y,10,1,trim);
    pin(k*(T-6),34,10,7);
    for(let z=13;z<=23;z++){
      for(let a=N;a<=T-6;a++)set(k*a,22,z,stone);
    }
    for(const u of [3,7]){
      const center=u===7?6:3;
      const w=(x,y,d,s)=>front(center*k+x,y,d,s);
      window(w,1,32,34,u===7?2:4);
      arch(w,2,31,34,u===7?3:5,2,trim);
    }
  }
  window(front,1,33,38,5);
  rose(front,settings.roseRadius,23);
  portal(front,6,13);
  for(let a=-6;a<=6;a++){
    const h=18-abs(a);
    front(a,h,4,trim);front(a,h-1,4,trim);
    if(!a||a%3===0)front(a,h+1,4,slab('quartz'));
  }
  for(const k of sides){
    post(k*7,8,0,12,column);pin(k*7,12,8,5);
    post(k*5,10,1,8,column);
    set(k*5,8,9,light);
  }
  front(0,17,4,gold);
  cross(0,46,12,1);

  // Sanctuary, red velvet runners, banks of seating, chapter bookcases.
  for(const k of sides){
    for(let z=27;z<=51;z+=3){
      if(z===39)continue;
      for(let a=3;a<=N-2;a++){
        set(k*a,1,z,stairs(wood,'north'));
        set(k*a,1,z+1,slab(wood));
      }
      set(3*k,1,z,board);set(3*k,2,z,slab(wood));
      set(k*(N-2),1,z,board);set(k*(N-2),2,z,slab(wood));
    }
    for(const z of [29,40,52]){
      post(3*k,z,1,2,log);set(3*k,3,z,lamp);
    }
    for(const z of [29,44,76]){
      for(let a=0;a<4;a++){
        post(15*k,z+a,1,4,a===0?log:'bookshelf');
        set(15*k,5,z+a,slab(wood));
      }
      set(k*14,1,z+2,stairs(wood,k<0?'east':'west'));
    }
    for(const z of [26,35,48,73,82]){
      post(12*k,z,1,2,board);
      set(12*k,3,z,lamp);
    }
    // Choir stalls follow the axial aisle.
    for(let z=72;z<81;z++){
      post(k*(N-2),z,1,3,log);
      set(k*(N-3),1,z,stairs(wood,k<0?'west':'east'));
      set(k*(N-2),4,z,z%3?slab(wood):gold);
    }
    for(let a=4;a<=N-1;a++){
      post(a*k,87,2,12,column);
      pin(a*k,12,87,4+a%3);
      set(a*k,11,86,gold);
      set(a*k,6,86,light);
      set(a*k,5,86,glass(tint));
    }
    // Organ pipe corbels and ranks use the long south walls of the arms.
    for(let a=10;a<=23;a++){
      const h=9+abs(16-a)+((a%2)*2);
      post(a*k,69,1,5,board);post(a*k,69,6,h,iron);
      set(a*k,h+1,69,gold);
      set(a*k,7,68,shadow);set(a*k,5,68,slab(wood,'top'));
      if(a%4===0)set(a*k,4,68,light);
    }
    for(const z of [57,60,64,67]){
      east(k<0?-22:11,k<0?-11:22,1,z,stairs(wood,z<62?'north':'south'));
    }
  }
  for(let z=80;z<=92;z++)for(let a=1-N;a<N;a++){
    set(a,1,z,z===80?stairs('quartz','south'):abs(a)<2?carpet:base);
  }
  for(let x=-4;x<=4;x++){
    set(x,2,84,x%2===0?gold:stone);set(x,3,84,trim);
    if(abs(x)===3)set(x,4,84,lamp);
    if(abs(x)===3)set(x,1,78,slab('quartz'));
  }
  // A suspended gold rood against a deep blue reredos.
  for(let x=-3;x<=3;x++)post(x,88,2,16-abs(x),glass(tint));
  post(0,87,2,16,gold);east(-3,3,12,87,gold);
  for(const k of sides){
    post(2*k,85,2,5,trim);set(2*k,6,85,light);
    for(const y of [6,11,14])set(k*2,y,88,light);
    post(5*k,82,1,4,board);set(5*k,5,82,lamp);
  }
  post(-4,71,1,2,log);set(-4,3,71,stairs(wood,'north'));
  post(4,71,1,2,trim);set(4,3,71,'sea_lantern');

  const mods=options.modded!==false;
  if(mods){
    for(let a=-3;a<=3;a++){
      for(let z=0;z<12;z++)set(a,0,z,abs(a)<3?'mcwpaths:blackstone_diamond_paving':'yuushya:embbed_marble_bricks');
    }
    for(const k of sides){
      for(let z=14;z<=92;z++){
        set(k*28,0,z,'mcwpaths:cobbled_deepslate_honeycomb_paving');
        if(z<80)set(k*2,0,z,z%6?'yuushya:dark_square_bricks':'yuushya:embbed_dark_bricks');
        if(z>24&&z<=84&&abs(z-62)>8){
          set(k*16,2,z,'yuushya:marble_bricks_0');
          set(k*16,3,z,'yuushya:pale_bricks');
          set(k*15,20,z,'yuushya:gray_tile');
        }
      }
      for(const z of piers){
        set(k*N,2,z,'yuushya:black_bricks');
        set(k*(N-1),2,z,'yuushya:embbed_marble_bricks');
      }
    }
  }
  const blocks=[];
  for(const [id,s] of cells){
    const x=id%65,z=floor(id/65)%109,y=floor(id/(109*65));
    blocks.push([x,y,z,s.includes(':')?s:'minecraft:'+s]);
  }
  if(cells.size>60000)throw Error('Votiv over budget: '+cells.size);
  return {blocks,settings:{...settings,modded:mods},landmarks:{
    entrance:[32,1,12],rose:[32,23,12],crossing:[32,1,62],altar:[32,2,84],
    towers:sides.map(k=>[32+k*T,settings.spireHeight,18]),piers
  }};
}
