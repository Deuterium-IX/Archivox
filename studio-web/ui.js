const $=id=>document.getElementById(id);
const all=q=>[...document.querySelectorAll(q)];
const element=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node};
const format=n=>Number(n).toLocaleString('zh-CN');
const versions={source:'实时 · 服务器选区',proposal:'实时 · Codex 预览',estate:'湖山堡 · 已施工',roads:'湖山堡 · 道路返修预览',land:'湖山堡 · 原地形',draft:'湖山堡 · 体量与道路',v2:'新版 · 维也纳还愿教堂',v1:'旧版 · 双塔教堂'};
let meta={},model,current,scene,night=false,activeTab='view',loadId=0,trace=false;
const labels={facade:'正立面',nave:'中殿',altar:'祭坛',rose:'玫瑰窗','rose-night':'夜间回望',buttresses:'飞扶壁',dusk:'双塔夜景',cover:'全貌',front:'正面',loft:'高位内景',transept:'横厅',shore:'依景选址',...Object.fromEntries(['东北全景','夜晚正立面','中殿','祭台','横厅','花窗','夜间中殿','高廊'].map((t,i)=>['survey-'+i,'巡拍 · '+t]))};
function notice(text=''){
  $('notice').hidden=!text;$('notice').textContent=text;
}
function tab(name){
  activeTab=name;
  all('[data-tab]').forEach(b=>{
    $(b.dataset.tab).hidden=name!==b.dataset.tab;
    b.classList.toggle('on',name===b.dataset.tab);
  });
  all('.views button,#light,#trace').forEach(b=>b.disabled=name!=='view');

}
all('[data-tab]').forEach(b=>b.onclick=()=>tab(b.dataset.tab));
function viewpoint(view){
  all('[data-view]').forEach(b=>b.classList.toggle('on',b.dataset.view===view));
  scene?.position(view);
  if(view==='inside')$('help').textContent='WASD 移动 · Q/E 升降 · 按住 Shift 加速';
}
all('[data-view]').forEach(b=>b.onclick=()=>{viewpoint(b.dataset.view)});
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
$('full').onclick=()=>{resetSlice();viewpoint('home')};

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

const read=async path=>{
  const r=await fetch(path);
  if(!r.ok)throw Error('unavailable');
  return r.json();
};
function choices(){
  $('version').replaceChildren(...Object.keys(versions).filter(k=>meta[k]).map(k=>new Option(versions[k],k)));
  if(meta[current])$('version').value=current;
}
async function load(key){
  const n=++loadId;
  notice('载入方块…');
  try{
    const result=await read('/'+key+'/site.json');
    if(n!==loadId)return;
    const same=model&&JSON.stringify([model.min,model.max,model.dimension])===JSON.stringify([result.min,result.max,result.dimension]);
    const {size}=scene.load(result,!!same);
    model=result;current=key;
    $('version').value=key;
    $('title').textContent=result.title||versions[key].split(' · ').at(-1);
    $('metrics').textContent=size.join(' × ')+'　/　'+format(result.blocks.length)+' 格'+(result.player?'　'+result.player+' · '+result.min.join(' ')+' → '+result.max.join(' '):'');
    $('trace').hidden=!result.routes?.keep;
    trace=false;$('trace').textContent='显示路线';
    if(same)slice();else{resetSlice();viewpoint('home')}
    $('inspect').textContent='简化模型 · 点击方块查看坐标与状态';
    media();notice();
  }catch(e){if(n===loadId)notice('画面暂不可用，等待同步。请检查 WebGL 2 和数据源。')}
}
$('trace').onclick=()=>{trace=!trace;scene.trace(trace?model.routes.keep:null);$('trace').textContent=trace?'隐藏路线':'显示路线'};
$('version').onchange=()=>{tab('view');load($('version').value)};
let lastCatalog=0,previous={},watch;
async function poll(){
  try{
    const sync=await read('/sync');
    $('connection').textContent=sync.message+(sync.checked?' · '+new Date(sync.checked).toLocaleTimeString():'');
    $('connection').classList.toggle('live',!!sync.revision);
    let next={...meta};
    if(Date.now()-lastCatalog>2200){
      next=await read('/catalog');lastCatalog=Date.now();
    }
    next.source=sync.revision?{stamp:sync.revision}:null;
    next.proposal=sync.draft?{stamp:sync.draft}:null;
    const changed=Object.keys(versions).filter(k=>next[k]?.stamp!==meta[k]?.stamp);
    const newest=['roads','estate','draft','v2','v1'].filter(k=>next[k]&&changed.includes(k)).sort((a,b)=>next[b].stamp-next[a].stamp)[0];
    const first=!current;
    let target;
    if(sync.draft&&(first||changed.includes('proposal')||changed.includes('source')))target='proposal';
    else if(sync.revision&&(first||changed.includes('source')||current==='proposal'&&!sync.draft))target='source';
    else if(first)target=Object.keys(versions).find(k=>next[k]);
    else if(!sync.revision&&newest&&previous.loaded)target=newest;
    else if(changed.includes(current)&&next[current])target=current;
    if(!sync.revision&&['source','proposal'].includes(current)&&!target){
      next[current]=meta[current];
      $('inspect').textContent='同步已暂停 · 保留上次画面';
    }
    meta=next;previous.loaded=true;
    if(changed.length||first)choices();
    if(target)await load(target);
    else if(!current)notice('等待服务器选区或 Codex 预览');
  }catch{ $('connection').textContent='连接中断 · 自动重试' }
  finally{watch=setTimeout(poll,1100)}
}
try{
  const module=await import('/scene.js');
  scene=module.scene($('canvas'),([x,y,z,state])=>$('inspect').textContent=[x,y,z].join(' ')+' · '+state,()=>{});
  poll();
}catch{notice('无法启动三维视图，请检查 WebGL 2。')}
