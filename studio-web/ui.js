const $=id=>document.getElementById(id);
const all=q=>[...document.querySelectorAll(q)];
const element=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node};
const format=n=>Number(n).toLocaleString('zh-CN');
const log=text=>$('log').textContent=text;
const versions={land:'湖山堡 · 原地形',estate:'湖山堡 · 已施工',draft:'湖山堡 · 体量与道路',roads:'湖山堡 · 道路返修预览',v2:'新版 · 维也纳还愿教堂',v1:'旧版 · 双塔教堂',live:'待建 · 方案预览',scan:'现场 · 选区快照',record:'施工记录'};
let scan,record,ready=false,online=false,scannedBox;
const labels={facade:'正立面',nave:'中殿',altar:'祭坛',rose:'玫瑰窗','rose-night':'夜间回望',buttresses:'飞扶壁',dusk:'双塔夜景',cover:'全貌',front:'正面',loft:'高位内景',transept:'横厅',shore:'依景选址',...Object.fromEntries(['东北全景','夜晚正立面','中殿','祭台','横厅','花窗','夜间中殿','高廊'].map((t,i)=>['survey-'+i,'巡拍 · '+t]))};
let model,meta={},current,scene,night=false,picking=false,pending,built,busy=false,activeTab='view',loadId=0;
const fields=all('.coords input');
function notice(text=''){
  $('notice').hidden=!text;$('notice').textContent=text;
}
async function command(action,data={}){
  const r=await fetch('/command',{method:'POST',headers:{'Content-Type':'application/json','X-Archivox':'studio'},body:JSON.stringify({action,...data})});
  const result=await r.json();
  if(!r.ok||result.error)throw Error(result.error||'指令未完成');
  return result;
}
async function status(){
  const result=await command('status').catch(()=>({online:false}));
  online=!!result.online;
  $('connection').textContent=online?'服务器在线':'本地存档';
  $('bridgeState').textContent=online?'已连接':'未连接';
  $('flowStatus').textContent=online?'实时选区可用。施工前请核对目标世界与坐标。':'当前仅使用本地存档。可以设计和预览，无法写入游戏。';
  buttons();
  $('connection').classList.toggle('live',result.online);
}
function tab(name){
  activeTab=name;
  all('[data-tab]').forEach(b=>{
    $(b.dataset.tab).hidden=name!==b.dataset.tab;
    b.classList.toggle('on',name===b.dataset.tab);
  });
  all('.views button,#light,#pick').forEach(b=>b.disabled=name!=='view'||busy);
  buttons();
}
all('[data-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
function pickMode(active){
  picking=active;
  scene?.select(active);
  $('pick').classList.toggle('on',active);
  $('help').textContent=active?'拖动框选 XZ，随后核对高度和坐标':'左键旋转 · 右键平移 · 滚轮缩放 · 点击查方块';
}
function viewpoint(view){
  all('[data-view]').forEach(b=>b.classList.toggle('on',b.dataset.view===view));
  if(!picking)scene?.position(view);
  if(view==='inside')$('help').textContent='WASD 移动 · Q/E 升降 · 按住 Shift 加速';
}
all('[data-view]').forEach(b=>b.onclick=()=>{pickMode(false);viewpoint(b.dataset.view)});
$('pick').onclick=()=>{pickMode(!picking);if(picking)viewpoint('top')};
$('light').onclick=()=>{
  night=!night;$('light').textContent=night?'☾ 夜景':'☼ 日景';
  $('view').classList.toggle('dark',night);scene?.night(night);
};
function slice(){
  $('level').textContent=$('height').value;
  scene?.slice(+$('axis').value,+$('height').value);
}
function resetSlice(){
  if(!model)return;
  const a=+$('axis').value;
  Object.assign($('height'),{min:model.min[a],max:model.max[a],value:model.max[a]});
  slice();
}
$('height').oninput=slice;
$('axis').onchange=resetSlice;
$('full').onclick=()=>{pickMode(false);resetSlice();viewpoint('home')};

const shots='旅店 彩窗礼拜堂 大宴会厅 王座 宴席 藏书回廊 城门 街市 港口 湖畔 山巅 内庭 暮色 夜景'.split(' ');
function media(){
  if(['land','estate','draft','roads'].includes(current)){
    $('angle').replaceChildren(...[9,10,11,8,7,6,0,1,2,3,4,5,12,13].map(i=>new Option(shots[i],i)));
    compare();return;
  }
  const old=$('angle').value;
  const names=[...new Set([...(meta.v2?.images||[]),...(meta.v1?.images||[])])];
  $('angle').replaceChildren(...names.map(key=>new Option((key.includes('/')?'Cycles · ':'游戏 · ')+(labels[key.split('/').at(-1)]||key),key)));
  if(names.includes(old))$('angle').value=old;
  compare();
}
function compare(){
  const key=$('angle').value;
  $('compare').replaceChildren();
  if(/^\d+$/.test(key)){
    for(const phase of ([9,10,11].includes(+key)?['before','after']:['after'])){
      const card=element('article'),link=element('a'),image=element('img');
      image.alt=phase==='before'?'施工前':'游戏实拍 · 修路前';
      link.href=image.src='/'+phase+'-'+key+'.png';link.target='_blank';link.rel='noopener';
      link.append(image);card.append(element('b',image.alt),link);$('compare').append(card);
    }
    return;
  }
  for(const v of ['v1','v2']){
    const card=element('article');
    card.append(element('b',versions[v]));
    if(meta[v]?.images.includes(key)){
      const link=element('a'),image=element('img');
      link.href='/'+v+'/'+key+'.png';link.target='_blank';link.rel='noopener';
      image.src=link.href;image.alt=versions[v];link.append(image);card.append(link);
    }else card.append(element('p','此机位还没有照片。'));
    $('compare').append(card);
  }
}
$('angle').onchange=compare;
function ratings(){
  const data=meta[current];
  $('ratings').replaceChildren();
  const research=current==='live'?pending?.research:data?.research;
  if(research){
    const article=element('article');
    article.append(element('b','设计研究'));
    if(data?.inferred)article.append(element('p','实施方案 · '+data.inferred));
    const guide=element('details');
    guide.append(element('summary','资料与最初建议，实际以实施方案为准'));
    for(const [key,title] of Object.entries({layout:'布局',facade:'立面',interior:'内饰',checks:'检查',uncertainty:'局限'})){
      if(research[key])guide.append(element('p',title+' · '+research[key]));
    }
    for(const item of research.sources||[]){
      const url=URL.parse(item.url);
      if(url?.protocol!=='https:')continue;
      const link=element('a',url.hostname+' ↗');
      link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';
      guide.append(link,element('p',item.fact));
    }
    article.append(guide);
    $('ratings').append(article);
  }
  if(!data?.trials?.length&&!data?.selected){
    $('ratings').append(element('p','该版本还没有实拍评分。'));
    return;
  }
  $('ratings').append(element('p',versions[current]+' · 综合分仅用于同批次选优。'));
  for(const trial of data.trials?.length?data.trials:[{visual:data.selected}]){
    const {visual,score,localEdits}=trial;
    const card=element('article');
    card.append(element('b',[(visual?.id||'方案'),score!=null?score+' 分':'',visual?.id===data.selected?.id?'已选用':''].filter(Boolean).join('　')));
    if(visual)card.append(element('p','美观 '+visual.beauty+' · 融合 '+visual.fit+' · 局部改动 '+(localEdits||0)+' 格'),element('div',visual.comment),element('p',visual.suggestion));
    $('ratings').append(card);
  }
}
function choices(){
  $('version').replaceChildren(...Object.keys({...meta,live:pending,scan,record}).filter(v=>({live:pending,scan,record})[v]||meta[v]).sort((a,b)=>b.localeCompare(a)).map(v=>new Option(versions[v],v)));
  if(current)$('version').value=current;
}
async function refresh(){
  const next=await (await fetch('/catalog')).json();
  if(JSON.stringify(next)===JSON.stringify(meta))return;
  const promote=next.v2&&!meta.v2&&current==='v1'&&!busy;
  const reload=next[current]&&meta[current]?.stamp!==next[current].stamp;
  meta=next;
  $('alpineFlow').hidden=$('mountain').hidden=!next.land;
  if(!current)$('liveTools').open=!next.land;
  for(const b of all('[data-open]'))b.disabled=!next[b.dataset.open];
  for(const id of ['land','estate','draft','roads'])$(id).disabled=!next[id];
  choices();media();
  if(promote||!current||reload)await load(promote?'v2':current||(next.land?'land':next.v2?'v2':'v1'));
  else ratings();
}
function buttons(){
  $('read').disabled=$('scan').disabled=busy||!online;
  $('plan').disabled=busy||!online||!scannedBox||scannedBox!==JSON.stringify(coords());
  $('build').disabled=busy||!online||current!=='live'||!pending||activeTab!=='view'||!scene||!ready;
  $('undo').disabled=busy||!online||!built;
}
async function load(version,extracted){
  const n=++loadId;
  notice('载入方块…');
  current=version;$('version').value=version;
  $('build').disabled=true;ready=false;
  try{
    const result=extracted||({live:pending,scan,record})[version]||await (await fetch('/'+version+'/site.json')).json();
    if(n!==loadId)return;
    if(!Array.isArray(result?.blocks))throw Error('没有可显示的方块');
    model=result;media();
    $('trace').hidden=!result.routes?.keep;
    let tracing=false;
    $('trace').textContent='显示码头至主堡路线';
    $('trace').onclick=()=>{tracing=!tracing;scene.trace(tracing?result.routes.keep:null);$('trace').textContent=tracing?'隐藏路线':'显示码头至主堡路线'};
    $('report').replaceChildren();
    if(result.walk){
      const names={gate:'城门',ship:'船',inn:'旅店',chapel:'礼拜堂',bailey:'中庭',keep:'主堡',throne:'王座'};
      const blocked=Object.keys(names).filter(k=>!result.walk[k]?.reachable);
      $('report').append(element('p',blocked.length?'免跳不可达 · '+blocked.map(k=>names[k]).join('、'):'7 个目的地均通过离线免跳检查，尚未在游戏实测。'));
    }
    if(version==='draft'){
      const d=element('details');
      d.append(element('summary','体量 '+result.report.length+' 栋 · 陡坎 '+result.steep+' 处'));
      d.append(element('p',String(result.plan.summary)),...result.report.map(t=>element('p',t)));
      $('report').append(d);
    }
    const info=meta[version]||result;
    $('reference').hidden=!['v1','v2'].includes(version);
    $('schem').hidden=!meta[version]?.id;
    if(!$('schem').hidden)$('schem').href='/'+version+'/'+info.id+'.schem';
    ratings();pickMode(false);
    $('title').textContent=versions[version].split(' · ').at(-1);
    const count=info.count||info.summary?.count||result.blocks.length;
    const {size}=scene.load(result.sceneBlocks?{...result,blocks:result.sceneBlocks}:result);
    extent();
    $('metrics').textContent=(info.summary?.size||size).join(' × ')+'　/　'+format(count)+' 格'+(info.verified?'　已核验':'');
    resetSlice();viewpoint('home');notice();
    $('inspect').textContent='简化模型 · 完整材质见实拍';
    ready=true;buttons();
  }catch(e){notice('三维预览不可用。请启用 WebGL 2 或切换到实拍对照。');console.warn(e)}
}
$('version').onchange=()=>load($('version').value);

function coords(){
  if(fields.some(f=>f.value===''||!Number.isInteger(f.valueAsNumber)))return null;
  const p=fields.map(f=>f.valueAsNumber);
  if(p.slice(0,3).some((n,i)=>n>p[i+3]))return null;
  return {min:p.slice(0,3),max:p.slice(3),dimension:$('dimension').value.trim()};
}
function extent(){
  const c=coords();
  scene?.mark(c&&c.dimension===model?.dimension?c:null);
  $('extent').textContent=c?c.max.map((n,i)=>n-c.min[i]+1).join(' × ')+' 格':'请填写有效范围';
}
function assign({min,max,dimension}){
  if(!min||!max)throw Error('未读取到矩形选区');
  fields.forEach((f,i)=>f.value=[...min,...max][i]);
  $('dimension').value=dimension||'minecraft:overworld';
  extent();invalidate();
}
function invalidate(){
  if(scannedBox!==JSON.stringify(coords()))scannedBox=null;
  buttons();
  if(pending){
    pending=null;
    if(current==='live')load(meta.land?'land':meta.v2?'v2':'v1');
    choices();buttons();log('输入有变化，请重新规划。');
  }
}
for(const input of [...fields,$('dimension'),$('wish'),$('research')])input.oninput=()=>{extent();invalidate()};
$('copy').onclick=()=>{if(model)assign(model)};
function confirmAction(title,message){
  const d=document.querySelector('dialog');
  $('confirmTitle').textContent=title;$('confirmText').textContent=message;
  d.returnValue='cancel';d.showModal();
  return new Promise(resolve=>{d.onclose=()=>resolve(d.returnValue==='yes')});
}
async function run(action){
  if(busy)return;
  const box=coords(),wish=$('wish').value.trim();
  if(action==='scan'&&!box)return log('请先填写有效范围。');
  if(action==='plan'&&scannedBox!==JSON.stringify(box))return log('请先扫描现场。');
  if(action==='plan'&&(!box||!wish))return log('请先填写范围与建筑愿望。');
  if(action==='build'&&(!pending||!box||current!=='live'||!scene))return;
  if(action==='build'&&!await confirmAction('施工至当前连接的世界？',[box.dimension,box.min.join(' ')+' → '+box.max.join(' '),format(pending.blocks.length)+' 格',wish].join('\n')))return;
  if(action==='undo'&&!await confirmAction('撤销最近一次网页施工？',built?.id||''))return;
  busy=true;buttons();pickMode(false);
  const locked=[...fields,$('dimension'),$('wish'),$('research'),$('player'),$('copy'),$('pick'),$('version')];
  locked.forEach(i=>i.disabled=true);
  try{
    if(action==='selection'){
      log('读取选区…');assign(await command('selection',{player:$('player').value.trim()}));
      log('已读入木斧范围，请核对高度及维度。');
    }else if(action==='scan'){
      log('读取世界快照…');
      invalidate();scannedBox=null;
      scan={...box,...await command('scan',box)};
      choices();tab('view');await load('scan');
      if(ready&&current==='scan')scannedBox=JSON.stringify(box);
      log('已显示实时扫描结果，方块颜色和局部模型为简化预览。');
    }else if(action==='plan'){
      invalidate();log('正在研究、试建和评审。此阶段不会施工，请保持页面打开。');
      pending=await command('plan',{...box,wish:$('research').checked?'研究 '+wish:wish});
      choices();tab('view');await load('live');
      log(pending.message||'预览已生成，请确认。');
    }else if(action==='build'){
      log('校验世界并施工…');
      built=await command('build',{id:pending.id});
      record={...pending,verified:built.verified};pending=null;scan=null;scannedBox=null;current='record';choices();
      $('title').textContent='施工记录';
      log('已施工 '+format(built.count)+' 格。'+(built.verified?'回读通过。':'请核对现场。')+' 回执 '+built.id);
    }else{
      log('正在撤销…');await command('undo',{id:built.id});
      built=null;record=null;scan=null;pending=null;log('已请求撤销，请核对游戏现场。');
      await load(meta.land?'land':meta.v2?'v2':'v1');
      choices();
    }
  }catch(e){log(e.message)}
  finally{busy=false;locked.forEach(i=>i.disabled=false);tab(activeTab);status()}
}
for(const [button,action] of Object.entries({read:'selection',scan:'scan',plan:'plan',build:'build',undo:'undo'}))$(button).onclick=()=>run(action);
for(const id of ['land','estate','draft','roads'])$(id).onclick=()=>{tab('view');load(id)};
for(const b of all('[data-open]'))b.onclick=()=>$(b.dataset.open).click();
$('openLive').onclick=()=>{tab('view');$('liveTools').open=true;$('liveTools').scrollIntoView({block:'nearest'})};
$('extract').onclick=async()=>{
  $('extract').disabled=true;
  try{
    $('progress').textContent='读取施工前存档的 256 × 256 区域…';
    const data=await command('extract');
    tab('view');await load('land',data);
    $('progress').textContent='原地形已提取并与设计底图核对。下一步可生成草模。';
  }catch(e){$('progress').textContent=e.message}
  finally{$('extract').disabled=false}
};
$('mass').onclick=async()=>{
  const wish=$('brief').value.trim();
  if(!wish)return;
  $('mass').disabled=true;
  try{
    tab('view');
    if(current!=='land'&&!(current==='scan'&&scan?.alpine))await load('land');
    if(!ready||!model?.alpine)throw Error('请先载入原地形');
    $('progress').textContent='模型正在读取地形图和高程，规划道路与建筑体量…';
    const result=await command('massing',{wish});
    await refresh();
    await load('draft');
    $('progress').textContent='草模已生成 · '+result.steep+' 处陡坎。绿色为道路，红色为高差超过一格的点。仅预览。';
  }catch(e){$('progress').textContent=e.message}
  finally{$('mass').disabled=false}
};
status();
try{
  const module=await import('/scene.js');
  scene=module.scene($('canvas'),([x,y,z,state])=>$('inspect').textContent=[x,y,z].join(' ')+' · '+state,
    (min,max)=>{if(!busy){assign({min,max,dimension:model.dimension});pickMode(false);log('框选完成。当前范围来自快照，施工前请核对目标世界。')}});
}catch(e){console.warn(e)}
await refresh();
setInterval(()=>{status();refresh().catch(()=>{})},12000);
