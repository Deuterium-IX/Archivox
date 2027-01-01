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

function surface({ min, max, blocks }) {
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
  return { width, depth, top };
}

export function analyze(scan) {
  const columns = surface(scan).top.filter(Boolean);
  const levels = columns.filter(c => c[3] === "terrain").map(c => c[1]);
  const waterColumns = columns.filter(c => c[3] === "water").length;
  const { dimension, min, max } = scan;
  return {
    dimension, min, max, columns,
    surfaceMin: levels.length ? Math.min(...levels) : null,
    surfaceMax: levels.length ? Math.max(...levels) : null,
    terrainColumns: levels.length,
    waterColumns,
    obstructedColumns: columns.length - levels.length - waterColumns,
    unknownColumns: (max[0] - min[0] + 1) * (max[2] - min[2] + 1) - columns.length,
  };
}

const defaults = {
  house: [7, 7, 7], tower: [7, 7, 12], pavilion: [7, 7, 6], castle: [13, 13, 9],
};
const palettes = {
  timber: ["oak_planks", "oak_log", "spruce_planks"],
  medieval: ["stone_bricks", "spruce_log", "deepslate_tiles"],
  modern: ["white_concrete", "gray_concrete", "black_concrete"],
  chinese: ["white_concrete", "red_concrete", "deepslate_tiles"],
};

function template(wish) {
  if (typeof wish !== "string") throw Error("请提供建筑愿望");
  const type = /城堡|堡垒|castle/i.test(wish) ? "castle" : /塔|tower/i.test(wish) ? "tower"
    : /亭|pavilion/i.test(wish) ? "pavilion" : /屋|房|别墅|小木楼|house|cabin/i.test(wish) ? "house" : null;
  if (!type) throw Error("内置模板支持小屋、塔、亭和城堡，其他建筑请由 Agent 提供 blueprint.blocks");
  const style = /现代|modern/i.test(wish) ? "modern" : /中式|古风|东方|chinese/i.test(wish) ? "chinese"
    : /原木|木质|木屋|timber/i.test(wish) ? "timber"
    : /中世纪|medieval/i.test(wish) || type === "castle" ? "medieval" : "timber";
  const [wall, post, roof] = palettes[style];
  const size = wish.match(/(\d+)\s*[x×*]\s*(\d+)(?:\s*[x×*]\s*(\d+))?/i);
  const [w, d, h] = [/宽\s*(\d+)/, /[深长]\s*(\d+)/, /高\s*(\d+)/].map((re, i) =>
    Number(wish.match(re)?.[1] ?? size?.[i + 1] ?? defaults[type][i]));
  if (Math.min(w, d) < (type === "castle" ? 11 : 5) || h < (type === "castle" ? 7 : 5) ||
      Math.max(w, d, h) > 64) throw Error("宽深和高度需为 5–64 格，城堡至少 11×11×7（宽×深×高）");
  const blocks = [];
  const center = Math.floor(w / 2);
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) {
    const dx = Math.min(x, w - 1 - x), dz = Math.min(z, d - 1 - z);
    const edge = !dx || !dz, corner = !dx && !dz;
    const gate = z === 0 && x === center;
    const put = (y, material) => blocks.push([x, y, z, "minecraft:" + material]);
    put(0, type === "castle" ? "cobblestone" : wall);
    if (type === "castle" || type === "tower") {
      // Four three-wide corner turrets rise above the walkable courtyard.
      const turret = type === "castle" && dx < 3 && dz < 3;
      const rim = edge || (turret && (dx === 2 || dz === 2));
      const top = turret || type === "tower" ? h - 1 : h - 3;
      for (let y = 1; y < top; y++) {
        if (gate && y <= 2) continue;
        if (y === top - 1 && (turret || type === "tower")) put(y, roof);
        else if (rim) put(y, corner ? post : (y % 4 === 3 && (x + z) % 3 === 1) ? "glass" : wall);
      }
      if (rim && (corner || (x + z) % 2 === 0)) put(top, roof);
    } else {
      const rise = style === "modern" ? 0 : Math.min(dx, dz, h - 5, 3);
      const eave = h - 1 - (style === "modern" ? 0 : Math.min(Math.floor((Math.min(w, d) - 1) / 2), h - 5, 3));
      for (let y = 1; y < eave; y++) {
        if (corner) put(y, post);
        else if (edge && type === "house" && !(gate && y <= 2)) {
          const window = y >= 2 && y < eave - 1 && (style === "modern" || (dx + dz) % 3 === 2);
          put(y, window ? "glass" : wall);
        }
      }
      // Overlap adjacent roof steps so there are no open seams.
      if (rise) put(eave + rise - 1, roof);
      put(eave + rise, roof);
    }
  }
  return { type, style, blocks };
}

// Normalize arbitrary blueprint offsets to the lower north-west corner.
// Missing cells and explicit air are never interpreted as demolition.
function shape({ type = "blueprint", style = "custom", blocks }) {
  if (!Array.isArray(blocks) || blocks.length > MAX_CHANGES) throw Error("蓝图必须为最多 32768 格的方块数组");
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  const occupied = new Set(), solid = [];
  for (const b of blocks) {
    if (!Array.isArray(b) || b.length !== 4 || !isPoint(b.slice(0, 3)) || typeof b[3] !== "string" ||
        !/^minecraft:[a-z0-9_]+(?:\[[a-z0-9_]+=[a-z0-9_]+(?:,[a-z0-9_]+=[a-z0-9_]+)*\])?$/.test(b[3])) {
      throw Error("蓝图需要 [整数dx,整数dy,整数dz,minecraft:方块状态]");
    }
    if (b[3] === AIR) continue;
    const key = b.slice(0, 3).join(",");
    if (occupied.has(key)) throw Error("蓝图中有重复方块坐标");
    occupied.add(key);
    for (let i = 0; i < 3; i++) {
      low[i] = Math.min(low[i], b[i]);
      high[i] = Math.max(high[i], b[i]);
    }
    solid.push(b);
  }
  if (!solid.length) throw Error("蓝图没有可施工方块");
  return {
    type, style, size: high.map((v, i) => v - low[i] + 1),
    blocks: solid.map(([x, y, z, s]) => [x - low[0], y - low[1], z - low[2], s]),
  };
}

// All candidate bounding boxes must fit on dry terrain. Prefer level sites,
// balancing the total foundation volume against distance from the center.
function findSite({ width, depth, top }, { min, max }, { size: [w, h, d] }) {
  let best;
  for (let z = 0; z <= depth - d; z++) {
    candidate: for (let x = 0; x <= width - w; x++) {
      const distance = Math.abs(2 * x + w - width) + Math.abs(2 * z + d - depth);
      if (best && distance >= best.score) continue;
      let high = -Infinity, low = Infinity, sum = 0;
      for (let dz = 0; dz < d; dz++) for (let dx = 0; dx < w; dx++) {
        const col = top[(z + dz) * width + x + dx];
        if (!col || col[3] !== "terrain" || col[1] + h > max[1]) continue candidate;
        high = Math.max(high, col[1]);
        low = Math.min(low, col[1]);
        if (high - low > 4) continue candidate;
        sum += col[1];
      }
      const score = distance + 8 * (high - sum / (w * d));
      if (!best || score < best.score) best = { origin: [x + min[0], high + 1, z + min[2]], score };
    }
  }
  if (!best) throw Error("找不到合适地基，请选取包含自然地面、高差不超过 4 格、无障碍且上方空间足够的区域");
  return best.origin;
}

function preview({ width, depth, top }, min, changes, summary) {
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
    const lightness = Math.round(42 + 40 * (y - y0) / Math.max(1, h - 1));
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

export function plan(scan, wish, blueprint) {
  const terrain = surface(scan);
  const design = shape(blueprint ? { blocks: blueprint.blocks } : template(wish));
  const origin = findSite(terrain, scan, design);
  const changes = [];
  for (const [dx, dy, dz, state] of design.blocks) {
    const x = origin[0] + dx, z = origin[2] + dz;
    if (dy === 0) {
      const col = terrain.top[(z - scan.min[2]) * terrain.width + x - scan.min[0]];
      for (let y = col[1] + 1; y < origin[1]; y++) changes.push([x, y, z, AIR, "minecraft:cobblestone"]);
    }
    changes.push([x, origin[1] + dy, z, AIR, state]);
    if (changes.length > MAX_CHANGES) throw Error("施工含地基超过 32768 格，请缩小蓝图");
  }
  changes.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
  const summary = {
    type: design.type, style: design.style, origin, size: design.size,
    count: changes.length, foundation: changes.length - design.blocks.length,
  };
  return { changes, summary, svg: preview(terrain, scan.min, changes, summary) };
}
