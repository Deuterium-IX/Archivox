const $=id=>document.getElementById(id);
const nav=document.querySelector('nav');
const text=(id,value)=>{$(id).textContent=value};
const fmt=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const stamp=item=>item.createdAt?fmt.format(new Date(item.createdAt)):'加载中';
const size=item=>item.max.map((n,i)=>n-item.min[i]+1).join(' × ');
let generation=0,timer,notice,source,model,scene,key,place,working=false;
let records=[],folder=[],page='view';
function notify(message){
  clearTimeout(notice);
  text('toast',message);
  $('toast').hidden=false;
  notice=setTimeout(()=>$('toast').hidden=true,4800);
}
async function api(url,data){
  const options={cache:'no-store',signal:AbortSignal.timeout(30000)};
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
  if(!loaded){
    key=place=model=null;
    text('metrics','');
    text('inspect','');
  }
}
function describe(s){
  const item=s.active;
  text('player',s.player);
  text('title',item?item.name:'我的实时选区');
  text('badge',item?'共享快照':'私有实时');
  $('badge').classList.toggle('shared',!!item);
  text('sourceInfo',item?item.ownerName+' · '+stamp(item)+' · 不随游戏更新':s.player+' · 仅自己可见');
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
    source=s;
    if(!s.paired){
      visible(false);
      show('pair');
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
    if(keep)slice();
    else{resetSlice();viewpoint('home')}
    text('metrics',result.dimension.replace(/^minecraft:/,'')+'　·　'+size(result)+'　·　'+result.blocks.length.toLocaleString('zh-CN')+' 个方块');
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
  if(working)return;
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
      if(model)$('save').disabled=false;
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
  if(working)return;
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
  }finally{working=false;if(model)$('save').disabled=false}
}
$('libraryBack').onclick=$('back').onclick=()=>switchTo(null);
const dialog=$('saveDialog');
let savingRevision;
$('save').onclick=async()=>{
  if(!model||source.active||working)return;
  savingRevision=model.revision;
  $('saveForm').querySelector('.error').textContent='';
  dialog.showModal();
  try{
    const {items}=await api('/library');
    const paths=new Set(items.flatMap(item=>item.path.map((_,i)=>item.path.slice(0,i+1).join('/'))));
    $('paths').replaceChildren(...Array.from(paths,p=>new Option(p,p)));
  }catch{$('paths').replaceChildren()}
};
$('cancelSave').onclick=()=>{if(!working)dialog.close()};
dialog.oncancel=e=>{if(working)e.preventDefault()};
formAction('saveForm',async fields=>{
  const name=fields.get('name').trim();
  const path=fields.get('path').split('/').map(x=>x.trim());
  if(!name||path.length>8||path.some(x=>!x||x.length>32))throw Error('请填写名称和有效的分级目录');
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
const inside=(path,root)=>root.every((v,i)=>v===path[i]);
function drawList(){
  text('folder',folder.join(' / ')||'全部快照');
  const rows=records.filter(item=>inside(item.path,folder)).map(item=>{
    const row=el('button'),name=el('span');
    row.className='entry';
    name.append(el('b',item.name),el('span',item.path.join(' / ')));
    row.append(name,el('span',item.ownerName),el('span',stamp(item)),el('span',size(item)));
    row.onclick=()=>switchTo(item.id);
    return row;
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
$('libraryTab').onclick=async()=>{
  if(working)return;
  stop();
  const ticket=generation;
  show('library');
  $('libraryBack').hidden=!source.active;
  text('current',source.active?'当前快照 · '+source.active.ownerName+' / '+source.active.name:'当前为我的私有实时选区');
  $('tree').replaceChildren();
  text('items','正在读取…');
  text('folder','全部快照');
  try{
    const result=await api('/library');
    if(ticket!==generation)return;
    records=result.items.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    folder=[];
    drawTree();
    drawList();
  }catch(e){if(ticket===generation)text('items',e.message)}
};
sync();
