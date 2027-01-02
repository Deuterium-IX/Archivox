import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {siteView} from './isometric.mjs';

const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');
const points=s=>Number.isFinite(s)?s.toFixed(1):'—';
const roundName=n=>n===0?'初稿':'第 '+escape(n)+' 轮返修';

const style=`
*{box-sizing:border-box}
body{margin:0 auto;padding:clamp(16px,4vw,60px);max-width:1520px;background:#eef1eb;color:#1c352f;font:16px/1.65 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
header,section,article,nav{display:grid;gap:16px}
header{gap:6px;margin-bottom:24px}
header b,article b{color:#19694d;font-size:14px;letter-spacing:.06em}
h1,h2,p,figure,dl,dd{margin:0}
h1{font-size:clamp(1.7rem,4vw,2.75rem)}
a{color:#116349;text-underline-offset:4px}
nav{gap:10px;margin-bottom:24px}
nav div{display:flex;align-items:baseline;flex-wrap:wrap;gap:8px}
nav span{min-width:6em;font-size:14px}
nav a{background:#fff;padding:4px 12px;border-radius:6px;text-decoration:none;border:1px solid #d9e1da}
nav a:hover,nav a:focus-visible{border-color:#136546}
section{grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr));align-items:start}
article{background:#fff;border:1px solid #d9e1da;border-radius:16px;padding:clamp(14px,2vw,28px);scroll-margin:18px}
article:target{outline:3px solid #c77933}
article:first-child{grid-column:1/-1;border-top:5px solid #19694d}
img{display:block;width:100%;border-radius:10px;background:#142231}
figure a{cursor:zoom-in}
figcaption,small,header p,nav span,summary{color:#49635c;font-size:14px}
figcaption{margin-top:6px}
.heading{display:flex;align-items:center;justify-content:space-between;gap:10px}
strong{font-size:32px;white-space:nowrap;line-height:1.2;text-align:right;font-variant-numeric:tabular-nums;color:#136546}
strong small{display:block;font-weight:400}
dl{display:flex;padding:10px 0;background:#f0f5f1;border-radius:8px;text-align:center}
dl div{flex:1;border-left:1px solid #d8e5db}
dl div:first-child{border:0}
dt{font-size:14px}
dd{font-size:21px;font-weight:650}
aside{display:grid;gap:12px;align-content:start}
summary{cursor:pointer}
pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px}
footer{margin-top:24px}
@media(min-width:980px){article:first-child{grid-template-columns:1.4fr 1fr;align-items:start;gap:26px}article:first-child .heading{grid-column:1/-1}}
@media print{article{break-inside:avoid}nav{display:none}}
`;

function navigation(details){
  const rounds=new Map();
  for(const [index,{visual,score}] of details.entries()){
    if(!visual)continue;
    if(!rounds.has(visual.round))rounds.set(visual.round,[]);
    rounds.get(visual.round).push(`<a href="#v${index}">${escape(visual.id)} · ${points(score)}${index===0?' ★':''}</a>`);
  }
  if(!rounds.size)return '';
  return '<nav aria-label="按返修轮次查看方案">'+[...rounds].sort(([a],[b])=>a-b).map(([n,links])=>
    `<div><span>${roundName(n)}</span>${links.join('')}</div>`).join('')+'</nav>';
}

function card(t,index,details){
  const {design,score,preScore,repairs,visual:v,structuralScore,summary,native,metrics,deductions,issues,file,sheetFile}=t;
  const parent=v?.parent?details.findIndex(d=>d.visual?.id===v.parent):-1;
  let lineage='';
  if(parent>=0){
    const delta=score-details[parent].score;
    lineage=`<p><a href="#v${parent}">上版 ${escape(v.parent)}</a>${t.localEdits?' · 局部调整 '+t.localEdits+' 格':''} · 综合分 ${delta>0?'+':''}${points(delta)}</p>`;
  }
  const history=t.history?.length?`<details><summary>历次视觉评审</summary>
    ${t.history.map(h=>`<p><b>评审 ${escape(h.round+1)} · 综合 ${points(h.score)}</b><br>
    美观 ${points(h.beauty)} · 融合 ${points(h.fit)}<br>${escape(h.comment)}<br>
    <small>建议　${escape(h.suggestion)}</small></p>`).join('')}</details>`:'';
  const scores=v?`<dl><div><dt>美观度</dt><dd>${points(v.beauty)}</dd></div>
    <div><dt>环境融合</dt><dd>${points(v.fit)}</dd></div>
    <div><dt>结构</dt><dd>${points(structuralScore)}</dd></div></dl>
    ${lineage}<p><b>视觉评价</b><br>${escape(v.comment)}</p>
    <p><b>优化建议</b><br>${escape(v.suggestion)}</p>${history}`:'';
  const land=summary.land?` · 挖 ${escape(summary.land.cut)} 格 · 填 ${escape(summary.land.raised)} 格`:'';
  const checks=native?.verified&&native?.undone?' · 模拟回读和撤销通过':'';
  const repair=repairs.length?`结构分 ${points(preScore)} → ${points(structuralScore??score)} · ${escape(repairs.join('，'))}`:'无需局部返修';
  return `<article id="v${index}">
    <div class="heading"><div><b>${index?'备选 '+(index+1):'首选'}${v?' · '+escape(v.id)+' · '+roundName(v.round):''}</b>
    <h2>${escape(design.title)}</h2></div><strong>${points(score)}<small>${v?'综合分':'结构分'}</small></strong></div>
    <figure><a href="${sheetFile??file}"><img alt="${escape(design.title)}模拟预览" src="${sheetFile??file}"></a>
    <figcaption>${t.photos.length?t.photos.map(p=>'<a href="'+p.path+'">'+escape(p.label)+'</a>').join(' · '):sheetFile?'西北、东北近景 · 西南、东南全景 · <a href="'+file+'">场地斜视图</a>':'点图放大场地斜视图'}</figcaption></figure>
    <aside>${scores}<p><b>施工检查</b><br>${t.count} 格${land}${checks}<br>${repair}</p>
    <details><summary>检查与扣分明细</summary><pre>${escape(JSON.stringify({metrics,deductions,issues},null,2))}</pre></details></aside>
  </article>`;
}

export async function report(dir,id,site,{engine,candidates,rejected=[],attempt,rounds=0}){
  const trials=[],details=[],ids=new Set();
  // File names must be single, distinct components even on Windows.
  const safe=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(s);
  if(!safe(id))throw Error('无效报告编号');
  for(const {visual,sheet} of candidates){
    if(!visual)continue;
    if(!safe(visual.id)||ids.has(visual.id.toLowerCase()))throw Error('无效或重复的视觉方案编号');
    if(!Buffer.isBuffer(sheet)||!sheet.length)throw Error('缺少视觉方案四视图');
    ids.add(visual.id.toLowerCase());
  }
  let view;
  for(const [i,t] of candidates.entries()){
    const {design,score,preScore,metrics,issues,repairs,native,fingerprint,deductions,summary,changes,visual,structuralScore}=t;
    const changed=new Set(changes.map(b=>b.slice(0,3).join()));
    const svg=siteView({...site,blocks:site.blocks.filter(b=>!changed.has(b.slice(0,3).join()))},
      changes.filter(b=>b[4]!=='minecraft:air').map(([x,y,z,,s])=>[x,y,z,s]));
    if(!i)view=svg;
    const file=id+'.'+(i+1)+'.svg';
    await writeFile(join(dir,file),svg);
    const sheetFile=visual?id+'.'+visual.id+'.png':undefined;
    if(sheetFile)await writeFile(join(dir,sheetFile),t.sheet);
    const photos=[];
    for(const {metadata,png} of t.frames??[]){
      const path=id+'.'+visual.id+'.'+(photos.length+1)+'.png';
      await writeFile(join(dir,path),png);
      photos.push({...metadata,path});
    }
    const common={photos,localEdits:t.localEdits,score,preScore,count:changes.length,repairs,native,structuralScore,visual,sheetFile};
    trials.push({title:design.title,...common});
    details.push({...common,design,metrics,issues,fingerprint,deductions,summary,file,history:t.history});
  }
  const reportPath=join(dir,id+'.trials.html');
  await writeFile(join(dir,id+'.trials.json'),JSON.stringify({engine,attempt,rounds,rejected,details},null,2));
  await writeFile(join(dir,id+'.diff.json'),JSON.stringify(candidates[0].changes));
  const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file:">
    <title>试建对比 · ${escape(details[0].design.title)}</title><style>${style}</style>
    <header><b>ARCHIVOX　/　${escape(engine)}</b><h1>${ids.size?'多角度视觉评审':'试建对比'}</h1>
    <p>${escape(attempt)} 轮初始设计${ids.size?' · '+escape(rounds)+' 轮视觉返修':''} · 保留 ${details.length} 案 · 淘汰 ${rejected.length} 案</p>
    ${ids.size?'<p>最终复评按美观度 40%、环境融合 25%、结构 35% 计算综合分。点选版本查看四视图和历次评语。</p>':''}</header>
    <main>${navigation(details)}<section>${details.map(card).join('')}</section></main>
    <footer><small>按最终分数排序。${details[0].photos.length?'实拍使用 Minecraft 客户端昼夜画面。':'预览采用模拟方块与近似配色，实际观感随客户端材质和光照而变化。'}</small>
    ${rejected.length?'<details><summary>淘汰记录</summary><pre>'+escape(JSON.stringify(rejected,null,2))+'</pre></details>':''}</footer></html>`;
  await writeFile(reportPath,html);
  return {reportPath,trials,view};
}
