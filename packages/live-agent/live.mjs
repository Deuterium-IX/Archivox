import {policyGuard,designMaterials} from './materials.mjs';
import {withMaterials} from './geometry.mjs';
import {decorationIds} from './block-states.mjs';
import {sameSite} from './trials.mjs';
import {SimWorld} from './simulator.mjs';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { resolve, basename, join } from 'node:path';
import { analyze, plan, planBridge } from './planner.mjs';
import { planDistrict } from './district.mjs';
import { planBrush } from './brush.mjs';

export async function selectionRequest(route,data){
  if(!['validate','build','undo'].includes(route))return request(route,data);
  const {config}=await import('./map-config.mjs');
  const {mapEditHeaders}=await import('./personal-map.mjs');
  const origin='http://127.0.0.1:'+Number(process.env.ARCHIVOX_PORT||18765);
  const {headers,animation}=await mapEditHeaders(await config(),origin);
  return request(route,{...data,animation},process.env,headers);
}

export async function request(route, data, env = process.env, playerHeaders = {}) {
  if (!env.ARCHIVOX_TOKEN || env.ARCHIVOX_TOKEN.length < 16) throw Error('Missing ARCHIVOX_TOKEN');
  const port = Number(env.ARCHIVOX_PORT || 18765);
  const response = await fetch('http://127.0.0.1:' + port + '/' + route, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120000),
    headers: { ...playerHeaders, 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.ARCHIVOX_TOKEN },
    body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok || result.error) throw Error(result.error || 'HTTP ' + response.status);
  return result;
}

async function loadBlueprint(dir, name, extra=[]) {
  if (basename(name) !== name || !/^[^\\/:]+\.schem$/i.test(name)) throw Error('Expected a .schem filename');
  const file = join(dir, name);
  if ((await stat(file)).size > 16777216) throw Error('Schematic exceeds 16 MiB');
  const { decodeSchematic } = await import('../schematic/src/sponge.ts');
  const doc = await decodeSchematic(await readFile(file));
  if (doc.blocks.some(b => b.entity || (!b.state.startsWith('minecraft:')&&!decorationIds.includes(b.state)&&!extra.includes(b.state))) ||
      doc.original?.Entities?.length || doc.warnings.some(w=>!w.startsWith('Preserved block data from custom namespaces: ')))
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
  ['generate_plan','Preview only. Template wish, relative [x,y,z,state] blocks, .schem inbox filename, brush {ops,spacing,path:[[x,z],...] or count}, bridge {axis,width,style}, or district {lots:[{name,copies,ops}],road,brush:{spacing,ops}}. Returns id, materials and SVG path.',{...region,wish:string,bridge:{type:'object'},district:{type:'object'},brush:{type:'object'},blocks:{type:'array',items:{type:'array',minItems:4,maxItems:4},maxItems:98304},schematic:string},bounds],
  ['validate_build','Rescan the whole selection and check the pending plan.',{id:string},['id']],
  ['execute_build','Apply one approved preview by id, then verify. Requires explicit build authorization.',{id:string},['id']],
  ['undo_build','Revert a completed build using its server receipt id.',{id:string},['id']]
];
export const catalog = tools.map(([name,description,properties,required=[]]) =>
  ({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false}}));

export function createAgent(call=request, dir=resolve(process.env.ARCHIVOX_HOME || '.archivox-live')) {
  const plans = new Map();
  return async (name, args={},onPreview,competition) => {
    if (name === 'get_player_position') return call('player',{player:args.player});
    if (name === 'get_selection') return call('selection',{player:args.player});
    if (name === 'undo_build') return call('undo',{id:args.id,job:args.job});
    if (name === 'validate_build' || name === 'execute_build') {
      const p = plans.get(args.id);
      if (!p || Date.now() > p.expiry) throw Error('Unknown or expired plan. Generate a new preview.');
      const fresh = await call('scan',p.box);
      if (JSON.stringify([fresh.blocks,fresh.protectedBoxes]) !== p.snapshot) throw Error('Region changed. Replan before building.');
      if (name === 'validate_build') return call('validate',{...p.box,terrain:p.terrain,changes:p.changes});
      if (!plans.delete(args.id)) throw Error('Plan already submitted');
      let receipt;
      try {
        receipt = await call('build',{...p.box,terrain:p.terrain, id:args.id, job:args.job, changes:p.changes});
      } catch(e) {
        throw Error(e.message + ' | Check server log and journal for ' + args.id + ' before retrying.');
      }
      try {
        const after = await call('scan',p.box);
        if(p.expected)return {...receipt,...p.expected.verify(after.blocks)};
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
      summary.protectedBoxes=scan.protectedBoxes??[];
      const offset = args.offset ?? 0;
      if (!args.detail) return summary;
      const data = args.detail === 'blocks' ? scan.blocks : columns;
      return {...summary, total:data.length, offset, [args.detail]:data.slice(offset,offset+512)};
    }
    let policy=competition?.policy;
    if(call===selectionRequest){
      const {config}=await import('./map-config.mjs');
      const {personal}=await import('./personal-map.mjs');
      const feed=await personal(await config());
      policy=await feed.operation('materials');
      const guide=await designMaterials(policy,args.wish||'');
      policy={...policy,supported:guide.available};
    }
    if ([args.schematic,args.blocks,args.bridge,args.district,args.brush].filter(Boolean).length>1) throw Error('Choose one blueprint source');
    const blueprint = args.schematic ? await loadBlueprint(join(dir,'inbox'),args.schematic,policy?.supported)
      : args.blocks ? {blocks:args.blocks} : undefined;
    if(competition&&!sameSite(scan,competition))throw Error("试建期间选区变化，请重新许愿");
    const {summary,svg,changes} = withMaterials(policy,()=>competition?.best ?? (args.bridge ? planBridge(scan,args.bridge) :
      args.district ? planDistrict(scan,args.district) : args.brush ? planBrush(scan,args.brush) : plan(scan,args.wish,blueprint)));
    if(policy)policyGuard(policy)(changes);
    const id = randomUUID();
    const preview = join(dir,id+'.svg');
    await mkdir(join(dir,'inbox'),{recursive:true});
    await writeFile(preview,svg);
    // Export only new blocks, including supports. Never carry world NBT into a blueprint.
    const {createSchematic,encodeSchematic} = await import('../schematic/src/sponge.ts');
    const [x0,y0,z0] = [0,1,2].map(i=>Math.min(...changes.map(c=>c[i])));
    const [width,height,length] = [x0,y0,z0].map((v,i)=>Math.max(...changes.map(c=>c[i]))-v+1);
    const size = {width,height,length};
    const solid=changes.filter(c=>c[4]!=='minecraft:air');
    const schematicPath = solid.length?join(dir,id+'.schem'):undefined;
    if(schematicPath)await writeFile(schematicPath,await encodeSchematic(createSchematic(size,3955),
      solid.map(([x,y,z,,state])=>({x:x-x0,y:y-y0,z:z-z0,state}))));
    const materials = Object.create(null);
    for (const [,,, ,state] of solid) materials[state] = (materials[state] || 0) + 1;
    if (plans.size >= 4) plans.delete(plans.keys().next().value);
    plans.set(id,{box,changes,terrain:competition?.terrain===true,expected:competition?new SimWorld(scan).apply(changes):undefined,snapshot:JSON.stringify([scan.blocks,scan.protectedBoxes]),expiry:Date.now()+900000});
    onPreview?.(changes.map(([x,y,z,,s])=>[x,y,z,s]),scan);
    return {id,preview,schematicPath,...summary,materials,region:box};
  };
}
