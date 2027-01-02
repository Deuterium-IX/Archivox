const $=id=>document.getElementById(id);
const nav=document.querySelector('nav');
const text=(id,value)=>{$(id).textContent=value};
const fmt=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const updated=item=>item.updatedAt||item.createdAt;
const stamp=item=>updated(item)?fmt.format(new Date(updated(item))):'加载中';
const bounds=item=>item.dimension.replace(/^minecraft:/,'')+' · ('+item.min.join(', ')+') → ('+item.max.join(', ')+')';
const size=item=>item.max.map((n,i)=>n-item.min[i]+1).join(' × ');
let generation=0,assetsVersion=0,timer,notice,source,model,scene,key,place,working=false;
let records=[],folder=[],page='view';
let renewal,renewing=false,leaseWarning='';
function notify(message){
  clearTimeout(notice);
  text('toast',message);
  $('toast').hidden=false;
  notice=setTimeout(()=>$('toast').hidden=true,4800);
}
const activity=$('activity'),bar=$('activityBar');
let elapsed;
function clearProgress(){
  clearInterval(elapsed);
  activity.hidden=true;
}
// Scope the meter to one operation. Late network or scene callbacks must never
// replace the status of another selection or reopen a completed meter.
function progressFor(ticket){
  let closed=false;
  return (message,done,total,bytes=false)=>{
    if(closed||ticket!==generation)return;
    if(!message){closed=true;clearProgress();return}
    const measured=Number.isFinite(done)&&Number.isFinite(total)&&done>=0&&total>0&&done<=total;
    const changed=activity.hidden||$('activityLabel').textContent!==message;
    if(changed)text('activityLabel',message);
    activity.hidden=false;
    if(measured){
      clearInterval(elapsed);
      bar.max=total;
      bar.value=done;
      const units=bytes?count(Math.ceil(done/1024))+' / '+count(Math.ceil(total/1024))+' KB':count(done)+' / '+count(total);
      text('activityValue',units+' · '+Math.floor(done/total*100)+'%');
    }else if(changed||bar.hasAttribute('value')){
      clearInterval(elapsed);
      bar.removeAttribute('value');
      text('activityValue','');
      const start=performance.now();
      elapsed=setInterval(()=>text('activityValue','已用 '+Math.floor((performance.now()-start)/1000)+' 秒'),1000);
    }
  };
}
async function receive(response,progress,name){
  const length=response.headers.has('content-encoding')?0:Number(response.headers.get('content-length'));
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let size=0,body='',last=-Infinity;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    body+=decoder.decode(value,{stream:true});
    size+=value.byteLength;
    const now=performance.now();
    if(now-last<60&&size!==length)continue;
    last=now;
    const label='正在接收'+name;
    if(length>0)progress(label,size,length,true);
    else progress(label+' · '+count(Math.floor(size/1024))+' KB');
  }
  progress('正在解析'+name);
  return JSON.parse(body+decoder.decode());
}
async function api(url,data,progress){
  const options={cache:'no-store',signal:AbortSignal.timeout(url==='/materials'||url==='/singleplayer'?240000:url==='/undo'||url==='/redo'?150000:data?95000:30000)};
  if(data)Object.assign(options,{method:'POST',headers:{'content-type':'application/json','x-archivox':'map'},body:JSON.stringify(data)});
  const response=await fetch(url,options);
  if(response.ok&&progress&&response.body)return receive(response,progress,url==='/materials'?'方块目录':'选区数据');
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'连接失败，请稍后重试');
  return result;
}
function show(next){
  if(page!==next)hideSingleTip();
  page=next;
  $('welcome').hidden=page!=='pair';
  $('workspace').hidden=page!=='view';
  $('library').hidden=page!=='library';
  $('blocks').hidden=page!=='blocks';
  nav.hidden=$('account').hidden=page==='pair';
  $('viewTab').classList.toggle('on',page==='view');
  $('libraryTab').classList.toggle('on',page==='library');
  $('blocksTab').classList.toggle('on',page==='blocks');
  $('cancelPair').hidden=!source?.paired;
}
function visible(loaded){
  $('canvas').hidden=document.querySelector('.tools').hidden=document.querySelector('.cut').hidden=!loaded;
  $('empty').hidden=loaded;
  $('save').disabled=!loaded||working;
  if(!loaded)$('lock').disabled=true;
  if(!loaded){
    key=place=model=null;
    $('textureStatus').hidden=true;
    $('singleplayer').disabled=true;
    text('metrics','');
    text('inspect','');
  }
}
function setSource(s){
  const acquired=s.active&&s.holding&&s.lock?.mine&&(!source?.holding||!source.lock?.mine||source.active?.id!==s.active.id);
  if(source?.active?.id!==s.active?.id||source?.player!==s.player){
    historyPanel.close();
    ledger=null;
    historyRequest=null;
  }
  if(source?.holding&&!s.holding)leaseWarning='编辑已结束或已过期。请重新确认范围后开始编辑。';
  if(source?.player!==s.player)leaseWarning='';
  source=s;
  const {holding}=s,lock=s.active?s.lock:null;
  const mine=holding&&lock?.mine,foreign=lock&&!lock.mine;
  if(!mine){clearInterval(renewal);renewal=null}
  else if(!renewal)renewal=setInterval(renew,30000);
  let message=leaseWarning;
  if(foreign)message=lock.holder+' 正在编辑此区域 · 当前只读';
  if(holding&&!mine)message=(foreign?message+'。':'')+'原编辑范围已失效或发生变化，请先结束编辑。';
  if(mine&&!message)message='编辑中 · 可在 Codex 中提出设计要求。切换选区或换号前请先结束编辑。';
  const expired=mine&&lock.expiresAt<=Date.now();
  if(expired)message='编辑锁可能已过期，等待服务器确认。';
  if(!s.active&&!holding)message='保存后，在选区库打开快照即可与 Agent 编辑。';
  for(const id of ['lockStatus','libraryLockStatus']){
    if($(id).textContent!==message)text(id,message);
    $(id).classList.toggle('warning',!!s.active&&(!mine||expired||!!leaseWarning));
  }
  $('unlock').hidden=$('libraryUnlock').hidden=!holding;
  $('lock').hidden=!!holding||!s.active;
  $('save').classList.toggle('primary',!s.active);
  $('history').hidden=!s.active;
  $('modeControl').hidden=!mine;
  if(acquired)loadHistory();
  permissions();
}
function permissions(){
  singlePermissions();
  $('lock').disabled=working||!source?.active||!model||model.revision!==source?.revision||!!source.lock;
  $('save').disabled=working||!model;
  $('unlock').disabled=$('libraryUnlock').disabled=working;
  historyPermissions();
}
async function renew(){
  if(restoring||renewing||!source?.active||!source.holding||!source.lock?.mine)return;
  renewing=true;
  try{
    await api('/renew',{});
    leaseWarning='';
  }catch(e){
    if(source?.holding){
      leaseWarning='暂时无法续期，请确认编辑状态。'+e.message;
      notify(leaseWarning);
    }
  }finally{renewing=false}
}
async function editLease(start){
  if(working||start&&(!source?.active||!model||model.revision!==source.revision||source.lock||source.holding))return;
  working=true;
  permissions();
  stop();
  try{
    await api(start?'/lock':'/unlock',start?{revision:model.revision}:{});
    if(!start){
      source.holding=false;
      clearInterval(renewal);
      renewal=null;
    }
    leaseWarning='';
    notify(start?'已锁定编辑范围，请在 Codex 中描述设计需求':'已结束编辑');
  }catch(e){
    leaseWarning=e.message;
    notify(e.message);
  }finally{
    working=false;
    if(page==='library')await library();
    else await sync();
    permissions();
  }
}
$('lock').onclick=()=>editLease(true);
$('unlock').onclick=$('libraryUnlock').onclick=()=>editLease(false);
function canSwitch(){
  if(working)return false;
  if(source?.holding){notify('请先结束编辑，再切换选区或换号');return false}
  leaseWarning='';
  return true;
}
function describe(s){
  const item=s.active;
  text('player',s.player);
  text('title',item?item.name:'我的实时选区');
  text('badge',item?'共享快照':'私有实时');
  $('badge').classList.toggle('shared',!!item);
  text('sourceInfo','Codex 当前选区 · '+(item?item.ownerName+' · 更新于 '+stamp(item)+' · 施工后自动刷新':s.player+' · 仅自己可见'));
  controls($('manage'),item&&{...item,lock:s.lock});
  $('back').hidden=!item;
  $('save').hidden=!!item;
  $('guide').hidden=!!item;
}
function viewpoint(view){
  scene?.position(view);
  for(const button of document.querySelectorAll('[data-view]'))button.classList.toggle('on',button.dataset.view===view);
}
function slice(){
  if(!model)return;
  const level=Number($('height').value);
  scene.slice(Number($('axis').value),level);
  text('level',level);
}
function resetSlice(){
  if(!model)return;
  const a=Number($('axis').value),range=$('height');
  range.min=model.min[a];
  range.max=model.max[a];
  range.value=range.max;
  slice();
}
for(const button of document.querySelectorAll('[data-view]'))button.onclick=()=>viewpoint(button.dataset.view);
$('axis').onchange=resetSlice;
$('height').oninput=slice;
$('reset').onclick=()=>{resetSlice();viewpoint('home')};
$('light').onclick=()=>{
  const night=$('stage').classList.toggle('dark');
  scene.night(night);
  text('light',night?'切换日景':'切换夜景');
};
function stop(){
  clearTimeout(timer);
  clearProgress();
  generation++;
}
async function sync(requested=false,continuing=false){
  if(!continuing)stop();
  const ticket=generation;
  const progress=progressFor(ticket);
  let waiting=false;
  try{
    if(requested)progress('正在同步选区');
    const s=await api('/sync');
    if(ticket!==generation)return;
    setSource(s);
    if(!s.paired){
      visible(false);
      show('pair');
      if(s.scope===null){
        $('pairForm').querySelector('.error').textContent=s.message;
        timer=setTimeout(sync,2000);
      }
      return;
    }
    show('view');
    describe(s);
    if(!s.revision){
      // While re-reading this same snapshot, keep the camera and clipping plane.
      // A switch, lost pairing or an error must still hide the previous scene.
      const same=s.message==='同步选区中'&&s.active?.id&&s.active.id===model?.snapshot&&s.player===model.viewer;
      if(!same)visible(false);
      text('status',s.message||'等待游戏选区');
      if(s.message==='同步选区中'){
        waiting=true;
        progress('正在读取服务器选区');
      }
      return;
    }
    const next=JSON.stringify([s.player,s.active?.id,s.revision,assetsVersion]);
    if(next===key)return;
    const location=JSON.stringify([s.player,s.active?.id,s.dimension,s.min,s.max]);
    const keep=location===place;
    if(!keep){visible(false);text('status','正在加载选区…')}
    progress('正在读取选区数据');
    const result=await api('/source/site.json',undefined,progress);
    if(ticket!==generation||result.revision!==s.revision)return;
    // Keep the empty-state cover until the renderer has replaced the old map.
    $('canvas').hidden=false;
    progress('正在准备三维预览');
    if(!scene){
      const mod=await import('/scene.js');
      if(ticket!==generation)return;
      try{
        scene=mod.scene($('canvas'),([x,y,z,state])=>text('inspect',[x,y,z].join(' ')+' · '+state),()=>{});
      }catch{throw Error('无法初始化三维画面，请开启浏览器硬件加速后刷新')}
    }
    const stats=await scene.load(result,keep,progress);
    if(ticket!==generation)return;
    visible(true);
    model=result;
    permissions();
    if(keep)slice();
    else{resetSlice();viewpoint('home')}
    text('metrics',bounds(result)+'　·　'+size(result)+'　·　'+result.blocks.length.toLocaleString('zh-CN')+' 个方块');
    const covered=Number.isFinite(stats?.textured)&&Number.isFinite(stats.total)&&Number.isFinite(stats.fallback);
    $('textureStatus').hidden=!covered;
    if(covered){
      text('textureStatus','客户端材质 '+count(stats.textured)+' / '+count(stats.total)+' 格 · 简化显示 '+count(stats.fallback)+' 格');
      $('textureStatus').classList.toggle('warning',stats.fallback>0);
      $('textureStatus').title=stats.fallback?
        ['以下方块使用简化模型或材质',...(stats.simplified||[]).map(([id,n])=>id+' × '+count(n))].join('\n'):
        '当前选区使用客户端模型和贴图，动态贴图取首帧';
    }
    text('inspect','点击方块查看材质');
    place=location;
    key=next;
  }catch(e){
    if(ticket!==generation)return;
    visible(false);
    if(!source?.paired){
      show('pair');
      $('pairForm').querySelector('.error').textContent='连接失败，请检查本地服务后刷新。';
    }else text('status',e.message||'同步中断，正在重试');
  }finally{
    if(!waiting)progress();
    if(ticket===generation&&page==='view')timer=setTimeout(()=>sync(false,waiting),1200);
  }
}
$('account').onclick=()=>{
  if(!canSwitch())return;
  stop();
  show('pair');
  $('pairForm').reset();
  $('pairForm').querySelector('.error').textContent='';
};
$('cancelPair').onclick=()=>{if(!working){show('view');sync()}};
$('viewTab').onclick=()=>{if(!working){show('view');sync()}};
function formAction(id,execute){
  const form=$(id);
  form.onsubmit=async e=>{
    e.preventDefault();
    if(working)return;
    const error=form.querySelector('.error');
    error.textContent='';
    const fields=new FormData(form);
    const submit=form.querySelector('.primary');
    working=submit.disabled=true;
    try{await execute(fields);form.reset()}
    catch(e){error.textContent=e.message}
    finally{
      working=submit.disabled=false;
      permissions();
    }
  };
}
formAction('pairForm',async fields=>{
  $('pairForm').elements.code.value='';
  await api('/pair',{player:fields.get('player').trim(),code:fields.get('code').trim()});
  visible(false);
  text('status','正在连接…');
  show('view');
  await sync();
});
async function switchTo(id){
  if(!canSwitch())return;
  stop();
  const progress=progressFor(generation);
  progress(id?'正在打开共享快照':'正在恢复实时选区');
  working=true;
  try{
    await api('/switch',{id});
    visible(false);
    text('status','正在切换选区…');
    show('view');
    await sync(true);
  }catch(e){
    notify(e.message);
    if(page==='view')sync();
  }finally{progress();working=false;permissions()}
}
$('libraryBack').onclick=$('back').onclick=()=>switchTo(null);
const singleButtons=[$('singleplayer'),$('librarySingleplayer')],singleTip=$('singleTip');
function singleReady(){
  const item=source?.active;
  if(!source?.paired||!item?.id||!source.revision||working)return false;
  if(page==='library')return records.some(r=>r.id===item.id&&r.version===item.version);
  return page==='view'&&model?.snapshot===item.id&&model.revision===source.revision;
}
function singlePermissions(){
  const ready=singleReady();
  for(const button of singleButtons){
    button.hidden=!source?.active;
    button.disabled=!ready;
  }
  if(!ready)hideSingleTip();
}
function hideSingleTip(){singleTip.hidden=true}
function showSingleTip(event){
  const button=event.currentTarget;
  if(button.disabled)return;
  singleTip.hidden=false;
  const rect=button.getBoundingClientRect(),width=singleTip.offsetWidth;
  singleTip.style.left=Math.max(12,Math.min(innerWidth-12-width,rect.left+(rect.width-width)/2))+'px';
  singleTip.style.top=(rect.bottom+10+singleTip.offsetHeight<innerHeight?rect.bottom+8:Math.max(8,rect.top-8-singleTip.offsetHeight))+'px';
}
for(const button of singleButtons){
  button.onmouseenter=button.onfocus=showSingleTip;
  button.onmouseleave=button.onblur=hideSingleTip;
  button.onclick=createSingle;
}
document.addEventListener('keydown',e=>{if(e.key==='Escape')hideSingleTip()});
window.addEventListener('resize',hideSingleTip);
window.addEventListener('scroll',hideSingleTip);
async function createSingle(){
  if(!singleReady())return;
  const target={id:source.active.id,revision:source.revision};
  working=true;
  stop();
  permissions();
  for(const button of singleButtons)button.textContent='正在创建存档…';
  try{
    const {name,path,blocks,guide,warnings=[]}=await api('/singleplayer',target);
    text('singleInfo',name+' · '+count(blocks)+' 个方块');
    $('singleWarnings').replaceChildren(...warnings.map(message=>el('li',message)));
    $('singleWarnings').hidden=!warnings.length;
    $('singlePath').value=path;
    $('singlePrompt').value='请先读取单人存档说明文件「'+guide+'」，在这个本地副本里继续创作，必要时可以制作新模型和材质。请勿修改服务器地图。';
    text('copyStatus','');
    $('singleDialog').showModal();
  }catch(e){
    notify(e.name==='TimeoutError'?'创建超时，请先查看单人游戏存档列表，避免重复创建。':e.message);
  }finally{
    working=false;
    for(const button of singleButtons)button.textContent='创建单人存档';
    if(page==='library')await library(true);
    else await sync();
  }
}
async function copySingle(id){
  const field=$(id);
  try{
    await navigator.clipboard.writeText(field.value);
    text('copyStatus',id==='singlePath'?'存档路径已复制':'提示词已复制，可粘贴到新的 Codex 对话。');
  }catch{
    field.focus();
    field.select();
    text('copyStatus','已选中文本，请手动复制。');
  }
}
$('copyPath').onclick=()=>copySingle('singlePath');
$('copyPrompt').onclick=()=>copySingle('singlePrompt');
$('closeSingle').onclick=()=>$('singleDialog').close();
const dialog=$('saveDialog');
let savingRevision;
$('save').onclick=async()=>{
  if(!model||source.active||working)return;
  savingRevision=model.revision;
  $('saveForm').querySelector('.error').textContent='';
  dialog.showModal();
  await loadPaths();
};
async function loadPaths(){
  try{
    const {items}=await api('/library');
    const paths=new Set(items.flatMap(item=>item.path.map((_,i)=>item.path.slice(0,i+1).join('/'))));
    $('paths').replaceChildren(...Array.from(paths,p=>new Option(p,p)));
  }catch{$('paths').replaceChildren()}
}
$('cancelSave').onclick=()=>{if(!working)dialog.close()};
dialog.oncancel=e=>{if(working)e.preventDefault()};
function labels(fields){
  const name=fields.get('name').trim();
  const path=fields.get('path').split('/').map(x=>x.trim());
  if(!name||path.length>8||path.some(x=>!x||x.length>32))throw Error('请填写名称和有效的分级目录');
  return {name,path};
}
formAction('saveForm',async fields=>{
  const {name,path}=labels(fields);
  if(model?.revision!==savingRevision)throw Error('选区已更新，请关闭后重新保存');
  await api('/save',{name,path,revision:savingRevision});
  dialog.close();
  notify('已共享至 '+path.join(' / '));
});
function el(tag,value){
  const node=document.createElement(tag);
  if(value!=null)node.textContent=value;
  return node;
}
const actions={
  refresh:['刷新','将按原坐标重新读取服务器上的方块，覆盖这份快照。所有已配对玩家都将看到更新后的内容。你的木斧选区保持不变。','已为所有玩家刷新快照'],
  edit:['编辑','修改名称和目录会保留已保存的方块。','快照已更新'],
  delete:['删除','所有人都将无法再打开这份快照。删除后无法恢复，游戏中的方块不受影响。','快照已删除']
};
const manage=$('manageDialog'),form=$('manageForm');
let operation;
function controls(group,item){
  group.hidden=!item?.version;
  const key=group.hidden?'':JSON.stringify([item.id,item.version,item.canManage,item.lock?.holder,item.lock?.mine]);
  if(group.dataset.key===key)return;
  group.dataset.key=key;
  group.replaceChildren();
  if(group.hidden)return;
  if(item.lock&&!item.lock.mine){
    const tag=el('span','只读');
    tag.className='readonly';
    group.append(tag);
    return;
  }
  for(const [action,[label]] of Object.entries(actions)){
    if(action!=='refresh'&&!item.canManage)continue;
    const button=el('button',label);
    button.dataset.action=action;
    button.onclick=()=>openAction(item,action);
    group.append(button);
  }
}
function openAction(item,action){
  if(working||(!item.canManage&&action!=='refresh'))return;
  if(item.lock&&action==='delete'){notify('请先结束编辑，再删除快照');return}
  operation={item,action};
  const [label,note]=actions[action],editing=action==='edit';
  form.reset();
  text('manageTitle',label+'共享快照');
  text('targetName',item.path.join(' / ')+' / '+item.name);
  text('targetBounds',bounds(item));
  text('manageNote',note);
  $('editFields').hidden=$('editFields').disabled=!editing;
  if(editing){
    form.elements.name.value=item.name;
    form.elements.path.value=item.path.join(' / ');
    form.elements.replace.disabled=!!item.lock;
    if(item.lock)text('manageNote','编辑期间可以修改名称和目录。重划范围前请先结束编辑。');
    loadPaths();
  }
  form.querySelector('.error').textContent='';
  const submit=form.querySelector('.primary');
  submit.textContent=editing?'保存修改':'确认'+label;
  submit.classList.toggle('danger',action==='delete');
  manage.showModal();
}
$('cancelManage').onclick=()=>{if(!working)manage.close()};
manage.oncancel=e=>{if(working)e.preventDefault()};
formAction('manageForm',async fields=>{
  const {item:{id,version},action}=operation;
  const body={id,version};
  if(action==='edit')Object.assign(body,labels(fields),{replace:fields.has('replace')});
  const refresh=action==='refresh';
  if(refresh){
    stop();
    $('refreshProgress').append(activity);
    $('cancelManage').disabled=true;
    progressFor(generation)('正在从服务器读取方块并更新快照');
  }
  try{
    await api('/'+action,body);
  }catch(e){
    if(refresh)timer=setTimeout(page==='library'?()=>library(true):sync,1200);
    throw e;
  }finally{
    if(refresh){
      clearProgress();
      document.body.append(activity);
      $('cancelManage').disabled=false;
    }
  }
  manage.close();
  notify(actions[action][2]);
  if(page==='library')await library();
  else await sync(refresh);
});
const inside=(path,root)=>root.every((v,i)=>v===path[i]);
function drawList(){
  text('folder',folder.join(' / ')||'全部快照');
  const rows=records.filter(item=>inside(item.path,folder)).map(item=>{
    const row=el('button'),name=el('span');
    row.className='entry';
    name.append(el('b',item.name),el('span',item.path.join(' / ')));
    if(item.lock){
      const tag=el('span',item.lock.mine?'我正在编辑':item.lock.holder+' 正在编辑');
      tag.className=item.lock.mine?'lockTag':'lockTag warning';
      name.append(tag);
    }
    row.append(name,el('span',item.ownerName),el('span',stamp(item)),el('span',size(item)));
    row.onclick=()=>switchTo(item.id);
    const record=el('div'),group=el('div');
    record.className='record';
    if(item.id===source.active?.id)row.setAttribute('aria-current','true');
    row.title=bounds(item);
    group.className='controls';
    controls(group,item);
    record.append(row,group);
    return record;
  });
  $('items').replaceChildren(...(rows.length?rows:[el('p','暂无共享快照')]));
}
function drawTree(){
  const root=new Map();
  for(const item of records){
    let dir=root;
    for(const part of item.path){
      if(!dir.has(part))dir.set(part,new Map());
      dir=dir.get(part);
    }
  }
  function choice(label,path){
    const b=el('button',label);
    b.onclick=e=>{
      e.preventDefault();
      folder=path;
      for(const node of $('tree').querySelectorAll('button'))node.classList.toggle('on',node===b);
      const branch=b.closest('details');
      if(branch)branch.open=true;
      drawList();
    };
    return b;
  }
  function add(node,dir,path){
    for(const part of [...dir.keys()].sort((a,b)=>a.localeCompare(b,'zh-CN'))){
      const details=el('details'),summary=el('summary'),next=[...path,part];
      summary.append(choice(part,next));
      details.append(summary);
      node.append(details);
      add(details,dir.get(part),next);
    }
  }
  const all=choice('全部快照',[]);
  all.className='on';
  $('tree').replaceChildren(all);
  add($('tree'),root,[]);
}
$('libraryTab').onclick=()=>{if(!working)library()};
async function library(poll=false){
  stop();
  const ticket=generation;
  const progress=progressFor(ticket);
  show('library');
  if(!poll){
    progress('正在读取共享快照列表');
    $('librarySingleplayer').hidden=true;
    $('libraryBack').hidden=true;
    text('current','');
    $('tree').replaceChildren();
    text('items','正在读取…');
    text('folder','全部快照');
  }
  try{
    const [result,status]=await Promise.all([api('/library'),api('/sync')]);
    if(ticket!==generation)return;
    const previous=source?.active?.id;
    setSource(status);
    if(!status.paired){show('pair');return}
    const before=records;
    records=result.items.sort((a,b)=>updated(b).localeCompare(updated(a)));
    singlePermissions();
    const active=records.find(item=>item.id===status.active?.id)||status.active;
    $('libraryBack').hidden=!active;
    text('current','Codex 当前选区 · '+(active?active.ownerName+' / '+active.name:'我的私有实时选区'));
    if(poll&&previous===active?.id&&JSON.stringify(before)===JSON.stringify(records))return;
    if(!poll||JSON.stringify(before.map(x=>x.path))!==JSON.stringify(records.map(x=>x.path))){
      folder=[];
      drawTree();
    }
    drawList();
  }catch(e){
    if(ticket===generation){
      text('items',e.message);
      records=[];
      singlePermissions();
    }
  }finally{
    progress();
    if(ticket===generation&&page==='library')timer=setTimeout(()=>library(true),5000);
  }
}
const historyPanel=$('historyDialog'),modes={fast:'极速',dynamic:'动态',cinematic:'电影'};
let historyRequest,ledger,restoring=false,change=null,comparing=false;
const count=n=>n.toLocaleString('zh-CN');
const stateName=s=>String(s||'air').replace(/^minecraft:/,'').replace(/^air$/,'空气');
function editable(){
  return source?.active&&source.holding&&source.lock?.mine&&source.lock.expiresAt>Date.now();
}
function historyPermissions(){
  const readOnly=!editable(),busy=working||!!historyRequest||comparing;
  $('history').disabled=working;
  $('animation').disabled=busy||readOnly||!ledger;
  $('undo').disabled=busy||readOnly||!ledger?.canUndo;
  $('redo').disabled=busy||readOnly||!ledger?.canRedo;
  $('reloadHistory').disabled=busy;
  $('closeHistory').disabled=restoring;
  $('confirmChange').disabled=busy||readOnly;
  $('cancelChange').disabled=restoring;
  $('fromVersion').disabled=$('toVersion').disabled=busy||!ledger?.entries.length;
  $('compare').disabled=busy||!ledger||$('fromVersion').value===$('toVersion').value;
  if(!historyPanel.open)return;
  const status=restoring?'正在'+change.label+'，请等待服务器完成施工…':
    historyRequest?'正在加载施工历史…':readOnly?'当前只读 · 开始编辑后可撤销或重做':
    ledger?'编辑中 · '+modes[ledger.animation]+'施工':'';
  if($('historyStatus').textContent!==status)text('historyStatus',status);
}
function loadHistory(){
  if(historyRequest)return historyRequest;
  const id=source.active.id;
  ledger=change=null;
  $('historyData').hidden=$('changeBox').hidden=true;
  text('historyError','');
  const task=api('/history',{id}).then(data=>{
    if(historyRequest!==task)return;
    ledger={...data,animation:Object.hasOwn(modes,data.animation)?data.animation:'dynamic'};
    $('animation').value=ledger.animation;
    if(historyPanel.open)renderHistory();
  }).catch(e=>{
    if(historyRequest!==task)return;
    ledger=null;
    text('historyError',e.message);
    if(!historyPanel.open)notify(e.message);
  }).finally(()=>{
    if(historyRequest===task){historyRequest=null;historyPermissions()}
  });
  historyRequest=task;
  historyPermissions();
  return task;
}
$('history').onclick=()=>{
  text('historyName',source.active.name);
  historyPanel.showModal();
  loadHistory();
};
$('reloadHistory').onclick=loadHistory;
$('closeHistory').onclick=()=>historyPanel.close();
historyPanel.oncancel=e=>{if(restoring)e.preventDefault()};
$('animation').onchange=async()=>{
  if(!editable()||!ledger||working)return;
  const animation=$('animation').value,id=source.active.id;
  working=true;permissions();
  try{
    await api('/animation',{id,animation});
    if(id!==source.active?.id)return;
    ledger.animation=animation;
    notify('已切换至'+modes[animation]+'施工');
  }catch(e){$('animation').value=ledger?.animation||'dynamic';notify(e.message)}
  finally{working=false;permissions()}
};
function renderHistory(){
  const {entries,cursor}=ledger;
  text('headVersion','当前 V'+cursor+' · 共 '+entries.length+' 次施工');
  const list=[...entries].sort((a,b)=>b.index-a.index);
  list.push({index:0,title:'初始状态'});
  $('versions').replaceChildren(...list.map(item=>{
    const row=el('div'),info=el('div');
    row.className='versionRow';
    if(cursor===item.index)row.setAttribute('aria-current','true');
    info.append(el('b',item.title));
    if(item.index)info.append(el('span',[item.actor,stamp(item),modes[item.animation],count(item.count)+' 格'].filter(Boolean).join(' · ')));
    row.append(el('span','V'+item.index),info,el('span',cursor===item.index?'当前':item.index>cursor?'已撤销':''));
    return row;
  }));
  for(const id of ['fromVersion','toVersion']){
    $(id).replaceChildren(...list.map(item=>new Option('V'+item.index+' · '+item.title,item.index)));
  }
  $('fromVersion').value=String(Math.max(0,cursor-1));
  $('toVersion').value=String(cursor||(entries.length?1:0));
  $('historyData').hidden=false;
  resetComparison();
}
function resetComparison(){
  $('difference').hidden=true;
  text('compareNote',!ledger.entries.length?'尚无施工记录。首次施工后可在这里比较版本。':
    $('fromVersion').value===$('toVersion').value?'请选择两个不同版本。':'');
  historyPermissions();
}
$('fromVersion').onchange=$('toVersion').onchange=resetComparison;
$('compare').onclick=async()=>{
  const current=ledger,from=Number($('fromVersion').value),to=Number($('toVersion').value);
  comparing=true;
  historyPermissions();
  $('difference').hidden=true;
  text('compareNote','正在比较方块…');
  try{
    const result=await api('/compare',{id:source.active.id,revision:current.revision,from,to});
    if(ledger!==current)return;
    const {added,changed,removed,materials,samples}=result;
    const total=added+changed+removed;
    text('compareNote','V'+from+' → V'+to+' · 共 '+count(total)+' 处变化'+(samples.length<total?'，下方列出 '+samples.length+' 处坐标':''));
    const stat=(label,value,style)=>{
      const node=el('div',label),n=el('b',count(value));
      n.className=style;node.append(n);return node;
    };
    $('totals').replaceChildren(stat('新增',added,'positive'),stat('移除',removed,'negative'),stat('替换',changed,''));
    const row=(...items)=>{
      const div=el('div');
      div.className='changeRow';
      div.append(...items.map(item=>el('span',item)));
      return div;
    };
    $('materials').replaceChildren(...materials.map(({state,delta})=>{
      const div=row(stateName(state),(delta>0?'+':'')+count(delta));
      div.lastChild.className=delta>0?'positive':'negative';
      return div;
    }));
    if(!materials.length)$('materials').append(row('材料总量无变化'));
    $('coordinates').replaceChildren(...samples.map(([x,y,z,before,after])=>row([x,y,z].join(', '),stateName(before),'→',stateName(after))));
    if(!samples.length)$('coordinates').append(row('无变动'));
    $('difference').hidden=false;
    $('versionLog').open=false;
  }catch(e){if(ledger===current)text('compareNote',e.message)}
  finally{comparing=false;historyPermissions()}
};
function promptChange(action){
  if(!editable()||working)return;
  const undo=action==='undo',label=undo?'撤销':'重做',target=ledger.cursor+(undo?-1:1);
  const item=ledger.entries.find(e=>e.index===(undo?ledger.cursor:target));
  if(!item)return;
  change={action,label,id:source.active.id,revision:ledger.revision,animation:ledger.animation};
  text('changeTitle',label+'「'+item.title+'」 · V'+ledger.cursor+' → V'+target);
  text('changeNote','将以'+modes[change.animation]+'模式修改服务器地图上的 '+count(item.count)+' 格，并更新共享快照。');
  text('confirmChange','确认'+label);
  $('changeBox').hidden=false;
  $('cancelChange').focus();
}
$('undo').onclick=()=>promptChange('undo');
$('redo').onclick=()=>promptChange('redo');
$('cancelChange').onclick=()=>{change=null;$('changeBox').hidden=true};
$('confirmChange').onclick=async()=>{
  if(!editable()||working||!change||change.id!==source.active.id)return;
  const {action,label,...body}=change;
  working=restoring=true;
  permissions();
  text('historyError','');
  try{
    const result=await api('/'+action,body);
    if(result.historyError)throw Error('服务器已修改方块，但未能保存历史记录，请勿重复提交');
    if(result.ok===false)throw Error(result.error||'服务器未确认施工结果');
    historyPanel.close();
    notify('已'+label+'，正在等待快照刷新');
    await sync();
  }catch(e){
    const reason=e.name==='TimeoutError'?'等待超时，服务器可能仍在施工，请勿重复提交':e.message;
    text('historyError',reason+'。请先更新记录，再核对现场。');
    if(ledger)ledger.canUndo=ledger.canRedo=false;
    $('changeBox').hidden=true;
  }finally{
    working=restoring=false;
    permissions();
  }
};
const pageSize=42;
let palette,mods,modCounts,matched=[],category='',selectedMod='',batch=0,searchTimer,paletteBusy=false;
function paletteLoading(on){
  paletteBusy=on;
  $('clientPath').disabled=$('scanClient').disabled=$('detectClient').disabled=on;
  $('palette').setAttribute('aria-busy',String(on));
}
function pathLabel(){
  text('scanClient',$('clientPath').value.trim()===palette?.clientPath?'重新扫描':'保存并扫描');
}
$('clientPath').oninput=pathLabel;
$('clientForm').onsubmit=e=>{
  e.preventDefault();
  const clientPath=$('clientPath').value.trim();
  loadMaterials(clientPath===palette?.clientPath?{rescan:true}:{clientPath});
};
$('detectClient').onclick=()=>loadMaterials({clientPath:''});
async function loadMaterials(args){
  if(paletteBusy)return;
  const ticket=generation,progress=progressFor(ticket);
  const rescan=args.rescan||Object.hasOwn(args,'clientPath');
  paletteLoading(true);
  text('paletteError','');
  text('cacheStatus','正在检查客户端与缓存…');
  $('palette').hidden=true;
  try{
    progress(rescan?'正在扫描客户端与模组':'正在检查模组与本地缓存');
    const data=await api('/materials',args,progress);
    // A snapshot revision describes blocks, not the local resource files.
    if(rescan||palette&&data.clientPath!==palette.clientPath)assetsVersion++;
    if(ticket!==generation)return;
    progress('正在整理方块分类');
    const {stats,blocks,clientPath}=data;
    palette=data;
    $('clientPath').value=$('clientPath').title=clientPath||'';
    pathLabel();
    text('cacheStatus',(stats.runtime?'运行时数据':'本地资源')+' · 扫描 '+count(stats.scanned)+' · 复用缓存 '+count(stats.reused)+' · 共 '+count(stats.total));
    mods=new Map(data.mods.map(mod=>[mod.id,mod]));
    modCounts=new Map();
    for(const b of blocks){
      modCounts.set(b.mod,(modCounts.get(b.mod)||0)+1);
      b.search=[b.name,b.id,mods.get(b.mod)?.name,b.usage].join(' ').toLowerCase();
      b.groups=b.tabs?.length?b.tabs:[b.category||'其他'];
    }
    text('modTotal',count(mods.size));
    if(!mods.has(selectedMod))selectedMod='';
    $('palette').hidden=false;
    drawMods();
    drawCategories();
    filterBlocks();
  }catch(e){
    if(ticket!==generation)return;
    text('paletteError',e.message);
    text('cacheStatus','读取失败，请核对目录后重试');
    text('paletteStats','');
  }finally{
    progress();
    paletteLoading(false);
    if(ticket!==generation&&page==='blocks')loadMaterials({});
  }
}
function paletteStats(){
  const covers=new Set(palette.coverIds);
  palette.hasCover=palette.blocks.some(b=>covers.has(b.id)&&b.supported&&b.allowed&&mods.get(b.mod)?.enabled);
  let total=0,supported=0,enabled=0;
  for(const b of palette.blocks){
    if(selectedMod&&b.mod!==selectedMod)continue;
    total++;
    if(b.supported)supported++;
    if(usable(b))enabled++;
  }
  text('paletteStats',(selectedMod?'当前模组':'全部模组')+' · 客户端 '+count(total)+' · 服务器支持 '+count(supported)+' · Agent 可用 '+count(enabled));
}
function needsCover(b){return b.mod==='framedblocks'&&!palette.hasCover}
function usable(b){return !!(b.supported&&b.allowed&&mods.get(b.mod)?.enabled&&!needsCover(b))}
async function togglePolicy(kind,item,button){
  if(paletteBusy)return;
  const field=kind==='mod'?'enabled':'allowed',enabled=!item[field];
  paletteLoading(true);
  button.disabled=true;
  text('paletteError','');
  try{
    const result=await api('/material-policy',{revision:palette.revision,[kind]:item.id,enabled});
    palette.revision=result.revision;
    item[field]=enabled;
    paletteStats();
    if(kind==='mod')button.setAttribute('aria-checked',String(enabled));
    filterBlocks(true);
    if(kind==='block')details(item);
    notify((item.name||item.id)+(enabled?' 已启用':' 已停用'));
  }catch(e){
    text('paletteError',e.message);
    notify(e.message);
  }finally{
    button.disabled=false;
    paletteLoading(false);
  }
}
function drawMods(){
  if(!palette)return;
  paletteStats();
  const search=$('modSearch').value.trim().toLowerCase();
  const nodes=[];
  function append(id,label,total,mod){
    const line=el('div'),name=el('button');
    line.className='modItem'+(selectedMod===id?' selected':'');
    name.className='modName';
    name.dataset.filterMod=id;
    name.setAttribute('aria-pressed',String(selectedMod===id));
    name.append(el('span',label),el('i',count(total)));
    name.title=[label,id,mod?.version,mod?.description].filter(Boolean).join('\n');
    name.onclick=()=>{
      selectedMod=id;
      category='';
      drawMods();drawCategories();filterBlocks();
    };
    line.append(name);
    if(mod){
      const toggle=el('button');
      toggle.className='modToggle';toggle.dataset.mod=id;
      toggle.setAttribute('role','switch');
      toggle.setAttribute('aria-label','允许 Agent 使用 '+label);
      toggle.setAttribute('aria-checked',String(mod.enabled));
      toggle.onclick=()=>togglePolicy('mod',mod,toggle);
      line.append(toggle);
    }
    nodes.push(line);
  }
  append('','全部模组',palette.blocks.length);
  for(const mod of mods.values()){
    if(![mod.id,mod.name].join(' ').toLowerCase().includes(search))continue;
    append(mod.id,mod.name||mod.id,modCounts.get(mod.id)||0,mod);
  }
  if(nodes.length===1)nodes.push(el('p','未找到匹配的模组'));
  $('modList').replaceChildren(...nodes);
}
function blockIcon(url){
  const placeholder=()=>{
    const node=el('i');node.className='blockIcon placeholder';node.setAttribute('aria-hidden','true');return node;
  };
  if(!url||new URL(url,location.href).origin!==location.origin)return placeholder();
  const img=el('img');
  img.className='blockIcon';img.alt='';img.loading='lazy';img.decoding='async';
  img.onerror=()=>img.replaceWith(placeholder());
  img.src=url;
  return img;
}
function drawCategories(){
  const groups=new Map();
  for(const b of palette.blocks){
    if(selectedMod&&b.mod!==selectedMod)continue;
    for(const name of b.groups)if(!groups.get(name))groups.set(name,b.icon);
  }
  if(!groups.has(category))category='';
  const root=$('blockCategories');
  const select=value=>{category=value;drawCategories();filterBlocks()};
  const entries=[['',null],...groups];
  root.replaceChildren(...entries.slice(0,10).map(([name,icon])=>{
    const button=el('button');
    if(name)button.append(blockIcon(icon));
    button.append(el('span',name||'全部'));
    button.dataset.category=name;
    button.setAttribute('aria-pressed',String(category===name));
    button.onclick=()=>select(name);
    return button;
  }));
  if(entries.length>10){
    const rest=el('select');
    rest.setAttribute('aria-label','更多方块分类');
    rest.add(new Option('更多分类',''));
    for(const [name] of entries.slice(10))rest.add(new Option(name,name,false,category===name));
    rest.onchange=()=>select(rest.value);
    root.append(rest);
  }
}
function details(b){
  const name=b.name||b.id;
  const state=!b.supported?(b.reason||'暂不支持施工'):!mods.get(b.mod)?.enabled?'该模组已停用':!b.allowed?'该方块已停用':needsCover(b)?'没有可用覆面':'Agent 可用';
  $('blockDetails').replaceChildren(el('b',name),el('span',b.id),el('div',[mods.get(b.mod)?.name||b.mod,b.usage,state,!b.icon?'暂无图标':null].filter(Boolean).join(' · ')));
}
function filterBlocks(keep=false){
  if(!palette)return;
  const words=$('blockSearch').value.trim().toLowerCase().split(/\s+/),status=$('blockFilter').value;
  matched=palette.blocks.filter(b=>(!selectedMod||b.mod===selectedMod)&&(!category||b.groups.includes(category))&&
    words.every(word=>b.search.includes(word))&&(status==='all'||(status==='unsupported'?!b.supported:usable(b)===(status==='enabled'))));
  batch=keep?Math.min(batch,Math.max(0,Math.ceil(matched.length/pageSize)-1)):0;
  text('blockCount',(mods.get(selectedMod)?.name||selectedMod||'全部模组')+' · '+count(matched.length)+' 个方块');
  drawBatch(keep);
}
function drawBatch(keep=false){
  const start=batch*pageSize,grid=$('blockGrid');
  const tiles=matched.slice(start,start+pageSize).map(b=>{
    const node=el('button'),state=el('span',!b.supported?'仅浏览':!b.allowed?'已停用':!mods.get(b.mod)?.enabled?'模组停用':needsCover(b)?'缺覆面':'Agent 可用');
    node.className=usable(b)?'blockTile usable':'blockTile';
    node.dataset.block=b.id;
    node.setAttribute('role','switch');
    node.setAttribute('aria-checked',String(b.supported&&b.allowed));
    node.setAttribute('aria-disabled',String(!b.supported));
    node.title=[b.name,b.id,b.usage,b.reason].filter(Boolean).join('\n');
    node.onmouseenter=node.onfocus=()=>details(b);
    node.onclick=()=>{details(b);if(b.supported)togglePolicy('block',b,node)};
    state.className='tileStatus';
    node.append(blockIcon(b.icon),el('span',b.name||b.id),state);
    return node;
  });
  grid.replaceChildren(...(tiles.length?tiles:[el('p','没有匹配的方块，试试其他分类或搜索词。')]));
  if(!keep)grid.scrollTop=0;
  if(tiles.length)details(matched[start]);else text('blockDetails','');
  $('previousBlocks').disabled=!batch;
  $('nextBlocks').disabled=start+pageSize>=matched.length;
  text('blockPage',matched.length?count(batch+1)+' / '+count(Math.ceil(matched.length/pageSize)):'0 / 0');
}
$('previousBlocks').onclick=()=>{batch--;drawBatch()};
$('nextBlocks').onclick=()=>{batch++;drawBatch()};
$('modSearch').oninput=drawMods;
$('blockSearch').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(filterBlocks,120)};
$('blockFilter').onchange=()=>filterBlocks();
$('blocksTab').onclick=()=>{
  if(working)return;
  stop();
  show('blocks');
  loadMaterials({});
  const ticket=generation;
  async function poll(){
    try{
      const status=await api('/sync');
      if(ticket!==generation)return;
      setSource(status);
      if(!status.paired){show('pair');return}
      text('player',status.player);
    }catch(e){notify(e.message)}
    if(ticket===generation)timer=setTimeout(poll,5000);
  }
  timer=setTimeout(poll,5000);
};
sync(true);
