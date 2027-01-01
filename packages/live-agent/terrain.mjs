import { compileDesign } from "./geometry.mjs";

/**
 * Offline planning for the local server bridge. Coordinates are inclusive XYZ.
 * An opaque column cannot be built over even when its highest block is a tree
 * or tall grass. Natural-looking player builds cannot be identified reliably.
 */
const AIR = "minecraft:air";
const NATURAL = /^minecraft:(?:grass_block|dirt|coarse_dirt|rooted_dirt|podzol|mycelium|stone|granite|diorite|andesite|deepslate|sand|red_sand|gravel|clay|mud|snow_block|terracotta|moss_block|netherrack|end_stone)$/;
const MAX_CHANGES = 32768;
const isPoint = p => Array.isArray(p) && p.length === 3 && p.every(Number.isSafeInteger);
const nameOf = state => state.split("[", 1)[0];

export function surface({ min, max, blocks, protectedBoxes = [] }) {
  if (!isPoint(min) || !isPoint(max) || !Array.isArray(blocks)) throw Error("无效的扫描数据");
  const [width, height, depth] = min.map((v, i) => max[i] - v + 1);
  if (Math.min(width, height, depth) < 1 || width * height * depth > 1048576 ||
      width * depth > 128 * 256 || blocks.length > width * height * depth) throw Error("扫描范围无效或过大");
  const top = new Array(width * depth);
  for (const [x, y, z, state] of blocks) {
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !Number.isSafeInteger(z) ||
        typeof state !== "string" || x < min[0] || y < min[1] || z < min[2] ||
        x > max[0] || y > max[1] || z > max[2]) throw Error("扫描方块超出选区或格式不正确");
    const i = (z - min[2]) * width + x - min[0];
    if (top[i] && top[i][1] >= y) continue;
    const name = nameOf(state);
    if (name === AIR) continue;
    const kind = NATURAL.test(name) ? "terrain" : name === "minecraft:water" ? "water" : "obstacle";
    top[i] = [x, y, z, kind];
  }
  // Project intersecting protection volumes to columns. Keep the entire footprint
  // clear, including space above protected structures and below protected routes.
  if (!Array.isArray(protectedBoxes) || protectedBoxes.length > 256) throw Error("保护区最多 256 个");
  for (const box of protectedBoxes) {
    if (!isPoint(box?.min) || !isPoint(box?.max) || box.min.some((v,i) => v > box.max[i]))
      throw Error("保护区需要绝对坐标 min、max，且 min 不超过 max");
    if (box.max[1] < min[1] || box.min[1] > max[1]) continue;
    for (let z = Math.max(box.min[2], min[2]); z <= Math.min(box.max[2], max[2]); z++) {
      for (let x = Math.max(box.min[0], min[0]); x <= Math.min(box.max[0], max[0]); x++) {
        const col = top[(z - min[2]) * width + x - min[0]];
        if (col) col[3] = "obstacle";
      }
    }
  }
  return { width, depth, top };
}

export function renderPlan(scan, changes, summary, { width, depth, top } = surface(scan)) {
  const { min } = scan;
  // Group equal colors into paths rather than emitting one SVG element per
  // block. Only numeric data and fixed labels enter the generated document.
  const [x0, y0, z0] = summary.origin;
  const [w, h, d] = summary.size;
  const cells = Array.from(top, col => {
    if (!col) return "#20303c";
    if (col[3] === "water") return "#367aa2";
    if (col[3] === "obstacle") return "#8a7470";
    return "hsl(148, 22%, " + Math.max(20, Math.min(60, 38 + (col[1] - y0) * 3)) + "%)";
  });
  for (const [x, y, z] of changes) {
    const lightness = Math.max(25, Math.min(82, Math.round(42 + 40 * (y - y0) / Math.max(1, h - 1))));
    cells[(z - min[2]) * width + x - min[0]] = "hsl(38, 88%, " + lightness + "%)";
  }
  const paths = new Map();
  for (let i = 0; i < cells.length; i++) if (cells[i]) {
    const path = paths.get(cells[i]) ?? [];
    path.push("M" + (i % width) + " " + Math.floor(i / width) + "h1v1h-1z");
    paths.set(cells[i], path);
  }
  const scale = 656 / Math.max(width, depth);
  const left = (768 - width * scale) / 2;
  const up = 422 - depth * scale / 2;
  const layers = Array.from(paths, ([color, path]) => '<path fill="' + color + '" d="' + path.join("") + '"/>').join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="840" viewBox="0 0 768 840" font-family="Microsoft YaHei, sans-serif" fill="#eff5f4">
<title>施工俯视图，亮度代表相对高度</title>
<rect width="768" height="840" fill="#101e28"/>
<text x="56" y="42" font-size="23" font-weight="bold">施工俯视图 · ${w} × ${d} 格 · 高 ${h} 格</text>
<text x="56" y="70" font-size="16" fill="#b1c3cc">建筑起点 XYZ  ${x0}, ${y0}, ${z0}　｜　${summary.count} 格（含地基 ${summary.foundation} 格）</text>
<text x="712" y="48" font-size="18" text-anchor="end">↑ 北</text>
<g transform="translate(${left} ${up}) scale(${scale})" shape-rendering="crispEdges">${layers}</g>
<g font-size="16">
<text x="56" y="796" fill="#ffcd78">■ 新建（越亮越高）</text>
<text x="240" y="796" fill="#90bea4">■ 地面</text>
<text x="340" y="796" fill="#65b8e1">■ 水面</text>
<text x="440" y="796" fill="#c9a69f">■ 障碍物</text>
<text x="560" y="796" fill="#b1c3cc">选区 ${width} × ${depth} 格</text>
</g></svg>`;
}

const styles = {
  stone: ["stone_bricks", "polished_deepslate", "cobblestone", "sea_lantern"],
  wood: ["oak_planks", "spruce_log", "dark_oak_planks", "glowstone"],
  modern: ["smooth_quartz", "cyan_stained_glass", "gray_concrete", "sea_lantern"],
  chinese: ["spruce_planks", "red_concrete", "deepslate_tiles", "glowstone"],
};

// Build the height profile in local coordinates along the crossing. Raise low
// stations to meet both neighbours, never cutting into the water or banks.
function profile(at, start, end, width, maxY) {
  const n = end - start;
  const floors = [];
  for (let i = 0; i <= n; i++) {
    let level = -Infinity;
    for (let j = 0; j < width; j++) {
      const col = at(start+i,j);
      if (!col || col[3] === "obstacle") return;
      level = Math.max(level,col[1]+1);
    }
    floors.push(level);
  }
  const a = floors[0], b = floors[n];
  const lift = Math.min(4, Math.ceil(n / 7));
  const deck = floors.map((floor,i) => {
    const t = i / n;
    const curve = Math.round(a + (b-a)*t + 4*lift*t*(1-t));
    return Math.max(floor, Math.min(curve, a+i, b+n-i, maxY-2));
  });
  for (let i = 1; i <= n; i++) deck[i] = Math.max(deck[i],deck[i-1]-1);
  for (let i = n-1; i >= 0; i--) deck[i] = Math.max(deck[i],deck[i+1]-1);
  if (deck[0] !== a || deck[n] !== b || Math.max(...deck)+2 > maxY) return;
  let preceding;
  for (let j = 0; j < width; j++) {
    let firstWet = -1, lastWet = -1;
    for (let i = 0; i <= n; i++) {
      const col = at(start+i,j);
      if (col[3] === "water") {
        if (firstWet < 0) firstWet = i;
        else if (i !== lastWet + 1) return;
        lastWet = i;
      } else {
        if (deck[i]-col[1]>13) return;
      }
    }
    // A diagonal pair of isolated pools does not make a connected river.
    if (firstWet < 0 || (preceding && (firstWet>preceding.lastWet || lastWet<preceding.firstWet))) return;
    preceding = {firstWet,lastWet};
    // Passable access at both ends. The two outer lanes are reserved for rails.
    if (j === 0 || j === width-1) continue;
    for (const [i,level] of [[start-1,a],[end+1,b]]) {
      const col = at(i,j);
      if (col?.[3] !== "terrain" || Math.abs(level-col[1])>1 || col[1]+2>maxY) return;
    }
  }
  return deck;
}

function crossing(terrain,scan,axis,width) {
  const alongX = axis === "x";
  const length = alongX ? terrain.width : terrain.depth;
  const breadth = alongX ? terrain.depth : terrain.width;
  const middle = Math.floor(width/2);
  let best;
  for (let side=0; side+width<=breadth; side++) {
    const at = (i,j) => i<0 || i>=length ? undefined :
      terrain.top[alongX ? (side+j)*terrain.width+i : i*terrain.width+side+j];
    // Seek a complete dry abutment, allowing several blocks of irregular shore.
    function bank(i,step) {
      for (let offset=0; offset<=8; offset++,i+=step) {
        if (i<1 || i>=length-1 || at(i,middle)?.[3] !== "terrain") return;
        let dry = true;
        for (let j=0;j<width;j++) if (at(i,j)?.[3] !== "terrain") dry = false;
        if (dry) return i;
      }
    }
    for (let i=0; i<length;) {
      if (at(i,middle)?.[3] !== "water") {i++; continue}
      const first = i;
      while (at(i,middle)?.[3] === "water") i++;
      const start=bank(first-1,-1), end=bank(i,1);
      if (start===undefined || end===undefined || end-start>128) continue;
      const deck=profile(at,start,end,width,scan.max[1]);
      if (!deck) continue;
      const score=Math.abs(start+end+1-length) + Math.abs(2*side+width-breadth) +
        2*Math.abs(deck[0]-deck.at(-1)) + (end-start)/8;
      if (!best || score<best.score) best={axis,start,end,deck,at,score,waterSpan:i-first};
    }
  }
  return best;
}

export function planBridge(scan,{axis="auto",width=5,style="stone",material}={}) {
  if (!["auto","x","z"].includes(axis) || !Number.isInteger(width) || width<3 || width>11)
    throw Error("桥轴线必须是 auto、x 或 z，含护栏宽度 3–11 格");
  if (typeof style!=="string" || !Object.hasOwn(styles,style)) throw Error("桥梁风格仅支持 stone、wood、modern、chinese");
  const [floor,rail,frame,light]=styles[style];
  const state=compileDesign({ops:[["box",material??floor,0,0,0,0,0,0]]}).blocks[0][3];
  const terrain=surface(scan);
  const best=(axis==="auto"?["x","z"]:[axis]).map(a=>crossing(terrain,scan,a,width))
    .filter(Boolean).sort((a,b)=>a.score-b.score)[0];
  if (!best) throw Error("未找到可通行的连续水面和两岸，请让两岸各含至少两格干燥地面，选区留足净空并避开保护区");
  const {start,end,deck,at,waterSpan}=best;
  const changes=[];
  let foundation=0;
  for (let i=start;i<=end;i++) {
    const y=deck[i-start];
    for (let j=0;j<width;j++) {
      const [x,ground,z,kind]=at(i,j);
      const edge=j===0 || j===width-1;
      const terminal=i===start || i===end;
      // Stepped haunches under the outer lanes taper towards midspan.
      const rib=edge?Math.max(1,4-Math.min(i-start,end-i)):1;
      const base=kind==="terrain"?ground+1:Math.max(ground+1,y-rib);
      for (let h=base;h<y;h++) {
        changes.push([x,h,z,AIR,"minecraft:"+frame]);
        foundation++;
      }
      changes.push([x,y,z,AIR,state]);
      if (edge) {
        changes.push([x,y+1,z,AIR,"minecraft:"+rail]);
        if (terminal || ((i-start)%6===0 && end-i>=3)) changes.push([x,y+2,z,AIR,"minecraft:"+light]);
      }
    }
  }
  if (changes.length>MAX_CHANGES) throw Error("桥梁超出 32768 格预算");
  changes.sort((a,b)=>a[1]-b[1] || a[2]-b[2] || a[0]-b[0]);
  const [x,,z]=at(start,0), y=changes[0][1];
  const [X,,Z]=at(end,width-1);
  const summary={
    type:"bridge",style,axis:best.axis,width,waterSpan,origin:[x,y,z],
    size:[X-x+1,changes.at(-1)[1]-y+1,Z-z+1],count:changes.length,foundation,
    entrances:[at(start-1,Math.floor(width/2)).slice(0,3),at(end+1,Math.floor(width/2)).slice(0,3)]
  };
  return {changes,summary,svg:renderPlan(scan,changes,summary,terrain)};
}
