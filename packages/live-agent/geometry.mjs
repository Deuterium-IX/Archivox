// Declarative, bounded geometry only. Model output never runs as code or game commands.
import {woods,colors,masonry,detailState,decorationIds,camoMaterials} from './block-states.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
const extraMaterials=new AsyncLocalStorage();
export function withMaterials(policy,generate){
  const available=new Set((policy?.supported||[]).filter(id=>
    !id.startsWith('another_furniture:')&&!id.startsWith('framedblocks:')&&!/^yuushya:gray_tile_(lower|upper)$/.test(id)&&
    !policy.disabledMods.includes(id.split(':')[0])&&!policy.disabledBlocks.includes(id)));
  return extraMaterials.run(available,generate);
}
const base = 'air stone grass_block dirt coarse_dirt cobblestone mossy_cobblestone smooth_stone ' +
  'stone_bricks mossy_stone_bricks cracked_stone_bricks chiseled_stone_bricks bricks ' +
  'deepslate cobbled_deepslate polished_deepslate deepslate_bricks deepslate_tiles ' +
  'sandstone red_sandstone smooth_sandstone quartz_block smooth_quartz quartz_pillar ' +
  'glass tinted_glass terracotta clay glowstone sea_lantern iron_block gold_block bookshelf';
const materials = new Set(base.split(' '));
for (const [prefixes, suffixes] of [[woods, 'log planks wood'], [colors, 'concrete wool terracotta stained_glass']]) {
  for (const prefix of prefixes.split(' ')) for (const suffix of suffixes.split(' ')) {
    materials.add(prefix + '_' + suffix);
  }
}

export const instructions = [
  '输出一个 JSON 对象，形如 {"ops":[["box","stone",0,0,0,6,0,6],["arch","bricks",0,1,3,6,6,3]]}。',
  '每个绘制操作是 [类型,材料,x1,y1,z1,x2,y2,z2]，局部 XYZ 整数坐标含两端，X 向东，Z 向南，Y 向上。后画覆盖先画，air 只挖本设计。',
  'box 实心长方体（两端相同即单格），shell 仅画长方体六个外表面，line 六面连续线段。',
  'ellipse 实心椭圆柱，ring 空心椭圆筒，均以 XZ 包围框确定底面，从最小 Y 到最大 Y。arch 竖直半椭圆拱，X 或 Z 必须固定，另一方向跨度至少 3 格，最低 Y 为拱脚，最高 Y 为拱顶。',
  'pointed 与 arch 相同但生成哥特尖拱。gableX、gableZ 在包围盒内画双坡屋面，后缀表示屋脊延伸方向，最低 Y 为两边屋檐，最高 Y 为屋脊，横跨至少 3 格。用整块材料，另加楼梯或半砖收边。',
  '["repeat",次数,dx,dy,dz,[子操作...]] 含原件，按位移重复 1~64 次。["mirror","x"或"z",对称轴整数坐标,[子操作...]] 画原件和镜像。嵌套最多 4 层。',
  '允许的材料：' + base + '。木种 ' + woods + ' 可接 _log/_planks/_wood。颜色 ' + colors + ' 可接 _concrete/_wool/_terracotta/_stained_glass。原木、木头、quartz_pillar 可选 [axis=x]、[axis=y] 或 [axis=z]。',
  '木种及 '+masonry+' 可接 _stairs[facing=north,half=bottom,shape=straight] 或 _slab[type=top]。楼梯 facing 指高端，half 选 top/bottom，shape 选 straight、inner_left、inner_right、outer_left、outer_right。mirror 自动反转朝向与转角。',
  '木种_fence、glass_pane、颜色_stained_glass_pane、iron_bars 按相邻关系明确写连接如 [east=true,west=true]。可用木种_leaves[persistent=true]、chain[axis=y]、lantern 或 soul_lantern，灯笼需下方承托或 [hanging=true] 接上方竖直链条或整块。禁止 waterlogged=true。',
  '仅在确认目标服已安装相应模组时，允许以下无属性装饰块，名称须含前缀：'+decorationIds.join(' ')+'。',
  '安装对应模组后可用 another_furniture:spruce_chair[facing=north]，木种 oak/spruce/dark_oak，家具 chair/table/bench。FramedBlocks 斜坡 framedblocks:framed_slope[camo=deepslate_tiles,facing=east,half=bottom] 可选 top/bottom；竖面板 framedblocks:framed_panel[camo=stone_bricks,facing=east]。覆面 camo 必填，仅允许 '+camoMaterials.join(' ')+'。禁止 NBT。',
  '根据参考图先区分主墙、柱梁、瓦面、收边与点缀。整洁墙面优先用同材连续铺面，检查 lumaStdDev 和重复拼缝。不要为材质多样性在同一面随机换色。按不同区域分别控制明暗和纹理尺度。',
  '弧檐先沿横截面标出起翘、反弯和峰顶，再按切线拼接。仅在目录支持时，用 framedblocks:framed_slope_slab 的 top_half=false 和 framed_elevated_slope_slab 连成两格升一格的缓坡，framed_layered_cube 的 layers 为 1–8，facing=up 从底部加厚，camo 须可用。yuushya:gray_tile_lower 和 gray_tile_upper 沿 facing 交替铺瓦。保持木檐和压边各自连续。',
  '先确定建筑用途、文化特征、主次空间和参考图中的留白。生活感来自符合场所的活动痕迹，不能擅自改成功能不同的建筑。例如和风神社应保留参道和拜殿的仪式空间，用注连绳、纸垂、格栅等体现细节。把文书工作安排在侧面社务所，不在参道布摊或在拜殿放家居。',
  '按实际活动查允许的材料，勿为增加模组用量堆放无关设备。按需为工作台、织布机 loom[facing=north]、切石机 stonecutter[facing=north]、砂轮 grindstone[face=floor,facing=north] 等预留操作位和通道。花盆和地毯下要有承托。陈设与交互方块分开说明。',
  '选材时先核对用途、结构厚度、朝向、支撑、碰撞与开口，再对照贴图。模型路径和透明像素无法证明能通行或能采光。light 只指发光等级，不能根据颜色或名称推断。检查门前净空与窗后的遮挡。',
  '若允许框架，用覆面斜坡处理屋面和转角，下半坡高端为 facing。竖板贴 facing 一侧，用于窗框或薄隔断，保留窗洞。按材料目录的 properties 选择可用覆面和状态。整格镶框木板不能用作薄板。',
  '每个独立结构须以相邻面连到 y=0 基座，斜角接触不算。不得悬空。展开后 x,z 在 -127..127，y 在 0..127，整体必须放得进实际选区。每组最多 256 条操作，展开最多 4096 条，累计扫描 524288 格，同时最多 98304 个方块。'
].join('\n');

function fail(path, reason) {
  throw new Error(path + '：' + reason);
}

function material(value,path,sx,sz) {
  if (typeof value !== 'string' || value.length > 128) fail(path, '需要短材料名');
  if(!value.startsWith('minecraft:')&&extraMaterials.getStore()?.has(value))return value;
  const state = value.replace(/^minecraft:/, '');
  if(materials.has(state))return state === 'air' ? null : 'minecraft:' + state;
  const detail=detailState(value,sx,sz);
  if(detail)return detail;
  if(!state.includes(':')&&!state.endsWith('_leaves')&&extraMaterials.getStore()?.has('minecraft:'+state))return 'minecraft:'+state;
  return fail(path,'不支持材料 '+value+'，请用允许的方块和属性');
}

// Rasterize each diagonal as a face-connected staircase, including in 3D.
function line(start, end, emit) {
  const delta = end.map((n,i) => n - start[i]);
  const length = Math.max(...delta.map(Math.abs));
  const p = [...start];
  emit(...p);
  for (let t=1; t<=length; t++) {
    for (const i of [1,0,2]) {
      const n = start[i] + Math.sign(delta[i]) * Math.round(t * Math.abs(delta[i]) / length);
      if (n !== p[i]) {
        p[i] = n;
        emit(...p);
      }
    }
  }
}

function arch(x,y,z,X,Y,Z,emit,path,pointed) {
  const width = X-x + Z-z;
  if ((X !== x && Z !== z) || width < 2 || y === Y) {
    fail(path, 'arch 要求 X 或 Z 固定，宽至少 3 格，高至少 2 格');
  }
  const point = (u,v) => [x===X ? x : x+u, v, z===Z ? z : z+u];
  const middle = Math.floor(width/2);
  for (const right of [false,true]) {
    let prev = point(right ? width : 0, y);
    for (let i=1; i<=middle; i++) {
      const t=i/middle;
      const rise = Math.round((Y-y)*Math.sqrt(pointed ? t*(4-t)/3 : t*(2-t)));
      const next = point(right ? width-i : i, y+rise);
      line(prev,next,emit);
      prev = next;
    }
  }
}

// All inputs have been range-checked. Charge before iterating potentially large volumes.
function draw(type,a,b,emit,charge,path) {
  const [x,y,z] = a.map((n,i)=>Math.min(n,b[i]));
  const [X,Y,Z] = a.map((n,i)=>Math.max(n,b[i]));
  if (type === 'gableX' || type === 'gableZ') {
    const alongX = type === 'gableX';
    const span = alongX ? Z-z : X-x, length = alongX ? X-x : Z-z;
    if (span<2 || Y===y) fail(path,'双坡屋顶横跨至少 3 格，高至少 2 格');
    charge((length+1)*(span+2*(Y-y)+2));
    for(let i=0;i<=length;i++){
      const p=(u,v)=>alongX?[x+i,v,z+u]:[x+u,v,z+i];
      for(const start of [0,span]){
        line(p(start,y),p(start ? Math.ceil(span/2) : Math.floor(span/2),Y),emit);
      }
    }
    return;
  }
  if (type === 'line' || type === 'arch' || type === 'pointed') {
    charge(X-x + (Y-y)*2 + Z-z + 2);
    if (type === 'line') line(a,b,emit);
    else arch(x,y,z,X,Y,Z,emit,path,type==='pointed');
    return;
  }
  if (!['box','shell','ellipse','ring'].includes(type)) fail(path, '未知几何操作');
  const w = X-x+1, d = Z-z+1;
  charge(w*d*(Y-y+1));
  for (let i=x; i<=X; i++) for (let k=z; k<=Z; k++) {
    if (type === 'ellipse' || type === 'ring') {
      const u = Math.abs(2*i-X-x), v = Math.abs(2*k-Z-z);
      // On thin even-width ellipses the exact midpoint lies between two blocks.
      // Include both nearest cells so each requested extremity is represented.
      if (u>1 && v>1 && (u/w)**2 + (v/d)**2 > 1) continue;
      // Keep the edge adjacent to the exterior even diagonally, so rings stay connected.
      if (type==='ring' && ((u+2)/w)**2 + ((v+2)/d)**2 <= 1) continue;
    }
    for (let j=y; j<=Y; j++) {
      if (type==='shell' && i>x && i<X && j>y && j<Y && k>z && k<Z) continue;
      emit(i,j,k);
    }
  }
}

// Coordinates are bounded to 255 x 128 x 255, leaving a guard cell between rows.
const key = (x,y,z) => x + z*256 + y*65536;
function checkSupports(cells) {
  const queue = [], seen = new Set();
  for (const [id,[,y]] of cells) if (y===0) {
    queue.push(id);
    seen.add(id);
  }
  if (!queue.length) fail('ops', '需要至少一个位于 y=0 的地基方块');
  for (let i=0; i<queue.length; i++) {
    for (const delta of [1,-1,256,-256,65536,-65536]) {
      const next = queue[i]+delta;
      if (cells.has(next) && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  if (cells.size !== seen.size) {
    const [,block] = [...cells].find(([id])=>!seen.has(id));
    fail('ops', '发现悬空方块 ' + block.slice(0,3).join(',') + '，请用 line 或立柱按面连接到地基');
  }
}

const bounded = n => Number.isInteger(n) && Math.abs(n)<=127;
export function compileDesign(design) {
  const cells = new Map();
  let budget = 524288, remaining = 4096;
  function visit(ops, path, depth, sx,sz,tx,ty,tz) {
    if (depth>4) fail(path, '嵌套超过 4 层');
    if (!Array.isArray(ops) || !ops.length || ops.length>256) fail(path, '需要 1~256 条操作');
    for (let n=0; n<ops.length; n++) {
      const op = ops[n], at = path + '[' + n + ']';
      if (--remaining<0) fail(at, '展开后操作数超过 4096');
      if (!Array.isArray(op)) fail(at, '每条操作必须是数组');
      const type = op[0];
      if (type==='repeat') {
        if (op.length!==6 || !op.slice(1,5).every(bounded) || op[1]<1 || op[1]>64) {
          fail(at, '需要 ["repeat",1~64,dx,dy,dz,[子操作]]');
        }
        for (let i=0; i<op[1]; i++) {
          visit(op[5],at+'[5]',depth+1,sx,sz,tx+sx*i*op[2],ty+i*op[3],tz+sz*i*op[4]);
        }
      } else if (type==='mirror') {
        if (op.length!==4 || !['x','z'].includes(op[1]) || !bounded(op[2])) {
          fail(at, '需要 ["mirror","x"或"z",轴整数坐标,[子操作]]');
        }
        visit(op[3],at+'[3]',depth+1,sx,sz,tx,ty,tz);
        const dx = op[1]==='x' ? -sx : sx, dz = op[1]==='z' ? -sz : sz;
        visit(op[3],at+'[3]',depth+1,dx,dz,tx+(sx-dx)*op[2],ty,tz+(sz-dz)*op[2]);
      } else {
        if (op.length!==8 || !op.slice(2).every(bounded)) fail(at, '需要 [类型,材料,x1,y1,z1,x2,y2,z2]，整数坐标绝对值不超过 127');
        const state = material(op[1],at,sx,sz);
        const point = i => [sx*op[i]+tx,op[i+1]+ty,sz*op[i+2]+tz];
        const a = point(2), b = point(5);
        if (![...a,...b].every(bounded) || a[1]<0 || b[1]<0) fail(at, '展开后坐标超界，x,z=-127..127，y=0..127');
        draw(type,a,b,(x,y,z)=>{
          const id = key(x,y,z);
          if (state) cells.set(id,[x,y,z,state]);
          else cells.delete(id);
          if (cells.size>98304) fail(at, '方块数超过 98304，请缩小或改用空心结构');
        },amount=>{
          budget -= amount;
          if (budget<0) fail(at, '扫描体积超过 524288 格，请减少重复或缩小尺寸');
        },at);
      }
    }
  }
  visit(design?.ops, 'ops', 0, 1,1,0,0,0);
  checkSupports(cells);
  return {blocks:[...cells.values()]};
}
