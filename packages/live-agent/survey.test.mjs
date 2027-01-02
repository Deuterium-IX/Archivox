import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {survey} from './survey.mjs';

function hall(){
  const blocks=[];
  for(let x=0;x<=20;x++)for(let z=0;z<=40;z++)for(let y=0;y<=16;y++){
    if(x===0||x===20||z===0||z===40||y%8===0)blocks.push([x,y,z,'minecraft:stone']);
  }
  return {min:[0,0,0],max:[20,16,40],origin:[0,0,0],blocks};
}

function checkViews(site,views){
  const occupied=new Set(site.blocks.map(b=>b.slice(0,3).join(',')));
  assert(views.length<=8);
  for(const {x,y,z,yaw,pitch,label} of views){
    assert(Math.abs(yaw)<=180&&Math.abs(pitch)<=90);
    if(!label.includes('室内'))continue;
    const empty=(a,b,c)=>assert(!occupied.has([a,b,c].map(Math.floor).join(',')),label);
    for(let dy=0;dy<=2;dy++)empty(x,y+dy,z);
    const r=Math.PI/180;
    for(let t=0;t<4;t+=.1)empty(x-t*Math.sin(yaw*r),y+1.62-t*Math.tan(pitch*r),z+t*Math.cos(yaw*r));
  }
}

test('survey fits the field of view and finds an upper storey',()=>{
  const site=hall(),views=survey(site);
  assert(survey(site,{fov:45})[1].z<views[1].z);
  assert(views.some(s=>s.y>=9&&s.label.includes('楼上')));
  checkViews(site,views);
  assert.deepEqual(survey({...site,blocks:site.blocks.reverse()}),views);
});

test('a column in the sightline displaces the axial camera',()=>{
  const site=hall(),first=survey(site)[2];
  for(let i=1;i<8;i++)site.blocks.push([10,i,10,'minecraft:stone']);
  const views=survey(site);
  assert.notEqual(views[2].x,first.x);
  checkViews(site,views);
  assert.deepEqual(survey({...site,blocks:[]}),[]);
});

const file=new URL('../../../gallery-v2/site.json',import.meta.url);
test('Votiv readback gives two exterior and six clear interior views',{skip:!existsSync(file)},()=>{
  const site=JSON.parse(readFileSync(file,'utf8')),views=survey(site);
  assert.equal(views.length,8);
  assert.equal(views.filter(s=>s.label.includes('室内')).length,6);
  checkViews(site,views);
});
