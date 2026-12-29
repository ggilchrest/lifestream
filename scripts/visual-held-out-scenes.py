"""Generate independent nonpersonal room fixtures with Blender in background mode.
All meshes and materials are procedural. No camera or external files are read.
Output must be a new directory outside revision-controlled trees.
"""
import bpy, random, sys, json, hashlib, uuid
from pathlib import Path
from mathutils import Vector
from math import pi, sin, cos

output=Path(sys.argv[sys.argv.index('--')+1]).resolve()
assert not output.exists() and output.parent.is_dir()
assert not any((p/'.git').exists() for p in output.parents)
output.mkdir(mode=0o700)
media=output/'media'
media.mkdir(mode=0o700)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.device='CPU'
scene.cycles.samples=8
scene.cycles.use_denoising=True
scene.cycles.max_bounces=4
scene.cycles.diffuse_bounces=2
scene.render.threads_mode='FIXED'
scene.render.threads=5
scene.render.resolution_x=640
scene.render.resolution_y=480
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGB'
scene.render.image_settings.color_depth='8'
scene.render.use_stamp=False
scene.render.film_transparent=False
scene.world=bpy.data.worlds.new('daylight')
if not scene.world.node_tree:scene.world.use_nodes=True
scene.world.node_tree.nodes.get('Background').inputs[1].default_value=.28
scene.view_settings.view_transform='AgX'
def material(label,base,rough=.67,pattern=None):
 m=bpy.data.materials.new(label)
 if not m.node_tree:m.use_nodes=True
 tree=m.node_tree
 node=tree.nodes.get('Principled BSDF')
 node.inputs['Base Color'].default_value=(*base,1)
 node.inputs['Roughness'].default_value=rough
 if pattern is not None:
  noise=tree.nodes.new('ShaderNodeTexNoise')
  noise.inputs['Scale'].default_value=pattern
  noise.inputs['Detail'].default_value=3
  bump=tree.nodes.new('ShaderNodeBump')
  bump.inputs['Strength'].default_value=.22
  bump.inputs['Distance'].default_value=.008
  tree.links.new(noise.outputs['Fac'],bump.inputs['Height'])
  tree.links.new(bump.outputs['Normal'],node.inputs['Normal'])
  mix=tree.nodes.new('ShaderNodeValToRGB')
  mix.color_ramp.elements[0].color=(*(v*.56 for v in base),1)
  mix.color_ramp.elements[1].color=(*(min(1,v*1.24) for v in base),1)
  tree.links.new(noise.outputs['Fac'],mix.inputs['Fac'])
  tree.links.new(mix.outputs['Color'],node.inputs['Base Color'])
 return m
def dress(item,mat,parent=None):
 item.data.materials.append(mat)
 if parent:item.parent=parent
 return item
def box(loc,size,mat,r=.018,parent=None):
 bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
 item=bpy.context.object
 item.scale=size
 bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 if r:
  bevel=item.modifiers.new('edge','BEVEL');bevel.width=r;bevel.segments=4
 return dress(item,mat,parent)
def ell(loc,size,mat,rot=(0,0,0),parent=None):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=16,location=loc,rotation=rot)
 item=bpy.context.object;item.scale=size
 for face in item.data.polygons:face.use_smooth=True
 return dress(item,mat,parent)
def rod(a,b,r,mat,parent=None):
 length=(Vector(b)-Vector(a)).length
 item=ell((Vector(a)+Vector(b))*.5,(r,r,length*.5+r*.76),mat,parent=parent)
 item.rotation_euler=(Vector(b)-Vector(a)).to_track_quat('Z','Y').to_euler()
 return item
def curve(points,mat,r,parent=None):
 path=bpy.data.curves.new('path','CURVE');path.dimensions='3D'
 path.resolution_u=12;path.bevel_depth=r;path.bevel_resolution=3
 spline=path.splines.new('BEZIER');spline.bezier_points.add(len(points)-1)
 for p,co in zip(spline.bezier_points,points):
  p.co=co;p.handle_left_type='AUTO';p.handle_right_type='AUTO'
 item=bpy.data.objects.new('thread',path);scene.collection.objects.link(item)
 return dress(item,mat,parent)
def light(loc,target,energy,color,size):
 data=bpy.data.lights.new('softbox','AREA');data.energy=energy;data.shape='DISK';data.size=size;data.color=color
 item=bpy.data.objects.new('lamp',data);scene.collection.objects.link(item);item.location=loc
 item.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
 return item
def orient(camera,target):
 camera.rotation_euler=(Vector(target)-Vector(camera.location)).to_track_quat('-Z','Y').to_euler()
def empty(name,point):
 item=bpy.data.objects.new(name,None);scene.collection.objects.link(item);item.location=point
 return item

def companion(fur,trim,pale,dark,iris,peach):
 root=empty('animal',(0,0,0))
 def s(loc,size,mat=fur,rot=(0,0,0)):return ell(loc,size,mat,rot,root)
 s((-.068,.023,.13),(.184,.095,.116),rot=(0,-.06,0))
 s((.079,-.015,.162),(.108,.089,.124),rot=(0,.1,0))
 s((.115,-.046,.251),(.096,.083,.081))
 s((.116,-.063,.214),(.073,.064,.049),pale)
 for side in (-1,1):
  x=.115+.052*side
  bpy.ops.mesh.primitive_cone_add(vertices=12,radius1=.047,radius2=.004,depth=.114,location=(x,-.033,.326),rotation=(.04,.25*side,0))
  ear=bpy.context.object;ear.scale.y=.66;dress(ear,fur,root)
  s((x,-.055,.321),(.021,.009,.032),peach,rot=(0,.25*side,0))
  ex=.115+.037*side
  s((ex,-.122,.261),(.018,.009,.016),dark)
  s((ex,-.129,.261),(.014,.004,.012),iris)
  s((ex,-.133,.261),(.004,.002,.011),dark)
  s((ex+.005,-.135,.265),(.003,.001,.003),pale)
  s((.115+.018*side,-.122,.232),(.028,.02,.019),pale)
  for j in range(3):curve([(.115+.028*side,-.136,.225+j*.006),(.115+.065*side,-.151,.23+j*.008),(.115+.123*side,-.143,.214+j*.018)],pale,.0008,root)
  rod((.106,.045*side,.154),(.144,.052*side,.042),.029,fur,root)
  s((.154,.052*side,.024),(.043,.028,.019),pale)
  s((-.148,.05*side,.091),(.080,.050,.082))
  s((-.094,.059*side,.025),(.063,.036,.024),pale)
  for j in range(4):curve([(-.164+j*.061,0,.239),(-.165+j*.061,.063*side,.206),(-.18+j*.061,.094*side,.156)],trim,.008,root)
 s((.115,-.144,.24),(.011,.008,.007),peach)
 curve([(-.213,.015,.128),(-.278,.035,.162),(-.315,.018,.265),(-.371,.016,.283),(-.399,-.019,.237)],fur,.022,root)
 s((-.397,-.018,.24),(.023,.022,.027),trim)
 return root

def room(index):
 for obj in list(scene.objects):bpy.data.objects.remove(obj,do_unlink=True)
 rng=random.Random(930+index)
 ivory=material('canvas',(.83,.77,.61),.76,34)
 white=material('porcelain',(.92,.89,.81),.31)
 black=material('charcoal',(.018,.012,.009))
 peach=material('ear',(.69,.31,.22))
 iris=material('glass',(.42,.62,.27),.23)
 timber=material('grain',(.32,.16,.082),.53,5)
 brass=material('amber',(.49,.25,.054),.27)
 denim=material('denim',(.064,.11,.157),.79,92)
 skin=material('mannequin',[(.63,.32,.199),(.30,.139,.074),(.7,.44,.27)][index],.71,62)
 wool=material('knit',[(.046,.20,.166),(.58,.195,.072),(.098,.18,.39)][index],.88,125)
 seat=material('upholstery',[(.673,.465,.23),(.115,.199,.225),(.57,.262,.164)][index],.88,89)
 walls=material('stucco',[(.6,.55,.43),(.5,.5,.475),(.37,.448,.524)][index],.85,17)
 plant=material('rubber plant',(.064,.178,.048),.34,4)
 fur=material('fur',[(.62,.244,.08),(.36,.374,.395),(.078,.057,.044)][index],.82,130)
 trim=material('stripe',[(.298,.099,.028),(.115,.124,.15),(.024,.015,.014)][index],.82,106)
 hair=material('curls',[(.066,.024,.01),(.024,.016,.013),(.172,.061,.027)][index],.9,21)
 cap=material('wool cap',[(.6,.21,.04),(.06,.089,.15),(.58,.415,.207)][index],.76,82)
 bookcloth=[material('book',v,.6,35) for v in [(.044,.108,.142),(.443,.13,.041),(.22,.22,.066),(.623,.41,.136),(.123,.29,.25)]]
 box((0,1.64,1.5),(7,.10,3.1),walls)
 box((0,1.56,.061),(7,.06,.115),ivory)
 for i in range(-16,17):box((i*.184,0,-.035),(.182,8,.065),timber,.002)
 ell((0,0,.001),(1.52,1.06,.014),ivory)
 # A tall bookcase, varied rows and open wall space
 sx=-1.08 if index!=1 else 1.10
 for side in (-.49,.49):box((sx+side,1.26,.99),(.032,.40,1.98),timber,.006)
 for j in range(6):
  z=.06+.38*j
  box((sx,1.26,z),(1.02,.40,.036),timber,.006)
  x=-.453
  if j<5:
   for k in range(rng.randrange(6,13)):
    w,h=rng.uniform(.033,.087),rng.uniform(.186,.32)
    if x+w>.456:break
    y=rng.uniform(1.112,1.205)
    box((sx+x+w/2,y+.107,z+.018+h/2),(w,.212,h),rng.choice(bookcloth),.004)
    for b in [z+.042,z+h-.011]:box((sx+x+w/2,y,b),(w*.77,.003,.004),ivory,.001)
    x+=w+.003
 box((.18,1.54,1.64),(.91,.037,.71),timber,.01)
 box((.18,1.513,1.64),(.84,.012,.64),ivory,.002)
 ell((.24,1.492,1.68),(.179,.011,.172),brass)
 for k in range(3):box((.18,1.479-.01*k,1.44+.049*k),(.74,.004,.047),bookcloth[(index+k)%5],.001)
 # Indoor plant, ribbed ceramic pot
 x=-sx*.82
 bpy.ops.mesh.primitive_cone_add(vertices=48,radius1=.15,radius2=.205,depth=.355,location=(x,.84,.186))
 dress(bpy.context.object,ivory)
 for k in range(21):
  a=rng.uniform(0,6.28);h=rng.uniform(.57,1.61);r=rng.uniform(.12,.42)
  end=(x+cos(a)*r,.84+sin(a)*r,h)
  curve([(x,.84,.29),(x+.08*cos(a),.84+.08*sin(a),h*.76),end],plant,.005)
  ell(end,(.086,.033,.167),plant,(.3,.79,a))
 # Fabric chair
 box((0,.204,.90),(.843,.23,.984),seat,.107)
 box((0,-.09,.464),(.931,.787,.156),seat,.061)
 for s in (-1,1):
  for y in (-.31,.177):rod((s*.346,y,.435),(s*.394,y-.05,.037),.039,timber)
  box((s*.409,-.11,.625),(.129,.666,.202),seat,.054)
  # Seated, fully clothed adult study model
  rod((s*.116,0,.62),(s*.143,-.449,.625),.115,denim)
  rod((s*.144,-.45,.597),(s*.181,-.493,.144),.085,denim)
  ell((s*.19,-.536,.092),(.091,.157,.072),black,(0,.08*s,.18*s))
  ell((s*.19,-.547,.051),(.094,.161,.026),ivory,(0,0,.18*s))
 ell((0,.008,.64),(.243,.177,.149),denim)
 ell((0,.017,.946),(.24,.16,.352),wool)
 ell((0,.002,1.148),(.276,.164,.133),wool)
 rod((0,0,1.155),(0,-.019,1.319),.073,skin)
 for k in range(5):ell((0,-.009,1.195+k*.011),(.124,.117,.023),wool)
 for s in (-1,1):
  rod((s*.212,0,1.146),(s*.325,-.077,.866),.091,wool)
  rod((s*.325,-.097,.864),(s*.32,-.33,.763),.073,wool)
  rod((s*.324,-.289,.785),(s*.319,-.351,.768),.066,wool)
  ell((s*.31,-.389,.757),(.045,.078,.032),skin,(0,.09*s,.146*s))
  for k in range(4):rod((s*(.281+.017*k),-.415,.753),(s*(.274+.017*k),-.477+.008*k,.728),.010,skin)
  rod((s*.288,-.39,.755),(s*.257,-.431,.743),.015,skin)
 head=empty('portrait',(0,-.032,1.413))
 head.rotation_euler[2]=[.03,-.34,.31][index]
 ell((0,.006,.001),(.122,.127,.166),skin,parent=head)
 ell((0,-.018,-.053),(.101,.116,.107),skin,parent=head)
 for s in (-1,1):
  ell((s*.117,-.008,-.025),(.022,.019,.043),skin,parent=head)
  ell((s*.046,-.113,.002),(.019,.005,.007),white,parent=head)
  ell((s*.047,-.118,.002),(.006,.003,.007),black,parent=head)
  ell((s*.046,-.117,.026),(.027,.005,.005),hair,(0,s*.145,0),head)
 ell((0,-.124,-.025),(.012,.02,.027),skin,parent=head)
 curve([(-.027,-.13,-.076),(0,-.133,-.08),(.027,-.13,-.076)],hair,.0025,head)
 ell((0,.025,.071),(.131,.135,.117),hair,parent=head)
 for i in range(50):
  a=2*pi*i/50;z=rng.uniform(.068,.096) if sin(a)<-.60 else rng.uniform(-.003,.115)
  ell((.1*cos(a),.097*sin(a)+.012,z),(.036,.037,.05),hair,parent=head)
 hat=empty('covering',(0,0,0));hat.parent=head
 ell((0,0,.132),(.148,.157,.092),cap,parent=hat)
 ell((0,-.111,.085),(.145,.135,.012),cap,rot=(.08,0,0),parent=hat)
 for i in range(24):
  a=2*pi*i/24
  ell((.14*cos(a),.14*sin(a),.11),(.015,.013,.047),cap,rot=(0,-.32,a),parent=hat)
 animal=companion(fur,trim,ivory,black,iris,peach)
 # A foreground screen blocks the head while leaving the room visible.
 block=empty('foreground screen',(0,-.71,1.397))
 box((0,0,0),(.676,.043,.51),black,.022,block)
 box((0,-.025,0),(.626,.013,.456),bookcloth[4],.012,block)
 box((0,0,-.699),(.056,.042,.911),black,.01,block)
 ell((0,-.039,.026),(.115,.006,.115),ivory,parent=block)
 for y in [-.14,-.16]: box((0,-.039,y),(.198,.006,.005),ivory,.001,block)
 block.rotation_euler[2]=-.083
 loc=[(.22,-2.92,1.42),(-.76,-3.04,1.55),(.85,-3.06,1.24)][index]
 lens=bpy.data.cameras.new('view');lens.lens=37
 camera=bpy.data.objects.new('view',lens);scene.collection.objects.link(camera);scene.camera=camera;camera.location=loc
 orient(camera,(0,-.04,.852))
 light((-2.1,-2.35,3.25),(0,0,.86),[258,161,215][index],(1,.85,.72),2.7)
 light((2.2,-.62,2.19),(0,0,.73),[135,256,165][index],(.79,.881,1),2.3)
 rim=light((.5,1.2,2.5),(0,-.05,1.0),115,(1,.74,.48),1.6)
 return animal,hat,block,rim

def show(group,visible):
 for obj in [group,*group.children_recursive]:obj.hide_render=not visible

def write_json(name,value):
 with (output/name).open('x') as file:json.dump(value,file,indent=2)

assets=[];scoring=[]
for variant in range(3):
 animal,hat,block,rim=room(variant)
 for stage,pose in enumerate([None,(-.66,-.43,.014),(-.47,-.46,.434),(-.035,-.28,.714),(-.035,-.28,.714),None,None]):
  show(hat,stage<4 or stage==6)
  show(block,stage==5)
  show(animal,pose is not None)
  if pose is not None:
   animal.location=pose
   animal.rotation_euler=(0,-.42 if stage==2 else 0,.12 if stage!=3 else -.115)
  rim.data.energy=46 if stage==6 else 115
  scene.cycles.seed=510+variant
  media_id=str(uuid.uuid4())
  target=media/(media_id+'.png')
  scene.render.filepath=str(target)
  bpy.ops.render.render(write_still=True)
  data=target.read_bytes()
  assert len(data)<1048576
  assets.append(dict(mediaId=media_id,sha256=hashlib.sha256(data).hexdigest(),length=len(data),width=640,height=480,mediaType='image/png'))
  scoring.append(dict(mediaId=media_id,group=variant,stage=stage,occluded=stage==5,cap=stage<4 or stage==6,animal=pose is not None,lapContact=stage in (3,4),lightingOnlyControl=stage==6))
  print('control render',len(assets),flush=True)
write_json('inventory.json',dict(encoder=dict(blender=bpy.app.version_string,engine='cycles'),assets=assets))
write_json('scoring.json',dict(synthetic=True,requiresIndependentLabelReview=True,rows=scoring))
