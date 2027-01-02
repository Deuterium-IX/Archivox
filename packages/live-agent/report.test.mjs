import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {report} from './report.mjs';

const site={min:[-1,-1,-1],max:[1,3,1],blocks:[[0,0,0,'minecraft:grass_block']]};
const draft={design:{title:'茶亭'},score:92.8,preScore:75,summary:{},repairs:['疏通入口'],
  native:{verified:true,undone:true},changes:[[0,1,0,'minecraft:air','minecraft:stone']]};
const revision=(id,round,score,parent)=>({...draft,score,structuralScore:95,sheet:Buffer.from('png-'+id),
  visual:{id,round,parent,beauty:90,fit:88,comment:'<script>alert(1)</script>',suggestion:'调整屋檐 & 窗框'}});
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'ax-report-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('Visual report preserves ranking and PNGs, links to prior rounds and escapes model text',async t=>{
  const dir=await temp(t);
  const candidates=[revision('C1',2,92.3,'B1'),revision('A1',0,89,null),revision('B1',1,88,'A1')];
  candidates[0].history=[{round:2,score:92.3,beauty:90,fit:88,comment:'<script>',suggestion:'屋檐'}];
  candidates[1].design={title:'"><img src=x onerror="oops">'};
  const result=await report(dir,'run',site,{engine:'mock',attempt:1,rounds:2,candidates,rejected:[{reason:'</pre><script>'}]});
  const html=await readFile(result.reportPath,'utf8');
  assert.match(html,/首选 · C1 · 第 2 轮返修/);
  assert.match(html,/href="#v2">上版 B1<\/a> · 综合分 \+4\.3/);
  assert.match(html,/调整屋檐 &amp; 窗框/);
  assert.match(html,/评审 3 · 综合 92.3/);
  assert.doesNotMatch(html,/<script|<img src=x/);
  assert.deepEqual(result.trials.map(t=>t.visual.id),['C1','A1','B1']);
  assert.equal(result.trials[0].structuralScore,95);
  const raw=await readFile(join(dir,'run.trials.json'),'utf8');
  assert.doesNotMatch(raw,/Buffer|"sheet":/);
  const json=JSON.parse(raw);
  assert.equal(json.rounds,2);
  assert.deepEqual(json.details[0].history,candidates[0].history);
  for(const [i,d] of json.details.entries()){
    assert.equal(d.sheetFile,'run.'+candidates[i].visual.id+'.png');
    assert.deepEqual(await readFile(join(dir,d.sheetFile)),candidates[i].sheet);
    assert.match(await readFile(join(dir,d.file),'utf8'),/<svg/);
  }
  assert.deepEqual(JSON.parse(await readFile(join(dir,'run.diff.json'),'utf8')),candidates[0].changes);
});

test('Visual files cannot escape the report directory or collide on Windows',async t=>{
  const dir=await temp(t);
  for(const bad of ['../file','..\\x','a1','foo"bar','']){
    await assert.rejects(report(dir,'run',site,{candidates:[revision('A1',1,90),revision(bad,1,89)]}),/编号/);
  }
  assert.deepEqual(await readdir(dir),[]);
});

test('A nonvisual report still includes its original SVG and repair scores',async t=>{
  const dir=await temp(t);
  const result=await report(dir,'legacy',site,{engine:'mock',attempt:1,candidates:[draft]});
  const html=await readFile(result.reportPath,'utf8');
  assert.match(html,/75\.0 → 92\.8/);
  assert.doesNotMatch(html,/\.png|环境融合/);
  assert.equal(result.view,await readFile(join(dir,'legacy.1.svg'),'utf8'));
});
