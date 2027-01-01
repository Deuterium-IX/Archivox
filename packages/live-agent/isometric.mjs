// Orthographic construction preview. Only fixed colors and numeric coordinates are embedded.
const palette={
  white:0xecece6,light_gray:0xa6a5a0,gray:0x50565c,black:0x22242c,red:0xc53932,orange:0xf48832,
  yellow:0xeac643,lime:0x91c343,green:0x65934c,cyan:0x1999a5,light_blue:0x52b5e9,blue:0x395ab7,
  purple:0x8053a1,magenta:0xc153b9,pink:0xed95b5,brown:0x925f3f,glass:0x9bcfde,tinted_glass:0x687492,
  deepslate:0x41434f,quartz:0xf1eee4,sea_lantern:0xcdfff5,glowstone:0xffdf88,gold:0xfcc440,
  iron:0xdcdfe3,bricks:0xb96e58,stone_bricks:0x96979f,spruce:0x845630,dark_oak:0x694531,
  oak:0xc59461,birch:0xe3d092,cherry:0xefaab1,sandstone:0xe5ce96,grass_block:0x779c66,
  water:0x458cae,dirt:0x9a744f,smooth_sandstone:0xe2d0a4,white_stained_glass:0xb8dbdc
};
function shade(name,k){
  const index=name.replace('minecraft:','').split('[')[0];
  const color=palette[index]??palette[index.replace(/_(concrete|wool|terracotta|stained_glass|block|log|wood|planks)$/,'')]
    ??(index.includes('deepslate')?palette.deepslate:index.includes('quartz')?palette.quartz:0x9297a0);
  return '#'+[16,8,0].map(s=>Math.min(255,Math.round((color>>s&255)*k)).toString(16).padStart(2,'0')).join('');
}
export function isometric(blocks){
  const taken=new Set(blocks.map(([x,y,z])=>[x,y,z].join()));
  const sorted=blocks.slice().sort(([x,y,z],[a,b,c])=>(x+y+z)-(a+b+c));
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  const paths=[];
  for(const [x,y,z,state] of sorted){
    const u=(x-z)*12,v=(x+z)*6-y*14;
    left=Math.min(left,u-12);right=Math.max(right,u+12);
    top=Math.min(top,v-6);bottom=Math.max(bottom,v+20);
    const face=(path,k)=>paths.push('<path d="M'+u+' '+v+path+'" fill="'+shade(state,k)+'"/>');
    if(!taken.has([x,y+1,z].join()))face('m0 -6 12 6 -12 6 -12 -6Z',1.08);
    if(!taken.has([x,y,z+1].join()))face('m-12 0 12 6 0 14 -12 -6Z',0.88);
    if(!taken.has([x+1,y,z].join()))face('m12 0 -12 6 0 14 12 -6Z',0.67);
  }
  const w=right-left+60,h=bottom-top+60;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="800" viewBox="0 0 '+w+' '+h+'"><rect x="-100%" y="-100%" width="300%" height="300%" fill="#142231"/><g transform="translate('+(30-left)+' '+(30-top)+')" stroke="#09111b" stroke-opacity=".29" stroke-width=".7">'+paths.join('')+'</g></svg>';
}

// Reverse the viewing direction for the north-facing doors. Show the existing
// surface separately from the blueprint so export never includes the world.
export function siteView(scan,ghost) {
  const top=new Map();
  for(const block of scan.blocks){
    const [x,y,z]=block,key=x+','+z;
    if(!top.has(key)||top.get(key)[1]<y)top.set(key,block);
  }
  return isometric([...top.values(),...ghost].map(([x,y,z,s])=>
    [scan.max[0]-x,y-scan.min[1],scan.max[2]-z,s]));
}
