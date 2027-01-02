"""Read only data from an installed Minecraft client. No save or game files are edited."""
import json
from functools import lru_cache
from math import radians
from zipfile import ZipFile
from mathutils import Matrix, Vector

# Each side uses a horizontal and vertical texture axis, in game XYZ.
SIDES = {
    'north': ((-1,0,0),(0,1,0)), 'south': ((1,0,0),(0,1,0)),
    'east': ((0,0,-1),(0,1,0)), 'west': ((0,0,1),(0,1,0)),
    'up': ((1,0,0),(0,0,-1)), 'down': ((1,0,0),(0,0,1))
}
NORMAL = {k: Vector(u).cross(Vector(v)) for k,(u,v) in SIDES.items()}
DEFAULT = dict(facing='north', half='bottom', shape='straight', type='bottom', snowy='false',
               hanging='false', axis='y', north='false', west='false', south='false', east='false')

def strip(s):
    return s.removeprefix('minecraft:')

def matches(cond, props):
    for k, v in cond.items():
        if k=='OR':
            if not any(matches(c, props) for c in v):
                return False
        elif k=='AND':
            if not all(matches(c, props) for c in v):
                return False
        elif props.get(k) not in v.split('|'):
            return False
    return True

class Library:
    def __init__(self, jar, mods=None):
        self.archives={'minecraft':ZipFile(jar)}
        if mods:
            if not mods.is_dir():
                raise FileNotFoundError(mods)
            for ns,pattern in [('yuushya','*yuushya-*.jar'),('mcwpaths','*mcwpaths-*.jar')]:
                for file in sorted(mods.glob(pattern)):
                    archive=ZipFile(file)
                    if any(p.startswith(f'assets/{ns}/blockstates/') for p in archive.namelist()):
                        self.archives[ns]=archive
                        break
                    archive.close()
        self.fallback=set()

    def resource(self, folder, name, ext):
        ns,_,path=name.rpartition(':')
        ns=ns or 'minecraft'
        return self.archives[ns].read(f'assets/{ns}/{folder}/{path}.{ext}')

    @lru_cache(None)
    def load(self, folder, name):
        return json.loads(self.resource(folder,name,'json'))

    def selections(self,name,props):
        data=self.load('blockstates',name)
        for cond, model in data.get('variants',{}).items():
            if matches(dict(part.split('=') for part in cond.split(',') if part),props):
                yield model
                return
        for part in data.get('multipart',[]):
            if matches(part.get('when',{}),props):
                yield part['apply']

    @lru_cache(None)
    def model(self, name):
        data=self.load('models',name)
        tex, boxes=self.model(data['parent']) if 'parent' in data else ({},[])
        return {**tex,**data.get('textures',{})}, data.get('elements',boxes)

    def parts(self,name,props):
        for selected in self.selections(name, props):
            item=selected[0] if isinstance(selected,list) else selected
            tex, boxes=self.model(item['model'])
            rot=Matrix.Rotation(-radians(item.get('y',0)),3,'Y') @ Matrix.Rotation(-radians(item.get('x',0)),3,'X')
            for box in boxes:
                a,b=Vector(box['from']),Vector(box['to'])
                center=(a+b)*.5
                r=box.get('rotation',{})
                pivot=Vector(r.get('origin',[8,8,8]))
                local=Matrix.Rotation(radians(r.get('angle',0)),3,r.get('axis','y').upper())
                midpoint=Vector((8,8,8))
                for side,f in box['faces'].items():
                    path=f['texture']
                    while path.startswith('#'):
                        path=tex[path[1:]]
                    path=strip(path)
                    if path.endswith('_side_overlay'):continue
                    u,v=map(Vector,SIDES[side])
                    normal=NORMAL[side]
                    # Coincident faces (thin crossed planes) render double-sided.
                    if not (b-a).dot(normal) and sum(normal)<0:continue
                    o=center+normal*(abs(normal.dot(b-a))*.5)
                    dx=u*(abs(u.dot(b-a))*.5)
                    dy=v*(abs(v.dot(b-a))*.5)
                    corners=[o-dx-dy,o+dx-dy,o+dx+dy,o-dx+dy]
                    vertices=[(rot@(local@(p-pivot)+pivot-midpoint)+midpoint)/16 for p in corners]
                    if 'uv' in f:
                        x1,y1,x2,y2=[c/16 for c in f['uv']]
                        uv=[(x1,1-y2),(x2,1-y2),(x2,1-y1),(x1,1-y1)]
                    else:
                        uv=[(.5+(p-midpoint).dot(u)/16,.5+(p-midpoint).dot(v)/16) for p in corners]
                    if item.get('uvlock') and not r:
                        dst=max(SIDES,key=lambda d:NORMAL[d].dot(rot@normal))
                        tu,tv=map(Vector,SIDES[dst])
                        uv=[(.5+(p-midpoint/16).dot(tu),.5+(p-midpoint/16).dot(tv)) for p in vertices]
                    n=f.get('rotation',0)//90
                    cull=tuple(round(x) for x in rot@NORMAL[f['cullface']]) if 'cullface' in f else None
                    yield path,vertices,uv[n:]+uv[:n],cull

    @lru_cache(None)
    def geometry(self,state):
        name,_,value=strip(state).partition('[')
        props={**DEFAULT,**dict(pair.split('=',1) for pair in value.rstrip(']').split(',') if pair)}
        try:
            faces=list(self.parts(name,props))
        except KeyError:
            faces=[]
        if not faces:
            self.fallback.add(state)
            faces=list(self.parts('stone',{}))
            if name in ('water','lava'):
                faces=[('block/'+name+'_still',*f[1:]) for f in faces]
        return faces

def solid(state):
    if state.startswith('mcwpaths:'):return False
    name=state.partition('[')[0]
    return not any(s in name for s in ('glass','lantern','chain','_stairs','_slab','leaves','_fence','pane','_wall','water','lava','bars','trapdoor','carpet','flower','torch','iron_bars')) or name.endswith('sea_lantern')

def mesh_data(rows,lib,origin):
    ox,oy,oz=origin
    blocks={(x-ox,y-oy,z-oz):s for x,y,z,s in rows if strip(s)!='air'}
    opaque={s:solid(s) for s in set(blocks.values())}
    groups={}
    for (x,y,z),state in blocks.items():
        for path,vertices,uv,cull in lib.geometry(state):
            if cull:
                dx,dy,dz=cull
                neighbor=blocks.get((x+dx,y+dy,z+dz))
                if neighbor and (opaque[neighbor] or (neighbor==state and ('glass' in state or 'water' in state))):continue
            verts,quads,uvs=groups.setdefault(path,([],[],[]))
            i=len(verts)
            verts.extend((x+p.x,-(z+p.z),y+p.y) for p in vertices)
            quads.append((i,i+1,i+2,i+3))
            uvs.extend(uv)
    return groups
