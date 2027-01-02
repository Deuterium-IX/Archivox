import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {localAddress} from './map-session.mjs';
import {file,scope} from './map-config.mjs';

const hash=body=>createHash('sha256').update(JSON.stringify(body)).digest('hex');
const same=(a,b)=>a.dimension===b.dimension&&JSON.stringify([a.min,a.max])===JSON.stringify([b.min,b.max]);
const validID=id=>typeof id==='string'&&/^[0-9a-f-]{36}$/i.test(id);
const modes=['fast','dynamic','cinematic'];
const messages=[
  [/material revision conflict/i,'材料偏好已在另一处更改，请重新读取方块目录'],
  [/material disabled/i,'该材料已被停用，请检查方块与模组设置'],
  [/material|registered block/i,'服务器无法识别该材料，请重新扫描客户端并确认服务端已安装'],
  [/nothing to undo|nothing to redo|stack top/i,'当前版本没有可执行的历史操作，请刷新施工历史'],
  [/conflict at|unexpected block|occupied by/i,'现场方块或占用情况已改变，已停止操作，请检查现场'],
  [/region lease|matching snapshot/i,'请先锁定当前共享快照'],
  [/history|journal/i,'施工历史已改变或不可用，请重新打开历史'],
  [/lease missing|lease expired/i,'编辑锁已过期，请重新开始编辑'],
  [/region locked|lease required/i,'区域已锁定，请先结束编辑或等待对方释放'],
  [/owner/i,'仅创建者或在线 OP 可编辑和删除'],
  [/version/i,'快照已更新，请重新打开选区库后再试'],
  [/expired|unauthorized|revoked|invalid token|invalid session/i,'配对已失效，请重新配对'],
  [/offline|not online|must be online|不在线/i,'请使用配对角色进入服务器'],
  [/duplicate|already exists|already used/i,'该目录已有同名选区，请换一个名称'],
  [/not loaded|unloaded/i,'请靠近选区，等待区块载入'],
  [/limit|too large|128 chunks/i,'选区过大，请缩小范围'],
  [/changed|mismatch|已变化/i,'选区已变化，请重新核对'],
  [/not found|missing snapshot/i,'未找到共享快照'],
  [/selection|corners|cuboid|wand|木斧/i,'在游戏中输入 /axmap wand，再用木斧选择两个对角'],
];
class Problem extends Error{
  constructor(message,auth=false){super(message);this.auth=auth}
}
function protect(value,decode=false){
  if(process.platform!=='win32')return value;
  const expr=decode?'[Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($s),$null,0)':'[Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($s),$null,0)';
  const command="$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$s=[Console]::In.ReadToEnd();$b="+expr+";[Console]::Write("+(decode?'[Text.Encoding]::UTF8.GetString($b)':'[Convert]::ToBase64String($b)')+")";
  const result=spawnSync(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-Command',command],{input:value,encoding:'utf8',windowsHide:true,timeout:10000});
  if(result.status!==0||!result.stdout)throw new Problem('无法访问当前系统用户的配对凭据',true);
  return result.stdout;
}
async function store(path,data){
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  const tmp=path+'.'+randomUUID();
  await writeFile(tmp,JSON.stringify(data),{mode:0o600});
  await rename(tmp,path);
}
async function api(origin,route,body,token){
  const headers={'Content-Type':'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  let r,result;
  try{
    r=await fetch(origin+'/map/'+route,{method:'POST',redirect:'error',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(['undo','redo'].includes(route)?140000:90000)});
    result=await r.json();
  }catch{throw new Problem('暂时无法连接地图服务，请检查服务器和桥接地址')}
  if(!r.ok||result.error){
    if(route==='pair')throw new Problem('配对失败，请检查游戏 ID 并使用新配对码');
    if([401,403].includes(r.status))throw new Problem('配对已失效，请重新配对',true);
    const msg=messages.find(([re])=>re.test(result.error))?.[1];
    throw new Problem(msg||'服务器未能完成操作，请检查选区和目录名称',msg?.includes('配对已失效'));
  }
  const normalize=v=>v?.id?{...v,ownerName:v.ownerName||v.player,ownerUuid:v.ownerUuid||v.uuid}:v;
  if(result.items)return {items:result.items.map(normalize)};
  return normalize(result);
}
export async function personal(cfg,{home=dirname(file),call=api}={}){
  const origin=cfg.server==='local'?await localAddress():cfg.server;
  const profile=join(home,'archivox-map',scope({origin})+'.json');
  let auth,active=null,data,revision,timer,closed=false,task,epoch=0,blocked=false,lastCheck=0;
  let status={paired:false,message:'请先验证游戏身份'};
  const invoke=(route,args={})=>call(origin,route,args,auth.token);
  let leaseId,animation='dynamic';
  const viewLock=l=>l?{holder:l.holder,mine:!!l.mine,expiresAt:l.expiresAt}:null;
  const managed=item=>({...item,lock:viewLock(item.lock),canManage:!!auth&&(item.canManage===true||item.ownerUuid===auth.uuid)});
  function labels({name,path}){
    const ok=(s,len)=>typeof s==='string'&&s.trim()&&s.length<=len&&!/[\x00-\x1f/\\]/.test(s);
    if(!ok(name,64)||!Array.isArray(path)||!path.length||path.length>8||!path.every(s=>ok(s,32)))throw new Problem('请填写名称和 1 至 8 级目录');
    return {name:name.trim(),path:path.map(s=>s.trim())};
  }
  async function persist(){
    await store(profile,{...auth,token:protect(auth.token),activeId:active?.id||null,animation});
  }
  function clear(){
    if(!auth||!active)leaseId=null;
    epoch++;data=null;revision=null;lastCheck=0;
    status={paired:!!auth,player:auth?.player,active,holding:!!leaseId,lock:active?.lock,message:auth?'同步选区中':'请先验证游戏身份'};
  }
  const selection=()=>active?{id:active.id}:{};
  async function update(){
    if(!auth||closed)return;
    const version=epoch;
    try{
      if(data&&Date.now()-lastCheck<(active?2500:3000))return;
      const info=await invoke('live',selection());
      if(version!==epoch)return;
      if(!active&&info.uuid!==auth.uuid)throw new Problem('身份不匹配，请重新配对',true);
      if(active&&info.id!==active.id)throw new Problem('共享快照不匹配');
      if(active){
        active=managed(info);
        leaseId=info.lock?.mine?info.lock.leaseId:null;
      }
      if(!active||!data||info.version!==data.snapshotVersion){
        const scan=await invoke('scan',selection());
        if(version!==epoch)return;
        if(active&&(info.version!==scan.version||(scan.id&&scan.id!==active.id)))throw new Problem('快照已更新，正在重读');
        if(!same(info,scan)||!Array.isArray(scan.blocks))throw new Problem('选区发生变化，正在重读');
        if(!active&&!same(info,await invoke('live')))throw new Problem('选区已变化，正在重读');
        if(version!==epoch)return;
        const {min,max,dimension}=scan;
        const next={min,max,dimension,blocks:scan.blocks,player:active?.ownerName||auth.player,
          viewer:auth.player,owner:active?.ownerName||auth.player,
          selectionName:active?.name||'我的实时选区',folders:active?.path||[],
          snapshotVersion:active?.version,updatedAt:active?.updatedAt||active?.createdAt,
          snapshot:active?.id||null,mode:active?'snapshot':'live'};
        revision=hash([origin,auth.uuid,next]);data={...next,revision};
      }
      lastCheck=Date.now();
      status={paired:true,player:auth.player,revision,checked:lastCheck,active,holding:!!leaseId,lock:active?.lock,
        message:active?'共享快照 · 施工后自动刷新':'我的实时选区',min:data.min,max:data.max,dimension:data.dimension};
    }catch(e){
      if(version!==epoch)return;
      if(e.auth){auth=null;active=null}
      clear();status.message=e instanceof Problem?e.message:'选区不可用，请稍后重试';
    }
  }
  const tick=()=>task??=(update().finally(()=>{task=null}));
  async function loop(){await tick();if(!closed)timer=setTimeout(loop,1250).unref()}
  async function operation(route,body={}){
    const writing=!['library','compare','history','materials'].includes(route);
    if(blocked)throw new Problem('正在处理，请稍候');
    if(writing)blocked=true;
    const session=auth;
    try{
      if(leaseId&&['pair','switch'].includes(route))throw new Problem('请先结束编辑，再切换选区或换号');
      if(route==='pair'){
        const code=String(body.code||'').trim().toLowerCase(),player=String(body.player||cfg.player||'').trim();
        if(!/^[0-9a-f]{12}$/.test(code)||!/^[a-zA-Z0-9_]{0,16}$/.test(player))throw new Problem('请检查游戏 ID 和 12 位配对码');
        if(cfg.player&&player.toLowerCase()!==cfg.player.toLowerCase())throw new Problem('此 ID 与本地插件指定的玩家不同，请先修改插件配置');
        const a=await call(origin,'pair',player?{code,player}:{code});
        if(!a.player||!a.uuid||!a.token)throw new Problem('服务器未完成配对');
        auth={player:a.player,uuid:a.uuid,token:a.token};active=null;clear();
        await persist();void tick();return {ok:true,player:auth.player};
      }
      if(!auth)throw new Problem('请先在游戏中配对');
      if(route==='materials'||route==='material-policy'){
        if(route==='materials')return await invoke('materials',{});
        const {mod,block,revision,enabled}=body;
        if(typeof revision!=='string'||typeof enabled!=='boolean'||!!mod===!!block||typeof (mod||block)!=='string')
          throw new Problem('请选择模组或方块');
        const saved=await invoke('materials',{revision,enabled,...(mod?{mod}:{block})});
        return {revision:saved.revision};
      }
      if(['lock','renew','unlock'].includes(route)){
        if(!active)throw new Problem('请先保存实时选区，再从选区库打开快照');
        if(route==='lock'&&(!revision||revision!==body.revision||!active.version))throw new Problem('请先核对当前快照');
        if(route!=='lock'&&!leaseId)throw new Problem('编辑锁已过期，请重新开始编辑');
        const args=route==='lock'?{id:active.id,version:active.version}:{leaseId};
        const result=await invoke(route,args);
        epoch++;
        leaseId=route==='unlock'?null:result.leaseId;
        const lock=leaseId?viewLock(result):null;
        active={...active,lock};
        status={...status,active,holding:!!leaseId,lock};
        return {ok:true};
      }
      if(['history','compare','animation','undo','redo'].includes(route)){
        const {id,revision,from,to}=body;
        if(!active||id!==active.id)throw new Problem('请先从选区库打开对应快照');
        if(route==='history')return {...await invoke(route,{id}),animation};
        if(route==='compare'){
          if(![from,to].every(n=>Number.isSafeInteger(n)&&n>=0)||!validID(revision))throw new Problem('请选择有效版本');
          return await invoke(route,{id,revision,from,to});
        }
        if(!leaseId||!status.lock?.mine)throw new Problem('请先锁定当前共享快照');
        if(!modes.includes(body.animation))throw new Problem('请选择施工模式');
        if(route==='animation'){
          animation=body.animation;
          await persist();
          return {ok:true};
        }
        if(!validID(revision))throw new Problem('请重新打开施工历史');
        await invoke('renew',{leaseId});
        const result=await invoke(route,{id,revision,animation:body.animation});
        lastCheck=0;
        void tick();
        if(result.historyError)throw new Problem('方块已修改，但历史写入失败。请核查服务器日志，切勿重复操作');
        return {ok:true};
      }
      if(route==='library'){
        const list=await invoke('list');
        if(auth!==session)throw new Problem('游戏账号已变更，请重新打开选区库');
        return {items:list.items.map(managed)};
      }
      if(route==='switch'){
        const id=body.id;
        if(id!==null&&!validID(id))throw new Problem('无效的共享选区');
        const next=id===null?null:await invoke('live',{id});
        if(id!==null&&next.id!==id)throw new Problem('共享选区不可用');
        active=next?managed(next):null;clear();await persist();void tick();return {ok:true};
      }
      if(route==='save'){
        if(active||!data||!revision||body.revision!==revision)throw new Problem('请先返回我的实时选区并核对范围');
        const {min,max,dimension}=data;
        return await invoke('save',{...labels(body),min,max,dimension});
      }
      if(['edit','refresh','delete'].includes(route)){
        const {id,version}=body;
        if(!validID(id)||typeof version!=='string'||!version)throw new Problem('请重新打开选区库或更新服务器桥接');
        const item=managed(await invoke('live',{id}));
        if(route!=='refresh'&&!item.canManage)throw new Problem('仅创建者或在线 OP 可编辑和删除');
        if(item.version!==version)throw new Problem('快照已更新，请重新打开选区库后再试');
        const args={id,version};
        if(route==='edit')Object.assign(args,labels(body),{replace:body.replace===true});
        const result=await invoke(route,args);
        if(active?.id===id){
          active=route==='delete'?null:managed(result);
          clear();
          if(!active)await persist();
          void tick();
        }
        return {ok:true};
      }
      throw new Problem('无效请求');
    }catch(e){
      if(e.auth&&auth===session){auth=null;active=null;clear()}
      if(e.message.includes('编辑锁已过期')){leaseId=null;clear();void tick()}
      throw new Error(e instanceof Problem?e.message:'操作失败，请检查连接后重试');
    }finally{if(writing)blocked=false}
  }
  try{
    const a=JSON.parse(await readFile(profile,'utf8'));
    if(!cfg.player||cfg.player.toLowerCase()===a.player.toLowerCase()){
      auth={player:a.player,uuid:a.uuid,token:protect(a.token,true)};
      if(modes.includes(a.animation))animation=a.animation;
      if(validID(a.activeId))active={id:a.activeId,name:'共享快照',ownerName:'待同步'};
      clear();
    }
  }catch(e){if(e.code!=='ENOENT')status.message='请重新配对游戏账号'}
  return {start:loop,close(){closed=true;clearTimeout(timer)},operation,status:()=>status,
    tick,get:k=>k==='source'?data:null};
}

// Only the separately authorized construction worker can attach a player
// credential. Never return these headers via MCP, HTTP responses or logs.
export async function mapEditHeaders(cfg,origin,home=dirname(file)){
  if((cfg.server==='local'?await localAddress():cfg.server)!==origin)throw Error('施工服务器与选区服务器不一致');
  const profile=join(home,'archivox-map',scope({origin})+'.json');
  const a=JSON.parse(await readFile(profile,'utf8'));
  if(!validID(a.activeId)||cfg.player&&cfg.player.toLowerCase()!==a.player.toLowerCase())
    throw Error('请从选区库打开快照，并点击「与 Agent 编辑此区域」');
  const token=protect(a.token,true);
  const item=await api(origin,'live',{id:a.activeId},token);
  if(!item.lock?.mine||item.id!==a.activeId)throw Error('请先锁定当前共享快照');
  return {headers:{'X-Archivox-Player':'Bearer '+token,'X-Archivox-Snapshot':a.activeId},
    animation:modes.includes(a.animation)?a.animation:'dynamic'};
}
