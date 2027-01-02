// Original modular Gothic masonry. The local X axis is centred on the processional
// aisle, Z increases towards the choir. All coordinates describe actual blocks.
const choices={
  stone:['stone_bricks','smooth_sandstone','smooth_quartz'],
  trim:['quartz_block','smooth_sandstone','stone_bricks'],
  roof:['deepslate_tiles','deepslate_bricks','dark_oak_planks'],
  spire:['openwork','slate'],
  glass:['blue','cyan','purple','red'],
  wood:['dark_oak','spruce'],
  style:['rayonnant','flamboyant','early']
};
const bounds={spireHeight:[60,70,67],roseRadius:[5,7,6],bays:[5,7,6],aisleWidth:[5,7,6]};
const stair=(s,f,half='bottom')=>s+'_stairs[facing='+f+',half='+half+',shape=straight,waterlogged=false]';
const slab=s=>s+'_slab[type=bottom,waterlogged=false]';
const leaves='oak_leaves[distance=7,persistent=true,waterlogged=false]';
const chain='chain[axis=y,waterlogged=false]';
const lamp='lantern[hanging=false,waterlogged=false]';
const gold='gold_block',light='glowstone',dark='polished_deepslate',pale='smooth_stone';
const sides=[-1,1],abs=Math.abs,round=Math.round;
const glass=c=>c+'_stained_glass';
const peak=(u,r,h)=>Math.ceil(h*(1-Math.sqrt(Math.max(0,1-(Math.min(1,abs(u)/r)**1.6)))));

export function cathedral(spec={}){
  const settings={};
  for(const [k,options] of Object.entries(choices)){
    settings[k]=spec[k]??options[0];
    if(!options.includes(settings[k]))throw Error('Invalid cathedral '+k);
  }
  for(const [k,[min,max,def]] of Object.entries(bounds)){
    const n=spec[k]??def;
    if(!Number.isInteger(n)||n<min||n>max)throw Error('Invalid cathedral '+k);
    settings[k]=n;
  }
  const {stone,trim,roof,glass:tint,wood,spireHeight,roseRadius,bays,aisleWidth,style}=settings;
  const accent=tint==='red'?'blue':style==='flamboyant'?'magenta':'red';
  const n=aisleWidth+1,woodBlock=wood+'_planks';
  const roofPart={deepslate_tiles:'deepslate_tile',deepslate_bricks:'deepslate_brick',dark_oak_planks:'dark_oak'}[roof];
  const cells=new Map();
  function set(x,y,z,s){
    const key=(y*75+z)*51+x+25;
    if(x< -25||x>25||y<0||y>70||z<0||z>74||!Number.isInteger(key))throw Error('Cathedral out of bounds');
    if(s)cells.set(key,s);else cells.delete(key);
  }
  function post(x,z,a,b,s){for(let y=a;y<=b;y++)set(x,y,z,s)}
  function beam(x,y,z,dx,dy,dz,length,s){for(let i=0;i<length;i++)set(x+i*dx,y+i*dy,z+i*dz,s)}
  function ring(x,z,r,y,s){
    for(let i=-r;i<=r;i++)for(const k of sides){
      set(x+i,y,z+k*r,s);set(x+k*r,y,z+i,s);
    }
  }
  // Cross-section of the central pitched roof.
  const ridge=x=>28+round((n-Math.min(n,abs(x)))*1.36);
  const grids=Array.from({length:bays+1},(_,i)=>18+round(36*i/bays));
  function lancet(u,y,r,h){
    if(abs(u)>r||y<0||y>h-peak(u,r+1,Math.min(6,h)))return stone;
    if(y===0||y===h-peak(u,r+1,Math.min(6,h)))return trim;
    if(u===0&&r>=1&&y<h-3)return y%5===0?gold:dark;
    if((y+abs(u))%5===0)return glass('yellow');
    return glass((y+abs(u))%4===0?accent:tint);
  }
  // Processional path, mosaic pavement and two cloister walks.
  for(let z=0;z<=74;z++)for(let x=-25;x<=25;x++){
    const a=abs(x);
    if(a<=13&&z>=11&&z<=64){
      let mat=(a+z)%2?'smooth_quartz':pale;
      if(a===n||z===18||z===54)mat=dark;
      if(a<=2&&z<58)mat=a===2?(z%4===0?gold:dark):'red_wool';
      if(a>2&&a<n&&z>=19&&z<=51)mat=woodBlock;
      set(x,0,z,mat);
    }else if((a<=5&&z<=11)||(a<=18&&z>=5&&z<11)||a>=19&&a<=21||(z>=67&&z<=69&&a<=20)){
      set(x,0,z,a===5||a===19||a===21?dark:((z*11+x*7)%5===0?'cobblestone':'stone_bricks'));
    }
  }
  for(const k of sides){
    for(const z of [3,17,32,47,62,74]){
      const x=23*k;
      post(x,z,0,6,'spruce_log[axis=y]');
      for(let h=3;h<=9;h++){
        const r=h===9?0:h>=7?1:2;
        for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
          if(z+j<0||z+j>74||abs(i)+abs(j)>r+1||(!i&&!j&&h<=6))continue;
          set(x+i,h,z+j,leaves);
        }
      }
    }
    for(const z of [6,21,36,51,66]){
      const x=18*k;
      post(x,z,0,3,dark);set(x,4,z,light);set(x,5,z,slab('deepslate_tile'));
    }
    for(let z=7;z<=68;z++)if(z%15>1)set(k*22,0,z,leaves);
    for(let a=7;a<=16;a++){
      set(k*a,0,3,leaves);set(k*a,0,4,trim);
      if(a%3===0){set(k*a,1,3,stone);set(k*a,2,3,lamp)}
    }
  }
  // Nave, clerestory and independent aisle roofs. Each stepped roof has a
  // vertically continuous underside, so skylight never leaks through seams.
  for(let z=11;z<=64;z++){
    const rib=grids.includes(z);
    for(let x=-n;x<=n;x++){
      const h=ridge(x);
      post(x,z,h-1,h,rib?dark:roof);
      if(x===0)set(x,h+1,z,z%6===0?gold:slab(roofPart));
    }
    if(z<18)continue;
    const bay=grids.findIndex(v=>v>z);
    const center=bay>0?round((grids[bay]+grids[bay-1])/2):59;
    const u=z-center;
    for(const k of sides){
      for(let y=1;y<=14;y++){
        set(k*13,y,z,rib?trim:lancet(u,y-2,2,11));
      }
      for(let a=n+1;a<=14;a++){
        const h=14+13-a;
        set(k*a,h,z,rib?trim:roof);
        set(k*a,h+1,z,stair(roofPart,k<0?'east':'west'));
      }
      for(let y=14;y<=28;y++){
        const mat=y===14||y===27?trim:rib?stone:lancet(u,y-16,2,10);
        set(k*n,y,z,mat);
      }
      const span=bay>0?(grids[bay]-grids[bay-1]+1)/2:5;
      post(k*n,z,14-peak(u,span,5),14,stone);
      set(k*n,13-peak(u,span,5),z,trim);
      if(!rib&&abs(u)===1)set(12*k,3,z,stair('quartz',k<0?'west':'east'));
    }
  }
  // Repeated arcade, flying buttresses and crossed vault ribs.
  for(const z of grids){
    for(const k of sides){
      const x=k*n;
      post(x,z,1,28,stone);
      for(const [i,j] of [[0,-1],[0,1],[-k,0],[k,0]]){
        post(x+i,z+j,1,11,trim);
        for(const h of [1,2,10,11])set(x+i,h,z+j,h===10?gold:pale);
      }
      post(14*k,z,1,15,stone);
      post(16*k,z,0,18,stone);
      for(let y=0;y<=8;y++)set(k*17,y,z,y===8?trim:stone);
      for(let a=n+1;a<=16;a++){
        const h=17+round((16-a)*.94);
        post(k*a,z,h-1,h,stone);
        set(k*a,h+1,z,stair('stone_brick',k<0?'east':'west'));
      }
      post(16*k,z,18,21,trim);set(16*k,22,z,gold);
      for(const y of [2,12,17])for(const d of sides)set(k*16,y,z+d,trim);
      for(let a=0;a<n;a++){
        const h=27-peak(a,n,11);
        const prev=a+1===n?16:27-peak(a+1,n,11);
        post(k*a,z,prev,h,trim);
        set(k*a,h-1,z,stair('quartz',k<0?'west':'east','top'));
      }
      post(x,z,12,26,trim);
      set(x-k,12,z,gold);set(x-k,13,z,light);
      for(let a=n+1;a<=13;a++)post(k*a,z,13-abs(a-round((n+13)/2)),14,trim);
    }
    post(0,z,27,ridge(0)-1,stone);
  }
  for(let i=0;i<bays;i++){
    const start=grids[i],end=grids[i+1],mid=round((start+end)/2);
    for(const k of sides)for(const j of [start,end]){
      let prev=17,last=j;
      for(let a=n-1;a>=0;a--){
        const z=round(mid+(j-mid)*a/n),h=27-peak(a,n,10);
        set(k*a,prev,last,trim);
        post(k*a,z,prev,h,trim);
        last=z;prev=h;
      }
    }
    if(i%2===0){
      // Wheel chandelier. The centre chain carries a cross-shaped bronze arm.
      post(0,mid,12,27,chain);
      ring(0,mid,2,12,woodBlock);
      for(const k of sides)for(let a=0;a<=2;a++){
        set(k*a,12,mid,gold);set(0,12,mid+k*a,gold);
      }
      for(const k of sides)for(const d of sides){
        set(k*2,12,mid+d*2,gold);
        set(k*2,13,mid+d*2,lamp);set(k*2,11,mid+d*2,light);
      }
      set(0,11,mid,'sea_lantern');
    }
  }
  // Main gables with radial tracery. A second ring of glass lets the colour
  // survive at dusk; the medallion and the outer rim stay readable up close.
  for(const z of [11,64]){
    const front=z===11,dir=front?-1:1;
    for(let x=-n;x<=n;x++)for(let y=1;y<=ridge(x);y++){
      const a=abs(x),r=roseRadius;
      const dy=y-21,d=Math.hypot(x,dy),theta=Math.atan2(dy,x);
      let mat=stone;
      if(a<=3&&y<=10-peak(x,4,6)&&front)continue;
      if(d<=r+.45){
        const petals=style==='early'?6:style==='flamboyant'?10:8;
        const spoke=abs(Math.sin(theta*petals/2+(style==='flamboyant'?d*.23:0)));
        mat=d<1?light:d<1.5?gold:d>r-.6?trim:spoke<.24?dark:
          glass(d<r*.52?accent:spoke>.86?tint:'yellow');
        if(d>r-.55)set(x,y,z+dir,trim);
        if(d<r-.65&&spoke<.24)set(x,y,z+dir,trim);
      }else if(!front&&y<=13&&a<=n-1)mat=lancet((a+2)%5-2,y-2,2,11);
      else if(y===13||y===29||y===1)mat=trim;
      else if(y>=30&&a<=3)mat=lancet(x,y-30,3,6);
      set(x,y,z,mat);
      if(y===ridge(x)-1||y===ridge(x))set(x,y,z+dir,trim);
    }
    for(let a=1;a<=4;a++){
      const y=ridge(0)+a;set(0,y,z,gold);
      if(a===3)for(const k of sides)set(k,y,z,gold);
    }
    for(const k of sides){
      for(let a=n+1;a<=13;a++)post(k*a,z,1,14+13-a,stone);
    }
  }
  // Three receding mouldings of the main entry, with a layered archivolt.
  for(let step=0;step<3;step++){
    const r=4+step,z=10-step;
    for(const k of sides)for(let a=0;a<=r;a++){
      const y=11+step-peak(a,r,7);
      const low=a===r?1:11+step-peak(a+1,r,7);
      post(k*a,z,low,y,step===1?dark:trim);
      if(a===r)for(const h of [1,4])set(k*a,h,z,gold);
    }
  }
  for(const k of sides){
    for(const a of [4,5,6])post(k*a,11,1,10,stone);
    set(4*k,5,10,light);
    for(let x=1;x<=4;x++)set(k*x,13,10,trim);
  }
  // West towers. Each belfry is open between pairs of ribs. The taper
  // alternates octagonal stone belts and filigree instead of solid pyramids.
  for(const k of sides){
    const cx=12*k,cz=13;
    for(let y=1;y<=41;y++){
      const offset=y<31?4:3;
      const band=[1,12,13,28,30,40,41].includes(y);
      for(let u=-offset;u<=offset;u++)for(const d of sides){
        let mat=stone;
        if(band)mat=trim;
        else if(y<12){
          if(abs(u)<=1&&y<8)mat=lancet(u,y-1,1,7);
        }else if(y<28)mat=lancet(u,y-14,2,12);
        else if(y>31&&abs(u)<=1&&y<=39-peak(u,2,3))mat=u===0?trim:null;
        const edge=u===-offset||u===offset;
        if(!edge){
          if(mat)set(cx+u,y,cz+d*offset,mat);
          if(mat)set(cx+d*offset,y,cz+u,mat);
        }
      }
      for(const i of sides)for(const d of sides){
        set(cx+i*offset,y,cz+d*offset,trim);
        if(y<=30){
          const cap=band?trim:y%5===0?stone:trim;
          set(cx+i*4,y,cz+d*5,cap);
          set(cx+i*5,y,cz+d*4,cap);
        }
      }
      if(band)ring(cx,cz,offset+1,y,y===41?stone:trim);
      if(y===30)ring(cx,cz,3,y,trim);
    }
    for(const i of sides)for(const d of sides){
      const x=cx+i*4,z=cz+d*4;
      post(x,z,31,46,trim);
      for(const h of [33,39,43]){
        set(x+i,h,z,stone);set(x,h,z+d,stone);
      }
      set(x,47,z,gold);
    }
    post(cx,cz,37,41,chain);
    for(let a=-1;a<=1;a++){
      beam(cx-1,36,cz+a,1,0,0,3,gold);
      beam(cx-1,41,cz+a,1,0,0,3,stone);
    }
    ring(cx,cz,2,41,stone);
    set(cx,35,cz,light);set(cx,37,cz,gold);
    const top=spireHeight-5;
    let prev=4;
    for(let y=42;y<=top;y++){
      const r=Math.max(1,Math.ceil(4*(top-y)/(top-41)));
      const belt=r!==prev||y===top||y===42||y%5===0;
      const slate=settings.spire==='slate';
      if(belt||slate)ring(cx,cz,r,y,slate?roof:trim);
      if(r!==prev)ring(cx,cz,prev,y,trim);
      for(const d of sides){
        set(cx+d*r,y,cz,trim);set(cx,y,cz+d*r,trim);
        for(const i of sides){
          set(cx+d*r,y,cz+i*r,y%5===0?stone:trim);
          if(r>1&&!slate){
            const u=y%2===0?1:r-1;
            set(cx+d*r,y,cz+i*u,trim);set(cx+i*u,y,cz+d*r,trim);
          }
        }
      }
      if(belt)set(cx,y,cz,light);
      prev=r;
    }
    post(cx,cz,42,top,stone);
    for(let y=top+1;y<=spireHeight;y++){
      set(cx,y,cz,gold);
      if(y===spireHeight-2)beam(cx-1,y,cz,1,0,0,3,gold);
    }
  }
  // Furniture: backed pews, lectern, raised altar and pipe organ.
  for(const k of sides){
    for(let z=21;z<=48;z+=3){
      if(z===36)continue;
      for(let a=3;a<=n-2;a++)set(k*a,1,z,stair(wood,'north'));
      set(k*3,1,z,woodBlock);
      set(k*3,2,z,slab(wood));
    }
    for(const z of [23,35,47]){
      post((n-1)*k,z,1,2,woodBlock);
      set((n-1)*k,3,z,lamp);
    }
    for(let a=3;a<=n-1;a++){
      const h=9+(a%3)*3;
      post(a*k,62,1,h,'quartz_pillar[axis=y]');
      set(a*k,h+1,62,gold);
      set(a*k,5,61,woodBlock);set(a*k,6,61,light);
    }
    for(let z=53;z<=61;z++)post(10*k,z,1,4,z%4?'bookshelf':woodBlock);
  }
  for(let a=-n+1;a<n;a++)for(let z=55;z<=63;z++){
    set(a,1,z,z===55?stair('quartz','south'):abs(a)<2?'red_wool':trim);
  }
  for(let a=-3;a<=3;a++){
    set(a,2,58,abs(a)===3?gold:stone);
    set(a,3,58,trim);
    if(abs(a)===3)set(a,4,58,lamp);
  }
  post(0,61,2,12,gold);beam(-2,9,61,1,0,0,5,gold);
  for(const x of [-2,2])post(x,61,4,6,light);
  set(-3,1,53,woodBlock);set(-3,2,53,stair(wood,'north'));

  // Deep side portals leading through the bell towers, framing the axial entry.
  for(const k of sides){
    const cx=k*12;
    for(let dz=0;dz<=2;dz++)for(let i=-3;i<=3;i++){
      const x=cx+i,top=7-peak(i,3,4);
      if(abs(i)<=2)post(x,7+dz,1,top,null);
      if(dz!==1)post(x,7+dz,abs(i)===3?1:top+1,9-peak(i,3,4),trim);
      if(dz===0)set(x,10-abs(i),7,stair('quartz',i<0?'east':'west'));
    }
    for(const z of [11,17])for(let i=-2;i<=2;i++)post(cx+i,z,1,6-peak(i,3,4),null);
    for(let z=10;z<=17;z++)for(let a=8;a<=16;a++)set(k*a,0,z,a===12?'blue_wool':pale);
    for(const i of sides){
      post(cx+3*i,7,1,6,trim);
      set(cx+3*i,5,6,light);
      post(cx+3*i,8,14,26,'quartz_pillar[axis=y]');
      post(cx+i,8,14,22,trim);
      for(let h=14;h<=22;h+=4)set(cx+i,h,7,'chiseled_stone_bricks');
      post(cx+2*i,8,30,37,trim);
      post(cx+2*i,9,35,40,stone);
      for(let y=15;y<=25;y++){
        set(cx+2*i,y,9,glass(y%3===0?'light_blue':tint));
      }
      for(let y=35;y<=39;y++)set(cx+i,y,10,glass(tint));
    }
    for(let z=12;z<18;z++)post(k*n,z,1,ridge(n),stone);
    post(7*k,10,1,31,trim);
    post(7*k,9,4,29,'quartz_pillar[axis=y]');
    for(const h of [4,12,14,28,30]){
      set(k*7,h,8,'chiseled_stone_bricks');set(k*7,h,9,trim);
    }
    for(let u=-4;u<=4;u++){
      set(cx+u,27,8,abs(u)%2===0?trim:'chiseled_stone_bricks');
      set(cx+u,29,8,abs(u)%2===0?trim:dark);
      set(cx+u,12,7,abs(u)%2===0?trim:'chiseled_stone_bricks');
    }
    for(let z=18;z<=63;z++){
      set(k*14,14,z,slab('stone_brick'));
      set(k*(n+1),28,z,stair('quartz',k<0?'east':'west','top'));
      if(z%2===0)set(k*(n+1),27,z,trim);
      // Half-column responds to the clerestory on the inside wall.
      if(grids.includes(z)){
        post(k*(n-1),z,14,22,'quartz_pillar[axis=y]');
        post(k*13,z,15,19,trim);
        set(k*13,20,z,gold);
      }
    }
    for(const z of [20,30,41,51]){
      post(k*12,z,1,2,stone);set(k*12,3,z,lamp);
    }
    for(const z of [19,34,50]){
      post(k*10,z,1,2,trim);
      set(k*10,3,z,'sea_lantern');
      set(k*10,4,z,slab('quartz'));
    }
    // Chancel screen and glowing recesses to either side of the altar.
    for(const a of [3,5]){
      post(k*a,60,2,9,'quartz_pillar[axis=y]');
      set(k*a,10,60,gold);set(k*a,11,60,light);
    }
    post(k*4,60,2,5,woodBlock);set(k*4,6,60,lamp);
    for(const z of [2,5,8,11,14,17]){
      set(k*3,0,z,light);
      set(k*4,0,z,'chiseled_stone_bricks');
    }
  }
  // A miniature gallery connects both towers above the rose window.
  for(let x=-7;x<=7;x++){
    set(x,29,10,trim);set(x,32,10,trim);
    if(x%2===0)post(x,10,30,31,'quartz_pillar[axis=y]');
    else set(x,31,10,stair('quartz','south','top'));
    set(x,28,10,abs(x)%2===0?trim:'chiseled_stone_bricks');
  }
  for(let x=-5;x<=5;x++){
    set(x,14,10,abs(x)%2===0?trim:gold);
    set(x,14,9,stair('quartz','south'));
  }
  for(const z of [11,64])for(let i=-n;i<=n;i++)for(let y=30;y<=ridge(i);y++){
    if(y===ridge(i))set(i,y,z+(z===11?-2:2),stair('quartz',i<0?'east':'west'));
  }
  if(cells.size>32768)throw Error('Cathedral over budget: '+cells.size);
  const blocks=[];
  for(const [id,state] of cells){
    const x=id%51,z=Math.floor(id/51)%75,y=Math.floor(id/(51*75));
    blocks.push([x,y,z,'minecraft:'+state]);
  }
  return {blocks};
}
