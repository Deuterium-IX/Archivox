import { surface, renderPlan, planBridge } from "./terrain.mjs";
import { landscapeSite } from "./landscape.mjs";
export { renderPlan, planBridge };

const AIR = "minecraft:air";
const MAX_CHANGES = 98304;
const isPoint = p => Array.isArray(p) && p.length === 3 && p.every(Number.isSafeInteger);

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
  if (!Array.isArray(blocks) || blocks.length > MAX_CHANGES) throw Error("蓝图必须为最多 98304 格的方块数组");
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  const occupied = new Set(), solid = [];
  for (const b of blocks) {
    if (!Array.isArray(b) || b.length !== 4 || !isPoint(b.slice(0, 3)) || typeof b[3] !== "string" ||
        !/^[-a-z0-9_.]+:[a-z0-9_]+(?:\[[a-z0-9_]+=[a-z0-9_]+(?:,[a-z0-9_]+=[a-z0-9_]+)*\])?$/.test(b[3])) {
      throw Error("蓝图需要 [整数dx,整数dy,整数dz,命名空间:方块状态]");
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
function findSite({ width, depth, top }, { min, max }, { size: [w, h, d], blocks }, evaluate) {
  let best;
  const base = blocks.filter(b => b[1] === 0);
  for (let z = 0; z <= depth - d; z++) {
    candidate: for (let x = 0; x <= width - w; x++) {
      const distance = Math.abs(2 * x + w - width) + Math.abs(2 * z + d - depth);
      if (!evaluate && best && distance >= best.score) continue;
      let high = -Infinity, low = Infinity, sum = 0;
      for (let dz = 0; dz < d; dz++) for (let dx = 0; dx < w; dx++) {
        const col = top[(z + dz) * width + x + dx];
        if (!col || col[3] !== "terrain" || col[1] + h > max[1]) continue candidate;
        high = Math.max(high, col[1]);
        low = Math.min(low, col[1]);
        if (high - low > 12) continue candidate;
        // A broad hillside is safe to support. A sudden cliff is not.
        if ((dx && Math.abs(col[1] - top[(z + dz) * width + x + dx - 1][1]) > 4) ||
            (dz && Math.abs(col[1] - top[(z + dz - 1) * width + x + dx][1]) > 4)) continue candidate;
        sum += col[1];
      }
      const score = distance + 8 * (high - sum / (w * d));
      if (!evaluate && best && score >= best.score) continue;
      let foundation = 0;
      if (evaluate && base.length === w * d) foundation = high * w * d - sum;
      else if ((evaluate && high !== low) || blocks.length + (high - low) * base.length > MAX_CHANGES) {
        for (const [dx,,dz] of base) {
          foundation += high - top[(z + dz) * width + x + dx][1];
          if (blocks.length + foundation > MAX_CHANGES) continue candidate;
        }
      }
      if (blocks.length + foundation > MAX_CHANGES) continue;
      const origin = [x + min[0], high + 1, z + min[2]];
      if (evaluate) evaluate({ origin, distance, relief: high - low, foundation });
      else best = { origin, score };
    }
  }
  if (evaluate) return;
  if (!best) throw Error("找不到合适地基，请选取包含自然地面、总高差不超过 12 格、相邻高差不超过 4 格、无障碍且上方空间足够的区域");
  return best.origin;
}

export function plan(scan, wish, blueprint) {
  const terrain = surface(scan);
  const original = shape(blueprint ? { blocks: blueprint.blocks } : template(wish));
  const site = landscapeSite(wish, terrain, scan, original, findSite);
  const design = site?.design ?? original;
  const origin = site?.origin ?? findSite(terrain, scan, design);
  const changes = [];
  for (const [dx, dy, dz, state] of design.blocks) {
    const x = origin[0] + dx, z = origin[2] + dz;
    if (dy === 0) {
      const col = terrain.top[(z - scan.min[2]) * terrain.width + x - scan.min[0]];
      for (let y = col[1] + 1; y < origin[1]; y++) changes.push([x, y, z, AIR, "minecraft:cobblestone"]);
    }
    changes.push([x, origin[1] + dy, z, AIR, state]);
    if (changes.length > MAX_CHANGES) throw Error("施工含地基超过 98304 格，请缩小蓝图");
  }
  changes.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0]);
  const summary = {
    type: design.type, style: design.style, origin, size: design.size,
    ...(site && { landscape: site.landscape }),
    count: changes.length, foundation: changes.length - design.blocks.length,
  };
  return { changes, summary, svg: renderPlan(scan, changes, summary, terrain) };
}
