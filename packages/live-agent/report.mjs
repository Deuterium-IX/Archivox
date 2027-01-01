import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {siteView} from './isometric.mjs';

const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export async function report(dir,id,site,{engine,candidates,rejected,attempt}){
  const trials=[],cards=[],details=[];
  let view;
  for(const [i,t] of candidates.entries()){
    const {design,score,preScore,metrics,issues,repairs,native,fingerprint,deductions,summary,changes}=t;
    const changed=new Set(changes.map(b=>b.slice(0,3).join()));
    const svg=siteView({...site,blocks:site.blocks.filter(b=>!changed.has(b.slice(0,3).join()))},
      changes.filter(b=>b[4]!=='minecraft:air').map(([x,y,z,,s])=>[x,y,z,s]));
    if(!i)view=svg;
    const file=id+'.'+(i+1)+'.svg';
    await writeFile(join(dir,file),svg);
    trials.push({title:design.title,score,preScore,count:changes.length,repairs,native});
    details.push({design,score,preScore,metrics,issues,repairs,native,fingerprint,deductions,summary,file});
    cards.push('<article><b>'+(i?'备选 '+(i+1):'首选')+' · '+(repairs.length?preScore+' → ':'')+score+' 分</b><h2>'+escape(design.title)+'</h2><img src="'+file+'"><p>'+changes.length+' 格'+(summary.land?' · 挖 '+summary.land.cut+' / 填 '+summary.land.raised:'')+' · 模拟回读和撤销通过</p><p>'+escape(repairs.join('，')||'无需局部返修')+'</p><details><summary>检查与扣分</summary><pre>'+escape(JSON.stringify({metrics,deductions,issues},null,2))+'</pre></details></article>');
  }
  const reportPath=join(dir,id+'.trials.html');
  await writeFile(join(dir,id+'.trials.json'),JSON.stringify({engine,attempt,rejected,details},null,2));
  await writeFile(join(dir,id+'.diff.json'),JSON.stringify(candidates[0].changes));
  await writeFile(reportPath,'<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>试建对比</title><style>body{background:#101c28;color:#e8eef4;font:16px system-ui;margin:4%}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,315px),1fr));gap:18px}article{background:#1b3042;padding:20px;border-radius:16px}img{width:100%}b{color:#71e7c1}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>试建对比</h1><p>'+escape(engine)+' · '+attempt+' 轮设计 · 淘汰 '+rejected.length+' 案</p><main>'+cards.join('')+'</main>');
  return {reportPath,trials,view};
}
