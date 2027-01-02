import { detailState } from "./block-states.mjs";

const names = ["north", "east", "south", "west"];
const steps = [[0,-1], [1,0], [0,1], [-1,0]];
const waterside = /临水|亲水|滨水|近水|傍水|依水|沿河|河[岸边畔]|湖[岸边畔景]|海[岸边景]|(?:朝|望|向|临|对)(?:着)?(?:河|湖|海|水|江)|waterfront|riverside|lakeside/i;
const mountain = /靠山|背山|依山|山脚|山坡|hillside/i;

function specifiedFacing(wish) {
  const cn = wish.match(/(?:朝向?|面向|面朝|向|开向|坐[东西南北]朝)\s*([北东南西])(?![东西南北])/);
  if (cn) return "北东南西".indexOf(cn[1]);
  const en = wish.match(/\b(?:face|facing)\s+(north|east|south|west)\b/i);
  return en ? names.indexOf(en[1].toLowerCase()) : -1;
}

export function rotateState(state, turns) {
  if (!turns) return state;
  // Resolve omitted defaults (e.g. stairs face north) before rotating.
  const full = detailState(state) ?? state;
  const open = full.indexOf("[");
  if (open < 0) return full;
  const rotate = name => names.includes(name) ? names[(names.indexOf(name) + turns) % 4] : name;
  const props = full.slice(open + 1, -1).split(",").map(pair => {
    let [key, value] = pair.split("=");
    if (key === "facing") value = rotate(value);
    if (key === "rotation" && /^(?:[0-9]|1[0-5])$/.test(value)) value = (+value + turns * 4) % 16;
    if (key === "axis" && turns % 2 && ["x","z"].includes(value)) value = value === "x" ? "z" : "x";
    return rotate(key) + "=" + value;
  });
  return full.slice(0, open + 1) + props.sort().join(",") + "]";
}

function rotateDesign(design, turns) {
  const [w,h,d] = design.size;
  const point = (x,z) => {
    switch (turns) {
      case 1: return [d-1-z,x];
      case 2: return [w-1-x,d-1-z];
      case 3: return [z,w-1-x];
      default: return [x,z];
    }
  };
  const gate = point(Math.floor(w/2), 0);
  if (!turns) return { design, gate };
  const states = new Map();
  const blocks = design.blocks.map(([x,y,z,state]) => {
    const [a,b] = point(x,z);
    if (!states.has(state)) states.set(state, rotateState(state, turns));
    return [a,y,b,states.get(state)];
  });
  return { design: { ...design, size: turns % 2 ? [d,h,w] : design.size, blocks }, gate };
}

// Score only within observed columns. Unknown land and protected areas are
// opaque, including along sight lines. The first step must be walkable.
export function landscapeSite(wish, terrain, scan, original, findSite) {
  const water = waterside.test(wish), hill = mountain.test(wish);
  if (!water && !hill && !/依景|因地制宜|顺应地形|顺地势|借景|观景|景观融合|scenic/i.test(wish)) return;
  const fixed = specifiedFacing(wish);
  const { width, depth, top } = terrain;
  const [xmin,,zmin] = scan.min;
  function column(x,z) {
    x -= xmin; z -= zmin;
    if (x >= 0 && z >= 0 && x < width && z < depth) return top[z * width + x];
  }

  let best, tested = 0;
  for (let i = 0; i < 4; i++) {
    if (fixed >= 0 && i !== fixed) continue;
    const { design, gate } = rotateDesign(original, i);
    const [dx,dz] = steps[i];
    const [w,,d] = design.size;
    findSite(terrain, scan, design, ({origin, distance, relief, foundation}) => {
      const x = origin[0]+gate[0], y = origin[1], z = origin[2]+gate[1];
      const landing = column(x+dx,z+dz);
      if (landing?.[3] !== "terrain" || Math.abs(landing[1]-y) > 1 ||
          Math.max(landing[1], y)+2 > scan.max[1]) return;
      tested++;
      let view = 0, clear = 0, waterDistance = Infinity, waterRays = 0;
      for (let ray = -2; ray <= 2; ray++) {
        let seen = false;
        for (let step = 1; step <= 24; step++) {
          const lateral = Math.round(ray * (step+2) / 5);
          const col = column(x+dx*step-dz*lateral, z+dz*step+dx*lateral);
          if (!col || col[3] === "obstacle" || col[1] >= y+2) break;
          view++;
          if (step <= 2 && col[3] === "terrain" && Math.abs(col[1]-y) <= 1) clear++;
          if (!seen && col[3] === "water") {
            seen = true;
            waterDistance = Math.min(waterDistance, step);
            waterRays++;
          }
        }
      }
      let rise = 0;
      for (let step = original.size[2]; step < original.size[2]+12; step++) {
        const rear = column(x-dx*step,z-dz*step);
        if (rear?.[3] !== "terrain") break;
        rise = Math.max(rise, rear[1] - (y-1));
      }
      const score = view / 6 + clear * 1.5 + (hill ? 6 : 0.4) * Math.min(rise,10)
        + (water ? 8 : 1) * (waterRays + 14 / (1 + waterDistance))
        - 3 * relief - 12 * foundation / (w*d) - distance / (width+depth);
      if (best && score <= best.score) return;
      best = { design, origin, score, landscape: {
        facing: names[i], rotation: i*90, entry: [x,y,z], fixedFacing: fixed >= 0,
        waterDistance: Number.isFinite(waterDistance) ? waterDistance : null,
        waterRays, rearRise: rise, viewSamples: view, clearApproachSamples: clear,
        relief, foundation, score: +score.toFixed(2),
      }};
    });
  }
  if (!best) throw Error("依景选址找不到安全地基及入口，请扩大选区，留出入口前的可步行地面，或调整指定朝向");
  best.landscape.candidates = tested;
  return best;
}
