"""Blender 4.5+ offline renderer for an Archivox snapshot. See README.md."""
import argparse
import json
import hashlib
import sys
import tempfile
from pathlib import Path
from math import radians
from mathutils import Vector
import bpy

sys.path.insert(0,str(Path(__file__).resolve().parent))
from models import Library, mesh_data

parser=argparse.ArgumentParser()
parser.add_argument('--input',type=Path,required=True)
parser.add_argument('--jar',type=Path,required=True)
parser.add_argument('--mods',type=Path)
parser.add_argument('--preset',choices=['cathedral','cathedral2','alpine'],default='cathedral')
parser.add_argument('--angles',type=Path)
parser.add_argument('--out',type=Path,required=True)
parser.add_argument('--origin',nargs=3,type=int,default=[0,0,0])
parser.add_argument('--size',type=int,default=2560)
parser.add_argument('--samples',type=int,default=32)
parser.add_argument('--views',nargs='+',default=['cover','nave'])
parser.add_argument('--cpu',action='store_true')
parser.add_argument('--gpu-denoise',action='store_true')
parser.add_argument('--save',action='store_true')
parser.add_argument('--pose',nargs=7,type=float)
args=parser.parse_args(sys.argv[sys.argv.index('--')+1:])
if not 128 <= args.size <= 8192 or not 1 <= args.samples <= 2048:
    parser.error("Size 128..8192, samples 1..2048")
for item in args.views:
    if not item.isascii() or not item.isalnum():parser.error("Invalid view name")
args.out=args.out.resolve()
args.out.mkdir(parents=True,exist_ok=True)
lib=Library(args.jar,args.mods)
source=args.input.read_bytes()
site=json.loads(source.decode('utf-8-sig'))
rows=site['blocks']
origin=site.get('origin',args.origin)
alpine=args.preset=='alpine'
if alpine:
    from alpine import alpine_poses, edge_fog
    if not args.angles: parser.error('Provide Minecraft camera list via --angles')
    angles=json.loads(args.angles.read_text(encoding='utf-8-sig'))
    bounds=[(min(p[i] for p in rows)-origin[i],max(p[i] for p in rows)+1-origin[i]) for i in (0,2)]
print('Reading',len(rows),'blocks at',origin,flush=True)
groups=mesh_data(rows,lib,origin)
print('Unmodeled materials:',sorted(lib.fallback),flush=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=args.samples
scene.cycles.use_denoising=True
scene.cycles.use_adaptive_sampling=True
scene.cycles.adaptive_threshold=0.04
scene.cycles.adaptive_min_samples=min(5,args.samples)
scene.cycles.max_bounces=5
scene.cycles.diffuse_bounces=3
scene.cycles.glossy_bounces=2
scene.cycles.transparent_max_bounces=16
scene.cycles.sample_clamp_indirect=8
scene.cycles.use_light_tree=True
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGB'
scene.render.use_persistent_data=True
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
if not args.cpu:
    pref=bpy.context.preferences.addons['cycles'].preferences
    for typ in ['OPTIX','CUDA','HIP','METAL']:
        try:
            pref.compute_device_type=typ
            pref.refresh_devices()
            if any(d.type==typ for d in pref.devices):
                for d in pref.devices:d.use=d.type==typ
                scene.cycles.device='GPU'
                if alpine:scene.cycles.tile_size=1024
                if args.gpu_denoise and typ=='OPTIX':scene.cycles.denoiser='OPTIX'
                print('Cycles',typ,flush=True)
                break
        except TypeError:pass

def add(name,data):
    obj=bpy.data.objects.new(name,data)
    scene.collection.objects.link(obj)
    return obj

def V(x,y,z):
    return Vector((x,-z,y))

def material(path,folder):
    name=path.split('/')[-1]
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    nt=mat.node_tree
    link=nt.links.new
    def node(kind,x,y):
        n=nt.nodes.new('ShaderNode'+kind)
        n.location=(x,y)
        return n
    nt.nodes.clear()
    out=node('OutputMaterial',480,0)
    local=Path(folder)/(hashlib.sha256(path.encode()).hexdigest()[:20]+'.png')
    local.write_bytes(lib.resource('textures',path,'png'))
    img=bpy.data.images.load(str(local))
    # Some animated blocks use a vertical sprite strip. Display frame zero.
    w,h=img.size
    if h>w and h%w==0:
        px=list(img.pixels)[-w*w*4:]
        img.scale(w,w)
        img.pixels=px
        img.update()
    img.pack()
    tex=node('TexImage',-850,100)
    tex.image=img
    tex.interpolation='Closest'
    color=tex.outputs['Color']
    if name in ('grass_block_top','water_still') or 'leaves' in name:
        tint=node('MixRGB',-570,140)
        tint.blend_type='MULTIPLY'
        tint.inputs[0].default_value=1
        tint.inputs[2].default_value={'grass_block_top':(.40,.76,.18,1),'water_still':(.09,.38,.74,1)}.get(name,(.27,.59,.105,1))
        link(color,tint.inputs[1])
        color=tint.outputs[0]
    core=node('BsdfPrincipled',-210,50)
    link(color,core.inputs['Base Color'])
    core.inputs['Roughness'].default_value=.79
    if name in ('gold_block','iron_block','chain'):
        core.inputs['Metallic'].default_value=.65
        core.inputs['Roughness'].default_value=.34
    if alpine and name=='water_still':
        core.inputs['Roughness'].default_value=.18
        core.inputs['Specular IOR Level'].default_value=.85
    if name in ('sea_lantern','glowstone','lantern','soul_lantern','lava_still'):
        link(color,core.inputs['Emission Color'])
        core.inputs['Emission Strength'].default_value=4 if 'lantern' in name else 3
    if 'glass' in name:
        alpha=node('Math',-550,-80)
        alpha.operation='MULTIPLY_ADD'
        link(tex.outputs['Alpha'],alpha.inputs[0])
        alpha.inputs[1].default_value=.68
        alpha.inputs[2].default_value=.07
        glass=node('BsdfTransparent',-190,-430)
        if name!='glass':
            tint=node('MixRGB',-520,-370)
            tint.inputs[0].default_value=.73
            tint.inputs[1].default_value=(1,1,1,1)
            link(color,tint.inputs[2])
            link(tint.outputs[0],glass.inputs[0])
            link(color,core.inputs['Emission Color'])
            core.inputs['Emission Strength'].default_value=1.65
        mix=node('MixShader',190,70)
        link(alpha.outputs[0],mix.inputs[0])
        link(glass.outputs[0],mix.inputs[1])
        link(core.outputs[0],mix.inputs[2])
        link(mix.outputs[0],out.inputs[0])
        core.inputs['Roughness'].default_value=.23
    else:
        if not (alpine and name=='water_still'):
            link(tex.outputs['Alpha'],core.inputs['Alpha'])
        link(core.outputs[0],out.inputs[0])
    if alpine:edge_fog(nt,out,bounds)
    return mat

with tempfile.TemporaryDirectory() as folder:
    for path in list(groups):
        verts,faces,uv=groups[path]
        mesh=bpy.data.meshes.new(path)
        mesh.from_pydata(verts,[],faces)
        mesh.update()
        mesh.uv_layers.new().data.foreach_set('uv',[n for pair in uv for n in pair])
        mesh.materials.append(material(path,folder))
        add(path,mesh)
        groups[path]=(None,len(faces),None)
        del verts,faces,uv
print('Meshes',len(groups),'faces',sum(q for _,q,_ in groups.values()),flush=True)
manifest={'sha256':hashlib.sha256(source).hexdigest(),'origin':origin,
          'preset':args.preset,'assets':{ns:Path(f.filename).name for ns,f in lib.archives.items()},
          'blender':bpy.app.version_string,'blocks':len(rows),'quads':sum(q for _,q,_ in groups.values()),
          'textures':sorted(groups),'fallback':sorted(lib.fallback),'samples':args.samples,'views':{}}
scene['site_sha256']=manifest['sha256']
del groups
world=scene.world=bpy.data.worlds.new('Afternoon')
world.use_nodes=True
nodes=world.node_tree.nodes
link=world.node_tree.links.new
coord=nodes.new('ShaderNodeTexCoord')
separate=nodes.new('ShaderNodeSeparateXYZ')
link(coord.outputs['Generated'],separate.inputs[0])
ramp=nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color=(1.0,1.48,1.85,1)
ramp.color_ramp.elements[1].color=(.09,.27,.64,1)
ramp.color_ramp.elements[1].position=.64
link(separate.outputs['Z'],ramp.inputs[0])
# Procedural cirrus in the environment, anchored on the sky hemisphere.
vector=nodes.new('ShaderNodeVectorMath')
vector.operation='MULTIPLY'
vector.inputs[1].default_value=(2.8,3.6,6.5)
link(coord.outputs['Generated'],vector.inputs[0])
noise=nodes.new('ShaderNodeTexNoise')
noise.inputs['Scale'].default_value=1.85
noise.inputs['Detail'].default_value=6
noise.inputs['Roughness'].default_value=.64
link(vector.outputs[0],noise.inputs[0])
threshold=nodes.new('ShaderNodeValToRGB')
threshold.color_ramp.interpolation='EASE'
threshold.color_ramp.elements[0].position=.52
threshold.color_ramp.elements[1].position=.72
threshold.color_ramp.elements[1].color=(.6,.6,.6,1)
link(noise.outputs[0],threshold.inputs[0])
clouds=nodes.new('ShaderNodeMixRGB')
link(threshold.outputs[0],clouds.inputs[0])
link(ramp.outputs[0],clouds.inputs[1])
clouds.inputs[2].default_value=(1.55,1.73,1.9,1)
link(clouds.outputs[0],nodes['Background'].inputs[0])
nodes['Background'].inputs['Strength'].default_value=.4
# Continuous backdrop matching a flat world, just beyond the scanned plot.
if not alpine and bpy.data.materials.get('grass_block_top'):
    plane=bpy.data.meshes.new('Flat world horizon')
    plane.from_pydata([(-800,-800,-.015),(800,-800,-.015),(800,800,-.015),(-800,800,-.015)],[],[(0,1,2,3)])
    plane.uv_layers.new().data.foreach_set('uv',[-800,-800,800,-800,800,800,-800,800])
    distant=bpy.data.materials['grass_block_top']
    if args.preset=='cathedral':
        distant=distant.copy()
        distant.name='Studio horizon'
    nt=distant.node_tree
    mist=nt.nodes.new('ShaderNodeMapRange')
    mist.interpolation_type='SMOOTHSTEP'
    mist.inputs[1].default_value=130
    mist.inputs[2].default_value=300
    nt.links.new(nt.nodes.new('ShaderNodeCameraData').outputs['View Distance'],mist.inputs[0])
    scatter=nt.nodes.new('ShaderNodeEmission')
    scatter.inputs[0].default_value=(.4,.59,.74,1)
    mix=nt.nodes.new('ShaderNodeMixShader')
    nt.links.new(mist.outputs[0],mix.inputs[0])
    nt.links.new(nt.nodes.get('Principled BSDF').outputs[0],mix.inputs[1])
    nt.links.new(scatter.outputs[0],mix.inputs[2])
    nt.links.new(mix.outputs[0],nt.nodes.get('Material Output').inputs[0])
    plane.materials.append(distant)
    add('Backdrop | flat world',plane)

def light(name,kind,pos,energy,color,target=None,size=1):
    data=bpy.data.lights.new(name,kind)
    data.energy=energy
    data.color=color
    obj=add(name,data)
    obj.location=V(*pos)
    if target is not None:obj.rotation_euler=(V(*target)-obj.location).to_track_quat('-Z','Y').to_euler()
    if kind=='SUN':data.angle=radians(size)
    elif kind=='AREA':data.shape='DISK';data.size=size
    else:data.shadow_soft_size=size
    return obj

sun=light('Low sun','SUN',(-48,44,-10),5.8,(1,.78,.52),(25,0,30),2)
# Each camera is defined in Minecraft XYZ, with lens length in millimeters.
poses={
 'cover':((-25,22,-53),(25.5,32,26),32),
 'dusk':((57,16,-47),(25.5,32,25),27),
 'spire':((-23,46,-47),(25.5,30,25),28),
 'front':((25.5,14,-56),(25.5,31,22),30),
 'nave':((25.5,3.4,20.5),(25.5,14,47),15),
 'altar':((25.5,4,47.5),(25.5,7,60),19),
 'loft':((28,20,17.5),(23.8,14,44),17),
 'transept':((23.5,3,29),(28,15,53),16),
 'rose':((25.5,14,21),(25.5,21,11),16)
}
if args.preset=='cathedral2':
    for z in (33,45,81):
        light('Chandelier bounce','POINT',(32.5,13,z+.5),320 if z==81 else 800,(1,.68,.36),size=2)
    poses={
        'cover':((-27,26,-55),(32.5,43,30),26),
        'dusk':((88,26,-53),(32.5,43,30),25),
        'spire':((-23,61,-46),(32.5,44,25),25),
        'front':((32.5,32,-69),(32.5,41,16),26),
        'nave':((32.5,3.65,19.5),(32.5,17,78),14),
        'altar':((31.5,4.6,72),(32.5,8,85),17),
        'loft':((36.5,5.5,39),(32.5,16,12),16),
        'transept':((30,3,53),(35,16,76),16),
        'rose':((32.5,18,28),(32.5,23,12),18)
    }
if alpine:
    poses=alpine_poses(angles,origin,light)
    sun.rotation_euler=(V(1,-.83,.62)).to_track_quat('-Z','Y').to_euler()
    # The exported surface is only a shell. A matte below the lake catches
    # sky rays through deep undercuts without extending the surveyed area.
    (x0,x1),(z0,z1)=bounds
    bottom=60.99-origin[1]
    floor=bpy.data.meshes.new('Below lake')
    floor.from_pydata([V(x0,bottom,z0),V(x0,bottom,z1),V(x1,bottom,z1),V(x1,bottom,z0)],[],[(0,1,2,3)])
    mat=bpy.data.materials.new('Undercut shadow')
    mat.use_nodes=True
    shader=mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=(.012,.023,.03,1)
    shader.inputs['Specular IOR Level'].default_value=0
    floor.materials.append(mat)
    add('Survey | below lake matte',floor)
    manifest['backdrop']='Edge fog, matte below survey at y=60.99, no terrain extension'
    manifest['faces']=manifest.pop('quads')
def camera(name,pose):
    pos,target,lens=pose
    data=bpy.data.cameras.new(name)
    data.lens=lens
    data.clip_end=1500
    data.sensor_fit='HORIZONTAL'
    obj=add(name,data)
    obj.location=V(*pos)
    obj.rotation_euler=(V(*target)-obj.location).to_track_quat('-Z','Y').to_euler()
    return obj
if args.pose:
    poses[args.views[0]]=(args.pose[:3],args.pose[3:6],args.pose[6])
cams={k:camera(k,v) for k,v in poses.items()}
for i,view in enumerate(args.views):
    scene.camera=cams[view]
    inside=view in ('rose','nave','altar','loft','transept')
    aspect=1.28 if inside else 1.0
    if alpine:
        inside=view in ('hall','dining','inn','throne','chapel','library')
        aspect=1.40 if inside else 1.0
    dusk=view=='dusk'
    sun.data.energy=.38 if dusk else 5.8
    sun.data.color=(.61,.74,1) if dusk else (1,.78,.52)
    nodes['Background'].inputs['Strength'].default_value=.14 if dusk else .4
    ramp.color_ramp.elements[0].color=(.67,.56,.77,1) if dusk else (1,1.48,1.85,1)
    ramp.color_ramp.elements[1].color=(.025,.056,.28,1) if dusk else (.09,.27,.64,1)
    clouds.inputs[2].default_value=(.62,.48,.59,1) if dusk else (1.55,1.73,1.9,1)
    if not alpine and bpy.data.materials.get('grass_block_top'):
        scatter.inputs[0].default_value=(.094,.078,.108,1) if dusk else (.4,.59,.74,1)
    scene.view_settings.exposure=1.3 if inside else 1.0 if dusk else -.4
    if args.preset=='cathedral2' and dusk:scene.view_settings.exposure=1.6
    if alpine:scene.view_settings.exposure=.3 if inside else -.3
    scene.render.resolution_x=args.size
    scene.render.resolution_y=round(args.size/aspect)
    scene.render.filepath=str(args.out/(view+'.png'))
    if i==0 and args.save:
        bpy.context.preferences.filepaths.save_version=0
        bpy.ops.wm.save_as_mainfile(filepath=str(args.out/'site.blend'))
    print('Rendering',scene.render.filepath,flush=True)
    bpy.ops.render.render(write_still=True)
    if args.size>1100:
        thumb=bpy.data.images.load(scene.render.filepath,check_existing=False)
        thumb.scale(1100,round(1100/aspect))
        thumb.filepath_raw=str(args.out/(view+'-preview.png'))
        thumb.file_format='PNG'
        thumb.save()
        bpy.data.images.remove(thumb)
    manifest['views'][view]={'pose':poses[view],'resolution':[scene.render.resolution_x,scene.render.resolution_y],
                             'exposure':scene.view_settings.exposure,'dusk':dusk}
    (args.out/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
