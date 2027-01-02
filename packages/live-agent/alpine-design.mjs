import {castle} from './castle.mjs';
import {splitMega} from './mega.mjs';
import fs from 'node:fs';
const path='../alpine/';
const raw=JSON.parse(fs.readFileSync(path+'raw.json'));
const crop=([x,,z])=>x>=-192&&x<=31&&z>=-192&&z<=31;
const site={min:[-192,-64,-192],max:[31,319,31],columns:raw.columns.filter(crop),
  obstructions:raw.obstructions.filter(crop),facing:'west'};
if(site.columns.length!==224*224)throw Error('Incomplete survey');
const plan=castle(site);
const {blocks,poses}=plan;
console.log(blocks.length,splitMega(blocks).length);
if(process.argv.includes('--check')){
  if(JSON.stringify(plan)!==fs.readFileSync(path+'plan.json','utf8'))throw Error('Design changed');
}else{
  if(fs.existsSync(path+'job')||fs.existsSync(path+'plan.json'))throw Error('Use a new project directory');
  const save=(name,value)=>fs.writeFileSync(path+name+'.json',JSON.stringify(value),{flag:'wx'});
  save('site',site);
  save('plan',plan);
  save('angles',poses);
}
