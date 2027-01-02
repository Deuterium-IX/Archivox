// 1.21.1 state domains. First values are Java defaults except leaves must be
// explicitly persistent and fluid states are never admitted.
const bool=['false','true'],dry=['false'];
// Each id has a single state in this Deuterium IX pack. The server still
// verifies registration, block entity, tick and fluid properties at runtime.
export const decorationIds=Object.freeze([
  'yuushya:black_bricks','yuushya:dark_square_bricks','yuushya:embbed_dark_bricks',
  'yuushya:embbed_marble_bricks','yuushya:gray_tile','yuushya:marble_bricks_0',
  'yuushya:pale_bricks','mcwpaths:blackstone_diamond_paving','mcwpaths:cobbled_deepslate_honeycomb_paving'
]);
const sides={east:bool,north:bool,south:bool,waterlogged:dry,west:bool};
const stairs={facing:['north','east','south','west'],half:['bottom','top'],
  shape:['straight','inner_left','inner_right','outer_left','outer_right'],waterlogged:dry};
const slab={type:['bottom','top','double'],waterlogged:dry};
const axis={axis:['y','x','z']};
const leaves={distance:['7','6','5','4','3','2','1'],persistent:['true'],waterlogged:dry};
const lantern={hanging:bool,waterlogged:dry};
export const camoMaterials = Object.freeze('deepslate_tiles deepslate_bricks stone_bricks quartz_block smooth_quartz spruce_planks dark_oak_planks oak_planks bricks cobblestone polished_deepslate'.split(' '));
const furniture={facing:stairs.facing};
const panel={camo:camoMaterials,facing:stairs.facing};
const slope={...panel,half:stairs.half};
const modSchemas=new Map([['framedblocks:framed_panel',panel],['framedblocks:framed_slope',slope]]);
modSchemas.set('framedblocks:framed_slope_slab',{...slope,top_half:bool});
modSchemas.set('framedblocks:framed_elevated_slope_slab',slope);
modSchemas.set('framedblocks:framed_layered_cube',{camo:camoMaterials,facing:[...stairs.facing,'up','down'],layers:['1','2','3','4','5','6','7','8']});
for(const height of ['lower','upper'])modSchemas.set('yuushya:gray_tile_'+height,
  {facing:stairs.facing,form:['0'],pos:['middle','none','left','right'],waterlogged:dry});
for(const wood of ['oak','spruce','dark_oak'])for(const piece of ['chair','table','bench'])
  modSchemas.set('another_furniture:'+wood+'_'+piece,furniture);
const schemas=new Map(Object.entries({
  chain:{...axis,waterlogged:dry},iron_bars:sides,glass_pane:sides,lantern,soul_lantern:lantern,
  quartz_pillar:axis,grass_block:{snowy:bool},
  stonecutter:furniture,loom:furniture,grindstone:{face:['wall','floor','ceiling'],facing:stairs.facing}
}));
export const woods='oak dark_oak spruce birch jungle acacia mangrove cherry';
export const colors='white light_gray gray black red orange yellow lime green cyan light_blue blue purple magenta pink brown';
export const masonry='stone stone_brick mossy_stone_brick deepslate_tile deepslate_brick polished_deepslate cobbled_deepslate quartz smooth_quartz brick cobblestone sandstone smooth_sandstone';
for(const wood of woods.split(' ')){
  schemas.set(wood+'_leaves',leaves);
  schemas.set(wood+'_fence',sides);
  schemas.set(wood+'_log',axis);
  schemas.set(wood+'_wood',axis);
}
for(const color of colors.split(' '))schemas.set(color+'_stained_glass_pane',sides);
for(const name of (masonry+' '+woods).split(' ')){
  schemas.set(name+'_stairs',stairs);
  schemas.set(name+'_slab',slab);
}

// Canonicalize property order for BlockStateParser.serialize and mirror only
// properties whose direction changes. A double reflection keeps handedness.
export function detailState(value,sx=1,sz=1){
  if(typeof value!=='string'||value.length>128)return;
  if(decorationIds.includes(value))return value;
  const match=/^(?:minecraft:)?([a-z_]+(?::[a-z_]+)?)(?:\[([a-z_0-9=,]+)\])?$/.exec(value);
  if(!match)return;
  const [,name,raw]=match,mod=!value.startsWith('minecraft:')&&modSchemas.get(name),schema=mod||schemas.get(name);
  if(!schema)return;
  const props=new Map();
  for(const item of raw?.split(',')??[]){
    const [key,v,extra]=item.split('=');
    if(extra!==undefined||props.has(key)||!Object.hasOwn(schema,key)||!schema[key].includes(v))return;
    props.set(key,v);
  }
  if(schema===leaves&&!props.has('persistent'))return;
  if(schema.camo&&!props.has('camo'))return;
  const opposite={east:'west',west:'east',north:'south',south:'north'};
  const reflect=k=>((k==='east'||k==='west')?sx:sz)<0?opposite[k]:k;
  const pairs=Object.keys(schema).map(k=>{
    const source=schema===sides&&k!=='waterlogged'?reflect(k):k;
    let v=props.get(source)??schema[k][0];
    if(k==='facing')v=reflect(v);
    if(k==='shape'&&sx*sz<0)v=v.replace(/left|right/,s=>s==='left'?'right':'left');
    return k+'='+v;
  });
  return (mod?'':'minecraft:')+name+'['+pairs.join(',')+']';
}

export function equalState(a,b){
  if(a===b)return true;
  // Unknown mod states and invalid combinations are never silently defaulted.
  const state=detailState(a);
  return state!==undefined&&state===detailState(b);
}
