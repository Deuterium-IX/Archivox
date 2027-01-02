import {Resvg} from '@resvg/resvg-js';
import {SimWorld} from './simulator.mjs';

// Approximate daylight albedo. Block names are never interpolated into SVG.
const palette={
  white:0xeeeeea,light_gray:0xa2a097,gray:0x474c50,black:0x24242a,red:0xb63630,orange:0xed8428,
  yellow:0xffcf39,lime:0x91c343,green:0x637a35,cyan:0x188a94,light_blue:0x52b5e9,blue:0x374296,
  purple:0x8551ae,magenta:0xc153b9,pink:0xed95b5,brown:0x895835,glass:0xabe2ed,tinted_glass:0x626278,
  deepslate:0x555662,deepslate_tiles:0x3f4047,quartz:0xf1eee4,sea_lantern:0xc9fff7,glowstone:0xffdf88,
  gold:0xfcc440,iron:0xdcdfe3,bricks:0xb96e58,stone_bricks:0x96979b,spruce:0x896139,dark_oak:0x573822,
  oak:0xc59b61,birch:0xe3d092,cherry:0xeeb8bb,acacia:0xb6623f,jungle:0xb28461,mangrove:0x893d37,
  sandstone:0xe5ce96,red_sandstone:0xc77136,grass_block:0x82ac56,water:0x478bb8,dirt:0x926d4f,
  sand:0xe9daac,terracotta:0xb96c49,clay:0x9aa5b2,stone:0x898a8b,smooth_stone:0xafb0b0,
  snow:0xf3faff,snow_block:0xf3faff,lava:0xf8791e,cobblestone:0x797a79
};
function material(state){
  const name=state.split('[')[0].split(':').at(-1);
  const key=name.replace(/_(concrete|wool|terracotta|stained_glass|block|log|wood|planks)$/,'');
  const fallback=name.includes('quartz')?'quartz':name.includes('deepslate')?'deepslate':
    name.includes('sandstone')?'sandstone':name.includes('dirt')?'dirt':'stone';
  const rgb=name.includes('leaves')?(name.includes('cherry')?0xf5bacb:0x548346):
    name.includes('moss')?0x758957:palette[name]??palette[key]??palette[fallback];
  const glow=name==='sea_lantern'||name==='glowstone';
  return (light,top)=>{
    const color=name==='grass_block'&&!top?palette.dirt:rgb;
    const k=glow?1.06:light*(/_(log|wood)$/.test(name)&&!top?0.71:1);
    return '#'+[16,8,0].map(i=>Math.min(255,Math.round(k*(color>>i&255))).toString(16).padStart(2,'0')).join('');
  };
}

const W=640,H=512;
export function renderViews(scan,trial){
  const world=new SimWorld(scan).apply(trial.changes);
  const [w,h,d]=scan.max.map((a,i)=>a-scan.min[i]+1);
  const local=([x,y,z])=>[x-scan.min[0],y-scan.min[1],z-scan.min[2]];
  const changed=trial.changes.map(local);
  const built=trial.changes.filter(b=>!/^minecraft:(air|grass_block|dirt)(\[|$)/.test(b[4])).map(local);
  const focus=built.length?built:changed;
  const cells=new Array(w*h*d),tops=new Int32Array(w*d).fill(-1),colors=new Map();
  const index=(x,y,z)=>x+w*(z+d*y);
  for(const row of world.snapshot().blocks){
    const [x,y,z]=local(row),state=row[3];
    if(/^minecraft:(short_grass|tall_grass|cave_air|void_air)(\[|$)/.test(state))continue;
    if(!colors.has(state))colors.set(state,material(state));
    cells[index(x,y,z)]=colors.get(state);
    tops[x+w*z]=Math.max(y,tops[x+w*z]);
  }
  const height=(x,z)=>x>=0&&x<w&&z>=0&&z<d?tops[x+w*z]:-1;
  const surface=[];
  for(let z=0;z<d;z++)for(let x=0;x<w;x++){
    const y=height(x,z);
    if(y>=0)surface.push([x,y,z]);
  }
  function panel(sx,sz,left,top){
    const close=sz<0, rise=close?6:11, vertical=close?24:20;
    const u=(x,y,z)=>18*(sx*x-sz*z);
    const v=(x,y,z)=>rise*(sx*x+sz*z)-vertical*y;
    let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
    for(const p of close||!surface.length?focus:surface){
      const a=u(...p),b=v(...p);
      x0=Math.min(x0,a-18);x1=Math.max(x1,a+18);
      y0=Math.min(y0,b-rise);y1=Math.max(y1,b+rise+vertical);
    }
    const scale=Math.min(2.2,(W-54)/(x1-x0),(H-58)/(y1-y0));
    const tx=W/2-scale*(x0+x1)/2,ty=H/2-scale*(y0+y1)/2;
    const blocks=[];
    for(const [x,peak,z] of surface){
      const a=u(x,0,z);
      if((a+18)*scale+tx<0||(a-18)*scale+tx>W)continue;
      const edgeX=x+sx<0||x+sx>=w,edgeZ=z+sz<0||z+sz>=d;
      for(let y=peak;y>=0;y--){
        const b=v(x,y,z);
        if((b-rise)*scale+ty>H)break;
        if((b+rise+vertical)*scale+ty<0)continue;
        const shade=cells[index(x,y,z)];
        if(!shade)continue;
        const roof=!cells[index(x,y+1,z)];
        const right=edgeX?y===peak:!cells[index(x+sx,y,z)];
        const side=edgeZ?y===peak:!cells[index(x,y,z+sz)];
        if(!(roof||right||side))continue;
        if(blocks.length>=70000)throw Error('可见面过多，请缩小视觉试建选区');
        const shadow=height(x-1,z-1)>y+1||height(x-2,z-2)>y+2||height(x-3,z-3)>y+3;
        const ambient=shadow?0.8:1;
        const face=(path,k,isTop=false)=>'<path d="M'+a+' '+b+path+'" fill="'+shade(k*ambient,isTop)+'"/>';
        let svg='';
        if(roof)svg+=face('m0 -'+rise+'l18 '+rise+' -18 '+rise+' -18 -'+rise+'Z',1.08,true);
        if(side)svg+=face('m-18 0l18 '+rise+'v'+vertical+'l-18 -'+rise+'Z',sz<0?0.94:0.86);
        if(right)svg+=face('m18 0l-18 '+rise+'v'+vertical+'l18 -'+rise+'Z',sx<0?0.78:0.7);
        blocks.push({depth:sx*x+sz*z+y,svg});
      }
    }
    blocks.sort((a,b)=>a.depth-b.depth);
    return '<svg x="'+left+'" y="'+top+'" width="'+W+'" height="'+H+'" overflow="hidden">'+
      '<rect width="100%" height="100%" fill="url(#sky)"/><g transform="translate('+tx+' '+ty+') scale('+scale+')" stroke="#141f29" stroke-opacity=".24" stroke-width=".8">'+
      blocks.map(b=>b.svg).join('')+'</g></svg>';
  }
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+(2*W+6)+'" height="'+(2*H+6)+'">'+
    '<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#accce4"/><stop offset="1" stop-color="#f2f1e4"/></linearGradient></defs>'+
    '<rect width="100%" height="100%" fill="#263846"/>'+
    panel(-1,-1,0,0)+panel(1,-1,W+6,0)+panel(-1,1,0,H+6)+panel(1,1,W+6,H+6)+'</svg>';
  return new Resvg(svg,{font:{loadSystemFonts:false}}).render().asPng();
}
