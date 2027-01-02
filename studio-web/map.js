const $=id=>document.getElementById(id);
const nav=document.querySelector('nav');
const text=(id,value)=>{$(id).textContent=value};
const fmt=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const updated=item=>item.updatedAt||item.createdAt;
const stamp=item=>updated(item)?fmt.format(new Date(updated(item))):'加载中';
const bounds=item=>item.dimension.replace(/^minecraft:/,'')+' · ('+item.min.join(', ')+') → ('+item.max.join(', ')+')';
const size=item=>item.max.map((n,i)=>n-item.min[i]+1).join(' × ');
let generation=0,timer,notice,source,model,scene,key,place,working=false;
let records=[],folder=[],page='view';
let renewal,renewing=false,leaseWarning='';
function notify(message){
  clearTimeout(notice);
  text('toast',message);
  $('toast').hidden=false;
  notice=setTimeout(()=>$('toast').hidden=true,4800);
}
async function api(url,data){
  const options={cache:'no-store',signal:AbortSignal.timeout(data?95000:30000)};
  if(data)Object.assign(options,{method:'POST',headers:{'content-type':'application/json','x-archivox':'map'},body:JSON.stringify(data)});
  const response=await fetch(url,options);
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'连接失败，请稍后重试');
  return result;
}
function show(next){
  page=next;
  $('welcome').hidden=page!=='pair';
  $('workspace').hidden=page!=='view';
  $('library').hidden=page!=='library';
  nav.hidden=$('account').hidden=page==='pair';
  $('viewTab').classList.toggle('on',page==='view');
  $('libraryTab').classList.toggle('on',page==='library');
  $('cancelPair').hidden=!source?.paired;
}
function visible(loaded){
  $('canvas').hidden=document.querySelector('.tools').hidden=document.querySelector('.cut').hidden=!loaded;
  $('empty').hidden=loaded;
  $('save').disabled=!loaded||working;
  if(!loaded)$('lock').disabled=true;
  if(!loaded){
    key=place=model=null;
    text('metrics','');
    text('inspect','');
  }
}
function setSource(s){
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
  permissions();
}
function permissions(){
  $('lock').disabled=working||!source?.active||!model||model.revision!==source?.revision||!!source.lock;
  $('save').disabled=working||!model;
  $('unlock').disabled=$('libraryUnlock').disabled=working;
}
async function renew(){
  if(renewing||!source?.active||!source.holding||!source.lock?.mine)return;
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
  generation++;
}
async function sync(){
  stop();
  const ticket=generation;
  try{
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
      visible(false);
      text('status',s.message||'等待游戏选区');
      return;
    }
    const next=JSON.stringify([s.player,s.active?.id,s.revision]);
    if(next===key)return;
    const location=JSON.stringify([s.player,s.active?.id,s.dimension,s.min,s.max]);
    const keep=location===place;
    if(!keep){visible(false);text('status','正在加载选区…')}
    const result=await api('/source/site.json');
    if(ticket!==generation||result.revision!==s.revision)return;
    visible(true);
    if(!scene){
      const mod=await import('/scene.js');
      if(ticket!==generation)return;
      try{
        scene=mod.scene($('canvas'),([x,y,z,state])=>text('inspect',[x,y,z].join(' ')+' · '+state),()=>{});
      }catch{throw Error('无法初始化三维画面，请开启浏览器硬件加速后刷新')}
    }
    scene.load(result,keep);
    model=result;
    permissions();
    if(keep)slice();
    else{resetSlice();viewpoint('home')}
    text('metrics',bounds(result)+'　·　'+size(result)+'　·　'+result.blocks.length.toLocaleString('zh-CN')+' 个方块');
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
    if(ticket===generation&&page==='view')timer=setTimeout(sync,1200);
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
  working=true;
  try{
    await api('/switch',{id});
    visible(false);
    text('status','正在切换选区…');
    show('view');
    await sync();
  }catch(e){
    notify(e.message);
    if(page==='view')sync();
  }finally{working=false;permissions()}
}
$('libraryBack').onclick=$('back').onclick=()=>switchTo(null);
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
  await api('/'+action,body);
  manage.close();
  notify(actions[action][2]);
  if(page==='library')await library();
  else await sync();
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
  show('library');
  if(!poll){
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
    }
  }finally{
    if(ticket===generation&&page==='library')timer=setTimeout(()=>library(true),5000);
  }
}
sync();
