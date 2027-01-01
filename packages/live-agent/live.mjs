import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { resolve, basename, join } from 'node:path';
import { analyze, plan } from './planner.mjs';

export async function request(route, data, env = process.env) {
  if (!env.ARCHIVOX_TOKEN || env.ARCHIVOX_TOKEN.length < 16) throw Error('Missing ARCHIVOX_TOKEN');
  const port = Number(env.ARCHIVOX_PORT || 18765);
  const response = await fetch('http://127.0.0.1:' + port + '/' + route, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.ARCHIVOX_TOKEN },
    body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok || result.error) throw Error(result.error || 'HTTP ' + response.status);
  return result;
}

async function loadBlueprint(dir, name) {
  if (basename(name) !== name || !/^[^\\/:]+\.schem$/i.test(name)) throw Error('Expected a .schem filename');
  const file = join(dir, name);
  if ((await stat(file)).size > 16777216) throw Error('Schematic exceeds 16 MiB');
  const { decodeSchematic } = await import('../schematic/src/sponge.ts');
  const doc = await decodeSchematic(await readFile(file));
  if (doc.blocks.some(b => b.entity) || doc.original?.Entities?.length || doc.warnings.length)
    throw Error('Use a static schematic without entities or import warnings');
  return { blocks: doc.blocks.map(({x,y,z,state}) => [x,y,z,state]) };
}

const xyz = { type:'array', items:{type:'integer'}, minItems:3, maxItems:3 };
const string = {type:'string'};
const region = { dimension:string, min:xyz, max:xyz };
const bounds = Object.keys(region);
const tools = [
  ['get_player_position','Read online player position, dimension and facing.',{player:string}],
  ['get_selection','Read a cuboid WorldEdit selection for an online player.',{player:string}],
  ['scan_region','Analyze terrain in an inclusive XYZ box. Include ground. Optional detail: columns or blocks, paginated.',{...region, detail:{enum:['columns','blocks'],type:'string'},offset:{type:'integer',minimum:0}},bounds],
  ['generate_plan','Preview only. Chinese house, tower, pavilion or castle wish, OR custom relative [x,y,z,state] blocks, OR Archivox .schem inbox filename. Returns plan id, materials and SVG path.',{...region,wish:string,blocks:{type:'array',items:{type:'array',minItems:4,maxItems:4},maxItems:32768},schematic:string},bounds],
  ['validate_build','Rescan the whole selection and check the pending plan.',{id:string},['id']],
  ['execute_build','Apply one approved preview by id, then verify. Requires explicit build authorization.',{id:string},['id']],
  ['undo_build','Revert a completed build using its server receipt id.',{id:string},['id']]
];
export const catalog = tools.map(([name,description,properties,required=[]]) =>
  ({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}}));

export function createAgent(call=request, dir=resolve(process.env.ARCHIVOX_HOME || '.archivox-live')) {
  const plans = new Map();
  return async (name, args={}) => {
    if (name === 'get_player_position') return call('player',{player:args.player});
    if (name === 'get_selection') return call('selection',{player:args.player});
    if (name === 'undo_build') return call('undo',{id:args.id,job:args.job});
    if (name === 'validate_build' || name === 'execute_build') {
      const p = plans.get(args.id);
      if (!p || Date.now() > p.expiry) throw Error('Unknown or expired plan. Generate a new preview.');
      const fresh = await call('scan',p.box);
      if (JSON.stringify(fresh.blocks) !== p.snapshot) throw Error('Region changed. Replan before building.');
      if (name === 'validate_build') return call('validate',{...p.box,changes:p.changes});
      if (!plans.delete(args.id)) throw Error('Plan already submitted');
      let receipt;
      try {
        receipt = await call('build',{...p.box, id:args.id, job:args.job, changes:p.changes});
      } catch(e) {
        throw Error(e.message + ' | Check server log and journal for ' + args.id + ' before retrying.');
      }
      try {
        const after = await call('scan',p.box);
        const actual = new Map(after.blocks.map(([x,y,z,s]) => [[x,y,z].join(),s]));
        const failed = p.changes.filter(([x,y,z,,s]) => {
          const state = actual.get([x,y,z].join()) || 'minecraft:air';
          return s.includes('[') ? s !== state : s !== state.split('[')[0];
        });
        return {...receipt,verified:failed.length===0,mismatches:failed.length,examples:failed.slice(0,5)};
      } catch (e) { return {...receipt,verified:false,reason:e.message}; }
    }
    if (!['scan_region','generate_plan'].includes(name)) throw Error('Unknown tool');
    const {dimension,min,max} = args;
    const box = {dimension,min,max};
    const scan = {...await call('scan',box), ...box};
    if (name === 'scan_region') {
      const {columns,...summary} = analyze(scan);
      const offset = args.offset ?? 0;
      if (!args.detail) return summary;
      const data = args.detail === 'blocks' ? scan.blocks : columns;
      return {...summary, total:data.length, offset, [args.detail]:data.slice(offset,offset+512)};
    }
    if (args.schematic && args.blocks) throw Error('Choose one blueprint source');
    const blueprint = args.schematic ? await loadBlueprint(join(dir,'inbox'),args.schematic)
      : args.blocks ? {blocks:args.blocks} : undefined;
    const {summary,svg,changes} = plan(scan,args.wish,blueprint);
    const id = randomUUID();
    const preview = join(dir,id+'.svg');
    await mkdir(join(dir,'inbox'),{recursive:true});
    await writeFile(preview,svg);
    // Export only new blocks, including supports. Never carry world NBT into a blueprint.
    const {createSchematic,encodeSchematic} = await import('../schematic/src/sponge.ts');
    const [x0,,z0] = summary.origin;
    const [width,height,length] = summary.size;
    const y0 = changes[0][1];
    const size = {width,height:height+summary.origin[1]-y0,length};
    const schematicPath = join(dir,id+'.schem');
    await writeFile(schematicPath,await encodeSchematic(createSchematic(size,3955),
      changes.map(([x,y,z,,state])=>({x:x-x0,y:y-y0,z:z-z0,state}))));
    const materials = Object.create(null);
    for (const [,,, ,state] of changes) materials[state] = (materials[state] || 0) + 1;
    if (plans.size >= 4) plans.delete(plans.keys().next().value);
    plans.set(id,{box,changes,snapshot:JSON.stringify(scan.blocks),expiry:Date.now()+900000});
    return {id,preview,schematicPath,...summary,materials,region:box};
  };
}
