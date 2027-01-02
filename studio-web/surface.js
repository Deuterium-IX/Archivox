import * as T from 'three';

const nextPaint=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve()));
// Minecraft UVs start at the top left. Extend the outer pixels into the gutter
// to keep mipmaps of adjacent sprites out of roof edges and window frames.
async function atlas(sprites,progress,signal){
  const count=sprites.length,side=Math.ceil(Math.sqrt(count));
  const largest=Math.max(...sprites.map(data=>{
    const header=atob(data.slice(0,32));
    return header.charCodeAt(18)*256+header.charCodeAt(19);
  }));
  const width=Math.min(largest,side<=14?256:side<=28?128:64);
  const stride=width+16;
  const canvas=document.createElement('canvas');
  canvas.width=side*stride;canvas.height=Math.ceil(count/side)*stride;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingEnabled=false;
  const regions=[];
  for(let start=0;start<count;start+=16){
    signal.throwIfAborted();
    await Promise.all(sprites.slice(start,start+16).map(async(data,i)=>{
      const index=start+i,x=index%side*stride+8,y=Math.floor(index/side)*stride+8;
      let image;
      try{
        const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
        image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
        // Animated textures are vertical film strips. Use the first frame.
        const size=image.width,frame=Math.min(size,image.height);
        const w=Math.min(width,size),h=Math.min(width,frame);
        ctx.drawImage(image,0,0,size,frame,x,y,w,h);
        const rgba=ctx.getImageData(x,y,w,h).data;
        let holes=false,blend=false;
        for(let k=3;k<rgba.length;k+=4){
          if(!rgba[k])holes=true;
          else if(rgba[k]<255)blend=true;
        }
        for(const [u,s,dx,dw] of [[0,1,-8,8],[0,size,0,w],[size-1,1,w,8]])
          for(const [v,t,dy,dh] of [[0,1,-8,8],[0,frame,0,h],[frame-1,1,h,8]])
            if(dx||dy)ctx.drawImage(image,u,v,s,t,x+dx,y+dy,dw,dh);
        regions[index]={x,y,w,h,holes,blend};
      }catch{/* A single bad sprite should not disable other models. */}
      finally{image?.close()}
    }));
    progress('解码客户端贴图',Math.min(start+16,count),count);
    if(start%64===0)await nextPaint();
  }
  const texture=new T.CanvasTexture(canvas);
  texture.flipY=false;
  texture.colorSpace=T.SRGBColorSpace;
  texture.magFilter=T.NearestFilter;
  texture.minFilter=T.NearestMipmapLinearFilter;
  texture.anisotropy=4;
  return {texture,regions};
}

function tint(id){
  // Some blocks inherit tintindex from a template without registering a color provider.
  if(/cherry_leaves|azalea_leaves/.test(id))return 0xffffff;
  if(id.includes('birch_leaves'))return 0x80a755;
  if(id.includes('spruce_leaves'))return 0x619961;
  if(id.includes('leaves')||id.includes('vine'))return 0x70a447;
  if(id.includes('water'))return 0x3f76e4;
  if(/grass|fern|sugar_cane/.test(id))return 0x91bd59;
  return 0xffffff;
}
function bake(id,model,regions,canvas){
  const vertices=[],uv=[],colors=[],indices=[];
  let blend=false,solid=model.complete&&model.faces.length===6;
  const color=new T.Color();
  for(const f of model.faces){
    const tile=regions[f.texture];
    if(!tile)return;
    const start=vertices.length/3;
    blend||=tile.blend;
    solid&&=!tile.holes&&!tile.blend&&f.positions.length===4;
    color.setHex(f.tint?tint(id):0xffffff);
    for(const [i,p] of f.positions.entries()){
      solid&&=p.every(n=>n===0||n===1);
      vertices.push(p[0]-.5,p[1]-.5,p[2]-.5);
      const [u,v]=f.uv[i];
      uv.push((tile.x+tile.w*u)/canvas.width,(tile.y+tile.h*v)/canvas.height);
      colors.push(color.r,color.g,color.b);
    }
    indices.push(start,start+1,start+2);
    if(f.positions.length===4)indices.push(start,start+2,start+3);
  }
  if(!indices.length)return;
  const geometry=new T.BufferGeometry();
  for(const [key,array,size] of [['position',vertices,3],['uv',uv,2],['color',colors,3]])
    geometry.setAttribute(key,new T.Float32BufferAttribute(array,size));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return {geometry,solid,blend,complete:model.complete};
}
export async function clientModels(revision,progress,signal){
  progress('读取客户端方块模型和贴图');
  const response=await fetch('/surface?revision='+encodeURIComponent(revision),{signal,cache:'no-store'});
  if(response.status===409)throw Error('选区已变化，请重新加载');
  if(!response.ok)return;
  const {models,textures}=await response.json();
  if(!textures.length)return;
  progress('解码客户端贴图',0,textures.length);
  const {texture,regions}=await atlas(textures,progress,signal);
  const materials=new Map(),styles=new Map();
  const dispose=()=>{
    for(const style of styles.values())style.geometry.dispose();
    for(const material of materials.values())material.dispose();
    texture.dispose();
  };
  try{
    signal.throwIfAborted();
    for(const [state,model] of Object.entries(models)){
      const style=bake(state,model,regions,texture.image);
      if(!style)continue;
      const light=/^(?:minecraft:)?(?:glowstone|sea_lantern|lantern|soul_lantern)(?:\[|$)/.test(state)?15:model.light;
      const key=style.blend+':'+light;
      if(!materials.has(key)){
        const material=new T.MeshLambertMaterial({map:texture,vertexColors:true,
          alphaTest:style.blend?.02:.45,transparent:style.blend,depthWrite:!style.blend,
          side:style.blend?T.DoubleSide:T.FrontSide});
        if(light>0){
          material.emissiveMap=texture;
          material.emissive.setHex(0xffe9c0);
          material.emissiveIntensity=light/18;
        }
        materials.set(key,material);
      }
      style.material=materials.get(key);
      styles.set(state,style);
    }
    return {styles,dispose};
  }catch(e){dispose();throw e}
}
