import test from 'node:test';
import assert from 'node:assert/strict';
import {temporaryBuild,contactSheet} from './camera.mjs';
import {Resvg} from '@resvg/resvg-js';

const scan={min:[0,0,0],max:[4,5,4],dimension:'minecraft:overworld',blocks:[[0,0,0,'minecraft:stone']]};
const trial={changes:[[0,1,0,'minecraft:air','minecraft:glass']]};
test('Staging world is restored even when the camera loses the connection',async()=>{
  const calls=[];
  let placed=false;
  const call=async(route,req)=>{
    calls.push(route);
    if(route==='scan')return {blocks:placed?[...scan.blocks,[0,1,0,'minecraft:glass']]:scan.blocks};
    placed=route==='build';
    return {id:req.id,count:1};
  };
  await assert.rejects(temporaryBuild({scan,trial,call},async()=>{throw Error('offline')}),/offline/);
  assert.deepEqual(calls,['scan','build','scan','undo','scan']);
  assert(!placed);
});
test('Stale scenery aborts before placement and screenshot',async()=>{
  const call=async route=>{assert.equal(route,'scan');return {blocks:[]}};
  await assert.rejects(temporaryBuild({scan,trial,call},()=>assert.fail()),/快照/);
});
test('All four original client frames are embedded in order',()=>{
  const frames=['red','blue','green','white'].map(color=>({png:new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="'+color+'"/></svg>'
  ).render().asPng()}));
  const png=contactSheet(frames);
  assert.equal(png.readUInt32BE(16),644);
  assert.equal(png.readUInt32BE(20),364);
  const pixels=new Resvg('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="644" height="364"><image width="644" height="364" xlink:href="data:image/png;base64,'+png.toString('base64')+'"/></svg>').render().pixels;
  const rgb=(x,y)=>Array.from(pixels.slice((y*644+x)*4,(y*644+x)*4+3));
  assert.deepEqual([rgb(20,20),rgb(400,20),rgb(20,220),rgb(400,220)],[[255,0,0],[0,0,255],[0,128,0],[255,255,255]]);
});
