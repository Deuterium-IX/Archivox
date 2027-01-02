import * as T from 'three';
import {OrbitControls} from '/orbit.js';
import {clientModels} from './surface.js';

const palette=[
  [/:water$/,0x397eaa],[/snow|white_concrete/,0xedece7],[/orange_terracotta/,0xc77c44],
  [/lime_concrete/,0x7dff31],[/red_concrete/,0xff1605],[/framed_slope/,0x353844],
  [/glowstone|lantern|light_block/,0xffce68],[/leaves/,0x50703e],[/grass_block/,0x96a681],
  [/chain|black|deepslate/,0x363945],[/light_blue/,0x56c9f1],[/blue/,0x1b55ce],[/red_/,0xbb2239],
  [/yellow|gold/,0xf8b638],[/purple|magenta/,0xa248c2],[/cyan|green/,0x169c98],
  [/glass|window/,0x9bc8dc],[/dark_oak|spruce/,0x533321],[/oak|log|chest|shelf|wood|fence/,0x8b6040],
  [/sandstone/,0xe8ce96],[/stone|iron|metal/,0x848688],[/brick/,0x995a47],[/quartz|white/,0xf5eddd]
];
function style(state){
  const id=state.split('[')[0];
  const glow=/glowstone|lantern|light_block/.test(id);
  const glass=/glass|window/.test(id);
  const color=new T.Color(palette.find(([re])=>re.test(id))?.[1]??0xa8977d);
  const top=/half=top|type=top/.test(state);
  let parts=[[0,0,0,1,1,1]];
  if(/_stairs/.test(id)){
    const local={north:[0,-1],south:[0,1],east:[1,0],west:[-1,0]};
    const [x,z]=local[state.match(/facing=(\w+)/)?.[1]]||local.north;
    parts=[[0,top?.25:-.25,0,1,.5,1],[x*.25,top?-.25:.25,z*.25,x?.5:1,.5,z?.5:1]];
  }else if(id.endsWith('_slab')&&!state.includes('type=double'))parts=[[0,top?.25:-.25,0,1,.5,1]];
  else if(id.endsWith(':chain'))parts=[[0,0,0,.18,1,.18]];
  else if(id.endsWith(':lantern'))parts=[[0,0,0,.62,.8,.62]];
  else if(/_pane|_bars|_fence/.test(id)){
    const ns=/north=true|south=true/.test(state),ew=/east=true|west=true/.test(state);
    parts=ns&&ew?[[0,0,0,.2,1,1],[0,0,0,1,1,.2]]:[[0,0,0,ew?1:.2,1,ns?1:.2]];
  }
  return {parts,color,group:glow?2:glass?1:0};
}
export function scene(element,onHit,onSelect){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(1.6,window.devicePixelRatio));
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const canvas=renderer.domElement;
  element.append(canvas);
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(37,1,.06,1600);
  const controls=new OrbitControls(camera,canvas);
  controls.enableDamping=false;
  controls.maxPolarAngle=Math.PI*.96;
  controls.minDistance=.1;
  controls.zoomToCursor=true;
  const sun=new T.DirectionalLight(0xfff4df,2.1);
  sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.bias=-.00024;
  sun.shadow.normalBias=.042;
  const sky=new T.HemisphereLight(0xf9ffff,0xd8c4b7,1.64);
  const fill=new T.DirectionalLight(0xdfecff,.58);
  fill.position.set(-1,.25,.5);
  scene.add(sky,sun,sun.target,fill);
  const box=new T.BoxGeometry(1,1,1);
  const materials=[new T.MeshStandardMaterial({roughness:.94}),new T.MeshBasicMaterial({transparent:true,opacity:.66,depthWrite:false}),new T.MeshBasicMaterial()];
  const matrix=new T.Matrix4(),tone=new T.Color(),selection=new T.Box3();
  const outline=new T.Box3Helper(selection,0x188574);
  outline.visible=false;
  scene.add(outline);
  let origin,grids,meshes=[],groups,span,sz,model,drag,mode='home',pick=false,low,high;
  const center=new T.Vector3(),offset=new T.Vector3(),ray=new T.Raycaster();
  let pending=false,facade,room;
  function draw(){
    if(pending)return;
    pending=true;
    requestAnimationFrame(()=>{pending=false;renderer.render(scene,camera)});
  }
  controls.addEventListener('change',draw);
  function resize(){
    if(!element.clientWidth||!element.clientHeight)return;
    renderer.setSize(element.clientWidth,element.clientHeight);
    camera.aspect=element.clientWidth/element.clientHeight;
    camera.updateProjectionMatrix();
    draw();
  }
  new ResizeObserver(resize).observe(element);
  function position(which){
    if(!origin)return;
    mode=which;
    const dist=2.04*Math.max(sz.y,sz.z*.76,sz.x*.91/Math.min(1,camera.aspect));
    const target=center.clone();
    camera.up.set(0,1,0);
    if(model.alpine&&mode!=='top'){
      target.set(-95,89,-73).sub(offset);
      camera.position.set(-408,274,-198).sub(offset);
      if(mode==='front')camera.position.set(-315,123,-73).sub(offset);
      if(mode==='inside'){
        camera.position.set(-156,72,-73).sub(offset);
        target.set(-100,79,-73).sub(offset);
      }
    }else if(mode==='inside'&&room){
      camera.position.copy(room);
      target.copy(room).addScaledVector(facade,-12);
      target.y+=1.3;
    }else if(mode==='inside'){
      const z=low.z+Math.max(1,sz.z*.215);
      camera.position.set(center.x,low.y+3,z);
      target.set(center.x,low.y+5,z+11);
    }else if(mode==='top'){
      camera.up.set(0,0,-1);
      camera.position.copy(target).add(new T.Vector3(0,Math.max(sz.z,sz.x/camera.aspect)*1.85,.001));
    }else if(facade&&mode==='front'){
      // A closer view of the entrance; the perspective preset fits the full selection.
      const width=facade.x?sz.z:sz.x;
      target.y=room?room.y+Math.min(5,sz.y*.08):center.y;
      camera.position.copy(target).addScaledVector(facade,Math.max(sz.y*1.18,width*.76/camera.aspect));
      camera.position.y-=sz.y*.035;
    }else if(facade){
      const side=facade.clone().cross(camera.up);
      const eye=facade.clone().addScaledVector(side,.54).add(new T.Vector3(0,.42,0)).normalize();
      const width=facade.x?sz.z:sz.x,depth=facade.x?sz.x:sz.z;
      const radius=Math.max(1.9*sz.y+.5*depth,2.02*(width+.45*depth)/camera.aspect);
      target.y-=sz.y*.08;
      camera.position.copy(target).addScaledVector(eye,radius);
    }else if(mode==='front'){
      camera.position.copy(target).add(new T.Vector3(0,0,-dist-sz.z*.23));
    }else{
      target.y-=sz.y*.09;
      camera.position.copy(target).add(new T.Vector3(.56,.29,-.82).normalize().multiplyScalar(dist+sz.z*.26));
    }
    controls.target.copy(target);
    controls.update();
    draw();
  }
  let route;
  function trace(points){
    if(route){scene.remove(route);route.geometry.dispose();route.material.dispose();route=null}
    if(points?.length){
      const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3().fromArray(p).sub(offset).add(new T.Vector3(0,1,0))));
      route=new T.Mesh(new T.TubeGeometry(curve,points.length*3,.45,6,false),new T.MeshBasicMaterial({color:0xff4400,depthTest:false}));
      route.renderOrder=5;scene.add(route);
    }
    draw();
  }
  let atlas,loading;
  async function prepare(data,keep,progress){
    const current=loading=new AbortController();
    let next;
    try{
      next=await clientModels(data.revision,progress,current.signal);
    }catch(e){
      if(current.signal.aborted||e.message?.includes('选区已变化'))throw e;
      console.warn('客户端资源不可用，使用简化模型',e);
    }
    progress('生成三维选区');
    await new Promise(resolve=>requestAnimationFrame(resolve));
    if(current.signal.aborted){next?.dispose();return}
    const result=install(data,keep,next);
    progress('绘制三维选区',result.total,result.total);
    await new Promise(resolve=>requestAnimationFrame(resolve));
    return result;
  }
  function load(data,keepCamera=false,progress){
    loading?.abort();
    if(progress&&data.revision)return prepare(data,keepCamera,progress);
    return install(data,keepCamera);
  }
  function install(data,keepCamera,next){
    trace();
    model=data;
    for(const mesh of meshes){scene.remove(mesh);mesh.dispose()}
    atlas?.dispose();
    atlas=next;
    if(grids){scene.remove(grids);grids.dispose()}
    origin=data.min;
    offset.fromArray(origin);
    low=new T.Vector3(Infinity,Infinity,Infinity);
    high=new T.Vector3(-Infinity,-Infinity,-Infinity);
    groups=[[],[],[]];
    const styles=new Map(),batches=new Map();
    let textured=0,total=0;
    const simplified=new Map();
    const dx=data.max[0]-origin[0]+3,dz=data.max[2]-origin[2]+3;
    const stride=dx*dz;
    const volume=stride*(data.max[1]-origin[1]+3);
    const filled=atlas&&volume>0&&volume<16000000?new Uint8Array(volume):null;
    const slot=(x,y,z)=>x-origin[0]+1+(z-origin[2]+1)*dx+(y-origin[1]+1)*stride;
    const p=new T.Vector3();
    for(const row of data.blocks){
      const [x,y,z,state]=row;
      if(state==='minecraft:air')continue;
      p.set(x,y,z).sub(offset);
      high.max(p);low.min(p);
      total++;
      const baked=atlas?.styles.get(state);
      if(!baked?.complete){
        const id=state.split('[')[0];
        simplified.set(id,(simplified.get(id)||0)+1);
      }
      if(baked){
        if(baked.complete)textured++;
        if(!batches.has(baked))batches.set(baked,[]);
        const index=slot(x,y,z);
        if(filled&&baked.solid)filled[index]=1;
        batches.get(baked).push({row,index});
        continue;
      }
      if(!styles.has(state))styles.set(state,style(state));
      const {parts,color,group}=styles.get(state);
      for(const part of parts)groups[group].push({row,part,color});
    }
    if(!Number.isFinite(low.x)){low.set(0,0,0);high.fromArray(data.max).sub(offset)}
    center.addVectors(high,low).multiplyScalar(.5);
    sz=high.clone().sub(low).addScalar(1);
    facade=room=null;
    if(atlas&&filled){
      // Look back down the main flight of stairs when a direction dominates.
      const votes={east:0,west:0,north:0,south:0};
      for(const [state,style] of atlas.styles){
        const match=/_stairs\[.*?facing=(north|south|east|west)/.exec(state);
        if(match&&!state.includes('half=top'))votes[match[1]]+=batches.get(style)?.length||0;
      }
      const [dir,count]=Object.entries(votes).sort((a,b)=>b[1]-a[1])[0];
      const strong=count>=6&&count>Object.values(votes).reduce((a,b)=>a+b,0)*.6;
      const outward={west:[1,0,0],east:[-1,0,0],north:[0,0,1],south:[0,0,-1]};
      facade=new T.Vector3(...outward[strong?dir:sz.z>sz.x?'west':'south']);
      // Seek a roofed, walkable floor with headroom and a clear sightline.
      let best=-Infinity;
      const step=facade.x+dx*facade.z;
      for(const [x,y,z,id] of data.blocks){
        if(!/planks|polished_|parquet|smooth_stone|wicker|tatami|mosaic|tiles$/.test(id))continue;
        const px=x-origin[0],py=y-origin[1],pz=z-origin[2];
        const lateral=Math.abs(facade.x?pz-center.z:px-center.x);
        if(lateral>sz.length()*.12)continue;
        const k=slot(x,y,z);
        if(!filled[k])continue;
        let h=1;
        while(h<25&&y+h<=data.max[1]&&!filled[k+stride*h])h++;
        if(h<4||!filled[k+stride*h])continue;
        let depth=0;
        while(depth<24&&!filled[k+stride*2-depth*step]&&!filled[k+stride-depth*step])depth++;
        if(depth<5)continue;
        const score=Math.min(depth,16)+Math.min(h,12)*1.4-lateral*2-.36*Math.abs(px-center.x)-.36*Math.abs(pz-center.z)-.4*Math.abs(py-center.y);
        if(score>best){best=score;room=new T.Vector3(px,py+2.12,pz)}
      }
    }
    span=Math.max(8,sz.x,sz.y,sz.z);
    grids=new T.GridHelper(Math.ceil(span*3/4)*4,Math.ceil(span*3/4),0x87a097,0x87a097);
    grids.position.copy(center);grids.position.y=low.y-.52;
    grids.material.transparent=true;grids.material.opacity=.34;
    scene.add(grids);
    meshes=groups.map((g,i)=>{
      const mesh=new T.InstancedMesh(box,materials[i],Math.max(1,g.length));
      mesh.castShadow=i===0;
      mesh.receiveShadow=i===0;
      scene.add(mesh);return mesh;
    });
    for(const [baked,g] of batches){
      if(filled&&baked.solid)for(const item of g){
        const k=item.index;
        item.hidden=filled[k-1]&&filled[k+1]&&filled[k-dx]&&filled[k+dx]&&filled[k-stride]&&filled[k+stride];
      }
      const mesh=new T.InstancedMesh(baked.geometry,baked.material,g.length);
      mesh.castShadow=!baked.blend;
      mesh.receiveShadow=!baked.blend;
      mesh.userData.client=true;
      groups.push(g);meshes.push(mesh);scene.add(mesh);
    }
    sun.position.copy(center).add(new T.Vector3(-1,1.5,-1).multiplyScalar(span));
    sun.target.position.copy(center);
    Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:.1,far:span*4});
    sun.shadow.camera.updateProjectionMatrix();
    selection.makeEmpty();outline.visible=false;
    slice(1,Infinity);
    if(!keepCamera)position('home');
    return {size:sz.toArray(),height:high.y+origin[1],textured,total,fallback:total-textured,
      simplified:[...simplified].sort((a,b)=>b[1]-a[1]).slice(0,12)};
  }
  function slice(axis,max){
    for(const [idx,mesh] of meshes.entries()){
      let n=0;
      mesh.userData.lookup=[];
      for(const {row,part,color,hidden} of groups[idx]){
        if(row[axis]>max||hidden&&row[axis]!==max)continue;
        if(mesh.userData.client){
          matrix.makeTranslation(row[0]-origin[0],row[1]-origin[1],row[2]-origin[2]);
          mesh.setMatrixAt(n++,matrix);
          mesh.userData.lookup.push(row);
          continue;
        }
        const [x,y,z]=row,[dx,dy,dz,w,h,d]=part;
        matrix.makeScale(w,h,d).setPosition(x-origin[0]+dx,y-origin[1]+dy,z-origin[2]+dz);
        tone.copy(color).multiplyScalar(.972+.028*Math.sin(87*x+3*y-33*z));
        mesh.setMatrixAt(n,matrix);mesh.setColorAt(n,tone);
        mesh.userData.lookup.push(row);n++;
      }
      mesh.count=n;
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
      mesh.boundingSphere=null;
    }
    draw();
  }
  function night(on){
    sun.intensity=on?.45:2.1;
    sky.intensity=on?.37:1.64;
    sky.color.set(on?0x7d9bd3:0xf9ffff);
    sun.color.set(on?0x8cb2ee:0xfff4df);
    fill.intensity=on?.13:.58;
    draw();
  }
  function pixel(e){
    const r=canvas.getBoundingClientRect();
    ray.setFromCamera({x:(e.clientX-r.left)*2/r.width-1,y:1-(e.clientY-r.top)*2/r.height},camera);
  }
  function floor(e){
    pixel(e);
    const hit=ray.ray.intersectPlane(new T.Plane(new T.Vector3(0,1,0),-low.y),new T.Vector3());
    return hit?.round();
  }
  function bounds(a,b){
    const min=a.clone().min(b).max(low).min(high);
    const max=a.clone().max(b).min(high).max(low);
    min.y=0;max.y=model.max[1]-origin[1];
    selection.set(min.clone().addScalar(-.5),max.clone().addScalar(.5));
    outline.visible=true;
    draw();return [min.add(offset).toArray(),max.add(offset).toArray()];
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!origin)return;
    if(pick)canvas.setPointerCapture(e.pointerId);
    drag=pick?floor(e):[e.clientX,e.clientY];
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag||!pick)return;
    const b=floor(e);
    if(b)bounds(drag,b);
  });
  canvas.addEventListener('pointercancel',()=>{drag=null});
  canvas.addEventListener('pointerup',e=>{
    if(!drag)return;
    if(pick){
      const b=floor(e);
      if(b)onSelect(...bounds(drag,b));
    }else if(Math.abs(e.clientX-drag[0])+Math.abs(e.clientY-drag[1])<4){
      pixel(e);
      const hit=ray.intersectObjects(meshes,false)[0];
      if(hit)onHit(hit.object.userData.lookup[hit.instanceId]);
    }
    drag=null;
  });
  window.addEventListener('keydown',e=>{
    if(!origin||!canvas.clientWidth||e.target.closest('input,textarea,select,dialog')||e.ctrlKey||e.metaKey||e.altKey)return;
    const forward=camera.getWorldDirection(new T.Vector3());
    const right=forward.clone().cross(camera.up).normalize();
    const move={w:forward,s:forward.clone().negate(),a:right.clone().negate(),d:right,q:new T.Vector3(0,-1,0),e:new T.Vector3(0,1,0)}[e.key.toLowerCase()];
    if(!move)return;
    move.multiplyScalar(e.shiftKey?3:.5);
    camera.position.add(move);controls.target.add(move);controls.update();draw();
  });
  resize();
  function mark(region){
    outline.visible=!!region&&!!origin;
    if(outline.visible)selection.set(new T.Vector3().fromArray(region.min).sub(offset).addScalar(-.5),new T.Vector3().fromArray(region.max).sub(offset).addScalar(.5));
    draw();
  }
  return {trace,load,position,slice,night,mark,select(active){pick=active;drag=null;controls.enabled=!active;canvas.style.cursor=active?'crosshair':'grab';if(active)position('top')}};
}
