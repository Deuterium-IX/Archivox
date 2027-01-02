import test from 'node:test';
import assert from 'node:assert/strict';
import {withReference,traceCathedral,validateBrief} from './reference.mjs';
import {cathedral} from './gothic.mjs';
import {details,clearAisle,review} from './cathedral-review.mjs';

const spec={stone:'smooth_quartz',trim:'quartz_block',roof:'deepslate_tiles',glass:'blue',wood:'dark_oak',style:'rayonnant',spire:'openwork',spireHeight:70,roseRadius:5,bays:7,aisleWidth:5};
test('Reference image is a distinct last attachment, never a numbered candidate',async()=>{
  const reference=Buffer.from('example');
  await withReference(reference,async(prompt,images)=>{
    assert.match(prompt,/参考图/);
    assert.deepEqual(images,['one','two',reference]);
  })('test',['one','two']);
  const brief=await traceCathedral(reference,'church',async(_,images)=>{
    assert.deepEqual(images,[reference]);
    return JSON.stringify({spec:{...spec,extra:'ignored'},observed:'双塔',inferred:'内饰'});
  });
  assert.deepEqual(brief.spec,spec);
  assert.throws(()=>validateBrief({...brief,spec:{...spec,spireHeight:100}}),/越界/);
});
test('Bounded revisions preserve the processional route and all original coordinates',()=>{
  const {blocks}=cathedral(spec);
  for(const action of ['lights','runner','court','choir','rose','arch','uplights','spire']){
    const result=details(blocks,[action]);
    clearAisle(result);
    assert.equal(result.length,blocks.length);
    let delta=0;
    for(const [i,row] of result.entries())if(row[3]!==blocks[i][3])delta++;
    assert(delta>0&&delta<=96,action+' '+delta);
  }
  assert.throws(()=>clearAisle([...blocks,[25,1,12,'minecraft:stone']]),/不通/);
});
test('Review cannot pick a score above 100',async()=>{
  await assert.rejects(review([{sheet:Buffer.alloc(0),actions:[]}],null,'church',
    async()=>JSON.stringify({ratings:[{beauty:101,fit:99,comment:'x',suggestion:'x'}],edits:['rose']})),/未获取/);
});
