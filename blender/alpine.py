"""Alpine estate studio. Use the actual game camera coordinates and survey bounds."""
from math import sin, cos, radians

def alpine_poses(angles,origin,light):
    by_label={a['label']:a for a in angles}
    poses={}
    for view,label,lens in [
        ('lake','湖畔全景',17),('keep','山巅城堡',18),('court','内庭鸟瞰',20),
        ('cover','对岸看主堡',23),('aerial','山湖鸟瞰',20),('gate','桥头',16),
        ('bridge','暮色长桥',20),('wide','星夜灯火',16),('hall','大宴会厅',15),
        ('dining','宴席家具',19),('throne','王座与金饰',19),('inn','旅店壁炉与书吧',17),
        ('library','藏书回廊',18),('chapel','彩窗礼拜堂',17)]:
        if label not in by_label:continue
        a=by_label[label]
        yaw,pitch=map(radians,(a['yaw'],a['pitch']))
        pos=[a['x']-origin[0],a['y']+1.62-origin[1],a['z']-origin[2]]
        if view=='cover':
            pos[0]-=36
            pos[1]+=15
            yaw,pitch=map(radians,(-72,10))
        if view=='aerial':
            pos[0]-=36
            pos[1]+=33
            pos[2]-=14
            yaw,pitch=map(radians,(-49,35))
        dx,dz=-sin(yaw),cos(yaw)
        if view=='hall':
            for distance in (6,12,18,24,30):
                loc=(pos[0]+dx*distance,pos[1]+8.5,pos[2]+dz*distance)
                light('Chandelier bounce','POINT',loc,700,(1,.68,.37),size=2)
        target=[pos[0]+dx*cos(pitch)*20,pos[1]-sin(pitch)*20,pos[2]+dz*cos(pitch)*20]
        poses[view]=(pos,target,lens)
    return poses

def edge_fog(nt,out,bounds):
    # Fade only primary camera rays near the edge of the sampled rectangle.
    # No extrapolated terrain, geometry, lights or shadows outside the survey.
    (left,right),(front,back)=bounds
    def node(kind):return nt.nodes.new('ShaderNode'+kind)
    link=nt.links.new
    def vector(op,x,y=None):
        n=node('VectorMath')
        n.operation=op
        link(x,n.inputs[0])
        if y is not None:n.inputs[1].default_value=y
        return n.outputs[0]
    def math(op,x,y):
        n=node('Math')
        n.operation=op
        link(x,n.inputs[0])
        link(y,n.inputs[1])
        return n.outputs[0]
    coords=node('NewGeometry').outputs['Position']
    p=vector('SUBTRACT',coords,((right+left)/2,-(front+back)/2,0))
    p=vector('MULTIPLY',vector('ABSOLUTE',p),(2/(right-left),2/(back-front),0))
    xy=node('SeparateXYZ')
    link(p,xy.inputs[0])
    max_axis=math('MAXIMUM',xy.outputs[0],xy.outputs[1])
    fog=node('MapRange')
    fog.interpolation_type='SMOOTHSTEP'
    link(max_axis,fog.inputs[0])
    fog.inputs[1].default_value=.76
    fog.inputs[2].default_value=.995
    factor=math('MULTIPLY',fog.outputs[0],node('LightPath').outputs['Is Camera Ray'])
    haze=node('Emission')
    haze.inputs[0].default_value=(.4,.592,.74,1)
    mix=node('MixShader')
    link(factor,mix.inputs[0])
    link(out.inputs[0].links[0].from_socket,mix.inputs[1])
    link(haze.outputs[0],mix.inputs[2])
    link(mix.outputs[0],out.inputs[0])

def reconcile(directory):
    """Merge the verified target coordinates with the survey's surface shell."""
    import json
    from pathlib import Path
    root=Path(directory)
    def read(path):return json.loads((root/path).read_text(encoding='utf-8-sig'))
    scene=read('scene.json')
    job=read('job/project.json')
    audit=read('verify.json')
    if not audit['verified'] or audit['mismatches'] or audit['checked']!=audit['placed'] or len(job['done'])!=job['batches']:
        raise ValueError('Requires a complete project and full readback')
    if audit['receipts']!=[e['id'] for e in job['done'] if e.get('id')]:
        raise ValueError('Project receipt mismatch')
    terrain={tuple(p[:3]):p for p in scene['blocks']}
    skipped={}
    for entry in job['done']:
        if entry['skipped']:
            for x,y,z,expected,actual,reason in read('job/'+entry['key']+'.skipped.json'):
                skipped[x,y,z]=(expected,actual)
    plan=read('plan.json')['blocks']
    if len(plan)!=audit['total'] or len(skipped)!=audit['skipped']:
        raise ValueError('Project size mismatch')
    for x,y,z,state in plan:
        key=(x,y,z)
        expected,actual=skipped.get(key,(state,state))
        if expected!=state or key not in skipped and terrain.get(key)!=[x,y,z,state]:
            raise ValueError(f'Scene mismatch at {key}')
        if actual=='minecraft:air':terrain.pop(key,None)
        else:terrain[key]=[x,y,z,actual]
    scene['blocks']=list(terrain.values())
    scene['source']='Terrain shell + verified placements + occupied cells from construction journal'
    (root/'scene-built.json').write_text(json.dumps(scene,separators=(',',':')),encoding='utf8')

if __name__=='__main__':
    import sys
    reconcile(sys.argv[1])
