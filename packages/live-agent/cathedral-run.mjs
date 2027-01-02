import {cathedral} from './gothic.mjs';
import {cathedralFlight,details,review,clearAisle} from './cathedral-review.mjs';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {camera,captureStudio} from './camera.mjs';
import {reference,traceCathedral,validateBrief} from './reference.mjs';
import {assess,SimWorld} from './simulator.mjs';
import {createAgent} from './live.mjs';
import {plan} from './planner.mjs';
import {encodeTrials} from './trials.mjs';
import {report} from './report.mjs';
import {createHash} from 'node:crypto';

export async function inspectWorld({request,send,box,baseline,dir,input,profile}){
  const gallery=resolve(process.env.ARCHIVOX_GALLERY||profile?.gallery||'../gallery');
  await mkdir(gallery,{recursive:true});
  const image=await reference(process.env.ARCHIVOX_REFERENCE||profile?.image||(input.demo?join(gallery,'vienna.jpg'):null));
  const wish=input.wish||'大型哥特教堂，精致的室内、彩窗、长椅、吊灯、祭坛和前庭';
  assert(typeof wish==='string'&&wish.length<=200&&!/[\r\n\0]/.test(wish));
  const brief=profile?await profile.design(image,wish,gallery):input.demo?validateBrief(JSON.parse(await readFile(join(gallery,'brief.json'),'utf8'))):await traceCathedral(image,wish);
  await writeFile(join(gallery,'design.json'),JSON.stringify(brief,null,2));
  const base=profile?profile.generate(brief.spec):cathedral(brief.spec);
  const route=profile?.route||cathedralFlight;
  const scan={...box,...baseline},world=new SimWorld(scan);
  const shoot=captureStudio({dir,send,request,terrain:false,route});
  await camera(dir,'connect',{},300000);
  send('gamemode spectator AxCamera');
  send('weather clear');
  const candidates=[];
  let actions=[],engine;
  for(let round=0;round<=2;round++){
    const blocks=profile?profile.revise(base,actions):details(base.blocks,actions);
    if(!profile)clearAisle(blocks);
    const t=plan(scan,wish,{blocks});
    const check=assess(scan,t.changes,{...t.summary,habitable:true},{repair:false});
    assert(!check.metrics.floating&&check.metrics.reachableEntrances===1&&check.metrics.reachableRatio>=.8,JSON.stringify(check.metrics));
    const {score,issues,metrics,repairs,deductions}=check;
    Object.assign(t,{actions,score,preScore:score,structuralScore:score,issues,metrics,repairs,deductions,history:[],
      design:{title:['双塔大教堂','细部修订一','细部修订二'][round],...brief,actions},
      fingerprint:createHash('sha256').update(JSON.stringify(t.changes)).digest('hex'),
      visual:{round,id:'V'+(round+1),parent:round?'V'+round:null}});
    if(round){
      const old=new Map(candidates.at(-1).changes.map(b=>[b.slice(0,3).join(),b[4]]));
      t.localEdits=t.changes.filter(b=>{
        const k=b.slice(0,3).join(),same=old.get(k)===b[4];
        old.delete(k);
        return !same;
      }).length+old.size;
      assert(t.localEdits>0&&t.localEdits<=(profile?12000:96));
    }
    await request('validate',{...box,changes:t.changes});
    const audit=await request('simulate',encodeTrials(scan,[t]));
    engine=audit.engine;
    t.native=audit.trials[0];
    assert(t.native.verified&&t.native.undone&&t.native.count===t.changes.length);
    console.log('CATHEDRAL',round,t.summary,t.actions,t.localEdits,metrics);
    t.sheet=await shoot(scan,t);
    candidates.push(t);
    await writeFile(join(gallery,'stage-'+round+'.png'),t.sheet);
    const suggested=await review(candidates,image,wish,undefined,profile?.edits);
    console.log('REVIEW',round,candidates.map(c=>c.score),suggested);
    if(round===2)break;
    if(profile){actions=profile.choose(base,actions,suggested);continue}
    const original=new Map(blocks.map(b=>[b.slice(0,3).join(),b[3]]));
    const next=[...actions];
    for(const opt of [...suggested,'lights','court','runner']){
      if(next.includes(opt)||typeof opt!=='string')continue;
      const delta=details(blocks,[opt]).filter(b=>original.get(b.slice(0,3).join())!==b[3]).length;
      if(delta&&delta<=48)next.push(opt);
      if(next.length===actions.length+2)break;
    }
    actions=next;
  }
  candidates.sort((a,b)=>b.score-a.score);
  const best=candidates[0];
  const competition={best,candidates,engine,rounds:2,attempt:1,terrain:false,source:JSON.stringify([scan.blocks,scan.protectedBoxes??[]])};
  const live=createAgent(request,gallery);
  const preview=await live('generate_plan',box,null,competition);
  await report(gallery,preview.id,scan,competition);
  const poll=async action=>{
    for(let n=0;n<80;n++){
      await wait(200);
      const task=await request('poll',{});
      if(!task.job)continue;
      assert.equal(task.player,'console');assert.equal(task.action,action);
      return task;
    }
    throw Error('任务未提交 '+action);
  };
  send('wish auto '+wish);
  const task=await poll('plan');
  assert.deepEqual(task.min,box.min);assert.deepEqual(task.max,box.max);
  await request('reply',{job:task.job,planId:preview.id,terrain:false,message:'实拍复评已完成',ghost:best.changes.map(([x,y,z,,s])=>[x,y,z,s])});
  const {job}=await poll('build');
  const receipt=await live('execute_build',{id:preview.id,job});
  assert(receipt.verified,JSON.stringify(receipt));
  await request('reply',{job,message:'大教堂已建成并回读核验'});
  const site={origin:best.summary.origin,...box,...await request('scan',box)};
  assert(world.branch().apply(best.changes).verify(site).verified);
  await writeFile(join(gallery,'site.json'),JSON.stringify(site));
  await writeFile(join(gallery,'receipt.json'),JSON.stringify({...receipt,selected:best.visual,brief,summary:best.summary,score:best.score},null,2));
  console.log('SITE_READY',receipt, best.visual);
  const poses=route(scan,best);
  const [x,y,z]=best.summary.origin;
  if(profile)poses.push(...profile.extra(best));
  else poses.push({x:x+25.5,y:y+5,z:z+42.5,yaw:0,pitch:-6,night:false,label:'祭坛'},
    {x:x+25.5,y:y+12,z:z-8.5,yaw:0,pitch:-18,night:false,label:'玫瑰窗'},
    {x:x+70.5,y:y+35,z:z+7.5,yaw:57,pitch:16,night:false,label:'飞扶壁'});
  for(const [i,pose] of poses.entries()){
    send('time set '+(pose.night?18000:2000));
    send('tp AxCamera '+[pose.x,pose.y,pose.z,pose.yaw,pose.pitch].join(' '));
    await wait(1200);
    const frame=await camera(dir,'shot',pose);
    await writeFile(join(gallery,['facade','nave','dusk','rose-night','altar','rose','buttresses'][i]+'.png'),frame.png);
  }
  console.log('CATHEDRAL_PASS',receipt.id);
}
