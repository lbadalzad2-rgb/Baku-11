let THREE;
function showLoadingError(message) {
  const panel = document.querySelector('#loading');
  if (!panel) return;
  panel.classList.remove('done');
  panel.innerHTML = '<b>OYUN YÜKLƏNMƏDİ</b><span style="max-width:340px;text-align:center;line-height:1.5">' +
    String(message || 'Naməlum xəta') +
    '</span><span>İnternet bağlantısını yoxla və səhifəni yenilə.</span>';
}
try {
  THREE = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js');
} catch (firstError) {
  try {
    THREE = await import('https://unpkg.com/three@0.160.0/build/three.module.js');
  } catch (secondError) {
    showLoadingError('3D kitabxanası yüklənmədi. Bu oyun üçün internet bağlantısı lazımdır.');
    throw secondError;
  }
}

let GLTFLoaderClass = null;
let FBXLoaderClass = null;
try {
  const gltfModule = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js');
  GLTFLoaderClass = gltfModule.GLTFLoader;
} catch (loaderError) {
  console.warn('Kenney modelləri yüklənmədi; sadə trafik modelləri istifadə olunacaq.', loaderError);
}
try {
  const fbxModule = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/FBXLoader.js');
  FBXLoaderClass = fbxModule.FBXLoader;
} catch (loaderError) {
  console.warn('Audi R8 modeli üçün FBX yükləyicisi açıla bilmədi.', loaderError);
}

window.addEventListener('error', event => showLoadingError(event.message || 'Brauzer xətası'));
window.addEventListener('unhandledrejection', event => {
  const reason = event.reason;
  showLoadingError(reason && reason.message ? reason.message : 'Modul yüklənmədi');
});

const canvas = document.querySelector('#game');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9bb9c7);
scene.fog = new THREE.Fog(0x9bb9c7, 190, 760);

const camera = new THREE.PerspectiveCamera(65, innerWidth/innerHeight, .5, 1200);
const isMobile = matchMedia('(max-width: 800px), (pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({canvas, antialias:false, powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 0.85 : 1.0));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = false; // V21.2: disable expensive real-time shadow maps for stable FPS.
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const hemiLight=new THREE.HemisphereLight(0xddeeff,0x52604e,1.7);
scene.add(hemiLight);
const ambientNight=new THREE.AmbientLight(0x263650,0.08);scene.add(ambientNight);
const sun = new THREE.DirectionalLight(0xffe2b7,2.5);
sun.position.set(-100,180,80); sun.castShadow=false;
sun.shadow.mapSize.set(isMobile ? 512 : 1024, isMobile ? 512 : 1024); sun.shadow.camera.left=-180; sun.shadow.camera.right=180; sun.shadow.camera.top=180; sun.shadow.camera.bottom=-180;
scene.add(sun);

const mat=(color,roughness=.85)=>new THREE.MeshStandardMaterial({color,roughness});
const asphalt=mat(0x30383d), sidewalk=mat(0xb9b5a9), sand=mat(0xb5a17e), grass=mat(0x647b55), white=mat(0xe6e2d7);
const MAP_SCALE=5.25;
const MAP_WORLD_SIZE=3800;
const GRID_SIZE=1900; // collision cells of 2 m
const fallbackGround=new THREE.Mesh(new THREE.PlaneGeometry(MAP_WORLD_SIZE,MAP_WORLD_SIZE),mat(0x79906f));
fallbackGround.rotation.x=-Math.PI/2;fallbackGround.position.y=-.675;fallbackGround.receiveShadow=true;fallbackGround.visible=false;scene.add(fallbackGround);
let cityMapLoaded=false;
let mapBuildingGrid=null;
let mapWaterGrid=null;
let mapCollisionReady=false;
const mapMiniImage=new Image();mapMiniImage.src='assets/baku_map/baku-ground-v14.png';
const mapMaskPromise=fetch('assets/baku_map/building-occupancy.bin').then(r=>{
  if(!r.ok)throw new Error('Map collision grid not found');return r.arrayBuffer();
}).then(buffer=>{mapBuildingGrid=new Uint8Array(buffer);mapCollisionReady=mapBuildingGrid.length>=GRID_SIZE*GRID_SIZE;}).catch(err=>console.warn('Map collision grid unavailable:',err));
const mapWaterPromise=fetch('assets/baku_map/water-occupancy-v14.bin').then(r=>{
  if(!r.ok)throw new Error('Water collision grid not found');
  return r.arrayBuffer();
}).then(buffer=>{mapWaterGrid=new Uint8Array(buffer);}).catch(err=>console.warn('Water collision grid unavailable:',err));
let mapRouteData=null;
try{
  const routeResponse=await fetch('assets/baku_map/road-routes.json');
  if(routeResponse.ok)mapRouteData=await routeResponse.json();
  else console.warn('Road route graph unavailable:',routeResponse.status);
}catch(err){console.warn('Road route graph unavailable:',err);}
const firstRoadPoint=mapRouteData?.routes?.[0]?.points?.[0]||[57.75,31.5];
const secondRoadPoint=mapRouteData?.routes?.[0]?.points?.[1]||[63.0,26.25];
const startYaw=Math.atan2(secondRoadPoint[0]-firstRoadPoint[0],secondRoadPoint[1]-firstRoadPoint[1]);
const PLAYER_START={x:firstRoadPoint[0]+MAP_SCALE/2,z:firstRoadPoint[1]+MAP_SCALE/2,yaw:startYaw,routeIndex:0};
function loadBakuCityMap(){
  return new Promise((resolve,reject)=>{
    if(!GLTFLoaderClass){reject(new Error('3D map loader unavailable'));return;}
    const loader=new GLTFLoaderClass();
    loader.load('assets/baku_map/baku-map-v14.glb',gltf=>{
      const mapRoot=gltf.scene;
      mapRoot.name='Baku_TerraPrinter_Map_V14';
      // Source map's ground datum is Y=-0.66m. Keep the original GLB transform.
      // V15's -2.508m offset was incorrect and pushed the city below the driving surface.
      mapRoot.position.y=0;
      mapRoot.traverse(node=>{
        if(node.isMesh){
          // The source city mesh is a dense STL-derived model. Shadowing every
          // tiny roof/wall creates huge black patches at street level.
          node.castShadow=false;
          node.receiveShadow=false;
          const hasVertexColors=!!node.geometry?.attributes?.color;
          node.material=new THREE.MeshBasicMaterial({
            color:0xffffff,
            vertexColors:hasVertexColors,
            side:THREE.DoubleSide,
            transparent:false,
            toneMapped:false
          });
        }
      });
      scene.add(mapRoot);

      const textureLoader=new THREE.TextureLoader();
      textureLoader.load('assets/baku_map/baku-ground-v14.png',texture=>{
        texture.colorSpace=THREE.SRGBColorSpace;
        texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
        texture.minFilter=THREE.LinearMipmapLinearFilter;
        texture.magFilter=THREE.LinearFilter;
        const groundMaterial=new THREE.MeshBasicMaterial({
          map:texture, side:THREE.DoubleSide, transparent:false,
          depthTest:true, depthWrite:true, toneMapped:false
        });
        const groundPlane=new THREE.Mesh(new THREE.PlaneGeometry(MAP_WORLD_SIZE,MAP_WORLD_SIZE),groundMaterial);
        groundPlane.rotation.x=-Math.PI/2;
        groundPlane.position.y=-.675;
        groundPlane.renderOrder=0;
        groundPlane.name='Baku_V14_Textured_Ground';
        scene.add(groundPlane);
        cityMapLoaded=true;
        resolve(mapRoot);
      },undefined,error=>{
        console.warn('Map ground texture could not be loaded:',error);
        cityMapLoaded=true;
        resolve(mapRoot);
      });
    },undefined,reject);
  });
}
const cityMapPromise=loadBakuCityMap().then(mapRoot=>{
  // V17 terrain check: keep source map at its native transform.
  if(mapRoot && Math.abs(mapRoot.position.y)>.001){
    console.warn('V17 map transform unexpectedly changed.');
  }
  return mapRoot;
});
function box(parent,w,h,d,material,x,y,z,shadow=true){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);m.position.set(x,y,z);m.castShadow=shadow;m.receiveShadow=true;parent.add(m);return m}
const buildingRects=[];
const treeObstacles=[];
let seed=713;
function rand(){seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;}

// Real building footprints and coastal shape are provided by the imported TerraPrinter map.

// Black luxury four-door coupe-sedan, styled from the user's Mercedes photo reference.
const car=new THREE.Group();scene.add(car);
const exterior=new THREE.Group();car.add(exterior);
const cockpit=new THREE.Group();car.add(cockpit);
const paint=new THREE.MeshPhysicalMaterial({color:0x29343d,metalness:.62,roughness:.27,clearcoat:1,clearcoatRoughness:.10});
const darkPaint=new THREE.MeshStandardMaterial({color:0x11181e,metalness:.5,roughness:.32});
const glass=new THREE.MeshPhysicalMaterial({color:0x091b29,metalness:.28,roughness:.12,transparent:true,opacity:.28,depthWrite:false,clearcoat:1,side:THREE.DoubleSide});
const chrome=new THREE.MeshStandardMaterial({color:0xc4cbd0,metalness:.95,roughness:.18});
const rubber=new THREE.MeshStandardMaterial({color:0x08090a,roughness:.96});
const rim=new THREE.MeshStandardMaterial({color:0x20272d,metalness:.92,roughness:.22});
const silver=new THREE.MeshStandardMaterial({color:0xaeb8be,metalness:.95,roughness:.2});
const lamp=new THREE.MeshStandardMaterial({color:0xeaf5ff,emissive:0xc8e4ff,emissiveIntensity:1.7});
const tailLamp=new THREE.MeshStandardMaterial({color:0x7d0810,emissive:0xff101d,emissiveIntensity:.8});
const redCaliper=new THREE.MeshStandardMaterial({color:0xa80d19,metalness:.5,roughness:.3});
function carBox(w,h,d,material,x,y,z,parent=exterior){
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
  mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
}
function addPoly(points, material, parent=exterior){
  const verts=[];
  for(let i=1;i<points.length-1;i++){
    verts.push(...points[0],...points[i],...points[i+1]);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,material);mesh.castShadow=true;parent.add(mesh);return mesh;
}
function addSidePanel(zys,x,material){
  return addPoly(zys.map(([z,y])=>[x,y,z]),material);
}
function addLine(points, material, parent=exterior){
  const geo=new THREE.BufferGeometry().setFromPoints(points.map(p=>new THREE.Vector3(...p)));
  const line=new THREE.Line(geo,material);parent.add(line);return line;
}
function addBarBetween(a,b,radius,material,parent=exterior){
  const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),dir=end.clone().sub(start);
  const mesh=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,dir.length(),10),material);
  mesh.position.copy(start).add(end).multiplyScalar(.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());
  parent.add(mesh);return mesh;
}

// One sculpted, bevelled side-profile shell gives the body a long CLS-style roofline.
const profile=new THREE.Shape();
profile.moveTo(2.22,.57);
profile.lineTo(2.27,.91);
profile.quadraticCurveTo(2.24,1.04,2.03,1.06);
profile.lineTo(1.50,1.08);
profile.quadraticCurveTo(1.32,1.10,1.16,1.27);
profile.lineTo(-1.22,1.27);
profile.quadraticCurveTo(-1.38,1.12,-1.60,1.10);
profile.lineTo(-2.11,.99);
profile.quadraticCurveTo(-2.27,.95,-2.29,.78);
profile.lineTo(-2.25,.58);
profile.closePath();
const shellGeo=new THREE.ExtrudeGeometry(profile,{depth:1.98,steps:1,bevelEnabled:true,bevelSegments:4,bevelSize:.055,bevelThickness:.055});
shellGeo.translate(0,0,-.99);shellGeo.rotateY(Math.PI/2);
const shell=new THREE.Mesh(shellGeo,paint);shell.castShadow=true;shell.receiveShadow=true;exterior.add(shell);

// Roof crown and glass: front is +Z.
carBox(2.02,.09,1.5,paint,0,1.87,-.12);
for(const x of [-.98,.98]){addBarBetween([x,1.25,1.15],[x,1.86,.55],.055,paint);addBarBetween([x,1.25,-1.25],[x,1.86,-.8],.07,paint);}
addPoly([[-.76,1.27,1.02],[.76,1.27,1.02],[.69,1.76,.56],[-.69,1.76,.56]],glass);
addPoly([[-.68,1.76,-.58],[.68,1.76,-.58],[.85,1.27,-1.16],[-.85,1.27,-1.16]],glass);

// Tinted side windows and narrow black/chrome window surrounds.
for(const side of [-1,1]){
  const x=side*1.006;
  addSidePanel([[.96,1.28],[.55,1.73],[-.30,1.75],[-.43,1.30]],x,glass);
  addSidePanel([[-.53,1.74],[-.91,1.31],[-1.29,1.25],[-1.13,1.60],[-.82,1.76]],x,glass);
  const trimMat=new THREE.LineBasicMaterial({color:0x77848a});
  addLine([[x,1.27,.98],[x,1.74,.55],[x,1.77,-.31]],trimMat);
  addLine([[x,1.77,-.53],[x,1.75,-.82],[x,1.29,-1.28]],trimMat);
  // Pillars, chrome beltline and subtly sculpted door seams.
  carBox(.035,.67,.055,darkPaint,side*1.014,1.48,.12);
  carBox(.035,.60,.055,darkPaint,side*1.014,1.48,-.48);
  addLine([[side*1.014,.72,.76],[side*1.014,1.02,.70],[side*1.014,1.10,.12],[side*1.014,1.08,-.50],[side*1.014,.96,-1.42]],new THREE.LineBasicMaterial({color:0x222a30}));
  addLine([[side*1.013,.70,-.12],[side*1.013,.69,-1.58]],new THREE.LineBasicMaterial({color:0x252c31}));
  carBox(.17,.045,.035,chrome,side*1.018,1.17,-.02);
  carBox(.17,.045,.035,chrome,side*1.018,1.17,-.91);
  // Wing mirrors and mirror glass.
  carBox(.27,.14,.31,paint,side*1.16,1.53,.74);
  carBox(.18,.09,.22,glass,side*1.19,1.55,.77);
  // Lower side skirt.
  carBox(.10,.16,2.55,darkPaint,side*1.0,.61,-.02);
}

// Hood creases and trunk edge.
for(const side of [-1,1]){
  addLine([[side*.48,1.07,1.18],[side*.66,1.08,1.72],[side*.68,1.00,2.03]],new THREE.LineBasicMaterial({color:0x343a40}));
  addLine([[side*.72,1.01,-1.73],[side*.73,1.02,-2.03]],new THREE.LineBasicMaterial({color:0x42484c}));
}

// Front fascia, wide dark grille, chrome frame, three-point star and lower intakes.
carBox(1.23,.39,.075,darkPaint,0,.86,2.245);
for(const x of [-.57,.57]){
  carBox(.045,.27,.085,chrome,x,.87,2.29);
}
for(let y=0;y<4;y++)carBox(1.05,.012,.014,chrome,0,.76+y*.065,2.291);
const emblemRing=new THREE.Mesh(new THREE.TorusGeometry(.16,.018,8,32),chrome);
emblemRing.position.set(0,.88,2.315);exterior.add(emblemRing);
addBarBetween([0,.88,2.32],[0,1.025,2.32],.012,chrome);
addBarBetween([0,.88,2.32],[-.128,.805,2.32],.012,chrome);
addBarBetween([0,.88,2.32],[.128,.805,2.32],.012,chrome);
carBox(1.55,.09,.12,darkPaint,0,.56,2.20);
carBox(.57,.10,.08,chrome,0,.60,2.27);

// Sharp LED headlamp assemblies with luminous signature strips.
for(const side of [-1,1]){
  const head=carBox(.70,.20,.09,lamp,side*.73,1.015,2.20);
  head.rotation.y=side*.10;
  carBox(.49,.035,.025,chrome,side*.73,1.035,2.255);
  carBox(.54,.12,.045,darkPaint,side*.70,.70,2.255);
  // Rear LED lamps and reflectors.
  const tail=carBox(.68,.18,.08,tailLamp,side*.72,.99,-2.235);
  tail.rotation.y=-side*.08;
  carBox(.43,.035,.025,lamp,side*.72,1.01,-2.28);
  carBox(.22,.07,.035,chrome,side*.78,.68,-2.24);
}
// Front and rear registration plates.
const plateMat=new THREE.MeshStandardMaterial({color:0xe5e7e6,roughness:.55});
carBox(.70,.17,.025,plateMat,0,.69,2.315);
carBox(.70,.17,.025,plateMat,0,.69,-2.30);
const plateTextCanvas=document.createElement('canvas');plateTextCanvas.width=512;plateTextCanvas.height=128;
const pctx=plateTextCanvas.getContext('2d');pctx.fillStyle='#f3f4f1';pctx.fillRect(0,0,512,128);
pctx.fillStyle='#17242c';pctx.font='bold 70px Arial';pctx.textAlign='center';pctx.textBaseline='middle';pctx.fillText('10 CLS 010',256,66);
const plateTexture=new THREE.CanvasTexture(plateTextCanvas);
const plateFaceMat=new THREE.MeshBasicMaterial({map:plateTexture});
carBox(.68,.15,.012,plateFaceMat,0,.69,2.334);
carBox(.68,.15,.012,plateFaceMat,0,.69,-2.318);

// Rear diffuser and twin polished exhaust outlets.
carBox(1.58,.18,.16,darkPaint,0,.54,-2.22);
for(const side of [-1,1]){
  const exhaust=new THREE.Mesh(new THREE.CylinderGeometry(.075,.085,.19,18),chrome);
  exhaust.rotation.x=Math.PI/2;exhaust.position.set(side*.67,.56,-2.31);exterior.add(exhaust);
}

// Four detailed alloy wheels, red calipers, brake discs and independent front steering pivots.
const wheels=[];
for(const side of [-1,1])for(const z of [-1.42,1.42]){
  const pivot=new THREE.Group();pivot.position.set(side*1.02,.47,z);exterior.add(pivot);
  const roll=new THREE.Group();pivot.add(roll);
  const tire=new THREE.Mesh(new THREE.CylinderGeometry(.445,.445,.31,36),rubber);
  tire.rotation.z=Math.PI/2;tire.castShadow=true;tire.receiveShadow=true;roll.add(tire);
  // Subtle tire sidewall rings.
  for(const face of [-1,1]){
    const ring=new THREE.Mesh(new THREE.TorusGeometry(.405,.012,6,40),darkPaint);
    ring.rotation.y=Math.PI/2;ring.position.x=face*.157;roll.add(ring);
    const disc=new THREE.Mesh(new THREE.CylinderGeometry(.325,.325,.035,32),silver);
    disc.rotation.z=Math.PI/2;disc.position.x=face*.105;roll.add(disc);
    const hub=new THREE.Mesh(new THREE.CylinderGeometry(.275,.275,.045,32),rim);
    hub.rotation.z=Math.PI/2;hub.position.x=face*.17;roll.add(hub);
    const cap=new THREE.Mesh(new THREE.CylinderGeometry(.095,.095,.052,20),chrome);
    cap.rotation.z=Math.PI/2;cap.position.x=face*.20;roll.add(cap);
    for(let spoke=0;spoke<10;spoke++){
      const bar=new THREE.Mesh(new THREE.BoxGeometry(.045,.40,.052),silver);
      bar.position.set(face*.195,0,0);bar.rotation.x=spoke*Math.PI/5;roll.add(bar);
    }
    const bolts=8;
    for(let b=0;b<bolts;b++){
      const bolt=new THREE.Mesh(new THREE.SphereGeometry(.018,6,6),chrome);
      const a=b*Math.PI*2/bolts;bolt.position.set(face*.205,Math.cos(a)*.235,Math.sin(a)*.235);roll.add(bolt);
    }
  }
  const caliper=carBox(.08,.29,.17,redCaliper,0,.05,.22,roll);
  wheels.push({pivot,roll,front:z>0});
}

// Interior shown in first-person mode. Left-hand drive: the driver sits at +x.
const SEATS={sedan:{y:1.62,z:.05,half:.98,hood:true},taxi:{y:1.62,z:.05,half:.98,hood:true},police:{y:1.62,z:.05,half:.98,hood:true},
  suv:{y:1.85,z:.05,half:1.02,hood:true},van:{y:2.05,z:1.6,half:1.05},bus:{y:2.4,z:4.2,half:1.22},garbage:{y:2.5,z:2.9,half:1.18}};
const DRIVER_X=.45;
let steeringWheel,seat=SEATS.sedan;
const dashCanvas=document.createElement('canvas');dashCanvas.width=256;dashCanvas.height=96;
const dashTexture=new THREE.CanvasTexture(dashCanvas);dashTexture.colorSpace=THREE.SRGBColorSpace;
const trim=new THREE.MeshStandardMaterial({color:0x1b2227,roughness:.85});
function buildCockpit(type){
  cockpit.clear();seat=SEATS[type]||SEATS.sedan;
  const {y,z,half}=seat,part=(w,h,d,material,px,py,pz)=>carBox(w,h,d,material,px,py,pz,cockpit);
  part(half*2,.22,.42,trim,0,y-.55,z+.85);
  if(seat.hood)part(half*1.85,.07,1.25,paint,0,y-.62,z+1.68);
  for(const side of [-1,1]){
    const pillar=part(.07,1.05,.07,trim,side*half,y+.02,z+.95);pillar.rotation.x=-.25;
    part(.08,.4,1.7,trim,side*half,y-.62,z+.1);
  }
  part(half*2,.1,.35,trim,0,y+.55,z+.75);
  part(.3,.09,.03,chrome,0,y+.37,z+.72);
  const column=new THREE.Group();column.position.set(DRIVER_X,y-.46,z+.58);column.rotation.x=.35;cockpit.add(column);
  steeringWheel=new THREE.Group();column.add(steeringWheel);
  steeringWheel.add(new THREE.Mesh(new THREE.TorusGeometry(.2,.026,10,36),darkPaint));
  carBox(.38,.035,.025,chrome,0,0,0,steeringWheel);carBox(.035,.2,.025,chrome,0,-.1,0,steeringWheel);
  const screen=new THREE.Mesh(new THREE.PlaneGeometry(.34,.13),new THREE.MeshBasicMaterial({map:dashTexture}));
  screen.position.set(DRIVER_X-.02,y-.36,z+.63);screen.rotation.set(-.2,Math.PI,0,'YXZ');cockpit.add(screen);
}
let dashShown=-1;
function updateDash(kmh){
  if(kmh===dashShown)return;dashShown=kmh;
  const ctx=dashCanvas.getContext('2d');ctx.fillStyle='#06131c';ctx.fillRect(0,0,256,96);
  ctx.fillStyle='#6fe3ff';ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold 58px Arial';ctx.fillText(kmh,100,50);
  ctx.font='20px Arial';ctx.fillText('km/h',190,62);dashTexture.needsUpdate=true;
}
buildCockpit('sedan');
const carHeadlights=[];
for(const side of [-1,1]){
  const spot=new THREE.SpotLight(0xdcecff,0,58,Math.PI/7,.45,1.45);
  spot.position.set(side*.68,.98,2.05);
  spot.target.position.set(side*.68,.35,26);
  car.add(spot);car.add(spot.target);carHeadlights.push(spot);
}
car.position.set(PLAYER_START.x,-.700,PLAYER_START.z);
car.rotation.y=PLAYER_START.yaw;
exterior.visible=true;cockpit.visible=false;

// ---------------- Living city: cars and pedestrians follow paths extracted from the supplied Baku map ----------------
const trafficCars=[];
const pedestrianActors=[];
const trafficColors=[0xe7e7e3,0x1e2730,0x9b2427,0x354f69,0xaaa28e,0x202020];
const trafficBodyMats=trafficColors.map(c=>new THREE.MeshStandardMaterial({color:c,metalness:.38,roughness:.34}));
const trafficGlass=new THREE.MeshStandardMaterial({color:0x7fb4cc,metalness:.2,roughness:.22,transparent:true,opacity:.4});
const trafficWheelMat=mat(0x101214,.95);
const trafficLamp=new THREE.MeshStandardMaterial({color:0xfff1c4,emissive:0xffd77a,emissiveIntensity:1.2});
const trafficTail=new THREE.MeshStandardMaterial({color:0x8f1118,emissive:0xff1010,emissiveIntensity:.7});

const roadRoutes=(mapRouteData?.routes||[]).map(raw=>{
  const points=raw.points.map(([x,z])=>({x:x+MAP_SCALE/2,z:z+MAP_SCALE/2}));
  const cumulative=[0];
  for(let i=1;i<points.length;i++)cumulative.push(cumulative[i-1]+Math.hypot(points[i].x-points[i-1].x,points[i].z-points[i-1].z));
  return {points,oneway:!!raw.oneway,width:raw.width||8,cumulative,length:cumulative[cumulative.length-1]||0,startKey:raw.startKey,endKey:raw.endKey};
}).filter(r=>r.points.length>=2&&r.length>=1).map((r,index)=>({...r,index}));
const roadJunctions=new Map();
function addRoadEndpoint(key,routeIndex,entry){
  if(!roadJunctions.has(key))roadJunctions.set(key,[]);
  roadJunctions.get(key).push({routeIndex,entry});
}
roadRoutes.forEach(route=>{addRoadEndpoint(route.startKey,route.index,'start');addRoadEndpoint(route.endKey,route.index,'end');});
function sampleRoad(route,distance,direction=1){
  const d=THREE.MathUtils.clamp(distance,0,route.length);
  let lo=0,hi=route.cumulative.length-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(route.cumulative[mid]<d)lo=mid+1;else hi=mid;}
  const i=Math.max(1,lo),a=route.points[i-1],b=route.points[i];
  const span=Math.max(.001,route.cumulative[i]-route.cumulative[i-1]);
  const t=THREE.MathUtils.clamp((d-route.cumulative[i-1])/span,0,1);
  const dx=b.x-a.x,dz=b.z-a.z;
  const sign=direction>=0?1:-1;
  return {x:THREE.MathUtils.lerp(a.x,b.x,t),z:THREE.MathUtils.lerp(a.z,b.z,t),yaw:Math.atan2(dx*sign,dz*sign),dx:dx*sign,dz:dz*sign};
}
function switchTrafficRoute(agent,atEnd){
  const current=roadRoutes[agent.routeIndex];
  const key=atEnd?current.endKey:current.startKey;
  const candidates=(roadJunctions.get(key)||[]).filter(item=>item.routeIndex!==agent.routeIndex&&(item.entry==='start'||!roadRoutes[item.routeIndex].oneway));
  if(!candidates.length){
    agent.direction*=-1;
    agent.progress=agent.direction>0?.35:current.length-.35;
    return;
  }
  // Pick a connected road with the smoothest continuation, adding a little variation.
  const oldPose=sampleRoad(current,atEnd?current.length:0,agent.direction);
  let best=null,bestScore=-Infinity;
  for(const candidate of candidates){
    const next=roadRoutes[candidate.routeIndex];
    const nextDir=candidate.entry==='start'?1:-1;
    const pose=sampleRoad(next,candidate.entry==='start'?0:next.length,nextDir);
    const dot=oldPose.dx*pose.dx+oldPose.dz*pose.dz;
    const score=dot/(Math.hypot(oldPose.dx,oldPose.dz)*Math.hypot(pose.dx,pose.dz)+.001)+(rand()-.5)*.22;
    if(score>bestScore){bestScore=score;best=candidate;}
  }
  agent.routeIndex=best.routeIndex;
  agent.direction=best.entry==='start'?1:-1;
  const next=roadRoutes[agent.routeIndex];
  agent.progress=best.entry==='start'?.4:next.length-.4;
}
// Merge the player's sedan into one geometry per material, so copies stay cheap.
// A new fastback sedan replaces the old coupe (used by traffic and as the player's fallback car).
exterior.clear();
{
  const add=(geo,material,px,py,pz)=>{const m=new THREE.Mesh(geo,material);m.position.set(px,py,pz);m.castShadow=true;exterior.add(m);return m;};
  const profile=(pts,width,material)=>{
    const shape=new THREE.Shape();shape.moveTo(...pts[0]);
    for(let i=1;i<pts.length;i++)pts[i].length===4?shape.quadraticCurveTo(...pts[i]):shape.lineTo(...pts[i]);
    const geo=new THREE.ExtrudeGeometry(shape,{depth:width,bevelEnabled:true,bevelSize:.09,bevelThickness:.12,bevelSegments:4,curveSegments:10});
    geo.translate(0,0,-width/2);geo.rotateY(-Math.PI/2);add(geo,material,0,0,0);
  };
  profile([[-2.2,.45],[2.15,.45],[2.3,.75,2.28,.55],[1.5,1.02,2.15,.98],[-1.75,1.08],[-2.25,.85,-2.28,1.08]],1.78,paint);
  profile([[-1.75,1.06],[1.0,1.04],[.2,1.55,.6,1.45],[-.75,1.55,-.3,1.68],[-1.75,1.06,-1.35,1.45]],1.6,trafficGlass);
  profile([[-.85,1.55],[.15,1.56],[-.35,1.67,-.1,1.66],[-.85,1.55,-.65,1.66]],1.62,paint);
  for(const side of [-1,1]){
    add(new THREE.BoxGeometry(.06,.5,.08),paint,side*.91,1.3,-.35);
    add(new THREE.BoxGeometry(.22,.12,.2),paint,side*1.04,1.12,.78);
    add(new THREE.BoxGeometry(.42,.1,.08),trafficLamp,side*.6,.82,2.36);
    add(new THREE.BoxGeometry(.6,.1,.08),trafficTail,side*.55,.92,-2.34);
    for(const z of [-1.45,1.42]){
      for(const [radius,width,material] of [[.45,.3,rubber],[.3,.32,silver],[.09,.34,darkPaint]]){
        const w=add(new THREE.CylinderGeometry(radius,radius,width,22),material,side*.92,.45,z);w.rotation.z=Math.PI/2;
      }
    }
  }
  add(new THREE.BoxGeometry(.8,.2,.06),darkPaint,0,.62,2.37);
}
car.updateMatrixWorld(true);
const carParts=new Map(),toCar=car.matrixWorld.clone().invert();
exterior.traverse(node=>{
  if(!node.isMesh)return;
  const geo=node.geometry.index?node.geometry.toNonIndexed():node.geometry.clone();
  geo.applyMatrix4(toCar.clone().multiply(node.matrixWorld));
  if(!carParts.has(node.material))carParts.set(node.material,{p:[],n:[],uv:[]});
  const part=carParts.get(node.material);
  for(const [key,attr] of [['p','position'],['n','normal'],['uv','uv']]){
    const a=geo.attributes[attr],size=key==='uv'?2:3;
    const count=geo.attributes.position.count*size;
    for(let i=0;i<count;i++)part[key].push(a?a.array[i]:0);
  }
});
const sedanGeometry=[...carParts].map(([material,part])=>{
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(part.p,3));
  geo.setAttribute('normal',new THREE.Float32BufferAttribute(part.n,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(part.uv,2));
  return {geo,material};
});
const VEHICLE_LENGTH={sedan:4.6,r8:4.6,taxi:4.6,police:4.6,suv:4.8,van:5.2,ambulance:5.2,bus:10.5,garbage:8};
const policeLights=[new THREE.MeshBasicMaterial({color:0x2060ff}),new THREE.MeshBasicMaterial({color:0xff2030})];
const signCache=new Map();
function addSign(parent,text,w,h,bg,fg,x,y,z,turn){
  const key=`${text}|${w}|${h}|${bg}`;
  if(!signCache.has(key)){
    const c=document.createElement('canvas');c.width=512;c.height=Math.max(32,Math.round(512*h/w));
    const ctx=c.getContext('2d');ctx.fillStyle=bg;ctx.fillRect(0,0,c.width,c.height);
    let size=c.height*.62;ctx.font=`bold ${size}px Arial`;
    size*=Math.min(1,c.width*.9/ctx.measureText(text).width);ctx.font=`bold ${size}px Arial`;
    ctx.fillStyle=fg;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,c.width/2,c.height/2);
    const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;texture.anisotropy=4;
    signCache.set(key,new THREE.MeshBasicMaterial({map:texture}));
  }
  const m=new THREE.Mesh(new THREE.PlaneGeometry(w,h),signCache.get(key));m.position.set(x,y,z);m.rotation.y=turn;parent.add(m);
}
// turn: 0 front, PI back, PI/2 side +x, -PI/2 side -x
function decorate(g,type){
  const H=Math.PI/2;
  if(type==='bus'){
    addSign(g,'BAKI ÇAYI • Hər evin dadı',4.6,.72,'#ffd23f','#7a1f10',1.265,1.2,0,H);
    addSign(g,'XƏZƏR SU • Təmiz və sərin',2.8,.65,'#1f8fe5','#ffffff',-1.265,1.2,1.5,-H);
    for(const side of [-1,1])addSign(g,'88  MƏRKƏZ',2.2,.24,'#111111','#ffb000',side*1.27,2.82,3.2,side*H);
    addSign(g,'88  MƏRKƏZ',1.9,.34,'#111111','#ffb000',0,2.8,5.232,0);
    addSign(g,'BURADA SİZİN REKLAM',2,.5,'#ffffff','#b3262e',0,1.25,-5.215,Math.PI);
    addSign(g,'10-BB-088',.8,.2,'#ffffff','#111111',0,.72,5.215,0);addSign(g,'10-BB-088',.8,.2,'#ffffff','#111111',0,.72,-5.215,Math.PI);
  }else if(type==='garbage'){
    for(const side of [-1,1])addSign(g,'ZİBİL MAŞINI',3.8,.7,'#ffffff','#1d5c30',side*1.345,2.1,-.7,side*H);
    addSign(g,'ZİBİL MAŞINI',2,.34,'#ffffff','#1d5c30',0,1.45,3.862,0);
    addSign(g,'90-ZM-204',.8,.2,'#ffffff','#111111',0,.9,3.862,0);addSign(g,'90-ZM-204',.8,.2,'#ffffff','#111111',0,1.5,-3.81,Math.PI);
  }else if(type==='police'){
    for(const side of [-1,1])addSign(g,'POLİS  102',1.5,.28,'#174ea6','#ffffff',side*1.092,.92,0,side*H);
  }else if(type==='taxi'){
    addSign(g,'TAKSİ',.7,.2,'#ffe27a','#111111',0,2.08,.066,0);addSign(g,'TAKSİ',.7,.2,'#ffe27a','#111111',0,2.08,-.266,Math.PI);
  }else if(type==='van'||type==='ambulance'){
    const isAmbulance=type==='ambulance';
    for(const side of [-1,1])addSign(g,'KURYER • SÜRƏTLİ ÇATDIRILMA',3.2,.55,'#ff7a1a','#ffffff',side*1.032,1.35,-.6,side*H);
  }
}
function buildVehicle(type,color){
  const g=new THREE.Group();g.userData={type,color};
  const body=hex=>new THREE.MeshStandardMaterial({color:hex,metalness:.35,roughness:.35});
  const add=(w,h,d,material,x,y,z)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);m.position.set(x,y,z);m.castShadow=!isMobile;g.add(m);return m;};
  const tyres=(zs,x,r)=>{for(const z of zs)for(const side of [-1,1]){
    for(const [radius,width,material] of [[r,.34,rubber],[r*.55,.36,silver]]){
      const w=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,width,18),material);w.rotation.z=Math.PI/2;w.position.set(side*x,r,z);g.add(w);
    }
  }};
  const lamps=(x,y,front)=>{for(const side of [-1,1]){add(.34,.16,.06,trafficLamp,side*x,y,front);add(.3,.18,.06,trafficTail,side*x,y,-front);}};
  if(type==='bus'){
    const openTop=Math.random()<.34;g.userData.openTop=openTop;
    const red=body(0xb3262e),white=body(0xeeeeea),floor=body(0x4a4f55),seatMat=body(0x1f5f9e),pole=body(0xf2b705);
    const clear=new THREE.MeshStandardMaterial({color:0xbfe4ff,transparent:true,opacity:.14,roughness:.05,depthWrite:false});
    add(2.5,.3,10.4,red,0,.62,0);add(2.3,.06,10.2,floor,0,.8,0);
    for(const side of [-1,1]){
      add(.08,.85,10.4,red,side*1.21,1.2,0);add(.03,1.05,10.3,clear,side*1.23,2.15,0);
      for(let z=-5.1;z<=5.2;z+=1.7)add(.09,1.1,.12,red,side*1.21,2.15,z);
    }
    add(2.5,.85,.08,red,0,1.2,5.16);add(2.5,1.9,.08,red,0,1.7,-5.16);add(2.4,1.05,.03,clear,0,2.15,5.18);
    if(!openTop)add(2.52,.24,10.45,white,0,2.82,0);
    else{
      // Üstü açıq ikimərtəbəli avtobus: açıq göyərtə, oturacaqlar və qoruyucu məhəccər.
      add(2.35,.12,8.8,floor,0,2.91,0);
      for(const side of [-1,1]){
        add(.06,.75,8.9,red,side*1.16,3.30,0);
        for(let z=-4.1;z<=4.2;z+=1.35)add(.07,.82,.08,white,side*1.16,3.30,z);
      }
      add(2.35,.75,.08,red,0,3.30,4.45);add(2.35,.75,.08,red,0,3.30,-4.45);
      for(const x of [-.65,.65])for(const z of [-3.2,-1.1,1.1,3.2]){
        add(.58,.12,.58,seatMat,x,3.08,z);add(.58,.58,.12,seatMat,x,3.36,z-.24);
      }
      g.userData.openTopSeats=true;
    }
    for(const z of [3.6,-.6])add(.05,1.9,1.1,clear,-1.27,1.75,z);
    for(const x of [-.55,.55])for(const z of [3.2,-.2,-3.2])add(.05,1.9,.05,pole,x*.75,1.75,z);
    const skins=[0xc8875e,0xe0ac84,0x9c6644],shirts=[0x315c78,0x7d3e3b,0x426647,0x9b8754,0x5f477a].map(c=>body(c));
    let n=0;
    for(const z of [2.4,1.25,.1,-1.05,-2.2,-3.35,-4.5])for(const x of [-.78,.78]){
      add(.62,.12,.55,seatMat,x,1.12,z);add(.62,.75,.12,seatMat,x,1.5,z-.28);add(.1,.3,.1,floor,x,.95,z);
      // Some seats stay empty, including the one the player takes.
      if((n++*7)%5<3&&!(x>0&&z===-1.05)){
        const shirt=shirts[n%5],face=body(skins[n%3]);
        add(.42,.55,.26,shirt,x,1.47,z-.05);add(.26,.28,.26,face,x,1.93,z-.03);add(.28,.1,.28,darkPaint,x,2.1,z-.04);
        add(.32,.14,.42,floor,x,1.23,z+.18);
      }
    }
    add(.6,.12,.5,seatMat,.6,1.15,4.1);add(.45,.6,.28,shirts[0],.6,1.5,4.05);add(.26,.28,.26,body(skins[0]),.6,1.98,4.07);
    add(2.2,.35,.5,darkPaint,0,1.35,4.85);
    tyres([3.6,-3.4],1.15,.5);lamps(.9,.85,5.22);
  }else if(type==='garbage'){
    const green=body(0x2f7d42);
    add(2.3,.4,7.6,darkPaint,0,.8,0);add(2.4,1.5,1.9,body(0xe9e9e4),0,1.75,2.9);add(2.42,.7,1.4,trafficGlass,0,2.15,3.17);
    add(2.45,2.1,4.6,green,0,2.05,-.7);for(let z=-2.6;z<1.5;z+=.8)add(2.55,2,.12,darkPaint,0,2.05,z);
    add(2.3,1.5,.8,darkPaint,0,1.75,-3.4);tyres([2.8,-1.4,-2.7],1.08,.52);lamps(.85,1.15,3.86);
  }else if(type==='van'||type==='ambulance'){
    const isAmbulance=type==='ambulance';
    const white2=body(isAmbulance?0xf4f5f2:0xdfe3e6);
    add(2.05,1.75,4.1,white2,0,1.45,-.5);add(2.05,.9,1.2,white2,0,1.02,2.1);add(1.95,.75,.9,trafficGlass,0,1.85,1.85);
    add(2.08,.55,.9,trafficGlass,0,1.95,1);tyres([1.75,-1.6],.96,.42);lamps(.72,1,2.72);
    if(isAmbulance){
      const stripe=body(0xd32632);add(2.10,.22,3.7,stripe,0,1.35,-.45);
      for(const side of [-1,1]){
        add(.035,.65,.055,body(0xd32632),side*1.045,1.38,-.45);
        add(.04,.54,.05,body(0xd32632),side*1.05,1.72,-.45);
        add(.44,.10,.045,body(0xd32632),side*1.07,1.72,.05);
        add(.12,.44,.05,body(0xd32632),side*1.07,1.72,.05);
      }
      const blueBeacon=new THREE.MeshBasicMaterial({color:0x176bff}),redBeacon=new THREE.MeshBasicMaterial({color:0xff1b35});
      const b1=add(.42,.18,.26,blueBeacon,-.30,2.42,-.45),b2=add(.42,.18,.26,redBeacon,.30,2.42,-.45);
      g.userData.emergencyLights=[b1,b2];
      addSign(g,'TƏCİLİ YARDIM',1.5,.24,'#ffffff','#c51d2b',0,2.05,-.06,0);
    }
  }else{
    const paintMat=paint.clone();paintMat.color.setHex(type==='taxi'?0xf2b60f:type==='police'?0xf2f4f5:color);
    g.userData.color=paintMat.color.getHex();
    for(const part of sedanGeometry){const m=new THREE.Mesh(part.geo,part.material===paint?paintMat:part.material);m.castShadow=!isMobile;g.add(m);}
    if(type==='taxi'){add(.8,.24,.32,trafficLamp,0,2.08,-.1);for(const side of [-1,1])add(.03,.14,2.6,darkPaint,side*1.07,.98,0);}
    if(type==='police'){
      for(const side of [-1,1])add(.03,.3,3.4,body(0x174ea6),side*1.07,.92,0);
      add(.5,.18,.34,policeLights[0],-.28,2.06,-.1);add(.5,.18,.34,policeLights[1],.28,2.06,-.1);
    }
    if(type==='suv'){g.scale.set(1.06,1.16,1.04);}
  }
  decorate(g,type);
  return g;
}
function makeTrafficCar(index,routeIndex,progress,direction){
  const group=new THREE.Group(),fallback=new THREE.Group();group.add(fallback);
  const type=['sedan','suv','taxi','sedan','van','bus','police','suv','bus','sedan','garbage','taxi','sedan','ambulance','suv','sedan'][index%16];
  const vehicle=buildVehicle(type,[0xe8e8e4,0x20252b,0x8c1d22,0x1f4470,0xb8ad92,0x17191c,0x2f5d46,0x9aa5ad,0xeeeeea,0x596b7a,0xc6bda9,0x38434d][index%12]);fallback.add(vehicle);
  const route=roadRoutes[routeIndex],pose=sampleRoad(route,progress,direction);
  group.position.set(pose.x,-.705,pose.z);group.rotation.y=pose.yaw;scene.add(group);
  const agent={group,routeIndex,progress,direction,speed:12+rand()*5,targetSpeed:type==='bus'?25:type==='ambulance'?24:13+rand()*6,fallback,vehicle,parked:false,model:null,wheelNodes:[],index,lastPlayerHit:0};
  trafficCars.push(agent);return agent;
}
const trafficRouteCandidates=roadRoutes.filter(r=>r.length>=25);
const trafficCountTarget=trafficRouteCandidates.length?(isMobile?12:24):0;
const carsPerRoute=Math.max(1,Math.ceil(trafficCountTarget/Math.max(1,trafficRouteCandidates.length)));
for(let i=0;i<trafficCountTarget;i++){
  const routeSlot=i%trafficRouteCandidates.length;
  const route=trafficRouteCandidates[routeSlot];
  const slot=Math.floor(i/trafficRouteCandidates.length);
  const direction=1;
  const fraction=(slot+.45)/carsPerRoute;
  const progress=THREE.MathUtils.clamp(route.length*fraction,2,route.length-2);
  makeTrafficCar(i,route.index,progress,direction);
}

// Bakı avtobus dayanacaqları: roadside signs, shelters and waiting passengers.
const busStops=[];
function createBusStop(route,progress,index){
  const pose=sampleRoad(route,progress,1),len=Math.hypot(pose.dx,pose.dz)||1;
  const side=index%2===0?1:-1,nx=pose.dz/len*side,nz=-pose.dx/len*side;
  const x=pose.x+nx*(route.width/2+3.2),z=pose.z+nz*(route.width/2+3.2);
  const root=new THREE.Group();root.position.set(x,-.69,z);root.rotation.y=pose.yaw;scene.add(root);
  const poleMat=mat(0x263746),blue=mat(0x0878b9),white=mat(0xf3f5f6),glassStop=new THREE.MeshStandardMaterial({color:0x9dc7d5,transparent:true,opacity:.34,roughness:.2});
  const mesh=(w,h,d,m,px,py,pz)=>{const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(px,py,pz);o.castShadow=!isMobile;root.add(o);return o;};
  mesh(.12,2.6,.12,poleMat,0,1.3,0);mesh(.72,.82,.12,blue,0,2.15,0);
  mesh(.58,.67,.035,white,0,2.15,.075);
  // shelter roof, side glass and bench
  mesh(3.1,.12,1.65,blue,0,2.55,-.65);mesh(.08,1.9,.08,poleMat,-1.45,1.45,-1.35);mesh(.08,1.9,.08,poleMat,1.45,1.45,-1.35);
  mesh(2.85,1.55,.035,glassStop,0,1.35,-1.35);mesh(2.15,.13,.42,poleMat,0,.62,-.72);
  addSign(root,`AVTOBUS  ${index+1}`,1.5,.25,'#0878b9','#ffffff',0,2.15,.1,0);
  const waiting=[];
  for(let n=0;n<2;n++){const h=buildHuman(index*3+n+20);h.group.scale.multiplyScalar(.78);h.group.position.set((n?0.72:-.72),0,-.35);h.group.rotation.y=pose.yaw;root.add(h.group);waiting.push(h.group);}
  busStops.push({id:index,routeIndex:route.index,progress,x:pose.x,z:pose.z,root,waiting});
}
const stopRoutes=trafficRouteCandidates.filter(r=>r.length>90).slice(0,Math.min(8,trafficRouteCandidates.length));
// Stop objects are instantiated after the human model factory is initialized.
const kenneyTrafficModels=['sedan.glb','sedan-sports.glb','hatchback-sports.glb','suv-luxury.glb','suv.glb','taxi.glb','police.glb','van.glb','ambulance.glb'];
function loadGLBTemplate(loader,filename){
  return new Promise(resolve=>{
    loader.load(`assets/kenney/${filename}`,gltf=>{
      const model=gltf.scene;model.updateMatrixWorld(true);
      const bounds=new THREE.Box3().setFromObject(model),size=bounds.getSize(new THREE.Vector3());
      model.scale.setScalar(2.0/Math.max(size.x,.01));model.updateMatrixWorld(true);
      const scaledBounds=new THREE.Box3().setFromObject(model),center=scaledBounds.getCenter(new THREE.Vector3());
      model.position.x-=center.x;model.position.z-=center.z;model.position.y-=scaledBounds.min.y;model.position.y+=.05;resolve(model);
    },undefined,error=>{console.warn(`Kenney modeli yüklənmədi: ${filename}`,error);resolve(null);});
  });
}
async function loadKenneyTrafficModels(){
  if(!GLTFLoaderClass)return;
  const loader=new GLTFLoaderClass(),templates=await Promise.all(kenneyTrafficModels.map(file=>loadGLBTemplate(loader,file)));
  const tints=[0xffffff,0xc5d8ff,0xffc5c5,0xc8efcf,0xffe3ad,0xd8d0ff,0xd7e0e5,0xf5d0a8,0xc8dce0,0xe7e7e7,0xeac5d0,0xc7d3e7,0xa7c3a8,0xd7b38c,0xb7b7c8,0xc0d7e8,0xe2d6c0,0x8dabbc];
  trafficCars.forEach((agent,index)=>{
    const type=agent.vehicle.userData.type;
    if(type!=='sedan'&&type!=='suv'&&type!=='taxi')return;
    const template=templates[index%templates.length];if(!template)return;
    const model=template.clone(true),tint=tints[index%tints.length];
    model.traverse(node=>{
      if(!node.isMesh)return;node.castShadow=true;node.receiveShadow=true;
      const name=(node.name||'').toLowerCase();if(name.includes('wheel'))agent.wheelNodes.push(node);
      const tintMaterial=source=>{const m=source.clone();if((name.includes('body')||name.includes('spoiler'))&&m.color)m.color.setHex(tint);return m;};
      node.material=Array.isArray(node.material)?node.material.map(tintMaterial):tintMaterial(node.material);
    });
    agent.fallback.visible=false;agent.group.add(model);agent.model=model;
  });
}
// Realistic CC0 traffic vehicle (3DAssets.dev executive saloon). If the remote
// model cannot be reached, the detailed built-in traffic vehicles remain visible.
async function loadRealTrafficCars(){
  if(!GLTFLoaderClass)return;
  const loader=new GLTFLoaderClass();
  loader.load('https://cdn.3dassets.dev/assets/32492/v1/model.glb',gltf=>{
    const template=gltf.scene;
    template.updateMatrixWorld(true);
    const bounds=new THREE.Box3().setFromObject(template);
    const size=bounds.getSize(new THREE.Vector3());
    // Asset is authored in metres, +Y up, +Z forward, tyres at y=0.
    const scale=Math.min(1,4.85/Math.max(size.z,.01));
    template.scale.setScalar(scale);
    template.updateMatrixWorld(true);
    const scaledBounds=new THREE.Box3().setFromObject(template);
    template.position.y-=scaledBounds.min.y;
    const paintPalette=[0xe7e7e3,0x20252b,0x8d2027,0x304d69,0xaaa28e,0x34383c,0x9aa5ad,0xeeeeea];
    trafficCars.forEach((agent,index)=>{
      // Keep distinct locally-built vehicle classes (SUVs, taxis, vans,
      // buses, police and service vehicles) instead of replacing every car
      // with the same saloon. Use the detailed external 3D saloon for sedans.
      if(agent.vehicle.userData.type!=='sedan')return;
      const model=template.clone(true);
      const tint=paintPalette[index%paintPalette.length];
      model.traverse(node=>{
        if(!node.isMesh)return;
        node.castShadow=!isMobile;node.receiveShadow=true;
        const tintMaterial=source=>{
          const material=source.clone();
          const label=((node.name||'')+' '+(source.name||'')).toLowerCase();
          if(/body|paint|coachwork|shell/.test(label)&&material.color)material.color.setHex(tint);
          return material;
        };
        node.material=Array.isArray(node.material)?node.material.map(tintMaterial):tintMaterial(node.material);
      });
      agent.fallback.visible=false;
      agent.group.add(model);
      agent.model=model;
    });
  },undefined,error=>console.warn('Realistic traffic model unavailable; built-in cars are being used.',error));
}
// V21.2: use lightweight built-in traffic cars; avoid cloning a large remote model per sedan.

// Four user-supplied vehicles are added to AI traffic. GLB models retain their
// embedded materials; the Supra FBX resolves its companion textures from assets.
async function loadCustomTrafficCars(){
  if(!GLTFLoaderClass)return;
  const gltfLoader=new GLTFLoaderClass();
  const fbxLoader=FBXLoaderClass?new FBXLoaderClass():null;
  const specs=[
    {name:'2025 Kuhl Racing A90 GR Supra',path:'assets/traffic/supra/FINAL_KUHL_2.fbx',kind:'fbx'},
  ];
  const templates=await Promise.all(specs.map(spec=>new Promise(resolve=>{
    const loader=spec.kind==='fbx'?fbxLoader:gltfLoader;
    if(!loader){resolve(null);return;}
    if(spec.kind==='fbx')loader.setResourcePath('assets/traffic/supra/');
    loader.load(spec.path,result=>resolve({spec,root:spec.kind==='fbx'?result:result.scene}),undefined,error=>{
      console.warn('Traffic modeli yüklənmədi:',spec.name,error);resolve(null);
    });
  })));
  const usable=templates.filter(Boolean);
  if(!usable.length)return;
  const sedans=trafficCars.filter(agent=>agent.vehicle.userData.type==='sedan');
  sedans.forEach((agent,index)=>{
    const entry=usable[index%usable.length];
    const model=entry.root.clone(true);
    model.updateMatrixWorld(true);
    let bounds=new THREE.Box3().setFromObject(model);
    const size=bounds.getSize(new THREE.Vector3());
    const horizontal=Math.max(size.x,size.z,.01);
    model.scale.multiplyScalar(4.6/horizontal);
    model.updateMatrixWorld(true);
    bounds=new THREE.Box3().setFromObject(model);
    const center=bounds.getCenter(new THREE.Vector3());
    model.position.x-=center.x;model.position.z-=center.z;model.position.y-=bounds.min.y;
    model.traverse(node=>{
      if(node.isMesh){node.castShadow=!isMobile;node.receiveShadow=true;}
    });
    if(agent.model)agent.group.remove(agent.model);
    agent.fallback.visible=false;
    agent.group.add(model);agent.model=model;
    agent.vehicle.userData.type='sedan';
    agent.vehicle.userData.customTrafficName=entry.spec.name;
  });
  console.info('Xüsusi trafik avtomobilləri aktivdir:',usable.map(x=>x.spec.name));
}
// V21.2: optional high-poly Supra traffic clone disabled to prevent GPU/memory spikes.


// Pedestrians walk along short sections parallel to real extracted street paths.
const skinMaterials=[0xc8875e,0x9b6248,0xd4a17b,0xe0b28c].map(c=>mat(c));
const clothes=[0x315c78,0x7d3e3b,0x426647,0x34383d,0x9b8754,0x5f477a,0x9c5c32,0x2e6866].map(c=>mat(c));
const trouserMaterials=[0x252c35,0x303643,0x4a3430,0x343b2c].map(c=>mat(c));
function samplePedPath(ped,distance){
  const base=sampleRoad(ped.route,distance,1);
  const facing=sampleRoad(ped.route,distance,ped.direction);
  const len=Math.hypot(base.dx,base.dz)||1;
  const nx=base.dz/len,nz=-base.dx/len;
  const off=ped.sideOffset+Math.sign(ped.sideOffset)*(ped.dodge||0);
  return {x:base.x+nx*off,z:base.z+nz*off,yaw:facing.yaw};
}
const shoeMat=mat(0x17130f),hairMats=[0x15100c,0x3b2618,0x5a5a5a,0x7a4a24].map(c=>mat(c));
function buildHuman(index){
  const group=new THREE.Group();
  const skinMat=skinMaterials[index%skinMaterials.length],shirt=clothes[index%clothes.length],trousers=trouserMaterials[index%trouserMaterials.length];
  const add=(parent,geo,material,x,y,z,sx=1,sy=1,sz=1)=>{const m=new THREE.Mesh(geo,material);m.position.set(x,y,z);m.scale.set(sx,sy,sz);m.castShadow=!isMobile;parent.add(m);return m;};
  const tube=(top,bottom,h)=>new THREE.CylinderGeometry(top,bottom,h,10),ball=r=>new THREE.SphereGeometry(r,14,10);
  add(group,tube(.24,.17,.55),shirt,0,1.17,0,1,1,.62);add(group,ball(.24),shirt,0,1.43,0,1,.42,.62);
  add(group,tube(.17,.19,.2),trousers,0,.86,0,1,1,.65);add(group,tube(.055,.065,.11),skinMat,0,1.53,0);
  add(group,ball(.135),skinMat,0,1.69,0,.92,1.12,1);
  add(group,new THREE.SphereGeometry(.145,14,8,0,Math.PI*2,0,Math.PI*.55),hairMats[index%4],0,1.715,-.012,.96,1.08,1.05);
  for(const x of [-.045,.045])add(group,ball(.014),shoeMat,x,1.7,.128);
  add(group,ball(.022),skinMat,0,1.665,.135);
  const limb=(x,y)=>{const j=new THREE.Group();j.position.set(x,y,0);group.add(j);return j;};
  const legs=[limb(-.1,.82),limb(.1,.82)],arms=[limb(-.29,1.41),limb(.29,1.41)];
  for(const leg of legs){add(leg,tube(.092,.062,.76),trousers,0,-.39,0);add(leg,new THREE.BoxGeometry(.13,.09,.27),shoeMat,0,-.775,.055);}
  for(const arm of arms){add(arm,tube(.066,.052,.28),shirt,0,-.14,0);add(arm,tube(.046,.034,.34),skinMat,0,-.43,0);add(arm,ball(.047),skinMat,0,-.63,0,.8,1.2,.6);}
  group.scale.setScalar(.93+(index%5)*.035);
  return {group,legs,arms};
}
// Populate every bus cabin after the pedestrian/human model materials exist.
for(const agent of trafficCars){
  if(agent.vehicle.userData.type!=='bus')continue;
  for(let i=0;i<8;i++){
    const person=buildHuman(i+2).group;person.scale.multiplyScalar(.58);
    person.position.set(i%2===0?-.67:.67,.57,3.30-Math.floor(i/2)*1.42);
    person.rotation.y=Math.PI;agent.vehicle.add(person);
  }
  const driver=buildHuman(11).group;driver.scale.multiplyScalar(.55);driver.position.set(0,.5,4.45);driver.rotation.y=Math.PI;agent.vehicle.add(driver);
  if(agent.vehicle.userData.openTopSeats){
    let passengerIndex=0;
    for(const z of [-3.2,-1.1,1.1,3.2])for(const x of [-.65,.65]){
      if(passengerIndex++%3===1)continue;
      const passenger=buildHuman(passengerIndex+28).group;passenger.scale.multiplyScalar(.34);
      passenger.position.set(x,2.94,z);passenger.rotation.y=Math.PI;agent.vehicle.add(passenger);
    }
  }
}
stopRoutes.forEach((r,i)=>createBusStop(r,r.length*(i%2===0?.28:.68),i));

function makePedestrian(route,index){
  const human=buildHuman(index),person=human.group,[leftLeg,rightLeg]=human.legs,[leftArm,rightArm]=human.arms;
  const actor={group:person,route,progress:rand()*route.length,direction:rand()<.5?-1:1,sideOffset:(rand()<.5?-1:1)*(route.width/2+.7+rand()*.8),dodge:0,speed:.65+rand()*.5,phase:rand()*Math.PI*2,leftLeg,rightLeg,leftArm,rightArm,down:false,downTimer:0,fallTarget:0,fallReason:''};
  const pose=samplePedPath(actor,actor.progress);person.position.set(pose.x,-.690,pose.z);person.rotation.y=pose.yaw;
  person.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});scene.add(person);pedestrianActors.push(actor);
}
const pedRoutes=roadRoutes.filter(r=>r.length>=30);
const pedTarget=pedRoutes.length?(isMobile?16:28):0;
for(let i=0;i<pedTarget;i++){
  const route=pedRoutes[i%pedRoutes.length];
  makePedestrian(route,i);
}
document.querySelector('#trafficCount').textContent=String(trafficCars.length);
document.querySelector('#pedCount').textContent=String(pedestrianActors.length);

function triggerPedestrianFall(ped,source='player'){
  if(ped.down)return;ped.down=true;ped.downTimer=3.8;ped.fallTarget=(rand()<.5?-1:1)*1.35;ped.fallReason=source;ped.group.position.y=-.690;
}
// Right-hand traffic: drive beside the centre line, and turn smoothly.
function placeAgent(agent,pose,dt){
  const road=roadRoutes[agent.routeIndex],len=Math.hypot(pose.dx,pose.dz)||1;
  const offset=road.oneway?0:Math.min(2.6,road.width/4);
  const x=pose.x-pose.dz/len*offset,z=pose.z+pose.dx/len*offset;
  const k=dt>0?1-Math.exp(-12*dt):1;
  if(Math.hypot(x-agent.group.position.x,z-agent.group.position.z)>12)agent.group.position.set(x,-.705,z);
  else{agent.group.position.x+=(x-agent.group.position.x)*k;agent.group.position.z+=(z-agent.group.position.z)*k;}
  const turn=Math.atan2(Math.sin(pose.yaw-agent.group.rotation.y),Math.cos(pose.yaw-agent.group.rotation.y));
  agent.group.rotation.y+=turn*(dt>0?1-Math.exp(-8*dt):1);
}
// Keep the city busy around the player: far-away actors move back nearby.
let recycleTimer=0;
function recycleActors(dt){
  recycleTimer-=dt;if(recycleTimer>0)return;recycleTimer=1;
  const me=onFoot?walker.position:car.position;
  const near=roadRoutes.filter(r=>{const q=r.points[0],d=Math.hypot(q.x-me.x,q.z-me.z);return d>60&&d<230&&r.length>=20;});
  if(!near.length)return;
  const pick=()=>near[Math.floor(rand()*near.length)];
  for(const agent of trafficCars){
    if(agent.parked||Math.hypot(agent.group.position.x-me.x,agent.group.position.z-me.z)<320)continue;
    const road=pick();agent.routeIndex=road.index;agent.direction=1;agent.progress=road.length*.4;agent.speed=agent.vehicle.userData.type==='bus'?25:4;
    placeAgent(agent,sampleRoad(road,agent.progress,1),0);
  }
  for(const ped of pedestrianActors){
    if(ped.down||Math.hypot(ped.group.position.x-me.x,ped.group.position.z-me.z)<260)continue;
    ped.route=pick();ped.progress=rand()*ped.route.length;ped.sideOffset=Math.sign(ped.sideOffset)*(ped.route.width/2+1.1);
  }
}
function updateTrafficStep(dt){
  recycleActors(dt);
  for(const agent of trafficCars){
    if(agent.parked){agent.speed=0;continue;}
    const route=roadRoutes[agent.routeIndex];
    let wanted=agent.targetSpeed,nearestAhead=Infinity;
    const fx=Math.sin(agent.group.rotation.y),fz=Math.cos(agent.group.rotation.y),pos=agent.group.position;
    if(agent.vehicle.userData.type==='bus'){
      const stop=busStops.find(q=>q.routeIndex===agent.routeIndex&&Math.abs(q.progress-agent.progress)<7&&agent.direction>0);
      if(stop&&agent.lastBusStop!==stop.id){agent.busDwell=7.5;agent.lastBusStop=stop.id;}
      if(agent.busDwell>0){agent.busDwell=Math.max(0,agent.busDwell-dt);wanted=0;}
      if(agent.lastBusStop!==undefined){const last=busStops.find(q=>q.id===agent.lastBusStop);if(last&&Math.abs(last.progress-agent.progress)>15)agent.lastBusStop=undefined;}
    }
    // Distance to an obstacle in this car's own lane.
    const look=(p,halfWidth)=>{
      const dx=p.x-pos.x,dz=p.z-pos.z,along=dx*fx+dz*fz;
      const gap=along-(VEHICLE_LENGTH[agent.vehicle.userData.type]-4.6)/2;
      if(along>0&&along<24&&Math.abs(dx*fz-dz*fx)<halfWidth)nearestAhead=Math.min(nearestAhead,gap);
    };
    look(car.position,2.2);
    if(onFoot)look(walker.position,1.8);
    for(const ped of pedestrianActors)look(ped.group.position,1.5);
    // Two cars waiting for each other at a junction: one creeps through after a while.
    agent.stuck=agent.speed<.4?(agent.stuck||0)+dt:Math.max(0,(agent.stuck||0)-dt*2);
    if(agent.stuck<5+(agent.index%5))for(const other of trafficCars)if(other!==agent)look(other.group.position,1.7);
    if(lightPhase()!==2)for(const bulbs of signals){
      const p=bulbs[0].parent.position,dx=p.x-pos.x,dz=p.z-pos.z,along=dx*fx+dz*fz;
      if(along>3&&along<26&&Math.abs(dx*fz-dz*fx)<9){wanted=Math.min(wanted,Math.max(0,(along-4)*.6));agent.stuck=0;}
    }
    if(nearestAhead<22)wanted=Math.min(wanted,Math.max(0,(nearestAhead-6)*.65));
    agent.speed=THREE.MathUtils.damp(agent.speed,wanted,nearestAhead<22?5:1.6,dt);
    agent.progress+=agent.direction*agent.speed*dt;
    let guard=0;
    while((agent.progress>route.length||agent.progress<0)&&guard++<3){
      const atEnd=agent.progress>route.length;
      const overshoot=atEnd?agent.progress-route.length:-agent.progress;
      switchTrafficRoute(agent,atEnd);
      const next=roadRoutes[agent.routeIndex];
      agent.progress=agent.direction>0?Math.min(next.length-.2,.4+overshoot):Math.max(.2,next.length-.4-overshoot);
    }
    const pose=sampleRoad(roadRoutes[agent.routeIndex],agent.progress,agent.direction);
    placeAgent(agent,pose,dt);
    for(const wheel of agent.wheelNodes)wheel.rotation.x+=agent.speed*dt*.9*agent.direction;
  }
  for(const ped of pedestrianActors){
    if(ped.angry>0){
      ped.angry-=dt;const me=onFoot?walker.position:car.position;
      ped.group.rotation.y=Math.atan2(me.x-ped.group.position.x,me.z-ped.group.position.z);
      ped.rightArm.rotation.x=-2.4+Math.sin(performance.now()*.012)*.5;ped.leftLeg.rotation.x=ped.rightLeg.rotation.x=0;
      continue;
    }
    if(ped.returning){
      const goal=samplePedPath(ped,ped.progress),dx=goal.x-ped.group.position.x,dz=goal.z-ped.group.position.z,d=Math.hypot(dx,dz);
      if(d<.3)ped.returning=false;
      else{
        ped.group.position.x+=dx/d*1.6*dt;ped.group.position.z+=dz/d*1.6*dt;ped.group.rotation.y=Math.atan2(dx,dz);
        ped.phase+=dt*6;const step=Math.sin(ped.phase)*.43;
        ped.leftLeg.rotation.x=step;ped.rightLeg.rotation.x=-step;ped.leftArm.rotation.x=-step*.7;ped.rightArm.rotation.x=step*.7;
        continue;
      }
    }
    if(ped.down){
      ped.downTimer-=dt;ped.group.rotation.z=THREE.MathUtils.damp(ped.group.rotation.z,ped.fallTarget,8,dt);ped.group.position.y=THREE.MathUtils.damp(ped.group.position.y,-.690,4,dt);
      if(ped.downTimer<=0){ped.group.rotation.z=THREE.MathUtils.damp(ped.group.rotation.z,0,5,dt);if(Math.abs(ped.group.rotation.z)<.08){ped.group.rotation.z=0;ped.group.position.y=-.690;ped.down=false;ped.fallTarget=0;}}
      continue;
    }
    // Stop and face the player who is standing close or talking.
    if(onFoot&&(ped===talkPed||ped.group.position.distanceTo(walker.position)<2.2)){
      ped.group.rotation.y=Math.atan2(walker.position.x-ped.group.position.x,walker.position.z-ped.group.position.z);
      ped.leftLeg.rotation.x=ped.rightLeg.rotation.x=ped.leftArm.rotation.x=ped.rightArm.rotation.x=0;
      continue;
    }
    const gapX=ped.group.position.x-car.position.x,gapZ=ped.group.position.z-car.position.z,gap=Math.hypot(gapX,gapZ);
    const closing=(gapX*Math.sin(car.rotation.y)+gapZ*Math.cos(car.rotation.y))*speed;
    const danger=!onFoot&&gap<12&&Math.abs(speed)>1.5&&closing>0;
    ped.dodge=THREE.MathUtils.damp(ped.dodge,danger?2.4:0,danger?7:1.2,dt);
    ped.progress+=ped.direction*ped.speed*(danger?2.2:1)*dt;
    if(ped.progress>ped.route.length){ped.progress=ped.route.length;ped.direction=-1;}
    if(ped.progress<0){ped.progress=0;ped.direction=1;}
    const pose=samplePedPath(ped,ped.progress);ped.group.position.set(pose.x,-.705,pose.z);ped.group.rotation.y=pose.yaw;
    ped.phase+=dt*(4.2+ped.speed);const swing=Math.sin(ped.phase)*.43;
    ped.leftLeg.rotation.x=swing;ped.rightLeg.rotation.x=-swing;ped.leftArm.rotation.x=-swing*.72;ped.rightArm.rotation.x=swing*.72;
  }
  // Soft gameplay collision reaction between AI cars and pedestrians.
  for(const agent of trafficCars){
    for(const ped of pedestrianActors){
      if(ped.down)continue;
      if(Math.hypot(agent.group.position.x-ped.group.position.x,agent.group.position.z-ped.group.position.z)<1.45){triggerPedestrianFall(ped,'traffic');agent.speed=Math.max(2,agent.speed*.65);}
    }
  }
}
// V21.2: AI simulation at 20 Hz; rendering and player controls remain per-frame.
let trafficUpdateAccumulator=0;
function updateTraffic(dt){
  trafficUpdateAccumulator+=dt;
  if(trafficUpdateAccumulator<.05)return;
  const step=trafficUpdateAccumulator;
  trafficUpdateAccumulator=0;
  updateTrafficStep(step);
}

// ---------------- Delivery loop and minimap ----------------
const missionTargets=(mapRouteData?.missions||[]).slice(1).map((target,index)=>({name:target.name||`Marşrut ${index+1}`,x:target.x+MAP_SCALE/2,z:target.z+MAP_SCALE/2}));
if(missionTargets.length<3){
  roadRoutes.filter(route=>route.length>50).slice(8,12).forEach((route,index)=>{const p=sampleRoad(route,route.length*.55,1);missionTargets.push({name:`Şəhər marşrutu ${index+1}`,x:p.x,z:p.z});});
}
if(!missionTargets.length)missionTargets.push({name:'Başlanğıc nöqtəsi',x:PLAYER_START.x+45,z:PLAYER_START.z+45});
let missionIndex=0,cash=1500,job=null;
var waypoint=null;
const currentTarget=()=>waypoint||(job?job.points[job.step]:missionTargets[missionIndex%missionTargets.length]);
document.querySelector('#cash').textContent=cash.toLocaleString('az-AZ')+' ₼';
let missionMarker=new THREE.Group();scene.add(missionMarker);
const markerBeam=new THREE.Mesh(new THREE.CylinderGeometry(.16,.7,10,12,1,true),new THREE.MeshBasicMaterial({color:0xffc45a,transparent:true,opacity:.20,side:THREE.DoubleSide}));
markerBeam.position.y=5;missionMarker.add(markerBeam);
const markerRing=new THREE.Mesh(new THREE.TorusGeometry(3.1,.24,10,36),new THREE.MeshBasicMaterial({color:0xffcb58}));
markerRing.rotation.x=Math.PI/2;markerRing.position.y=.25;missionMarker.add(markerRing);
const markerTop=new THREE.Mesh(new THREE.ConeGeometry(.72,1.5,12),new THREE.MeshBasicMaterial({color:0xffcb58}));
markerTop.position.y=10.7;missionMarker.add(markerTop);
function setMission(){
  const target=currentTarget();
  missionMarker.position.set(target.x,-.655,target.z);
  document.querySelector('#missionName').textContent=target.name;
  document.querySelector('#missionReward').textContent=`+${job?job.reward:250} ₼`;
  updateMissionDistance();
}
function updateMissionDistance(){
  const target=currentTarget();
  const distance=Math.round(Math.hypot(target.x-car.position.x,target.z-car.position.z));
  document.querySelector('#missionDistance').textContent=distance+' m';
}
function updateMission(dt){
  markerRing.rotation.z+=dt*.8;
  markerTop.position.y=10.7+Math.sin(performance.now()*.002)*.45;
  const target=currentTarget();
  if(waypoint){
    if(Math.hypot(target.x-(onFoot?walker:car).position.x,target.z-(onFoot?walker:car).position.z)<12){toast('Mənzilə çatdın');clearWaypoint();}
    else updateMissionDistance();
    return;
  }
  if(job){
    if(Math.hypot(target.x-car.position.x,target.z-car.position.z)<10&&Math.abs(speed)<3&&playerType()===job.type){
      job.step++;
      if(job.step<job.points.length){toast(job.messages[Math.min(job.step-1,job.messages.length-1)]);setMission();}
      else{cash+=job.reward;document.querySelector('#cash').textContent=cash.toLocaleString('az-AZ')+' ₼';toast(`İş tamamlandı! +${job.reward} ₼`);job=null;setSkin(null);setMission();}
    }else updateMissionDistance();
    return;
  }
  if(Math.hypot(target.x-car.position.x,target.z-car.position.z)<10){
    cash+=250;document.querySelector('#cash').textContent=cash.toLocaleString('az-AZ')+' ₼';
    toast('Çatdırılma tamamlandı! +250 ₼');
    missionIndex=(missionIndex+1)%missionTargets.length;setMission();
  }else updateMissionDistance();
}
setMission();

// Player-centred minimap: the car stays at the centre and the map rotates with heading.
const miniCanvas=document.querySelector('#miniMap');
const miniCtx=miniCanvas.getContext('2d');
const mapScale=.43; // map world metres to minimap pixels; actual map tile is 1050m across
function mapPoint(x,z,size){
  const cx=size/2,cy=size/2,dx=x-(onFoot?walker:car).position.x,dz=z-(onFoot?walker:car).position.z;
  const yaw=(onFoot?walker:car).rotation.y;
  const right=dz*Math.sin(yaw)-dx*Math.cos(yaw);
  const forward=dx*Math.sin(yaw)+dz*Math.cos(yaw);
  return {x:cx+right*mapScale,y:cy-forward*mapScale,right,forward};
}
function drawMinimapNow(){
  const ctx=miniCtx,size=miniCanvas.width,cx=size/2,cy=size/2;
  ctx.clearRect(0,0,size,size);
  ctx.fillStyle='#17262d';ctx.fillRect(0,0,size,size);
  ctx.save();
  ctx.beginPath();ctx.arc(cx,cy,size*.49,0,Math.PI*2);ctx.clip();
  // Real top-down image generated from the supplied STL map.
  if(mapMiniImage.complete&&mapMiniImage.naturalWidth){
    const mapPixels=MAP_WORLD_SIZE*mapScale;
    ctx.save();ctx.translate(cx,cy);ctx.rotate((onFoot?walker:car).rotation.y);ctx.scale(-1,-1);
    ctx.drawImage(mapMiniImage,-mapPixels/2-(onFoot?walker:car).position.x*mapScale,-mapPixels/2-(onFoot?walker:car).position.z*mapScale,mapPixels,mapPixels);
    ctx.restore();
  }else{
    ctx.fillStyle='#31434a';ctx.fillRect(0,0,size,size);
  }
  ctx.strokeStyle='#263138';ctx.lineWidth=4;ctx.lineCap='round';ctx.lineJoin='round';
  ctx.beginPath();
  for(const route of roadRoutes){
    const first=route.points[0];
    if(Math.hypot(first.x-(onFoot?walker:car).position.x,first.z-(onFoot?walker:car).position.z)>route.length+260)continue;
    route.points.forEach((point,i)=>{const q=mapPoint(point.x,point.z,size);if(i)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);});
  }
  ctx.stroke();
  ctx.strokeStyle='#168bff';ctx.lineWidth=4.5;ctx.beginPath();ctx.moveTo(cx,cy);
  for(const point of guide){const q=mapPoint(point.x,point.z,size);ctx.lineTo(q.x,q.y);}
  ctx.stroke();
  // Destination; clamp to the map edge when it is outside the visible radius.
  const goal=currentTarget();
  const g=mapPoint(goal.x,goal.z,size);
  const vx=g.x-cx,vy=g.y-cy,dist=Math.hypot(vx,vy),limit=size*.43;
  const gx=dist>limit?cx+vx/dist*limit:g.x,gy=dist>limit?cy+vy/dist*limit:g.y;
  ctx.fillStyle='#ffca54';ctx.strokeStyle='#fff0b8';ctx.lineWidth=1.5;
  ctx.beginPath();ctx.arc(gx,gy,5,0,Math.PI*2);ctx.fill();ctx.stroke();
  // Nearby AI traffic and pedestrians.
  for(const a of trafficCars){
    const pos=mapPoint(a.group.position.x,a.group.position.z,size);
    if(Math.abs(pos.x-cx)<size*.48&&Math.abs(pos.y-cy)<size*.48){
      ctx.fillStyle='#f19b68';ctx.fillRect(pos.x-2.5,pos.y-2.5,5,5);
    }
  }
  for(const p of pedestrianActors){
    const pos=mapPoint(p.group.position.x,p.group.position.z,size);
    if(Math.abs(pos.x-cx)<size*.48&&Math.abs(pos.y-cy)<size*.48){
      ctx.fillStyle='#f0e5a3';ctx.beginPath();ctx.arc(pos.x,pos.y,1.8,0,Math.PI*2);ctx.fill();
    }
  }
  ctx.restore();
  // Player arrow is fixed at the centre; map rotation shows the current heading.
  ctx.save();ctx.translate(cx,cy);
  ctx.fillStyle='#54e2ff';ctx.strokeStyle='#06151c';ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(0,-10);ctx.lineTo(7,7);ctx.lineTo(0,4);ctx.lineTo(-7,7);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.beginPath();ctx.arc(0,0,12,0,Math.PI*2);ctx.strokeStyle='#54e2ff99';ctx.lineWidth=1;ctx.stroke();
  ctx.restore();
  const coord=document.querySelector('#playerCoords');
  if(coord)coord.textContent=`X ${(onFoot?walker:car).position.x.toFixed(0)} m  •  Z ${(onFoot?walker:car).position.z.toFixed(0)} m`;
}

let minimapAccumulator=0;
function drawMinimap(){
  minimapAccumulator+=1/60;
  if(minimapAccumulator<.10)return;
  minimapAccumulator=0;
  drawMinimapNow();
}

// ---------------- On foot ----------------
let onFoot=false,walkPhase=0;
const walker=new THREE.Group();walker.visible=false;scene.add(walker);
const self=buildHuman(5);walker.add(self.group);
const walkerLegs=self.legs,walkerArms=self.arms;
const handPhone=new THREE.Mesh(new THREE.BoxGeometry(.09,.17,.02),new THREE.MeshBasicMaterial({color:0x0b0f14}));
const handScreen=new THREE.Mesh(new THREE.BoxGeometry(.075,.145,.022),new THREE.MeshBasicMaterial({color:0x4fc3ff}));
handPhone.add(handScreen);handPhone.position.set(0,-.66,.04);handPhone.rotation.x=1.2;handPhone.visible=false;walkerArms[1].add(handPhone);
const exitBtn=document.querySelector('#exitBtn');
function setOnFoot(value){
  onFoot=value;walker.visible=value;document.body.classList.toggle('walking',value);
  if(!value)document.querySelector('#talkBtn').hidden=true;
  exitBtn.textContent=value?'MİN (E)':'ENMƏK (E)';
}
function toggleExit(){
  if(isPaused||ride||busRide)return;
  if(onFoot){
    let best=null,bestDistance=walker.position.distanceTo(car.position);
    let nearestBus=null,busDistance=8;
    for(const agent of trafficCars){
      const d=walker.position.distanceTo(agent.group.position);
      if(agent.vehicle.userData.type==='bus'&&d<busDistance){nearestBus=agent;busDistance=d;}
      if(d<bestDistance){best=agent;bestDistance=d;}
    }
    if(nearestBus){
      if(nearestBus.speed>1.8){toast('Avtobus dayanacağa yaxınlaşır, bir az gözlə');return;}
      takeCar(nearestBus);closeTalk();setOnFoot(false);toast('Avtobusa mindin! W/↑ ilə sür, E ilə dayanıb düş.');return;
    }
    if(bestDistance>4.5){toast('Maşına və ya dayanmış avtobusa yaxınlaş');return;}
    if(best){if(best.speed>2){toast('Maşın hələ hərəkətdədir');return;}takeCar(best);}
    closeTalk();setOnFoot(false);return;
  }
  if(Math.abs(speed)>1){toast('Əvvəlcə maşını saxla');return;}
  const sin=Math.sin(car.rotation.y),cos=Math.cos(car.rotation.y);
  // Driver's side first, then the other side.
  const side=[1.9,-1.9].find(d=>!blockedPoint(car.position.x+d*cos,car.position.z-d*sin));
  if(side===undefined){toast('Burada qapını açmaq olmur');return;}
  speed=0;lateralVelocity=0;
  walker.position.set(car.position.x+side*cos,-.66,car.position.z-side*sin);walker.rotation.y=car.rotation.y;
  if(cameraMode!==0){cameraMode=0;firstPerson=false;exterior.visible=true;cockpit.visible=false;document.querySelector('#cameraBtn').textContent='KAMERA: ARXADAN';}
  setOnFoot(true);
}
// Swap places: the chosen car becomes yours and your old one stays parked there.
function setSkin(vehicle){
  if(skin)car.remove(skin);
  skin=null;
  if(!vehicle||vehicle.userData.type==='sedan'){if(vehicle)paint.color.setHex(vehicle.userData.color);}
  else{skin=vehicle;skin.position.set(0,0,0);skin.rotation.set(0,0,0);car.add(skin);}
  lengthScale=VEHICLE_LENGTH[playerType()]/4.6;
  buildCockpit(playerType());
}
// Replace the default player car with the supplied Audi R8 FBX model.
async function loadPlayerAudiR8(){
  if(!FBXLoaderClass){toast('Audi R8 yüklənmədi: FBX yükləyicisi yoxdur.');return;}
  try{
    const loader=new FBXLoaderClass();
    const model=await new Promise((resolve,reject)=>loader.load('assets/r8.fbx',resolve,undefined,reject));
    model.updateMatrixWorld(true);
    let bounds=new THREE.Box3().setFromObject(model);
    const size=bounds.getSize(new THREE.Vector3());
    const horizontal=Math.max(size.x,size.z,.01);
    model.scale.multiplyScalar(4.6/horizontal);
    model.updateMatrixWorld(true);
    bounds=new THREE.Box3().setFromObject(model);
    const center=bounds.getCenter(new THREE.Vector3());
    model.position.x-=center.x;
    model.position.z-=center.z;
    model.position.y-=bounds.min.y;
    model.rotation.set(0,0,0);
    model.traverse(node=>{if(node.isMesh){node.castShadow=true;node.receiveShadow=true;}});
    model.userData.type='r8';
    setSkin(model);
    toast('Audi R8 hazırdır!');
  }catch(error){
    console.error('Audi R8 FBX modeli yüklənmədi:',error);
    toast('Audi R8 modeli yüklənmədi. FBX faylını yoxla.');
  }
}
// Keep the default detailed sedan responsive at startup; load the optional R8
// in an idle window after the scene has rendered instead of during initial setup.
if('requestIdleCallback' in window){
  requestIdleCallback(()=>loadPlayerAudiR8(),{timeout:7000});
}else{
  setTimeout(()=>loadPlayerAudiR8(),5000);
}
function ejectDriver(x,z,yaw){
  const road=roadRoutes.reduce((best,r)=>Math.hypot(r.points[0].x-x,r.points[0].z-z)<Math.hypot(best.points[0].x-x,best.points[0].z-z)?r:best);
  makePedestrian(road,pedestrianActors.length);
  const driver=pedestrianActors[pedestrianActors.length-1];
  driver.group.position.set(x+Math.cos(yaw)*2,-.705,z-Math.sin(yaw)*2);driver.angry=5;driver.returning=true;driver.progress=0;
}
function takeCar(agent){
  const position=car.position.clone(),yaw=car.rotation.y,occupied=!agent.parked;
  const mine=skin||buildVehicle('sedan',paint.color.getHex()),theirs=agent.vehicle;
  car.position.set(agent.group.position.x,-.700,agent.group.position.z);car.rotation.y=agent.group.rotation.y;
  agent.fallback.remove(theirs);setSkin(theirs);
  agent.vehicle=mine;mine.position.set(0,0,0);mine.rotation.set(0,0,0);agent.fallback.add(mine);
  agent.group.position.set(position.x,-.705,position.z);agent.group.rotation.y=yaw;agent.group.scale.set(1,1,1);
  agent.parked=true;agent.speed=0;steer=0;
  if(occupied){ejectDriver(car.position.x,car.position.z,car.rotation.y);toast('Sürücü: "Ay qardaş, neynirsən?! Maşınımı qaytar!"');}
  else toast('Maşına mindin');
}
exitBtn.onclick=()=>{exitBtn.blur();toggleExit();};
function updateWalker(dt){
  const forward=(keys.KeyW||keys.ArrowUp||touch.gas)?1:0,back=(keys.KeyS||keys.ArrowDown||touch.brake)?1:0;
  const left=(keys.KeyA||keys.ArrowLeft||touch.left)?1:0,right=(keys.KeyD||keys.ArrowRight||touch.right)?1:0;
  walker.rotation.y+=(left-right)*2.6*dt;
  const sprint=(keys.ShiftLeft||keys.ShiftRight||touch.sprint)?1:0;
  const pace=(forward-back*.6)*(sprint?50/3.6:1.45); // piyada qaçışı maksimum 50 km/saat
  const x=walker.position.x+Math.sin(walker.rotation.y)*pace*dt,z=walker.position.z+Math.cos(walker.rotation.y)*pace*dt;
  if(!blockedPoint(x,z)&&Math.hypot(x-car.position.x,z-car.position.z)>1.2){walker.position.x=x;walker.position.z=z;}
  walkPhase+=dt*Math.abs(pace)*3;
  const swing=pace?Math.sin(walkPhase)*.6:0;
  walkerLegs[0].rotation.x=swing;walkerLegs[1].rotation.x=-swing;walkerArms[0].rotation.x=-swing*.7;handPhone.visible=!phone.hidden;walkerArms[1].rotation.x=phone.hidden?swing*.7:-1.25;
  document.querySelector('#speed').textContent=Math.round(Math.abs(pace)*3.6);
  document.querySelector('#gear').textContent='P';
}

// ---------------- Talking to people ----------------
let talkPed=null;
const talkBtn=document.querySelector('#talkBtn'),talkBox=document.querySelector('#talkBox');
function nearestPed(){
  let best=null,bestDistance=3.5;
  for(const ped of pedestrianActors){if(ped.down)continue;const d=ped.group.position.distanceTo(walker.position);if(d<bestDistance){best=ped;bestDistance=d;}}
  return best;
}
// Where a point lies, described from the player's point of view.
function directionTo(x,z){
  const p=onFoot?walker:car,dx=x-p.position.x,dz=z-p.position.z,yaw=p.rotation.y;
  const forward=dx*Math.sin(yaw)+dz*Math.cos(yaw),right=dz*Math.sin(yaw)-dx*Math.cos(yaw);
  const side=Math.abs(forward)>Math.abs(right)?(forward>0?'qabaqda':'arxada'):(right>0?'sağda':'solda');
  return `${side}, təxminən ${Math.round(Math.hypot(dx,dz))} metr aralıda`;
}
function say(text){document.querySelector('#talkText').textContent=text;}
function startTalk(){
  if(isPaused||!onFoot)return;
  const ped=nearestPed();if(!ped){toast('Yaxınlıqda adam yoxdur');return;}
  talkPed=ped;talkBox.hidden=false;
  say(['Salam, buyurun.','Salam! Nə lazımdır?','Xoş gördük, eşidirəm.'][pedestrianActors.indexOf(ped)%3]);
}
function closeTalk(){talkPed=null;talkBox.hidden=true;}
function updateTalk(){
  talkBtn.hidden=!!talkPed||!nearestPed();
  if(talkPed&&talkPed.group.position.distanceTo(walker.position)>5)closeTalk();
}
const answers={
  how:()=>['Yaxşıyam, sağ olun. Siz necəsiniz?','Pis deyil, işə tələsirəm.','Əla! Hava da gözəldir.'][pedestrianActors.indexOf(talkPed)%3],
  way:()=>{const t=currentTarget();return `${t.name}? O yer ${directionTo(t.x,t.z)}.`;},
  car:()=>`Maşınınız ${directionTo(car.position.x,car.position.z)}.`
};
talkBox.querySelectorAll('[data-ask]').forEach(button=>button.onclick=()=>{button.blur();if(button.dataset.ask==='bye')closeTalk();else say(answers[button.dataset.ask]());});
talkBtn.onclick=()=>{talkBtn.blur();startTalk();};

// ---------------- Phone ----------------
const phone=document.querySelector('#phone'),phoneScreen=document.querySelector('#phoneScreen'),phoneMap=document.querySelector('#phoneMap');
function togglePhone(){phone.hidden=!phone.hidden;if(!phone.hidden)openApp('mission');}
function drawPhoneMap(){
  const ctx=phoneMap.getContext('2d'),size=phoneMap.width,me=(onFoot?walker:car).position;
  const scale=size/1200,point=(x,z)=>[size/2+(x-me.x)*scale,size/2+(z-me.z)*scale];
  ctx.fillStyle='#d9d5ca';ctx.fillRect(0,0,size,size);
  ctx.strokeStyle='#4b555c';ctx.lineWidth=2;ctx.beginPath();
  for(const route of roadRoutes)route.points.forEach((q,i)=>i?ctx.lineTo(...point(q.x,q.z)):ctx.moveTo(...point(q.x,q.z)));
  ctx.stroke();
  ctx.strokeStyle='#168bff';ctx.lineWidth=3;ctx.beginPath();
  guide.forEach((q,i)=>i?ctx.lineTo(...point(q.x,q.z)):ctx.moveTo(...point(q.x,q.z)));ctx.stroke();
  const goal=currentTarget();
  for(const [x,z,color] of [[goal.x,goal.z,'#e8930c'],[car.position.x,car.position.z,'#c0262d'],[me.x,me.z,'#0a84ff']]){
    ctx.fillStyle=color;ctx.beginPath();ctx.arc(...point(x,z),6,0,Math.PI*2);ctx.fill();
  }
  ctx.fillStyle='#111';ctx.font='bold 12px sans-serif';ctx.textAlign='center';
  for(const [t,x,z] of places)ctx.fillText(t,...point(x,z));
  ctx.fillText(goal.name,...point(goal.x,goal.z));
}
function bringCar(){
  if(!onFoot){toast('Sən artıq maşındasan');return;}
  let best=null,bestDistance=Infinity;
  for(const route of roadRoutes)for(const q of route.points){
    const d=Math.hypot(q.x-walker.position.x,q.z-walker.position.z);
    if(d>5&&d<bestDistance){best={q,route};bestDistance=d;}
  }
  if(!best)return;
  const a=best.route.points[0],b=best.route.points[1];
  car.position.set(best.q.x,-.700,best.q.z);car.rotation.y=Math.atan2(b.x-a.x,b.z-a.z);
  toast('Maşın yaxınlığa gətirildi');
}
const JOBS={
  taxi:{name:'Taksi sürücüsü',type:'taxi',stops:2,reward:400,label:['Sərnişin','Mənzil'],messages:['Sərnişin mindi. Mənzilə sür!']},
  bus:{name:'Avtobus sürücüsü',type:'bus',stops:4,reward:700,label:['Dayanacaq'],messages:['Sərnişinlər mindi. Növbəti dayanacaq!']},
  garbage:{name:'Zibil maşını',type:'garbage',stops:5,reward:650,label:['Zibil qutusu'],messages:['Zibil yığıldı. Növbəti ünvan!']},
  police:{name:'Polis patrulu',type:'police',stops:4,reward:600,label:['Patrul nöqtəsi'],messages:['Ərazi sakitdir. Davam et!']},
  courier:{name:'Kuryer',type:'van',stops:3,reward:500,label:['Bağlama ünvanı'],messages:['Bağlama təhvil verildi!']}
};
Object.assign(JOBS,{
  ambulance:{name:'Təcili yardım',type:'van',stops:2,reward:800,label:['Xəstə','Xəstəxana'],messages:['Xəstə maşındadır. Tez xəstəxanaya!']},
  pizza:{name:'Pizza çatdırılması',type:'sedan',stops:4,reward:450,label:['Sifarişçi'],messages:['Pizza təhvil verildi!']},
  cash:{name:'İnkassator',type:'van',stops:3,reward:900,label:['Bank məntəqəsi'],messages:['Pul kisəsi götürüldü!']},
  fans:{name:'Azarkeş avtobusu',type:'bus',stops:3,reward:850,label:['Azarkeş dayanacağı'],messages:['Azarkeşlər mindi!']},
  clean:{name:'Gecə zibil növbəsi',type:'garbage',stops:7,reward:1100,label:['Konteyner'],messages:['Konteyner boşaldıldı!']}
});
function startJob(key){
  if(Math.abs(speed)>2){toast('Əvvəlcə maşını saxla');return;}
  if(onFoot){bringCar();}
  const spec=JOBS[key],points=[];let from=car.position;
  for(let i=0;i<spec.stops;i++){
    const options=roadRoutes.filter(r=>{const d=Math.hypot(r.points[0].x-from.x,r.points[0].z-from.z);return d>120&&d<350&&r.length>20;});
    const road=options[Math.floor(rand()*options.length)]||roadRoutes[i];
    const q=sampleRoad(road,road.length/2,1);points.push({x:q.x,z:q.z,name:`${spec.label[i%spec.label.length]} ${i+1}/${spec.stops}`});from=q;
  }
  job={...spec,points,step:0};setSkin(buildVehicle(spec.type,paint.color.getHex()));setMission();
  phoneScreen.textContent=`${spec.name} işi başladı. Hər nöqtədə maşını saxla. Qazanc: ${spec.reward} ₼.`;
}
// Shortest drive along the road graph (one-way streets respected).
function roadPath(from,to){
  const nodes=new Map();
  const node=(key,p)=>{if(!nodes.has(key))nodes.set(key,{p,edges:[],d:Infinity,prev:null,done:false});return nodes.get(key);};
  for(const r of roadRoutes){
    const a=node(r.startKey,r.points[0]),b=node(r.endKey,r.points[r.points.length-1]);
    a.edges.push({to:b,length:r.length,points:r.points});
    if(!r.oneway)b.edges.push({to:a,length:r.length,points:[...r.points].reverse()});
  }
  const nearest=q=>[...nodes.values()].reduce((best,n)=>Math.hypot(n.p.x-q.x,n.p.z-q.z)<Math.hypot(best.p.x-q.x,best.p.z-q.z)?n:best);
  const start=nearest(from),goal=nearest(to),open=new Set([start]);start.d=0;
  while(open.size){
    let current=null;for(const n of open)if(!current||n.d<current.d)current=n;
    open.delete(current);current.done=true;if(current===goal)break;
    for(const e of current.edges){if(!e.to.done&&current.d+e.length<e.to.d){e.to.d=current.d+e.length;e.to.prev={from:current,e};open.add(e.to);}}
  }
  if(!goal.prev)return null;
  let points=[];for(let n=goal;n.prev;n=n.prev.from)points=n.prev.e.points.concat(points);
  return points;
}
let ride=null;
let guide=[],guideAge=0,guideKey='';
function updateGuide(dt){
  const me=(onFoot?walker:car).position,target=currentTarget(),key=`${target.x},${target.z}`;
  guideAge-=dt;if(guideAge>0&&key===guideKey)return;
  guideAge=1.5;guideKey=key;
  const path=roadPath(me,target)||[];
  // Skip the part already behind the player.
  let first=0,best=Infinity;
  for(let i=0;i<Math.min(path.length,40);i++){const d=Math.hypot(path[i].x-me.x,path[i].z-me.z);if(d<best){best=d;first=i;}}
  guide=[...path.slice(first),{x:target.x,z:target.z}];
}
function orderTaxi(target){
  if(!onFoot){toast('Taksi çağırmaq üçün maşından en');return;}
  if(ride)return;
  const points=roadPath(walker.position,target);
  if(!points){toast('Bu ünvana yol tapılmadı');return;}
  let length=0;for(let i=1;i<points.length;i++)length+=Math.hypot(points[i].x-points[i-1].x,points[i].z-points[i-1].z);
  const fare=Math.max(3,Math.round(length/100));
  const taxi=buildVehicle('taxi',0);scene.add(taxi);taxi.position.set(points[0].x,-.705,points[0].z);
  ride={taxi,points,index:1,fare};closeTalk();phone.hidden=true;walker.visible=false;
  toast(`Taksi gəldi. Qiymət: ${fare} ₼`);
}
function endRide(){
  const end=ride.taxi.position,yaw=ride.taxi.rotation.y;
  const x=end.x+Math.cos(yaw)*2.2,z=end.z-Math.sin(yaw)*2.2;
  if(blockedPoint(x,z))walker.position.set(end.x,-.66,end.z);else walker.position.set(x,-.66,z);
  cash-=ride.fare;document.querySelector('#cash').textContent=cash.toLocaleString('az-AZ')+' ₼';
  toast(`Çatdıq. -${ride.fare} ₼`);scene.remove(ride.taxi);ride=null;walker.visible=true;
}
function updateRide(dt){
  let move=16*dt;const taxi=ride.taxi;
  while(move>0&&ride.index<ride.points.length){
    const q=ride.points[ride.index],dx=q.x-taxi.position.x,dz=q.z-taxi.position.z,d=Math.hypot(dx,dz);
    if(d>.01)taxi.rotation.y=Math.atan2(dx,dz);
    if(d<=move){taxi.position.x=q.x;taxi.position.z=q.z;move-=d;ride.index++;}
    else{taxi.position.x+=dx/d*move;taxi.position.z+=dz/d*move;move=0;}
  }
  walker.position.set(taxi.position.x,-.66,taxi.position.z);walker.rotation.y=taxi.rotation.y;
  if(ride.index>=ride.points.length)endRide();
}
const photoView=document.querySelector('#photoView'),photoLink=document.querySelector('#photoLink'),photoCamera=new THREE.PerspectiveCamera(60,1,.1,1200);
function takePhoto(selfie){
  const me=onFoot?walker:car,dir=new THREE.Vector3(Math.sin(me.rotation.y+camYaw),0,Math.cos(me.rotation.y+camYaw));
  const eye=me.position.clone();eye.y+=onFoot?1.65:2.3;
  photoCamera.aspect=innerWidth/innerHeight;photoCamera.updateProjectionMatrix();
  if(selfie){photoCamera.position.copy(eye).addScaledVector(dir,1.3);photoCamera.lookAt(eye.x,eye.y-.15,eye.z);}
  else{photoCamera.position.copy(eye).addScaledVector(dir,onFoot?.3:3);photoCamera.lookAt(eye.clone().addScaledVector(dir,20));}
  renderer.render(scene,photoCamera);
  const url=canvas.toDataURL('image/jpeg',.9);
  photoView.src=url;photoLink.href=url;photoView.hidden=photoLink.hidden=false;
}
function showList(entries){
  const list=document.querySelector('#phoneList');list.textContent='';
  for(const [label,action] of entries){const b=document.createElement('button');b.textContent=label;b.onclick=()=>{b.blur();action();};list.appendChild(b);}
}
function openApp(app){
  phoneMap.hidden=app!=='map';photoView.hidden=photoLink.hidden=true;showList([]);
  if(app==='jobs'){phoneScreen.textContent='İş bölməsi: bir iş seç.';showList(Object.entries(JOBS).map(([key,j])=>[`${j.name} · ${j.reward} ₼`,()=>startJob(key)]));}
  if(app==='taxi'){phoneScreen.textContent='Taksi: hara gedirik?';showList(missionTargets.slice(0,6).map(t=>[t.name,()=>orderTaxi(t)]));}
  if(app==='repair'){
    if(Math.abs(speed)>1)phoneScreen.textContent='Əvvəlcə maşını saxla.';
    else if(car.scale.y>=1&&car.scale.z>=1)phoneScreen.textContent='Maşın saz vəziyyətdədir.';
    else{car.scale.set(1,1,1);cash-=100;document.querySelector('#cash').textContent=cash.toLocaleString('az-AZ')+' ₼';phoneScreen.textContent='Maşın təmir edildi. -100 ₼';}
  }
  if(app==='camera'){phoneScreen.textContent='Kamera: ekranı çəkib istiqaməti seç.';showList([['📷 Şəkil çək',()=>takePhoto(false)],['🤳 Selfi',()=>takePhoto(true)]]);}
  const target=currentTarget();
  if(app==='mission')phoneScreen.textContent=`Tapşırıq: ${target.name}. ${directionTo(target.x,target.z)}. Balans: ${cash} ₼.`;
  if(app==='map'){phoneScreen.textContent='Mavi: sən · Qırmızı: maşın · Sarı: hədəf';drawPhoneMap();}
  if(app==='car'){bringCar();phoneScreen.textContent=`Maşın ${directionTo(car.position.x,car.position.z)}.`;}
  if(app==='call'){
    job=null;setSkin(null);missionIndex=(missionIndex+1)%missionTargets.length;setMission();
    const next=missionTargets[missionIndex];
    phoneScreen.textContent=`Dispetçer: "Yeni sifariş var. Ünvan: ${next.name}."`;
  }
}
phone.querySelectorAll('[data-app]').forEach(button=>button.onclick=()=>{button.blur();openApp(button.dataset.app);});
document.querySelector('#phoneBtn').onclick=event=>{event.currentTarget.blur();togglePhone();};

// ---------------- Input and game controls ----------------
const keys=Object.create(null);
const touch={left:false,right:false,gas:false,brake:false,handbrake:false,sprint:false};
const controlNames=Object.keys(touch);
const touchHolders=new Map(controlNames.map(name=>[name,new Set()]));
const pointerControls=new Map();
function refreshTouchState(){
  for(const name of controlNames)touch[name]=touchHolders.get(name).size>0;
  document.querySelectorAll('[data-control]').forEach(button=>{
    const active=!!touch[button.dataset.control];
    button.classList.toggle('pressed',active);
    button.setAttribute('aria-pressed',active?'true':'false');
  });
}
function addTouchHolder(action,id){touchHolders.get(action)?.add(id);refreshTouchState();}
function removeTouchHolder(id){
  const action=pointerControls.get(id);if(!action)return;
  pointerControls.delete(id);touchHolders.get(action)?.delete(id);refreshTouchState();
}
function clearAllControls(){
  Object.keys(keys).forEach(code=>keys[code]=false);
  pointerControls.clear();touchHolders.forEach(set=>set.clear());refreshTouchState();
}
addEventListener('keydown',e=>{
  keys[e.code]=true;
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
  if(e.code==='KeyC'&&!e.repeat&&!onFoot)toggleCamera();
  if(e.code==='KeyE'&&!e.repeat)toggleExit();
  if(e.code==='KeyT'&&!e.repeat)startTalk();
  if(e.code==='KeyP'&&!e.repeat)togglePhone();
  if(e.code==='KeyR'&&!e.repeat)resetCar();
  if(e.code==='Escape'&&!e.repeat)setPaused(!isPaused);
},{passive:false});
addEventListener('keyup',e=>{keys[e.code]=false;});
addEventListener('blur',clearAllControls);
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearAllControls();});
for(const button of document.querySelectorAll('[data-control]')){
  const action=button.dataset.control;
  button.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    e.preventDefault();e.stopPropagation();
    const id=`p:${e.pointerId}`;
    if(pointerControls.has(id))return;
    pointerControls.set(id,action);addTouchHolder(action,id);
    try{button.setPointerCapture(e.pointerId);}catch(_){ }
    if(!audioReady)startEngineAudio();
    if(audioCtx?.state==='suspended')audioCtx.resume();
  },{passive:false});
}
addEventListener('pointerup',e=>removeTouchHolder(`p:${e.pointerId}`));
addEventListener('pointercancel',e=>removeTouchHolder(`p:${e.pointerId}`));
addEventListener('lostpointercapture',e=>removeTouchHolder(`p:${e.pointerId}`));
addEventListener('contextmenu',e=>e.preventDefault());
let cameraMode=0; // 0 chase, 1 bonnet, 2 cockpit
let firstPerson=false;
let isPaused=false,audioMuted=false;
function setPaused(value){
  isPaused=value;
  if(isPaused)clearAllControls();
  document.querySelector('#pauseOverlay').classList.toggle('visible',isPaused);
  document.querySelector('#pauseBtn').textContent=isPaused?'DAVAM ET':'PAUZA';
  engineSamples.forEach(a=>{if(a.player){if(isPaused)a.player.pause();else if(audioReady&&!audioMuted)a.player.play().catch(()=>{});}});
  if(roadAudio){if(isPaused)roadAudio.pause();else if(audioReady&&!audioMuted)roadAudio.play().catch(()=>{});}
}
document.querySelector('#pauseBtn').onclick=()=>setPaused(!isPaused);
document.querySelector('#resumeBtn').onclick=()=>setPaused(false);
document.querySelector('#soundBtn').onclick=()=>{
  audioMuted=!audioMuted;
  document.querySelector('#soundBtn').textContent=audioMuted?'SƏS: SÖNÜLÜ':'SƏS: AÇIQ';
  if(audioMuted){engineSamples.forEach(a=>{if(a.player)a.player.volume=0});if(roadAudio)roadAudio.volume=0;}
  else if(audioReady&&!isPaused){engineSamples.forEach(a=>{if(a.player)a.player.play().catch(()=>{})});if(roadAudio)roadAudio.play().catch(()=>{});}
};
function toggleCamera(){
  camYaw=0;
  cameraMode=(cameraMode+1)%3;
  firstPerson=cameraMode===2;
  exterior.visible=!firstPerson;
  cockpit.visible=firstPerson;
  const labels=['KAMERA: ARXADAN','KAMERA: KAPOT','KAMERA: SALON'];
  document.querySelector('#cameraBtn').textContent=labels[cameraMode];
}
document.querySelector('#cameraBtn').onclick=()=>{if(!onFoot)toggleCamera();};
function resetCar(){busRide=null;menu.hidden=true;if(ride){scene.remove(ride.taxi);ride=null;}clearAllControls();closeTalk();setOnFoot(false);car.scale.set(1,1,1);car.position.set(PLAYER_START.x,-.700,PLAYER_START.z);car.rotation.set(0,PLAYER_START.yaw,0);speed=0;steer=0;lateralVelocity=0;damageKick=0;cameraMode=0;firstPerson=false;exterior.visible=true;cockpit.visible=false;document.querySelector('#cameraBtn').textContent='KAMERA: ARXADAN';toast('Avtomobil başlanğıc nöqtəsinə qaytarıldı')}
document.querySelector('#resetBtn').onclick=resetCar;
let speed=0,steer=0,last=performance.now();

// Local engine sound pack: layered idle/cruise/high-rev loops + tyre/road wash.
let audioReady=false;
const engineAudio={};
let roadAudio=null;
const engineSamples=[
  {name:'idle', rpm:850, player:null},
  {name:'cruise', rpm:2300, player:null},
  {name:'high', rpm:4200, player:null}
];
function startEngineAudio(){
  if(audioReady)return;
  audioReady=true;
  for(const sample of engineSamples){
    const player=new Audio(`sounds/engine_${sample.name}.wav`);
    player.loop=true;player.preload='auto';player.volume=0;
    player.preservesPitch=false;
    sample.player=player;
    player.play().catch(()=>{audioReady=false;});
  }
  roadAudio=new Audio('sounds/road_noise.wav');
  roadAudio.loop=true;roadAudio.preload='auto';roadAudio.volume=0;
  roadAudio.play().catch(()=>{});
}
addEventListener('pointerdown',startEngineAudio,{once:true});
addEventListener('keydown',startEngineAudio,{once:true});
function updateEngineSound(){
  if(!audioReady||audioMuted)return;
  const throttle=(keys.KeyW||keys.ArrowUp||touch.gas)?1:0;
  const absSpeed=Math.abs(speed);
  const rpm=THREE.MathUtils.clamp(820 + absSpeed*48 + throttle*950,820,5100);
  // Smoothly blend the three genuine loop layers as revs rise.
  const low=THREE.MathUtils.clamp(1-(rpm-850)/1650,0,1);
  const mid=THREE.MathUtils.clamp(1-Math.abs(rpm-2450)/1900,0,1);
  const high=THREE.MathUtils.clamp((rpm-3000)/1500,0,1);
  const total=Math.max(.001,low+mid+high);
  const weights=[low/total,mid/total,high/total];
  engineSamples.forEach((sample,i)=>{
    if(!sample.player)return;
    sample.player.playbackRate=THREE.MathUtils.clamp(rpm/sample.rpm,.78,1.28);
    sample.player.volume=(.16 + throttle*.08)*weights[i];
  });
  if(roadAudio){
    roadAudio.playbackRate=THREE.MathUtils.clamp(.75+absSpeed/85,.75,1.35);
    roadAudio.volume=THREE.MathUtils.clamp(absSpeed/48,0,1)*.17;
  }
}
function toast(t){const el=document.querySelector('#toast');el.textContent=t;el.style.opacity=1;setTimeout(()=>el.style.opacity=0,1800)}
let suspensionPhase=0,damageKick=0,lastCollisionToast=0;
let lateralVelocity=0,totalFines=0,speedingTimer=0,lastSpeedingFine=0,lastImpactFine=0,lastPedFine=0;
function chargeFine(reason,amount=30){
  amount=30; // Bütün cərimələr sabit 30 ₼
  totalFines+=amount;
  cash-=amount;
  document.querySelector('#cash').textContent=cash.toLocaleString('az-AZ')+' ₼';
  const finesNode=document.querySelector('#fines');
  if(finesNode)finesNode.textContent=totalFines.toLocaleString('az-AZ')+' ₼';
  toast(`${reason} • -${amount} ₼`);
}
function mapBuildingAt(worldX,worldZ){
  if(!mapBuildingGrid)return false;
  const gx=Math.floor((worldX/MAP_WORLD_SIZE+.5)*GRID_SIZE);
  const gy=Math.floor((worldZ/MAP_WORLD_SIZE+.5)*GRID_SIZE);
  if(gx<0||gy<0||gx>=GRID_SIZE||gy>=GRID_SIZE)return true;
  return mapBuildingGrid[gy*GRID_SIZE+gx]===1;
}
function mapWaterAt(worldX,worldZ){
  if(!mapWaterGrid)return false;
  const gx=Math.floor((worldX/MAP_WORLD_SIZE+.5)*GRID_SIZE);
  const gy=Math.floor((worldZ/MAP_WORLD_SIZE+.5)*GRID_SIZE);
  if(gx<0||gy<0||gx>=GRID_SIZE||gy>=GRID_SIZE)return true;
  return mapWaterGrid[gy*GRID_SIZE+gx]===1;
}
// Points of the car footprint in local space: [side, forward].
let lengthScale=1,skin=null; // skin: non-sedan body worn by the player car
const playerType=()=>skin?skin.userData.type:'sedan';
var extraReady=false;
const CAR_FOOTPRINT=[[0,0],[.95,2.2],[-.95,2.2],[.95,-2.2],[-.95,-2.2],[.95,0],[-.95,0],[0,2.2],[0,-2.2]];
function blockedPoint(x,z){
  if(typeof gateBlocks==='function'&&extraReady&&gateBlocks(x,z))return true;
  if(Math.abs(x)>MAP_WORLD_SIZE/2-5||Math.abs(z)>MAP_WORLD_SIZE/2-5)return true;
  if(mapBuildingAt(x,z)||mapWaterAt(x,z))return true;
  for(const r of buildingRects){
    if(Math.abs(x-r.x)<r.w/2&&Math.abs(z-r.z)<r.d/2)return true;
  }
  if(onFoot&&poles.some(q=>!q.down&&Math.hypot(x-q.x,z-q.z)<q.r))return true;
  for(const t of treeObstacles){
    if(Math.hypot(x-t.x,z-t.z)<t.r)return true;
  }
  return false;
}
function blockedCount(x,z,yaw){
  const sin=Math.sin(yaw),cos=Math.cos(yaw);
  let count=0;
  for(const [side,forward] of CAR_FOOTPRINT){
    if(blockedPoint(x+side*cos+forward*lengthScale*sin,z-side*sin+forward*lengthScale*cos))count++;
  }
  return count;
}
function carsOverlap(agent,playerPosition=car.position,playerYaw=car.rotation.y){
  const o=agent.group,dx=o.position.x-playerPosition.x,dz=o.position.z-playerPosition.z;
  const list=[[playerYaw,.98,VEHICLE_LENGTH[playerType()]/2*car.scale.z],[o.rotation.y,agent.vehicle.userData.type==='bus'?1.25:.98,VEHICLE_LENGTH[agent.vehicle.userData.type]/2]];
  const axes=list.flatMap(([y])=>[[Math.sin(y),Math.cos(y)],[Math.cos(y),-Math.sin(y)]]);
  // Leave a small clearance margin so close parallel traffic is not treated as a crash.
  return axes.every(([ax,az])=>{
    const separation=Math.abs(dx*ax+dz*az);
    const radius=list.reduce((sum,[y,w,l])=>sum+l*Math.abs(Math.sin(y)*ax+Math.cos(y)*az)+w*Math.abs(Math.cos(y)*ax-Math.sin(y)*az),0);
    return separation<radius-.14;
  });
}
function hitsPole(q){
  const sin=Math.sin(car.rotation.y),cos=Math.cos(car.rotation.y),dx=q.x-car.position.x,dz=q.z-car.position.z;
  const side=Math.abs(dx*cos-dz*sin),front=Math.abs(dx*sin+dz*cos);
  return Math.hypot(Math.max(0,side-1.05),Math.max(0,front-2.35*lengthScale*car.scale.z))<q.r;
}
function checkPoles(oldPosition,oldYaw){
  for(const q of poles){
    if(q.down||Math.hypot(q.x-car.position.x,q.z-car.position.z)>8||!hitsPole(q))continue;
    const way=Math.sign(speed)||1,force=Math.abs(speed);
    car.position.copy(oldPosition);car.rotation.y=oldYaw;speed=-speed*.2;lateralVelocity=0;
    if(force>.25){q.down=true;q.axis.set(Math.cos(oldYaw)*way,0,-Math.sin(oldYaw)*way);damageCar(q.tree ? .14 : .08);toast(q.tree?'Ağac yıxıldı! Maşın zədələndi':'İşıq dirəyi yıxıldı! Maşın zədələndi');}
    break;
  }
}
function checkPlayerCollisions(oldPosition,newPosition,dt,oldYaw){
  // Sweep the vehicle's centre along its movement to avoid passing through thin obstacles.
  const travel=oldPosition.distanceTo(newPosition);
  const steps=Math.max(1,Math.ceil(travel/.55));
  let safe=oldPosition.clone(),staticHit=false;
  // If the car already overlaps an obstacle, allow moves that do not make it worse.
  const allowed=blockedCount(oldPosition.x,oldPosition.z,oldYaw);
  // Undo a turn that would swing the body into a wall.
  if(blockedCount(oldPosition.x,oldPosition.z,car.rotation.y)>allowed)car.rotation.y=oldYaw;
  for(let i=1;i<=steps;i++){
    const candidate=oldPosition.clone().lerp(newPosition,i/steps);
    if(blockedCount(candidate.x,candidate.z,car.rotation.y)>allowed){staticHit=true;break;}
    safe.copy(candidate);
  }
  if(staticHit){
    car.position.copy(safe);

    speed=-speed*.12;
    lateralVelocity*=-.18;
    damageKick=Math.min(1.35,damageKick+.7);
    if(performance.now()-lastCollisionToast>900){toast('Maneəyə dəydin! Sürət azaldıldı.');lastCollisionToast=performance.now();}
  }
  // Vehicle-to-vehicle impacts: one registered impact per contact, with a short cooldown.
  for(const agent of trafficCars){
    const dx=car.position.x-agent.group.position.x,dz=car.position.z-agent.group.position.z;
    const distance=Math.hypot(dx,dz);
    const oldDistance=Math.hypot(oldPosition.x-agent.group.position.x,oldPosition.z-agent.group.position.z);
    // Only block movement that brings the cars closer, so the player can always pull away.
    const reach=3.05+(VEHICLE_LENGTH[agent.vehicle.userData.type]+VEHICLE_LENGTH[playerType()]-9.2)/2;
    if(distance<reach+1&&distance<oldDistance&&carsOverlap(agent)&&!carsOverlap(agent,oldPosition,oldYaw)){
      car.position.copy(oldPosition);
      const impactSpeed=Math.abs(speed);
      speed*=-.18;lateralVelocity*=.22;
      agent.speed=Math.max(1,agent.speed*.58);
      damageKick=Math.min(1.45,damageKick+.8);
      if(impactSpeed>5&&performance.now()-lastImpactFine>5000){
        chargeFine('Yol-nəqliyyat hadisəsi',120);lastImpactFine=performance.now();
      }else if(performance.now()-lastCollisionToast>900){
        toast('Avtomobillə toqquşma!');lastCollisionToast=performance.now();
      }
      break;
    }
  }
  // Non-graphic pedestrian knockdown animation with cooldown-protected penalty.
  for(const ped of pedestrianActors){
    if(ped.down)continue;
    const d=Math.hypot(car.position.x-ped.group.position.x,car.position.z-ped.group.position.z);
    if(d<2.15&&Math.abs(speed)>2.2){
      triggerPedestrianFall(ped,'player');
      const impactSpeed=Math.abs(speed);
      speed*=impactSpeed>12?.42:.68;lateralVelocity*=.25;
      damageKick=Math.min(1.4,damageKick+.45);
      if(performance.now()-lastPedFine>4000){chargeFine('Piyadaya yol verməmə',300);lastPedFine=performance.now();}
      break;
    }
  }
}
function checkTrafficOffences(oldPosition,newPosition,dt,forward,reverse){
  const speedKmh=Math.abs(speed)*3.6;
  if(speedKmh>200){
    speedingTimer+=dt;
    if(speedingTimer>2.8&&performance.now()-lastSpeedingFine>15000){
      chargeFine('Sürət həddini aşma',50);
      lastSpeedingFine=performance.now();
      speedingTimer=0;
    }
  }else speedingTimer=Math.max(0,speedingTimer-dt*1.5);

}
let dayClock=0.50; // Start at midday; one full day lasts four real minutes.
function updateDayNight(dt){
  dayClock=(dayClock+dt/7200)%1; // 1 game hour = 5 real minutes
  const angle=dayClock*Math.PI*2-Math.PI/2;
  const sunHeight=Math.sin(angle);
  const daylight=THREE.MathUtils.clamp((sunHeight+.12)/.82,0,1);
  sun.position.set(Math.cos(angle)*145,Math.max(8,sunHeight*150),Math.sin(angle*.72)*95);
  sun.intensity=.12+daylight*2.35;
  hemiLight.intensity=.28+daylight*1.48;
  ambientNight.intensity=(1-daylight)*.48;
  const nightSky=new THREE.Color(0x091522),daySky=new THREE.Color(0x91b9d0);
  const sky=nightSky.lerp(daySky,daylight);
  scene.background.copy(sky);scene.fog.color.copy(sky);
  const night=1-daylight;
  carHeadlights.forEach(light=>{light.intensity=night>.35?2.2*night:0;});
  const hour=Math.floor(dayClock*24),minute=Math.floor((dayClock*24-hour)*60);
  const timeNode=document.querySelector('#timeOfDay');
  const labelNode=document.querySelector('#timeLabel');
  if(timeNode)timeNode.textContent=String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');
  if(labelNode)labelNode.textContent=night>.55?'GECƏ':daylight<.55?'SÜBH / AXŞAM':'GÜNDÜZ';
}

function update(dt){
  if(onFoot){
    speed=0;if(ride)updateRide(dt);else if(!busRide){updateWalker(dt);updateTalk();}updateDayNight(dt);updateEngineSound();updateTraffic(dt);drawMinimap();return;
  }
  const forward=!!(keys.KeyW||keys.ArrowUp||touch.gas);
  const reverse=!!(keys.KeyS||keys.ArrowDown||touch.brake);
  const left=!!(keys.KeyA||keys.ArrowLeft||touch.left);
  const right=!!(keys.KeyD||keys.ArrowRight||touch.right);
  const handbrake=!!(keys.Space||touch.handbrake);
  // Positive yaw turns towards screen-left in the chase view.
  const steeringCommand=(left&&!right)?1:(right&&!left)?-1:0;

  // Mass, drag and braking are approximated with a stable arcade-simulation model.
  if(forward){
    const traction=THREE.MathUtils.clamp(1-Math.abs(speed)/62,.18,1);
    speed+=12.5*traction*dt;
  }
  if(reverse){
    if(speed>0)speed=Math.max(0,speed-22*dt);
    else speed-=4.8*dt;
  }
  if(!forward&&!reverse)speed=THREE.MathUtils.damp(speed,0,0.42,dt);
  if(handbrake)speed=THREE.MathUtils.damp(speed,0,2.8,dt);
  speed=THREE.MathUtils.clamp(speed,-8.5,220/3.6);
  steer=THREE.MathUtils.damp(steer,steeringCommand,9,dt);

  const speedFactor=Math.min(Math.abs(speed)/8,1);
  const reverseSign=Math.sign(speed||1);
  const grip=handbrake ? 0.72 : 3.8;
  const turnRate=(.30+1.10*speedFactor)*(handbrake?1.35:1);
  const oldYaw=car.rotation.y;
  if(Math.abs(speed)>.15)car.rotation.y+=steer*turnRate*dt*reverseSign;

  const dir=new THREE.Vector3(Math.sin(car.rotation.y),0,Math.cos(car.rotation.y));
  const side=new THREE.Vector3(dir.z,0,-dir.x);
  // Lateral tyre slip decays under normal grip; handbrake permits a wider drift.
  lateralVelocity+=steer*Math.abs(speed)*(handbrake?1.15:.20)*dt;
  lateralVelocity=THREE.MathUtils.damp(lateralVelocity,0,grip,dt);
  const oldPosition=car.position.clone();
  car.position.addScaledVector(dir,speed*dt);
  car.position.addScaledVector(side,lateralVelocity*dt);
  const newPosition=car.position.clone();

  checkTrafficOffences(oldPosition,newPosition,dt,forward,reverse);
  checkPlayerCollisions(oldPosition,newPosition,dt,oldYaw);
  checkPoles(oldPosition,oldYaw);

  // Visual suspension, body roll, wheel steer and impact shake.
  suspensionPhase+=dt*(4.5+Math.abs(speed)*.28);
  damageKick=THREE.MathUtils.damp(damageKick,0,2.1,dt);
  const bodyBob=Math.sin(suspensionPhase)*.025*Math.min(1,Math.abs(speed)/5);
  const bodyRoll=-steer*.055*speedFactor+Math.sin(suspensionPhase*.5)*.006;
  exterior.position.y=bodyBob-damageKick*.055;
  cockpit.position.y=bodyBob-damageKick*.055;
  exterior.rotation.z=THREE.MathUtils.damp(exterior.rotation.z,bodyRoll,4,dt);
  wheels.forEach(w=>{
    w.roll.rotation.x+=speed*dt*2.5;
    w.pivot.rotation.y=w.front?steer*.42:0;
  });
  steeringWheel.rotation.z=-steer*.62;
  const braking=reverse&&!forward;
  tailLamp.emissiveIntensity=braking?2.8:.8;

  updateDayNight(dt);
  updateEngineSound();
  updateTraffic(dt);
  updateMission(dt);
  drawMinimap();

  document.querySelector('#speed').textContent=Math.round(Math.abs(speed)*3.6);
  document.querySelector('#gear').textContent=speed>1?'D':speed< -1?'R':'N';
  const trafficCountNode=document.querySelector('#trafficCount');if(trafficCountNode)trafficCountNode.textContent=String(trafficCars.length);
  const pedCountNode=document.querySelector('#pedCount');if(pedCountNode)pedCountNode.textContent=String(pedestrianActors.length);
}
const camTarget=new THREE.Vector3(),camPos=new THREE.Vector3(),UP=new THREE.Vector3(0,1,0);
let camYaw=0,dragId=null,dragX=0,lastDrag=0;
canvas.addEventListener('pointerdown',e=>{dragId=e.pointerId;dragX=e.clientX;});
addEventListener('pointermove',e=>{if(e.pointerId!==dragId)return;camYaw-=(e.clientX-dragX)*.006;dragX=e.clientX;lastDrag=performance.now();});
for(const type of ['pointerup','pointercancel'])addEventListener(type,e=>{if(e.pointerId===dragId)dragId=null;});
function updateExtras(dt){
  document.body.classList.toggle('inside',cameraMode===2&&!onFoot);
  if(!isPaused)updateGuide(dt);
  if(!onFoot&&dragId===null&&Math.abs(speed)>3&&performance.now()-lastDrag>1500)camYaw=THREE.MathUtils.damp(camYaw,0,2,dt);
  exterior.visible=!firstPerson&&!skin;if(skin)skin.visible=!firstPerson;
  const flash=Math.floor(performance.now()/250)%2;
  policeLights[0].color.setHex(flash?0x2060ff:0x0a1a44);policeLights[1].color.setHex(flash?0x440a0e:0xff2030);
  if(!phone.hidden)document.querySelector('#phoneClock').textContent=document.querySelector('#timeOfDay').textContent;
}
// ===== Yeni: bank, market, park, stadion, ağac, işıqlar, tüstü =====
const Y=-.67,poles=[],signals=[];
const redMt=mat(0xb3202a),whiteMt=mat(0xf2f2ee),greenMt=mat(0x2f8f46),pitchMt=mat(0x2e7d32),courtMt=mat(0xc9793a),blueMt=mat(0x2e6fb0),woodMt=mat(0x6b4a2b),metalMt=mat(0x555c62);
const slab=(w,d,m,x,z,h=.05)=>box(scene,w,h,d,m,x,Y+h/2,z,false);
const solid=(w,h,d,m,x,z)=>{box(scene,w,h,d,m,x,Y+h/2,z);buildingRects.push({x,z,w,d});};
const sign=(t,w,h,bg,x,y,z)=>{addSign(scene,t,w,h,bg,'#ffffff',x,y,z,0);addSign(scene,t,w,h,bg,'#ffffff',x,y,z-.08,Math.PI);};
function tree(x,z){const g=new THREE.Group();g.position.set(x,Y,z);scene.add(g);box(g,.7,3,.7,woodMt,0,1.5,0);
  const c=new THREE.Mesh(new THREE.SphereGeometry(1.9,10,8),greenMt);c.position.y=4;g.add(c);poles.push({g,x,z,r:.8,tree:true,fall:0,down:false,axis:new THREE.Vector3(1,0,0)});}
function pole(x,z,light){const g=new THREE.Group();g.position.set(x,Y,z);scene.add(g);box(g,.25,5,.25,metalMt,0,2.5,0);
  if(light){const head=box(g,.55,1.5,.5,darkPaint,0,5.4,0),bulbs=[0xff2222,0xffcc00,0x22ff55].map((c,i)=>{const b=new THREE.Mesh(new THREE.SphereGeometry(.18,10,8),new THREE.MeshBasicMaterial({color:c}));b.position.set(0,5.85-i*.45,0);b.scale.z=1.7;g.add(b);return b;});signals.push(bulbs);}
  else box(g,.9,.3,.5,lamp,0,5.1,0);
  poles.push({g,x,z,r:.3,fall:0,down:false,axis:new THREE.Vector3(1,0,0)});}
function goalPosts(x,z){for(const s of [-1,1]){box(scene,.2,2.4,.2,whiteMt,x+s*13,Y+1.2,z-3);box(scene,.2,2.4,.2,whiteMt,x+s*13,Y+1.2,z+3);box(scene,.2,.2,6.2,whiteMt,x+s*13,Y+2.4,z);}}
let cityBuilt=false;
let roadPixels=null;
function roadAt(x,z){
  if(!roadPixels){if(!mapMiniImage.naturalWidth)return false;const c=document.createElement('canvas');c.width=c.height=1900;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(mapMiniImage,0,0,1900,1900);roadPixels=g.getImageData(0,0,1900,1900).data;}
  const i=(Math.floor((z/MAP_WORLD_SIZE+.5)*1900)*1900+Math.floor((x/MAP_WORLD_SIZE+.5)*1900))*4;
  return Math.abs(roadPixels[i]-67)+Math.abs(roadPixels[i+1]-73)+Math.abs(roadPixels[i+2]-78)<30;
}
let marketRoof=null;
function buildMarket(mx,mz){
  const wall=(w,d,x,z)=>solid(w,5,d,whiteMt,mx+x,mz+z);
  slab(40,25,mat(0xd8d2c4),mx,mz,.04);
  wall(40,.5,0,-12.5);wall(.5,25,-20,0);wall(.5,25,20,0);for(const k of [-1,1])solid(16.5,5,.2,seeThrough,mx+k*11.75,mz+12.5);
  box(scene,40.6,1.2,.7,greenMt,mx,Y+5.4,mz+12.5);sign('BRAVO',12,2.4,'#2e9b3a',mx,Y+7.2,mz+12.8);
  const goods=[0xd9372b,0xf2b705,0x2e6fb0,0x49a84d,0xe67e22,0x8e44ad].map(c=>mat(c));
  for(const x of [-15,-8,8,15]){solid(1.4,.3,13,woodMt,mx+x,mz-3);
    for(let h=0;h<3;h++){box(scene,1.5,.1,13,metalMt,mx+x,Y+.5+h*.8,mz-3);
      for(let k=0;k<11;k++)box(scene,1,.55,.8,goods[(k+h+Math.abs(x))%6],mx+x,Y+.85+h*.8,mz-8.4+k*1.1);}}
  for(let k=0;k<14;k++){const x=mx-6.5+k;box(scene,.8,.8,.8,goods[k%3===0?0:k%3===1?1:3],x,Y+1.2,mz-11);}
  box(scene,14,.8,1.4,woodMt,mx,Y+.4,mz-11);sign('MEYVƏ-TƏRƏVƏZ',9,1.2,'#2e7d32',mx,Y+3.6,mz-12.1);
  for(const x of [-12,12]){solid(4,1,1.4,metalMt,mx+x,mz+7);box(scene,.6,.6,.6,darkPaint,mx+x,Y+1.3,mz+7);}
  sign('KASSA',3,1,'#c8102e',mx-12,Y+3,mz+7);
  marketRoof=box(scene,40.4,.3,25.4,whiteMt,mx,Y+6.1,mz,false);
}
const places=[['Kapital Bank',128,-47,22],['Bravo',69,-63,32],['Rams Park',-869,-80,100],['Park',-361,-53,50],['Bakı Hospitalı',40,-687,100],['Atraksion Parkı',-396,166,130]];
let placeLabel=null;
function updatePlace(){
  const me=(onFoot?walker:car).position,here=places.find(([,x,z,r])=>Math.hypot(me.x-x,me.z-z)<r);
  if(!placeLabel){placeLabel=document.createElement('div');placeLabel.style.cssText='position:fixed;top:12px;left:50%;transform:translateX(-50%);padding:8px 18px;border-radius:20px;background:#000b;color:#fff;font:bold 16px sans-serif;z-index:5';document.body.appendChild(placeLabel);}
  placeLabel.hidden=!here;if(here)placeLabel.textContent='📍 '+here[0];
  
}
function buildCity(){
  if(cityBuilt)return;cityBuilt=true;
  // Kapital Bank
  buildBank();buildBravo();buildHospital();buildAmusementPark();buildParkSportsActors();createPoliceAndCrime();
  // Park: futbol, voleybol, basketbol
  const px=-361,pz=-53;slab(90,70,mat(0x6fa35a),px,pz,.02);
  slab(34,22,pitchMt,px-20,pz-14);slab(.3,22,whiteMt,px-20,pz-14,.07);goalPosts(px-20,pz-14);
  slab(18,10,blueMt,px+24,pz-18);box(scene,.15,1.1,11,whiteMt,px+24,Y+2,pz-18);
  slab(28,16,courtMt,px,pz+17);for(const s of [-1,1]){box(scene,.25,3.2,.25,metalMt,px+s*13,Y+1.6,pz+17);box(scene,.15,1.2,1.8,whiteMt,px+s*12.7,Y+3.4,pz+17);}
  sign('PARK',8,2,'#2f6b3a',px,Y+4,pz+35);
  for(let i=-42;i<=42;i+=12){if(Math.abs(i)>8){tree(px+i,pz+33);}tree(px+i,pz-33);}
  for(let i=-21;i<=21;i+=12){tree(px-43,pz+i);tree(px+43,pz+i);}
  // Yol kənarı: svetoforlar, küçə işıqları, ağaclar
  let n=0;
  for(const r of roadRoutes){
    for(let d=14;d<r.length&&n<90;d+=28){
      const p=sampleRoad(r,d,1);if(Math.hypot(p.x-PLAYER_START.x,p.z-PLAYER_START.z)>260)continue;
      const len=Math.hypot(p.dx,p.dz)||1;let off=r.width/2+1.6,x,z,tries=0;
      do{x=p.x-p.dz/len*off;z=p.z+p.dx/len*off;off+=1;}while(roadAt(x,z)&&++tries<6);if(roadAt(x,z))continue;
      if(blockedPoint(x,z)||Math.hypot(x-PLAYER_START.x,z-PLAYER_START.z)<10)continue;
      const k=n++%4;if(k===0)pole(x,z,true);else if(k===2)tree(x,z);else pole(x,z,false);
    }
  }
}
function damageCar(amount){car.scale.y=Math.max(.6,car.scale.y-amount);car.scale.z=Math.max(.72,car.scale.z-amount*.7);damageKick=1.4;playerHealth=Math.max(0,playerHealth-Math.round(amount*90));const healthNode=document.querySelector('#healthValue');if(healthNode)healthNode.textContent=playerHealth+'%';}
const puffs=[],puffGeo=new THREE.SphereGeometry(.16,6,5);let puffNext=0,puffTimer=0;
for(let i=0;i<36;i++){const m=new THREE.Mesh(puffGeo,new THREE.MeshBasicMaterial({color:0x9a9da0,transparent:true,depthWrite:false}));m.visible=false;scene.add(m);puffs.push({m,life:0});}
function puff(obj,back){const p=puffs[puffNext++%puffs.length],y=obj.rotation.y;
  p.m.position.set(obj.position.x-Math.sin(y)*back,obj.position.y+.55,obj.position.z-Math.cos(y)*back);
  p.life=.75+Math.random()*.4;p.m.scale.setScalar(.55+Math.random()*.55);
  p.m.material.color.setHex(obj===car&&playerHealth<65?0x50565a:0x9a9da0);p.m.material.opacity=.48;p.m.visible=true;
}
// 0 red, 1 yellow, 2 green
function lightPhase(){const t=(performance.now()/1000)%12;return t<5?0:t<7?1:2;}
function updateCity(dt){
  puffTimer+=dt;
  if(puffTimer>.16){puffTimer=0;puff(car,2.45*car.scale.z);
    let emitted=0;for(const a of trafficCars){if(emitted>=(isMobile?3:7))break;if(a.group.position.distanceTo(car.position)<150&&Math.random()<.55){puff(a.group,2.7);emitted++;}}
  }
  for(const p of puffs){if(p.life<=0)continue;p.life-=dt*1.1;p.m.position.y+=dt*.8;p.m.scale.setScalar(1+(1-p.life)*2.5);p.m.material.opacity=Math.max(0,p.life*.5);p.m.visible=p.life>0;}
  const on=lightPhase();
  // Fine for driving past a red light.
  for(const bulbs of signals){
    const head=bulbs[0].parent,p=head.position,fx=Math.sin(car.rotation.y),fz=Math.cos(car.rotation.y),dx=p.x-car.position.x,dz=p.z-car.position.z;
    const along=dx*fx+dz*fz,near=Math.abs(dx*fz-dz*fx)<9&&Math.abs(along)<7;
    if(!onFoot&&near&&head.userData.along>0&&along<=0&&speed>3&&on===0&&!(job&&job.type==='police'))chargeFine('Qırmızı işıq',50);
    head.userData.along=near?along:null;
  }
  for(const b of signals)b.forEach((m,i)=>m.visible=i===on);
  for(const q of poles)if(q.down&&q.fall<1.48){q.fall=Math.min(1.48,q.fall+dt*3);q.g.setRotationFromAxisAngle(q.axis,q.fall);}
  for(const [t,x,z] of [['Bank',128,-47],['Bravo',69,-63],['Stadion',-869,-80],['Park',-361,-53],['Hospital',HOSPITAL.x,HOSPITAL.z],['Atraksion',AMUSEMENT.x,AMUSEMENT.z]]){
    const s=miniCanvas.width,q=mapPoint(x,z,s),vx=q.x-s/2,vy=q.y-s/2,k=Math.min(1,s*.38/(Math.hypot(vx,vy)||1));
    miniCtx.fillStyle='#fff';miniCtx.font='bold 11px sans-serif';miniCtx.textAlign='center';miniCtx.fillText(t,s/2+vx*k,s/2+vy*k);}
  if(onFoot)return;
  updatePlace();
}

// ---------------- Streets, map, shops, bank, parking, passengers, stadium ----------------
const streets=await fetch('assets/baku_map/street-names.json').then(r=>r.json()).catch(()=>[]);
function streetAt(x,z,limit=25){
  let best=null,bd=limit;
  for(const [name,pts] of streets)for(let i=1;i<pts.length;i++){
    const [ax,az]=pts[i-1],[bx,bz]=pts[i],dx=bx-ax,dz=bz-az;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz||1))),d=Math.hypot(x-ax-dx*t,z-az-dz*t);
    if(d<bd){bd=d;best=name;}
  }
  return best;
}
function overlay(css){const e=document.createElement('div');e.style.cssText='position:fixed;z-index:60;color:#fff;font:13px system-ui;'+css;e.hidden=true;document.body.appendChild(e);return e;}
const streetHud=overlay('left:50%;top:60px;transform:translateX(-50%);padding:6px 14px;border-radius:14px;background:#000a;text-align:center;pointer-events:none;white-space:nowrap');
const menu=overlay('left:50%;top:50%;transform:translate(-50%,-50%);width:min(330px,92vw);max-height:80vh;overflow:auto;padding:16px;border-radius:16px;background:#0b1720f2;text-align:center');
function openMenu(title,items){
  menu.textContent='';const h=document.createElement('b');h.textContent=title;menu.appendChild(h);
  for(const [label,action] of [...items,['Bağla',()=>{menu.hidden=true;}]]){
    const b=document.createElement('button');b.textContent=label;b.style.cssText='display:block;width:100%;margin-top:7px';b.onclick=()=>{b.blur();action();};menu.appendChild(b);
  }
  menu.hidden=false;
}
const money=()=>{document.querySelector('#cash').textContent=cash.toLocaleString('az-AZ')+' ₼';};
const bag=[];let savings=0;
const STOCK={
  market:[['Çörək',1],['Su',1],['Süd',3],['Meyvə',5],['Şokolad',2],['Dondurma',2]],
  tech:[['Telefon',600],['Qulaqlıq',90],['Noutbuk',1200],['Televizor',900],['Oyun konsolu',800],['Fotoaparat',700]],
  food:[['Dönər',4],['Qutab',2],['Çay',1],['Pizza',12]],
  cloth:[['Köynək',30],['Ayaqqabı',80],['Gödəkçə',120]],
  pharmacy:[['Vitamin',10],['Plastır',2],['Maska',1]]
};
const basket=[];
const basketMesh=new THREE.Group();basketMesh.position.set(.34,.62,.12);basketMesh.visible=false;walker.add(basketMesh);
{
  const red=new THREE.MeshStandardMaterial({color:0xd9372b});
  box(basketMesh,.42,.03,.3,red,0,0,0);for(const k of [-1,1]){box(basketMesh,.42,.2,.03,red,0,.1,k*.15);box(basketMesh,.03,.2,.3,red,k*.21,.1,0);}
  box(basketMesh,.42,.025,.025,darkPaint,0,.34,0);for(const k of [-1,1])box(basketMesh,.025,.25,.025,darkPaint,k*.2,.22,0);
}
const itemColors=[0xf2b705,0x2e6fb0,0x49a84d,0xffffff,0x8e44ad,0xe67e22].map(c=>new THREE.MeshStandardMaterial({color:c}));
const itemBox=new THREE.BoxGeometry(.11,.13,.09),basketItems=new THREE.Group();basketMesh.add(basketItems);
let basketShop=null;
function fillBasket(){
  basketItems.clear();
  basket.slice(0,18).forEach((_,i)=>{const m=new THREE.Mesh(itemBox,itemColors[i%6]);m.position.set((i%3-1)*.12,.09+Math.floor(i/6)*.11,(Math.floor(i/3)%2-.5)*.12);basketItems.add(m);});
  basketMesh.visible=basket.length>0;
}
const basketTotal=()=>basket.reduce((sum,[,price])=>sum+price,0);
function shopMenu(shop){
  if(basketShop&&basketShop!==shop.name){basket.length=0;fillBasket();}
  basketShop=shop.name;
  openMenu(`${shop.name} • Səbət: ${basket.length} mal, ${basketTotal()} ₼`,[...STOCK[shop.type].map(([item,price])=>[`🧺 ${item} — ${price} ₼`,()=>{basket.push([item,price]);fillBasket();shopMenu(shop);}]),
    ['Səbəti boşalt',()=>{basket.length=0;fillBasket();shopMenu(shop);}]]);
}
function cashierMenu(cashier){
  if(!basket.length||basketShop!==cashier.name){openMenu('Kassir: “Salam, xoş gəlmisiniz! Səbət götürün, lazım olanı seçin.”',[['Salam!',()=>{menu.hidden=true;}]]);return;}
  const total=basketTotal(),list=basket.map(([item])=>item).join(', ');
  openMenu(`Kassir: “Salam! ${list}. Cəmi ${total} manatdır.”`,[[`Ödə — ${total} ₼`,()=>{
    if(cash<total){openMenu('Kassir: “Bağışlayın, pul çatmır. Nəyisə geri qoyaq?”',[]);return;}
    cash-=total;money();for(const [item] of basket)bag.push(item);basket.length=0;fillBasket();
    openMenu('Kassir: “Təşəkkür edirəm! Yenə gözləyirik.”',[]);
  }],['Necəsiniz?',()=>openMenu('Kassir: “Sağ olun, yaxşıyam. Bu gün təzə məhsul gəlib.”',[['Kassaya qayıt',()=>cashierMenu(cashier)]])],[`Çantam (${bag.length})`,()=>toast(bag.length?bag.join(', '):'Çanta boşdur')]]);
}
function bankMenu(){
  const move=amount=>()=>{
    if(amount>0?cash<amount:savings<-amount){toast('Kifayət qədər vəsait yoxdur');return;}
    cash-=amount;savings+=amount;money();bankMenu();
  };
  openMenu(`KAPITAL BANK • Nağd ${cash} ₼ • Hesab ${savings} ₼`,[['100 ₼ yatır',move(100)],['500 ₼ yatır',move(500)],['100 ₼ çıxar',move(-100)],['500 ₼ çıxar',move(-500)]]);
}
const seeThrough=new THREE.MeshStandardMaterial({color:0x9fd4ee,transparent:true,opacity:.28,roughness:.08,metalness:.3,depthWrite:false});
const shops=[];let bankRoof=null,bravoRoof=null,hospitalRoof=null;
const BANK={x:128,z:-47},BRAVO={x:69,z:-63},STADIUM={x:-869,z:-109},LOT={x:-869,z:-18};
const HOSPITAL={x:40,z:-687},AMUSEMENT={x:-396,z:166};
const policeActors=[],thiefActors=[],touristActors=[],parkAthletes=[],parkAnimals=[],ambulanceUnits=[],hospitalStaff=[],hospitalGuards=[],stadiumGuards=[];
let playerHealth=100,policeCrimeClock=24,scoreSoundLast=0;
function person(x,z,yaw,index,shirt){
  const human=buildHuman(index);if(shirt)human.group.traverse(m=>{if(m.isMesh&&clothes.includes(m.material))m.material=shirt;});
  human.group.position.set(x,Y+.05,z);human.group.rotation.y=yaw;scene.add(human.group);return human;
}
// ---------------- BAKI HOSPITALI, ATRAKSION PARKI VƏ CANLI ŞƏHƏR NPC-LƏRİ ----------------
const policeShirt=mat(0x12375e),policeTrousers=mat(0x111923),doctorShirt=mat(0xf4f5ef),nurseShirt=mat(0x58a8c5),surgeonShirt=mat(0x1e817c),thiefShirt=mat(0x662b31),touristShirts=[0x2e7fb5,0xe0a33a,0x4b8a63,0x9b5d8f,0xe4e6e8,0x8a5033].map(c=>mat(c));
let hospitalBuilt=false,amusementBuilt=false,policeBuilt=false,rideClock=0,carouselRoot=null,ferrisRoot=null,dropRide=null,coasterCart=null;
const amusementColliders=[];
function civicActor(x,z,index,shirt=policeShirt,role='NPC',scale=1){
  const h=person(x,z,0,index,shirt);h.group.scale.multiplyScalar(scale);
  h.group.traverse(o=>{if(o.isMesh){if(o.material&&trouserMaterials.includes(o.material))o.material=role==='polis'?policeTrousers:mat(0x28313a);o.castShadow=!isMobile;}});
  if(role==='polis'||role==='mühafizə'){
    const cap=new THREE.Mesh(new THREE.CylinderGeometry(.15,.17,.11,10),policeTrousers);cap.position.set(0,1.91,0);h.group.add(cap);
    const badge=new THREE.Mesh(new THREE.BoxGeometry(.09,.12,.025),new THREE.MeshBasicMaterial({color:0xffd04b}));badge.position.set(.08,1.26,.15);h.group.add(badge);
    addSign(h.group,'BAKI POLİSİ',.64,.12,'#15395b','#ffffff',0,1.28,.205,0);
  }else if(role==='həkim'||role==='baş cərrah'){
    const cap=new THREE.Mesh(new THREE.CylinderGeometry(.15,.16,.08,10),surgeonShirt);cap.position.set(0,1.91,0);h.group.add(cap);
    const mask=new THREE.Mesh(new THREE.BoxGeometry(.20,.07,.025),whiteMt);mask.position.set(0,1.60,.14);h.group.add(mask);
  }
  h.group.userData.role=role;return h;
}
function addBench(x,z,yaw=0){
  const g=new THREE.Group();g.position.set(x,Y,z);g.rotation.y=yaw;scene.add(g);
  box(g,2.2,.16,.55,woodMt,0,.62,0);for(const side of [-1,1]){box(g,.12,.65,.12,metalMt,side*.85,.30,0);box(g,.12,.65,.12,metalMt,side*.85,.30,-.22);}
  buildingRects.push({x,z,w:2.3,d:.8});return g;
}
function makeParkDog(x,z,color=0x9c795a){
  const g=new THREE.Group();g.position.set(x,Y,z);scene.add(g);
  const fur=mat(color),nose=mat(0x151515);
  const part=(geo,m,px,py,pz)=>{const o=new THREE.Mesh(geo,m);o.position.set(px,py,pz);o.castShadow=!isMobile;g.add(o);return o;};
  part(new THREE.SphereGeometry(.48,10,8),fur,0,.52,0).scale.set(1.35,.72,.72);
  part(new THREE.SphereGeometry(.28,10,8),fur,0,.73,.48);
  part(new THREE.SphereGeometry(.06,8,6),nose,0,.72,.72);
  for(const sx of [-1,1])for(const sz of [-1,1])part(new THREE.CylinderGeometry(.07,.09,.38,7),fur,sx*.27,.23,sz*.22);
  part(new THREE.ConeGeometry(.12,.32,7),fur,-.18,1.0,.42).rotation.z=.35;
  part(new THREE.ConeGeometry(.12,.32,7),fur,.18,1.0,.42).rotation.z=-.35;
  const actor={group:g,home:new THREE.Vector3(x,0,z),angle:rand()*Math.PI*2,speed:.5+rand()*.35};parkAnimals.push(actor);return actor;
}
function addStreetFurniture(cx,cz,count=12,spreadX=70,spreadZ=55){
  for(let i=0;i<count;i++){
    const x=cx+(rand()-.5)*spreadX,z=cz+(rand()-.5)*spreadZ;
    if(i%3===0)tree(x,z);else addBench(x,z,rand()*Math.PI*2);
  }
}
function buildHospital(){
  if(hospitalBuilt)return;hospitalBuilt=true;
  const {x,z}=HOSPITAL,wallMat=mat(0xe8e9e7),glassHospital=new THREE.MeshStandardMaterial({color:0xa9d3df,transparent:true,opacity:.48,roughness:.12,metalness:.12,depthWrite:false}),floorMat=mat(0xc8d0d0),redCross=mat(0xc81d31);
  slab(156,116,mat(0xadb2b2),x,z,.025);slab(126,84,mat(0xdfe1dc),x,z,.05);
  // Main hospital building: walls are separate so roof can hide when the player approaches.
  const wall=(w,h,d,px,pz,m=wallMat)=>box(scene,w,h,d,m,px,Y+h/2,pz);
  wall(116,14,.8,x,z-36);wall(.8,14,72,x-58,z);wall(.8,14,72,x+58,z);wall(40,14,.8,x-38,z+36);wall(40,14,.8,x+38,z+36);
  buildingRects.push({x,z,w:116,d:72});
  for(const side of [-1,1])for(let i=0;i<4;i++){
    const wx=x+side*(43-i*24),win=new THREE.Mesh(new THREE.BoxGeometry(12,5,.10),glassHospital);win.position.set(wx,Y+8,z+36.5);scene.add(win);
    const win2=new THREE.Mesh(new THREE.BoxGeometry(.10,5,11),glassHospital);win2.position.set(x+side*58.5,Y+8,z-24+i*16);scene.add(win2);
  }
  // Emergency wing and roof.
  wall(38,12,.7,x+76,z+18);wall(.7,12,36,x+95,z);wall(.7,12,36,x+57,z);wall(38,12,.7,x+76,z-18);
  buildingRects.push({x:x+76,z:z+0,w:38,d:36});
  hospitalRoof=box(scene,118,.75,74,mat(0xf0f1ef),x,Y+14.15,z,false);
  const erRoof=box(scene,40,.55,38,redMt,x+76,Y+12.15,z,false);hospitalRoof.userData.extraRoof=erRoof;
  sign('BAKI ŞƏHƏR HOSPİTALI',34,3.8,'#ffffff',x,Y+16,z+36.7);
  sign('TƏCİLİ YARDIM • 24/7',24,3.2,'#c51b2c',x+76,Y+14.2,z+18.5);
  sign('QƏBUL / REGİSTRATURA',19,2.3,'#176b88',x,Y+4.6,z+36.9);
  // Red cross on the roof and the emergency wing.
  box(scene,1.2,5,.5,redCross,x,Y+18.5,z-36.8);box(scene,5,1.2,.5,redCross,x,Y+18.5,z-36.8);
  box(scene,.8,3,.35,whiteMt,x+76,Y+13.5,z-18.4);box(scene,3,.8,.35,whiteMt,x+76,Y+13.5,z-18.4);
  // Interior desk, monitors and treatment beds.
  slab(104,62,floorMat,x,z,.09);
  box(scene,14,1.1,2.4,woodMt,x-36,Y+1.0,z+20);sign('QƏBUL',6,1.2,'#176b88',x-36,Y+3.0,z+21.4);
  for(let i=0;i<5;i++){
    const bx=x-34+(i%3)*21,bz=z-17+Math.floor(i/3)*17;
    box(scene,2.8,.3,5.5,mat(0x59636b),bx,Y+.45,bz);box(scene,2.65,.3,5.15,mat(0xf6f7f5),bx,Y+.72,bz);
    box(scene,2.2,.34,1.0,mat(0xd7e4ea),bx,Y+.93,bz-1.65);box(scene,2.6,.15,.12,metalMt,bx,Y+.25,bz-2.7);
    box(scene,.16,.95,.16,metalMt,bx-1.2,Y+.5,bz-2.4);box(scene,.16,.95,.16,metalMt,bx+1.2,Y+.5,bz-2.4);
  }
  box(scene,12,1,2,blueMt,x+29,Y+1,z-15);sign('ƏMƏLİYYAT / BAŞ CƏRRAH',15,1.8,'#12665d',x+29,Y+3.5,z-15);
  box(scene,2.4,2.8,.6,mat(0x4d5960),x+25,Y+1.5,z+19);box(scene,.1,1.2,.08,mat(0x20d7e8),x+25,Y+1.8,z+18.65);
  // Doctors, nurses and the chief surgeon.
  const chief=civicActor(x+28,z-8,61,surgeonShirt,'baş cərrah',1.0);hospitalStaff.push(chief);sign('BAŞ CƏRRAH',5,1.0,'#11665e',x+28,Y+2.8,z-8);
  for(let i=0;i<3;i++){const doc=civicActor(x-32+i*14,z+5,62+i,doctorShirt,'həkim',.94);hospitalStaff.push(doc);}
  for(let i=0;i<3;i++){const nurse=civicActor(x-25+i*18,z+25,68+i,nurseShirt,'tibb bacısı',.9);hospitalStaff.push(nurse);}
  // Hospital security guards on foot.
  for(let i=0;i<4;i++){const g=civicActor(x-28+i*18,z+47,72+i,policeShirt,'mühafizə',.93);hospitalGuards.push(g);sign('MÜHAFİZƏ',3.3,.65,'#17365a',x-28+i*18,Y+2.4,z+47);}
  // ER driveway, ambulance bays and three local ambulances.
  slab(130,28,mat(0x4a5157),x,z+65,.035);
  for(let lane=-48;lane<=48;lane+=24){slab(.18,20,whiteMt,x+lane,z+65,.055);}
  sign('TƏCİLİ YARDIM GİRİŞİ',20,2.5,'#c51b2c',x,Y+4.0,z+50);
  for(let i=0;i<3;i++){
    const ambulance=buildVehicle('ambulance',[0xf1f3f2,0xffffff,0xe6e8e7][i]);
    ambulance.position.set(x-34+i*34,Y+.025,z+66);ambulance.rotation.y=Math.PI;scene.add(ambulance);
    ambulanceUnits.push({group:ambulance,vehicle:ambulance,parked:true,sirenOn:i===1});
    buildingRects.push({x:x-34+i*34,z:z+66,w:2.8,d:5.5});
  }
  // Hospital park, benches and accessible pedestrian lanes.
  for(let i=-50;i<=50;i+=20){tree(x+i,z+48);addBench(x+i,z-48,0);}
  sign('TƏCİLİ ÇAĞRI • 103',11,1.7,'#c51b2c',x+57,Y+4,z+55);
}
function beamBetween(parent,a,b,radius,material){
  const start=new THREE.Vector3(...a),end=new THREE.Vector3(...b),v=end.clone().sub(start);
  const o=new THREE.Mesh(new THREE.CylinderGeometry(radius,radius,v.length(),9),material);o.position.copy(start).add(end).multiplyScalar(.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());parent.add(o);return o;
}
function buildAmusementPark(){
  if(amusementBuilt)return;amusementBuilt=true;
  const {x,z}=AMUSEMENT;slab(320,240,mat(0x5e9851),x,z,.03);slab(292,212,mat(0x76a95e),x,z,.045);
  const fenceMat=mat(0x34424a),gold=mat(0xf2c14e),rideBlue=mat(0x2476b9),rideRed=mat(0xc32e42),rideYellow=mat(0xf5ce3d),ridePink=mat(0xd84b91);
  // Perimeter fence and two entrance gates.
  for(let px=-152;px<=152;px+=8){box(scene,.16,1.6,.16,fenceMat,x+px,Y+.8,z-118);if(Math.abs(px)>16)box(scene,.16,1.6,.16,fenceMat,x+px,Y+.8,z+118);}
  for(let pz=-110;pz<=110;pz+=8){box(scene,.16,1.6,.16,fenceMat,x-152,Y+.8,z+pz);box(scene,.16,1.6,.16,fenceMat,x+152,Y+.8,z+pz);}
  box(scene,22,.4,.9,rideRed,x,Y+4.3,z+118);sign('BAKI BÖYÜK ƏYLƏNCƏ PARKI',34,3.6,'#b32042',x,Y+7,z+118.5);
  sign('ƏSAS GİRİŞ • BİLET 8 ₼',16,1.8,'#154e80',x,Y+2.7,z+118.5);
  // Ferris wheel with gondolas.
  ferrisRoot=new THREE.Group();ferrisRoot.position.set(x-68,Y+31,z-20);scene.add(ferrisRoot);
  const wheelRing=new THREE.Mesh(new THREE.TorusGeometry(27,.85,10,72),rideBlue);ferrisRoot.add(wheelRing);
  const hub=new THREE.Mesh(new THREE.CylinderGeometry(2.1,2.1,3.2,24),gold);hub.rotation.x=Math.PI/2;ferrisRoot.add(hub);
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8;beamBetween(ferrisRoot,[0,0,0],[Math.cos(a)*27,Math.sin(a)*27,0],.24,whiteMt);
    const gondola=new THREE.Group();gondola.position.set(Math.cos(a)*27,Math.sin(a)*27,0);
    const body=new THREE.Mesh(new THREE.BoxGeometry(3.2,2.2,2.5),[rideRed,rideYellow,rideBlue,ridePink][i%4]);body.position.y=-1.2;gondola.add(body);
    for(const side of [-1,1]){const w=new THREE.Mesh(new THREE.BoxGeometry(.08,1.1,2.3),whiteMt);w.position.set(side*1.56,-.75,0);gondola.add(w);}
    ferrisRoot.add(gondola);
  }
  beamBetween(scene,[x-89,Y+1,z-20],[x-68,Y+31,z-20],1.1,metalMt);beamBetween(scene,[x-47,Y+1,z-20],[x-68,Y+31,z-20],1.1,metalMt);
  buildingRects.push({x:x-68,z:z-20,w:22,d:18});
  amusementColliders.push({x:x-68,z:z-20,w:22,d:18});
  // Roller coaster: elevated looping track, supports and a moving train.
  const coasterPoints=[[-40,1,-58],[-15,10,-60],[8,22,-49],[28,15,-28],[55,5,-15],[67,18,8],[48,26,30],[18,12,45],[-10,5,52],[-36,15,38],[-46,8,12],[-40,1,-58]].map(([dx,y,dz])=>new THREE.Vector3(x+dx,Y+y,z+dz));
  const coasterCurve=new THREE.CatmullRomCurve3(coasterPoints,true,'catmullrom',.5);
  const rail=new THREE.Mesh(new THREE.TubeGeometry(coasterCurve,180,.42,9,true),rideRed);scene.add(rail);
  for(let i=0;i<36;i++){const p=coasterCurve.getPoint(i/36);beamBetween(scene,[p.x,Y,p.z],[p.x,p.y,p.z],.14,metalMt);}
  coasterCart=new THREE.Group();const cartBody=box(coasterCart,4,.9,5,rideYellow,0,0,0,false);for(const side of [-1,1])box(coasterCart,.12,.35,4,rideBlue,side*1.92,.55,0,false);scene.add(coasterCart);coasterCart.userData.t=0;coasterCart.userData.curve=coasterCurve;
  // Drop tower.
  dropRide=new THREE.Group();dropRide.position.set(x+75,Y,z-25);scene.add(dropRide);
  const tower=mat(0x5f6570);for(const side of [-1,1])box(dropRide,.65,38,.65,tower,side*2,19,0);
  box(dropRide,5,.65,5,rideBlue,0,37,0);const dropSeat=box(dropRide,7,1.5,4,rideRed,0,12,0,false);dropRide.userData.seat=dropSeat;
  for(let i=0;i<8;i++){const leg=box(dropRide,.55,1.8,.65,gold,(i%4-1.5)*1.5,12, i<4?-1.8:1.8,false);}
  buildingRects.push({x:x+75,z:z-25,w:12,d:12});
  amusementColliders.push({x:x+75,z:z-25,w:12,d:12});
  // Rotating carousel with horses/seats.
  carouselRoot=new THREE.Group();carouselRoot.position.set(x+28,Y,z+48);scene.add(carouselRoot);
  buildingRects.push({x:x+28,z:z+48,w:34,d:34});amusementColliders.push({x:x+28,z:z+48,w:34,d:34});
  const platform=new THREE.Mesh(new THREE.CylinderGeometry(15,15,.8,32),ridePink);platform.position.y=.5;carouselRoot.add(platform);
  const roof=new THREE.Mesh(new THREE.ConeGeometry(15,7,32),rideYellow);roof.position.y=8.2;carouselRoot.add(roof);
  const mast=new THREE.Mesh(new THREE.CylinderGeometry(.55,.85,8,16),gold);mast.position.y=4.4;carouselRoot.add(mast);
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,xx=Math.cos(a)*10,zz=Math.sin(a)*10;
    const poleMesh=new THREE.Mesh(new THREE.CylinderGeometry(.09,.09,6.3,8),whiteMt);poleMesh.position.set(xx,4,zz);carouselRoot.add(poleMesh);
    const horse=new THREE.Mesh(new THREE.BoxGeometry(1.5,1.2,2.2),[rideBlue,rideRed,rideYellow,whiteMt][i%4]);horse.position.set(xx,2.1,zz);carouselRoot.add(horse);
  }
  // Bumper cars and small family rides.
  slab(52,34,mat(0x4c5963),x+55,z+48,.06);buildingRects.push({x:x+55,z:z+48,w:52,d:34});amusementColliders.push({x:x+55,z:z+48,w:52,d:34});for(let i=0;i<10;i++){
    const carBody=buildVehicle('sedan',[0xe34a44,0x2679ba,0xf5cc35,0x62a76a,0xd54d9b][i%5]);carBody.scale.set(.45,.42,.45);carBody.position.set(x+34+(i%5)*9,Y+.05,z+38+Math.floor(i/5)*15);scene.add(carBody);
  }
  // Kiosks, food court, benches, trees and paths.
  for(let i=0;i<5;i++){
    const kx=x-85+i*38,kz=z+58;box(scene,12,5,10,[rideRed,rideBlue,rideYellow,ridePink,greenMt][i],kx,Y+2.5,kz);sign(['DONDURMA','POPCORN','BURGER','SU','HƏDİYYƏ'][i],8,1.1,'#ffffff',kx,Y+5.4,kz+5.2);
  }
  for(let i=-96;i<=96;i+=24){tree(x+i,z-70);tree(x+i,z+70);addBench(x+i,z+56,0);}
  for(let j=-48;j<=48;j+=24){tree(x-104,z+j);tree(x+104,z+j);}
  for(let i=0;i<18;i++){const visitor=civicActor(x+(rand()-.5)*150,z+(rand()-.5)*100,110+i,touristShirts[i%touristShirts.length],'turist',.82);touristActors.push({...visitor,speed:.6+rand()*.7,angle:rand()*Math.PI*2,homeX:visitor.group.position.x,homeZ:visitor.group.position.z,phase:rand()*Math.PI*2});}
  for(let i=0;i<3;i++)makeParkDog(x-65+i*45,z+62,[0x9c795a,0x3e3d3a,0xd2c6ae][i]);
  for(let i=0;i<6;i++){
    const officer=civicActor(x-80+i*32,z+82,150+i,policeShirt,'polis',.92);policeActors.push({...officer,patrolIndex:i,patrol:[{x:x-90+i*25,z:z+82},{x:x-90+i*25,z:z+70}],target:null,phase:rand()*6});
  }
  sign('BAKI MEGA ƏYLƏNCƏ PARKI • HƏR GÜN 10:00–23:00',34,2.5,'#114c76',x,Y+4,z-118);
}
function createPoliceAndCrime(){
  if(policeBuilt)return;policeBuilt=true;
  // Police officers patrol on foot, in Bakı Polisi uniforms.
  const patrolHomes=[[-280,130],[-350,190],[-430,120],[-360,80],[65,-660],[0,-720],[95,-700],[110,-650]];
  patrolHomes.forEach(([x,z],i)=>{
    const officer=civicActor(x,z,180+i,policeShirt,'polis',.96);
    policeActors.push({...officer,patrolIndex:i%2,patrol:[{x:x+8,z:z+6},{x:x-8,z:z-6}],target:null,phase:rand()*6});
  });
  // Additional stadium security around the pitch and player entrance.
  for(let i=0;i<20;i++){
    const a=i*Math.PI*2/20,x=STADIUM.x+Math.cos(a)*57,z=STADIUM.z+Math.sin(a)*39;
    const guard=civicActor(x,z,210+i,policeShirt,'mühafizə',.9);stadiumGuards.push(guard);
    if(i%2===0){const shield=new THREE.Mesh(new THREE.BoxGeometry(.34,.48,.08),blueMt);shield.position.set(.25,1.05,.1);guard.group.add(shield);}
  }
  // Four pickpockets/thieves roam around public places. Police will pursue them.
  const thiefHomes=[[-310,160],[-430,195],[70,-675],[-340,75]];
  thiefHomes.forEach(([x,z],i)=>{
    const thief=civicActor(x,z,250+i,thiefShirt,'oğru',.95);
    thief.group.traverse(o=>{if(o.isMesh&&o.material===thiefShirt)o.material=thiefShirt;});
    thiefActors.push({...thief,wanted:false,arrested:false,phase:rand()*6,runAngle:rand()*Math.PI*2,homeX:x,homeZ:z,respawn:0});
  });
}
function buildParkSportsActors(){
  const px=-361,pz=-53;
  // Amateur players use the already-built football, volleyball and basketball courts.
  for(let i=0;i<12;i++){
    const athlete=civicActor(px-20+(rand()-.5)*25,pz-14+(rand()-.5)*16,280+i,touristShirts[i%touristShirts.length],'idmançı',.85);
    parkAthletes.push({...athlete,homeX:athlete.group.position.x,homeZ:athlete.group.position.z,phase:rand()*6,team:i%2});
  }
  for(let i=0;i<4;i++){
    const athlete=civicActor(px+24+(rand()-.5)*12,pz-18+(rand()-.5)*8,300+i,blueMt,'voleybolçu',.82);
    parkAthletes.push({...athlete,homeX:athlete.group.position.x,homeZ:athlete.group.position.z,phase:rand()*6,team:i%2});
  }
  for(let i=0;i<4;i++){
    const athlete=civicActor(px+(rand()-.5)*18,pz+17+(rand()-.5)*12,310+i,redMt,'basketbolçu',.82);
    parkAthletes.push({...athlete,homeX:athlete.group.position.x,homeZ:athlete.group.position.z,phase:rand()*6,team:i%2});
  }
  addStreetFurniture(px,pz,18,85,60);
}
function updateCivicWorldStep(dt){
  // Amusement rides rotate and move; their animation is deterministic and light on mobile.
  rideClock+=dt;
  if(ferrisRoot)ferrisRoot.rotation.z=Math.sin(rideClock*.18)*.02+rideClock*.09;
  if(carouselRoot)carouselRoot.rotation.y+=dt*.35;
  if(dropRide?.userData.seat){const t=(Math.sin(rideClock*.45)+1)/2;dropRide.userData.seat.position.y=7+t*27;}
  if(coasterCart){const t=(rideClock*.035)%1,p=coasterCart.userData.curve?.getPoint(t);if(p){coasterCart.position.copy(p);coasterCart.position.y=p.y+.7;} }
  // Tourists stroll inside the family park.
  for(const visitor of touristActors){
    visitor.phase+=dt*visitor.speed;
    const radiusX=22+Math.abs(Math.sin(visitor.phase*.13))*25,radiusZ=16+Math.abs(Math.cos(visitor.phase*.11))*19;
    visitor.group.position.x=visitor.homeX+Math.sin(visitor.phase*.22)*radiusX;
    visitor.group.position.z=visitor.homeZ+Math.cos(visitor.phase*.19)*radiusZ;
    visitor.group.rotation.y=Math.atan2(Math.cos(visitor.phase*.22),-Math.sin(visitor.phase*.19));
    const swing=Math.sin(visitor.phase*2)*.25;visitor.legs[0].rotation.x=swing;visitor.legs[1].rotation.x=-swing;visitor.arms[0].rotation.x=-swing*.7;visitor.arms[1].rotation.x=swing*.7;
  }
  // Park sports: players move around their court zones and animate their legs.
  for(const athlete of parkAthletes){
    athlete.phase+=dt*(1.8+athlete.team*.3);
    athlete.group.position.x=athlete.homeX+Math.sin(athlete.phase*.55)*2.8;
    athlete.group.position.z=athlete.homeZ+Math.cos(athlete.phase*.48)*2.0;
    athlete.group.rotation.y=Math.atan2(Math.cos(athlete.phase*.55),-Math.sin(athlete.phase*.48));
    const step=Math.sin(athlete.phase*3)*.42;athlete.legs[0].rotation.x=step;athlete.legs[1].rotation.x=-step;
    athlete.arms[0].rotation.x=-step*.7;athlete.arms[1].rotation.x=step*.7;
  }
  // Animals wander in a small radius and turn naturally.
  for(const animal of parkAnimals){animal.angle+=dt*animal.speed*.25;animal.group.position.x=animal.home.x+Math.sin(animal.angle)*2.4;animal.group.position.z=animal.home.z+Math.cos(animal.angle)*2.4;animal.group.rotation.y=animal.angle;}
  // Periodically a thief commits a small fictional theft; a foot patrol chases and arrests them.
  policeCrimeClock-=dt;
  if(policeCrimeClock<=0){
    policeCrimeClock=26+rand()*22;
    const available=thiefActors.filter(t=>!t.wanted&&!t.arrested);
    if(available.length){const thief=available[Math.floor(rand()*available.length)];thief.wanted=true;thief.runAngle=rand()*Math.PI*2;toast('Bakı Polisi: oğurluq barədə məlumat alındı!');}
  }
  for(const thief of thiefActors){
    if(thief.arrested){thief.group.rotation.z=THREE.MathUtils.damp(thief.group.rotation.z,1.0,3,dt);thief.arms[0].rotation.x=-2.1;thief.arms[1].rotation.x=-2.1;thief.respawn-=dt;if(thief.respawn<=0){thief.arrested=false;thief.wanted=false;thief.group.rotation.z=0;thief.arms[0].rotation.x=thief.arms[1].rotation.x=0;thief.group.position.set(thief.homeX, Y+.05, thief.homeZ);policeCrimeClock=Math.min(policeCrimeClock,12);}continue;}
    if(thief.wanted){thief.runAngle+=dt*.8;thief.group.position.x+=Math.cos(thief.runAngle)*4.2*dt;thief.group.position.z+=Math.sin(thief.runAngle)*4.2*dt;thief.group.rotation.y=thief.runAngle;thief.phase+=dt*10;const sw=Math.sin(thief.phase)*.8;thief.legs[0].rotation.x=sw;thief.legs[1].rotation.x=-sw;}
  }
  for(const officer of policeActors){
    let target=null,best=180;
    for(const thief of thiefActors)if(thief.wanted&&!thief.arrested){const d=officer.group.position.distanceTo(thief.group.position);if(d<best){best=d;target=thief;}}
    if(target){
      const dx=target.group.position.x-officer.group.position.x,dz=target.group.position.z-officer.group.position.z,d=Math.hypot(dx,dz);
      if(d>1.7){officer.group.position.x+=dx/d*5.8*dt;officer.group.position.z+=dz/d*5.8*dt;officer.group.rotation.y=Math.atan2(dx,dz);officer.phase+=dt*9;const sw=Math.sin(officer.phase)*.55;officer.legs[0].rotation.x=sw;officer.legs[1].rotation.x=-sw;}
      else{target.wanted=false;target.arrested=true;target.respawn=16;target.group.rotation.z=.9;toast('Bakı Polisi oğrunu saxladı!');}
    }else if(officer.patrol){
      const goal=officer.patrol[officer.patrolIndex],dx=goal.x-officer.group.position.x,dz=goal.z-officer.group.position.z,d=Math.hypot(dx,dz);
      if(d<1.3)officer.patrolIndex=(officer.patrolIndex+1)%officer.patrol.length;
      else{officer.group.position.x+=dx/d*1.1*dt;officer.group.position.z+=dz/d*1.1*dt;officer.group.rotation.y=Math.atan2(dx,dz);officer.phase+=dt*4;const sw=Math.sin(officer.phase)*.2;officer.legs[0].rotation.x=sw;officer.legs[1].rotation.x=-sw;}
    }
  }
  // Flash emergency lights on ambulances and active emergency traffic.
  const flash=Math.floor(performance.now()/220)%2;
  for(const entry of ambulanceUnits){
    const lights=entry.vehicle.userData.emergencyLights||[];
    lights.forEach((light,i)=>{light.visible=flash===(i%2);});
  }
  for(const agent of trafficCars){
    const lights=agent.vehicle.userData.emergencyLights||[];
    lights.forEach((light,i)=>{light.visible=flash===(i%2);});
  }
  updateEmergencyAudio(dt);
}
let civicUpdateAccumulator=0;
function updateCivicWorld(dt){
  civicUpdateAccumulator+=dt;
  if(civicUpdateAccumulator<1/15)return;
  const step=civicUpdateAccumulator;
  civicUpdateAccumulator=0;
  updateCivicWorldStep(step);
}

function hospitalMenu(){
  openMenu('BAKI ŞƏHƏR HOSPİTALI • TƏCİLİ ŞÖBƏ',[
    [`Müayinə və sağalma — 30 ₼`,()=>{if(cash<30){toast('Pul çatmır');return;}cash-=30;playerHealth=100;car.scale.set(1,1,1);damageKick=0;money();const hp=document.querySelector('#healthValue');if(hp)hp.textContent='100%';openMenu('Həkim: “Müayinəniz tamamlandı. Özünüzü qoruyun!”',[]);} ],
    [`Avtomobili təmir et — 120 ₼`,()=>{if(cash<120){toast('Pul çatmır');return;}cash-=120;car.scale.set(1,1,1);damageKick=0;money();toast('Avtomobil təmir olundu!');menu.hidden=true;}],
    ['Baş cərrahla danış',()=>openMenu('Baş cərrah: “Təcili yardım şöbəsi gecə-gündüz işləyir. Xəstələr əvvəlcə triajdan keçir.”',[])],
    ['Təcili yardım çağır — 103',()=>{requestAmbulance();menu.hidden=true;}]
  ]);
}
function requestAmbulance(){
  const me=(onFoot?walker:car).position;let nearest=null,best=Infinity;
  for(const agent of trafficCars){if(agent.vehicle.userData.type!=='ambulance')continue;const d=agent.group.position.distanceTo(me);if(d<best){best=d;nearest=agent;}}
  if(nearest){nearest.targetSpeed=24;nearest.sirenRequestedUntil=performance.now()+18000;nearest.dispatchTarget={x:me.x,z:me.z};initEmergencyAudio();toast('Təcili yardım aktivləşdirildi!');}
  else toast('Təcili yardım hazırda xəstəxanadadır.');
}
function playScoreSound(){
  if(!crowd||performance.now()-scoreSoundLast<900)return;scoreSoundLast=performance.now();
  try{const osc=crowd.createOscillator(),gain=crowd.createGain();osc.type='triangle';osc.frequency.setValueAtTime(540,crowd.currentTime);osc.frequency.exponentialRampToValueAtTime(920,crowd.currentTime+.32);gain.gain.setValueAtTime(.0001,crowd.currentTime);gain.gain.exponentialRampToValueAtTime(.12,crowd.currentTime+.03);gain.gain.exponentialRampToValueAtTime(.0001,crowd.currentTime+.65);osc.connect(gain).connect(crowd.destination);osc.start();osc.stop(crowd.currentTime+.68);}catch{}
}

function buildBank(){
  const {x,z}=BANK;slab(32,24,mat(0xd9d4c8),x,z,.04);
  const wall=(w,d,dx,dz)=>solid(w,7,d,whiteMt,x+dx,z+dz);
  wall(32,.4,0,-12);wall(.4,24,-16,0);wall(.4,24,16,0);
  for(const k of [-1,1])solid(13,7,.2,seeThrough,x+k*9.5,z+12);
  bankRoof=box(scene,32.4,1.8,24.4,redMt,x,Y+8,z);sign('KAPITAL BANK',22,3.4,'#c8102e',x,Y+10.8,z+12.3);
  solid(20,1.1,1,woodMt,x,z-5);for(const k of [-7,0,7]){box(scene,.9,.6,.15,darkPaint,x+k,Y+1.45,z-5.2);person(x+k,z-6.5,0,k+9,blueMt);}
  for(const k of [-1,1]){solid(.8,1.9,.7,blueMt,x+k*14.8,z+5);sign('ATM',.8,.4,'#14477a',x+k*14.8,Y+2.2,z+5.4);}
  for(const k of [-9,9])box(scene,5,.5,1.2,woodMt,x+k,Y+.4,z+6);
}
function cashierSpot(x,z,yaw,name){person(x,z,yaw,3,greenMt);return {x,z,name};}
const cashiers=[];
function buildBravo(){
  const {x,z}=BRAVO;slab(56,32,mat(0xd8d2c4),x,z,.04);
  const wall=(w,d,dx,dz)=>solid(w,6.5,d,whiteMt,x+dx,z+dz);
  wall(56,.5,0,-16);wall(.5,32,-28,0);wall(.5,32,28,0);
  for(const k of [-1,1])solid(24,6.5,.2,seeThrough,x+k*16,z+16);
  bravoRoof=box(scene,56.4,.4,32.4,whiteMt,x,Y+7,z,false);
  box(scene,56.6,1.4,.7,greenMt,x,Y+7.4,z+16);sign('BRAVO SUPERMARKET',24,3.2,'#2e9b3a',x,Y+9.8,z+16.2);
  const goods=[0xd9372b,0xf2b705,0x2e6fb0,0x49a84d,0xe67e22,0x8e44ad].map(c=>mat(c));
  for(const dx of [-21,-13,-5,5,13,21]){solid(1.4,.3,18,woodMt,x+dx,z-4);
    for(let h=0;h<3;h++){box(scene,1.5,.1,18,metalMt,x+dx,Y+.5+h*.8,z-4);
      for(let k=0;k<15;k++)box(scene,1,.55,.8,goods[(k+h+Math.abs(dx))%6],x+dx,Y+.85+h*.8,z-12.4+k*1.2);}}
  for(const dx of [-12,12]){solid(5,1,1.4,metalMt,x+dx,z+10);box(scene,.7,.5,.6,darkPaint,x+dx-1.5,Y+1.25,z+10);
    sign('KASSA',3,1,'#c8102e',x+dx,Y+3.4,z+10);cashiers.push(cashierSpot(x+dx,z+8.6,0,'BRAVO'));}
  // Bravo parking in front of the entrance.
  slab(60,28,mat(0x4a4f55),x,z+33,.03);
  for(let i=-28;i<=28;i+=4)for(const k of [-1,1])slab(.15,6,whiteMt,x+i,z+33+k*9,.05);
  [[-26,-1],[-18,-1],[-6,-1],[10,-1],[22,-1],[-22,1],[-2,1],[14,1],[26,1]].forEach(([dx,k],i)=>parkedCar(x+dx,z+33+k*9,[0x8c1d22,0x1f4470,0xe8e8e4,0x2f5d46,0x17191c][i%5]));
  sign('BRAVO PARKİNQ',9,1.3,'#2e9b3a',x,Y+3.4,z+47);
}
function parkedCar(x,z,color){const c=buildVehicle('sedan',color);c.position.set(x,-.705,z);scene.add(c);buildingRects.push({x,z,w:2.2,d:4.6});}
function areaFree(x,z,w,d){
  for(let i=-w/2;i<=w/2;i+=2)for(let j=-d/2;j<=d/2;j+=2)if(blockedPoint(x+i,z+j)||roadAt(x+i,z+j))return false;
  return true;
}
function buildShops(){
  const wanted=[['Kontakt Elektronika','tech',18],['Baku Electronics','tech',18],['Irshad Texnika','tech',18]];
  const small=[['Market','market'],['Dönərxana','food'],['Geyim','cloth'],['Aptek','pharmacy'],['Çayxana','food']];
  for(let i=0;i<20;i++)wanted.push([`${small[i%5][0]} ${Math.floor(i/5)+1}`,small[i%5][1],9]);
  const colors=[0xe8ddc8,0xcfd8dc,0xe6c9b0,0xd5e3c8,0xd9cfe6],signs=['#1f7a3a','#a3171f','#14477a','#8a5a12','#5b2d82'];
  let n=0;
  for(const route of roadRoutes){
    if(n>=wanted.length)break;
    if(route.length<30)continue;
    const p=sampleRoad(route,route.length/2,1),len=Math.hypot(p.dx,p.dz)||1;
    if(Math.hypot(p.x-PLAYER_START.x,p.z-PLAYER_START.z)>900)continue;
    const [name,type,size]=wanted[n],depth=size*.6;
    for(const side of [1,-1]){
      const off=route.width/2+size/2+3,x=p.x-p.dz/len*off*side,z=p.z+p.dx/len*off*side;
      if([BANK,BRAVO,{x:69,z:-30}].some(q=>Math.hypot(q.x-x,q.z-z)<55)||shops.some(s=>Math.hypot(s.x-x,s.z-z)<80)||!areaFree(x,z,size+2,size+2))continue;
      // The glass front faces the street.
      const g=new THREE.Group();g.position.set(x,Y,z);g.rotation.y=Math.atan2(p.x-x,p.z-z);scene.add(g);
      const body=mat(colors[n%5]),h=size>10?6:4.2;
      box(g,size,.1,depth,mat(0xbdb6a8),0,.05,0,false);box(g,size,h,.3,body,0,h/2,-depth/2);
      for(const k of [-1,1]){box(g,.3,h,depth,body,k*size/2,h/2,0);box(g,size*.36,h-.8,.12,seeThrough,k*size*.31,(h-.8)/2,depth/2,false);}
      box(g,size+.4,.5,depth+.4,mat(0x59626a),0,h+.2,0);
      box(g,size*.7,1,.9,woodMt,0,.5,-depth/4);
      for(let i=0;i<5;i++)for(const y of [1.4,2.4])box(g,size*.12,.6,.4,mat(colors[(i+n+y)%5|0]),(i-2)*size*.18,y,-depth/2+.4);
      addSign(g,name.toUpperCase(),size*.85,1,signs[n%5],'#ffffff',0,h+1,depth/2+.2,0);
      const local=(lx,lz)=>[x+lx*Math.cos(g.rotation.y)+lz*Math.sin(g.rotation.y),z-lx*Math.sin(g.rotation.y)+lz*Math.cos(g.rotation.y)];
      const [cx,cz]=local(size*.18,-depth*.36);cashiers.push(cashierSpot(cx,cz,g.rotation.y,name));
      shops.push({name,type,x,z,r:size/2+4});n++;break;
    }
  }
}
// Rams Park: stands, ticket gate, guard, scoreboard, two teams and fans.
const TEAMS=[{name:'XƏZƏR FK',short:'X',color:'#c3202c',sponsor:'XƏZƏR SU'},{name:'ABŞERON UNITED',short:'A',color:'#1f4fbf',sponsor:'BAKI ÇAYI'}];
const score=[0,0];let footballers=[],ball=null,crowd=null,crowdGain=null,hasTicket=false,watching=false,gate=null,boardTexture=null,matchTime=0,boardShown='';
const boardCanvas=document.createElement('canvas');boardCanvas.width=768;boardCanvas.height=256;
function drawBoard(){
  const minute=Math.floor(matchTime/10)%90+1,text=`${score[0]} - ${score[1]}|${minute}`;
  if(text===boardShown)return;boardShown=text;
  const c=boardCanvas.getContext('2d');c.fillStyle='#07111a';c.fillRect(0,0,768,256);c.textAlign='center';
  c.fillStyle='#ffd23f';c.font='bold 34px Arial';c.fillText(`RAMS PARK  •  ${minute}'`,384,46);
  c.font='bold 110px Arial';c.fillStyle='#fff';c.fillText(`${score[0]} - ${score[1]}`,384,160);
  c.font='bold 34px Arial';TEAMS.forEach((t,i)=>{c.fillStyle=t.color;c.fillRect(i?410:28,190,330,48);c.fillStyle='#fff';c.fillText(t.name,i?575:193,226);});
  boardTexture.needsUpdate=true;
}
function kit(team){
  const c=document.createElement('canvas');c.width=128;c.height=160;const g=c.getContext('2d');
  g.fillStyle=team.color;g.fillRect(0,0,128,160);
  g.fillStyle='#fff';g.beginPath();g.moveTo(40,14);g.lineTo(88,14);g.lineTo(84,52);g.lineTo(64,68);g.lineTo(44,52);g.closePath();g.fill();
  g.fillStyle=team.color;g.font='bold 34px Arial';g.textAlign='center';g.fillText(team.short,64,48);
  g.fillStyle='#fff';g.font='bold 19px Arial';g.fillText(team.sponsor,64,104,122);g.font='bold 15px Arial';g.fillText(team.name,64,140,122);
  const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;return new THREE.MeshBasicMaterial({map:texture});
}
function buildStadium(){
  const {x,z}=STADIUM;
  slab(160,122,mat(0x8d9096),x,z,.02);slab(105,68,pitchMt,x,z,.05);
  for(let i=-5;i<=5;i+=2)slab(9.5,68,mat(0x368a3b),x+i*9.55,z,.055);
  for(const [w,d,dx,dz] of [[105,.3,0,-34],[105,.3,0,34],[.3,68,-52.5,0],[.3,68,52.5,0],[.3,68,0,0],[16,.3,-44.5,-20],[16,.3,-44.5,20],[.3,40,-36.5,0],[16,.3,44.5,-20],[16,.3,44.5,20],[.3,40,36.5,0]])slab(w,d,whiteMt,x+dx,z+dz,.07);
  const ring=new THREE.Mesh(new THREE.RingGeometry(9,9.3,48),whiteMt);ring.rotation.x=-Math.PI/2;ring.position.set(x,Y+.09,z);scene.add(ring);
  for(const k of [-1,1]){for(const j of [-1,1])box(scene,.2,2.6,.2,whiteMt,x+k*52.5,Y+1.3,z+j*3.66);box(scene,.2,.2,7.5,whiteMt,x+k*52.5,Y+2.6,z);box(scene,.06,2.5,7.4,seeThrough,x+k*54.5,Y+1.25,z,false);}
  // Tiered stands; the south side leaves a passage from the gate to the pitch.
  const seats=[];
  for(let row=0;row<8;row++){
    const h=1.2+row*1.5,o=row*2.3,m=row%3===0?whiteMt:redMt;
    const strip=(w,d,dx,dz)=>box(scene,w,h,d,m,x+dx,Y+h/2,z+dz,false);
    strip(112+o*2,2.3,0,-39-o);for(const e of [-1,1]){strip(52+o,2.3,e*(30+o/2),39+o);strip(2.3,76+o*2,e*(57+o),0);}
    for(let i=-54;i<=54;i+=1.6){seats.push([i,h,-39-o]);if(Math.abs(i)>5)seats.push([i,h,39+o]);}
    for(let i=-37;i<=37;i+=1.6)for(const e of [-1,1])seats.push([e*(57+o),h,i]);
  }
  const block=(w,d,dx,dz)=>buildingRects.push({x:x+dx,z:z+dz,w,d});
  block(150,20,0,-47);for(const e of [-1,1]){block(72,20,e*40,47);block(20,100,e*65,0);}
  const count=isMobile?220:620,fans=new THREE.InstancedMesh(new THREE.CapsuleGeometry(.27,.45,2,6),new THREE.MeshStandardMaterial(),count),heads=new THREE.InstancedMesh(new THREE.SphereGeometry(.2,6,5),mat(0xc8875e),count);
  const dummy=new THREE.Object3D(),color=new THREE.Color();
  for(let i=0;i<count;i++){
    const [dx,h,dz]=seats[Math.floor(i*seats.length/count)];
    dummy.position.set(x+dx,Y+h+.5,z+dz);dummy.updateMatrix();fans.setMatrixAt(i,dummy.matrix);
    fans.setColorAt(i,color.set([TEAMS[0].color,TEAMS[1].color,'#ffffff','#222222','#f2b705'][(i*7)%5]));
    dummy.position.y+=.6;dummy.updateMatrix();heads.setMatrixAt(i,dummy.matrix);
  }
  scene.add(fans,heads);
  for(const ex of [-1,1])for(const ez of [-1,1]){box(scene,.8,34,.8,metalMt,x+ex*78,Y+17,z+ez*58);box(scene,7,3,1,new THREE.MeshBasicMaterial({color:0xfff5cc}),x+ex*78,Y+34,z+ez*58);buildingRects.push({x:x+ex*78,z:z+ez*58,w:1.2,d:1.2});}
  boardTexture=new THREE.CanvasTexture(boardCanvas);boardTexture.colorSpace=THREE.SRGBColorSpace;
  const boardMat=new THREE.MeshBasicMaterial({map:boardTexture});
  for(const [dz,turn] of [[-57,0],[58,Math.PI]]){const m=new THREE.Mesh(new THREE.PlaneGeometry(30,10),boardMat);m.position.set(x,Y+19,z+dz);m.rotation.y=turn;scene.add(m);}
  for(const dx of [-12,12])box(scene,.6,14,.6,metalMt,x+dx,Y+7,z-57.3);
  drawBoard();
  // Giant name, gate, ticket office and guard.
  sign('RAMS PARK',44,7,'#a80d19',x,Y+27,z+59);for(const k of [-1,1])box(scene,.8,24,.8,metalMt,x+k*18,Y+12,z+58.6);
  for(const k of [-1,1])box(scene,1,6,1.2,redMt,x+k*5,Y+3,z+57);box(scene,11,1.2,1.2,redMt,x,Y+6.4,z+57);sign('GİRİŞ',6,1.2,'#14233a',x,Y+6.4,z+57.8);
  gate=box(scene,9,1.2,.2,mat(0xf2b705),x,Y+1,z+57,false);
  solid(5,3.4,3,blueMt,x+12,z+61);sign('BİLET KASSASI 10 ₼',6,1,'#14233a',x+12,Y+4.2,z+62.7);
  person(x-6.5,z+60,0,11,mat(0x111820));sign('MÜHAFİZƏ',3,.7,'#111111',x-6.5,Y+2.7,z+60);
  // Dedicated player/official entrance, separate from the public ticket gate.
  sign('FUTBOLÇULAR • XÜSUSİ GİRİŞ',20,2.4,'#142d4f',x,Y+7,z-59);
  for(const side of [-1,1]){box(scene,.8,7,.8,metalMt,x+side*8,Y+3.5,z-59);person(x+side*7,z-62,Math.PI,90+side,policeShirt);}
  box(scene,15,.8,.6,redMt,x,Y+6.7,z-59,false);
  // Additional steward/security ring around the playing field.
  for(let i=0;i<24;i++){
    const a=i*Math.PI*2/24,guard=civicActor(x+Math.cos(a)*57,z+Math.sin(a)*39,340+i,policeShirt,'mühafizə',.88);
    stadiumGuards.push(guard);guard.group.rotation.y=a+Math.PI/2;
  }
  // Teams.
  const kits=TEAMS.map(kit);
  for(let i=0;i<22;i++){
    const team=i<11?0:1,n=i%11,side=team?1:-1;
    const hx=x+side*(n===0?50:[36,36,36,36,22,22,22,22,8,8][n-1]),hz=z+(n===0?0:[-22,-8,8,22,-22,-8,8,22,-8,8][n-1]);
    const human=person(hx,hz,-side*Math.PI/2,i,team?blueMt:redMt);
    for(const [dz,turn] of [[.17,0],[-.17,Math.PI]]){const shirt=new THREE.Mesh(new THREE.PlaneGeometry(.4,.5),kits[team]);shirt.position.set(0,1.18,dz);shirt.rotation.y=turn;human.group.add(shirt);}
    footballers.push({...human,team,keeper:n===0,home:{x:hx,z:hz},phase:i});
  }
  ball=new THREE.Mesh(new THREE.SphereGeometry(.3,12,10),whiteMt);ball.position.set(x,Y+.4,z);ball.userData={vx:12,vz:5};scene.add(ball);
  // Huge car park south of the stadium.
  slab(170,58,mat(0x44494f),LOT.x,LOT.z,.03);
  for(let i=-82;i<=82;i+=4)for(const k of [-20,0,20])slab(.15,6,whiteMt,LOT.x+i,LOT.z+k,.05);
  for(let i=0;i<46;i++)parkedCar(LOT.x-80+((i*7)%41)*4,LOT.z+[-20,0,20][i%3],[0x8c1d22,0x1f4470,0xe8e8e4,0x2f5d46,0x17191c,0xb8ad92][i%6]);
  sign('STADİON PARKİNQİ',18,2.4,'#14477a',LOT.x,Y+6,LOT.z+30);
}
// The gate is closed to people without a ticket.
function gateBlocks(px,pz){return !hasTicket&&Math.abs(px-STADIUM.x)<6&&Math.abs(pz-(STADIUM.z+57))<1.2;}
function updateStadiumStep(dt){
  const me=(onFoot?walker:car).position,distance=Math.hypot(me.x-STADIUM.x,me.z-STADIUM.z);
  if(crowdGain)crowdGain.gain.value=audioMuted||isPaused?0:Math.max(0,1-distance/320)*.6*(.8+.2*Math.sin(performance.now()*.002));
  if(!ball||distance>500||isPaused)return;
  matchTime+=dt;
  const v=ball.userData,{x,z}=STADIUM;
  ball.position.x+=v.vx*dt;ball.position.z+=v.vz*dt;
  if(Math.abs(ball.position.z-z)>33)v.vz=-Math.sign(ball.position.z-z)*Math.abs(v.vz);
  if(Math.abs(ball.position.x-x)>52){
    if(Math.abs(ball.position.z-z)<3.6){score[ball.position.x>x?0:1]++;playScoreSound();toast(`QOL!!! ${TEAMS[ball.position.x>x?0:1].name}`);ball.position.set(x,Y+.4,z);v.vx*=-1;}
    else v.vx=-Math.sign(ball.position.x-x)*Math.abs(v.vx);
  }
  const gap=f=>Math.hypot(f.group.position.x-ball.position.x,f.group.position.z-ball.position.z);
  const chasers=[0,1].map(team=>footballers.filter(f=>f.team===team&&!f.keeper).reduce((a,b)=>gap(a)<gap(b)?a:b));
  for(const f of footballers){
    const goal=f.keeper?{x:f.home.x,z:THREE.MathUtils.clamp(ball.position.z,z-3,z+3)}:chasers.includes(f)?ball.position:{x:f.home.x+(ball.position.x-x)*.35,z:f.home.z};
    const dx=goal.x-f.group.position.x,dz=goal.z-f.group.position.z,d=Math.hypot(dx,dz),run=d>.5;
    if(run){const m=Math.min(d,(f.keeper?3.5:6)*dt);f.group.position.x+=dx/d*m;f.group.position.z+=dz/d*m;f.group.rotation.y=Math.atan2(dx,dz);f.phase+=dt*10;}
    const step=run?Math.sin(f.phase)*.7:0;f.legs[0].rotation.x=step;f.legs[1].rotation.x=-step;f.arms[0].rotation.x=-step;f.arms[1].rotation.x=step;
    if(gap(f)<1&&(chasers.includes(f)||f.keeper)){
      // Kick towards the other team's goal, sometimes off target.
      const tx=x+(f.team?-53:53),tz=z+(Math.random()-.5)*16,len=Math.hypot(tx-ball.position.x,tz-ball.position.z)||1;
      v.vx=(tx-ball.position.x)/len*17;v.vz=(tz-ball.position.z)/len*17;ball.position.x+=v.vx*.06;ball.position.z+=v.vz*.06;
    }
  }
  drawBoard();
}
let stadiumUpdateAccumulator=0;
function updateStadium(dt){
  stadiumUpdateAccumulator+=dt;
  if(stadiumUpdateAccumulator<1/20)return;
  const step=stadiumUpdateAccumulator;
  stadiumUpdateAccumulator=0;
  updateStadiumStep(step);
}

function startCrowd(){
  if(crowd)return;
  crowd=new AudioContext();const buffer=crowd.createBuffer(1,crowd.sampleRate*3,crowd.sampleRate),data=buffer.getChannelData(0);
  let last=0;for(let i=0;i<data.length;i++){last=last*.9+(Math.random()*2-1)*.1;data[i]=last*3*(.7+.3*Math.sin(i/crowd.sampleRate*Math.PI*4));}
  const source=crowd.createBufferSource(),filter=crowd.createBiquadFilter();source.buffer=buffer;source.loop=true;filter.type='bandpass';filter.frequency.value=700;filter.Q.value=.5;
  crowdGain=crowd.createGain();crowdGain.gain.value=0;source.connect(filter).connect(crowdGain).connect(crowd.destination);source.start();
}
addEventListener('keydown',startCrowd);addEventListener('pointerdown',startCrowd);
let sirenOscA=null,sirenOscB=null,sirenGain=null,sirenLfo=null;
function initEmergencyAudio(){
  if(!crowd){startCrowd();}
  if(!crowd||sirenOscA)return;
  try{
    sirenOscA=crowd.createOscillator();sirenOscB=crowd.createOscillator();sirenGain=crowd.createGain();sirenLfo=crowd.createOscillator();
    const depth=crowd.createGain();sirenOscA.type='sawtooth';sirenOscB.type='triangle';sirenLfo.type='sine';
    sirenOscA.frequency.value=720;sirenOscB.frequency.value=725;sirenLfo.frequency.value=.72;depth.gain.value=260;sirenGain.gain.value=0;
    sirenLfo.connect(depth).connect(sirenOscA.frequency);sirenLfo.connect(depth).connect(sirenOscB.frequency);
    const filter=crowd.createBiquadFilter();filter.type='lowpass';filter.frequency.value=1800;
    sirenOscA.connect(filter);sirenOscB.connect(filter);filter.connect(sirenGain).connect(crowd.destination);
    sirenOscA.start();sirenOscB.start();sirenLfo.start();
  }catch(error){console.warn('Siren audio unavailable:',error);}
}
addEventListener('keydown',initEmergencyAudio);addEventListener('pointerdown',initEmergencyAudio);
// V21 City Life Expansion — runtime safeguards
const CITY_LIFE_VERSION='V21.1';
function updateEmergencyAudio(dt){
  if(!sirenGain||!crowd)return;
  const me=(onFoot?walker:car).position;
  const movingEmergency=trafficCars.some(a=>a.vehicle.userData.type==='ambulance'&&a.speed>3&&a.group.position.distanceTo(me)<210&&!!a.sirenRequestedUntil&&performance.now()<a.sirenRequestedUntil);
  const parkedEmergency=ambulanceUnits.some(a=>a.sirenOn&&a.group.position.distanceTo(me)<75);
  const active=(movingEmergency||parkedEmergency)&&!audioMuted&&!isPaused;
  sirenGain.gain.setTargetAtTime(active?.035:0,crowd.currentTime,.22);
}

// Riding a bus as a passenger.
let busRide=null;
function nearbyBus(){return onFoot?trafficCars.find(a=>a.vehicle.userData.type==='bus'&&a.group.position.distanceTo(walker.position)<9):null;}
function leaveBus(){
  const bus=busRide.group,yaw=bus.rotation.y;
  let x=bus.position.x-Math.cos(yaw)*2.6,z=bus.position.z+Math.sin(yaw)*2.6;
  if(blockedPoint(x,z)){x=bus.position.x;z=bus.position.z;}
  walker.position.set(x,-.66,z);walker.visible=true;busRide=null;toast('Avtobusdan düşdün');
}
function interact(){
  if(isPaused||ride)return;
  if(!menu.hidden){menu.hidden=true;return;}
  if(watching){watching=false;toast('Tamaşadan çıxdın');return;}
  if(busRide){leaveBus();return;}
  if(!onFoot){toast('Əvvəlcə maşından en (E)');return;}
  const bus=nearbyBus();
  if(bus){if(cash<1){toast('Pul çatmır');return;}cash-=1;money();busRide=bus;walker.visible=false;closeTalk();toast('Sərnişin kimi mindin • -1 ₼ • F ilə düş');return;}
  const p=walker.position;
  const cashier=cashiers.find(c=>Math.hypot(p.x-c.x,p.z-c.z)<3.2);
  if(cashier){cashierMenu(cashier);return;}
  const shop=shops.find(q=>Math.hypot(p.x-q.x,p.z-q.z)<q.r);
  if(shop){shopMenu(shop);return;}
  if(Math.abs(p.x-BRAVO.x)<28&&Math.abs(p.z-BRAVO.z)<16){shopMenu({name:'BRAVO',type:'market'});return;}
  if(Math.abs(p.x-BANK.x)<16&&Math.abs(p.z-BANK.z)<12){bankMenu();return;}
  if(Math.abs(p.x-HOSPITAL.x)<76&&Math.abs(p.z-HOSPITAL.z)<63){hospitalMenu();return;}
  const sx=p.x-STADIUM.x,sz=p.z-STADIUM.z;
  if(Math.hypot(sx,sz-58)<16&&!hasTicket){
    openMenu('Mühafizəçi: “Salam! Keçmək üçün bilet lazımdır.”',[['Bilet al — 10 ₼',()=>{if(cash<10){toast('Pul çatmır');return;}cash-=10;money();hasTicket=true;gate.visible=false;openMenu('Mühafizəçi: “Buyurun, xoş tamaşalar! İçəridə F basıb tribunadan izləyin.”',[]);}]]);return;
  }
  if(hasTicket&&Math.abs(sx)<75&&Math.abs(sz)<56){watching=true;toast('Tamaşa rejimi • F ilə çıx, siçanla bax');return;}
  toast('Mağazaya, kassaya, banka, stadiona və ya avtobusa yaxınlaş');
}
// Full map: click to mark a destination.
const bigMap=overlay('inset:0;background:#000d;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px');
bigMap.style.display='none';
const bigCanvas=document.createElement('canvas');bigCanvas.width=bigCanvas.height=1400;bigCanvas.style.cssText='width:min(94vw,82vh);height:min(94vw,82vh);border-radius:12px;cursor:crosshair';
const bigBar=document.createElement('div');bigMap.append(bigCanvas,bigBar);
const VIEW=2800; // metres shown across the map
const toMap=(x,z)=>[(x/VIEW+.5)*bigCanvas.width,(z/VIEW+.5)*bigCanvas.height];
function drawBigMap(){
  const c=bigCanvas.getContext('2d'),W=bigCanvas.width,scale=MAP_WORLD_SIZE/VIEW*W;
  c.fillStyle='#b8b4a8';c.fillRect(0,0,W,W);c.drawImage(mapMiniImage,(W-scale)/2,(W-scale)/2,scale,scale);
  c.strokeStyle='#168bff';c.lineWidth=7;c.beginPath();guide.forEach((q,i)=>i?c.lineTo(...toMap(q.x,q.z)):c.moveTo(...toMap(q.x,q.z)));if(waypoint)c.stroke();
  c.textAlign='center';c.lineWidth=4;c.strokeStyle='#000';
  const label=(text,x,z,color='#fff',size=18)=>{const q=toMap(x,z);c.font=`bold ${size}px Arial`;c.strokeText(text,...q);c.fillStyle=color;c.fillText(text,...q);};
  const longest=new Map();
  for(const [name,pts] of streets)if(!longest.has(name)||longest.get(name).length<pts.length)longest.set(name,pts);
  for(const [name,pts] of longest){const [x,z]=pts[Math.floor(pts.length/2)];label(name,x,z,'#fff',17);}
  for(const [name,x,z] of places)label(name,x,z,'#ffd23f',24);
  for(const s of shops)label('● '+s.name,s.x,s.z,s.type==='tech'?'#7fe0ff':'#c8ffb0',15);
  const me=(onFoot?walker:car).position;label('▲ SƏN',me.x,me.z,'#4fb0ff',28);
  if(waypoint)label('★ HƏDƏF',waypoint.x,waypoint.z,'#ff5a4f',30);
}
function toggleBigMap(){
  const open=bigMap.style.display==='none';bigMap.style.display=open?'flex':'none';bigMap.hidden=!open;
  if(open){clearAllControls();drawBigMap();}
}
function clearWaypoint(){waypoint=null;setMission();if(bigMap.style.display!=='none')drawBigMap();}
bigCanvas.onclick=e=>{
  const r=bigCanvas.getBoundingClientRect(),x=((e.clientX-r.left)/r.width-.5)*VIEW,z=((e.clientY-r.top)/r.height-.5)*VIEW;
  waypoint={x,z,name:streetAt(x,z,60)||'İşarələnmiş yer'};setMission();guideAge=0;updateGuide(0);drawBigMap();
};
for(const [text,action] of [['İşarəni sil',clearWaypoint],['Bağla (M)',toggleBigMap]]){const b=document.createElement('button');b.textContent=text;b.style.margin='0 5px';b.onclick=()=>{b.blur();action();};bigBar.appendChild(b);}
addEventListener('keydown',e=>{
  if(e.repeat||e.target.tagName==='INPUT')return;
  if(e.code==='KeyF')interact();
  if(e.code==='KeyM')toggleBigMap();
});
for(const [text,action] of [['İSTİFADƏ (F)',interact],['XƏRİTƏ (M)',toggleBigMap]]){const b=document.createElement('button');b.textContent=text;b.onclick=()=>{b.blur();action();};document.querySelector('#actionBar').appendChild(b);}
let extraBuilt=false,streetClock=0;
const skyCanvas=document.createElement('canvas');skyCanvas.width=16;skyCanvas.height=128;
{const g=skyCanvas.getContext('2d'),grad=g.createLinearGradient(0,0,0,128);grad.addColorStop(0,'#4f8fd0');grad.addColorStop(.5,'#e8f4ff');grad.addColorStop(1,'#4a5560');g.fillStyle=grad;g.fillRect(0,0,16,128);}
const sky=new THREE.CanvasTexture(skyCanvas);sky.mapping=THREE.EquirectangularReflectionMapping;sky.colorSpace=THREE.SRGBColorSpace;
const windowGlass=new THREE.MeshStandardMaterial({color:0x2f6594,transparent:true,opacity:.82,roughness:.04,metalness:.55,envMap:sky,envMapIntensity:1.1,depthWrite:false,side:THREE.DoubleSide,flatShading:true});
// Turn the blue window faces of the city model into reflective, see-through glass.
let glazed=false;
function glazeWindows(){
  // V21.2 performance fix:
  // The old implementation split every triangle of the complete city mesh
  // into transparent/opaque groups during a render frame. That caused long
  // main-thread stalls on ordinary PCs. Preserve the source vertex colours
  // and keep the already-authored window colours; do not rewrite the mesh.
  const map=scene.getObjectByName('Baku_TerraPrinter_Map_V14');
  if(!map)return;
  glazed=true;
}

function updateExtraWorld(dt){
  extraReady=true;
  if(!glazed)glazeWindows();
  if(!extraBuilt&&cityBuilt&&mapMiniImage.naturalWidth){extraBuilt=true;buildShops();buildStadium();}
  updateStadium(dt);updateCivicWorld(dt);
  const at=(onFoot?walker:car).position;
  if(hospitalRoof){const near=Math.abs(at.x-HOSPITAL.x)<76&&Math.abs(at.z-HOSPITAL.z)<58;hospitalRoof.visible=!near;if(hospitalRoof.userData.extraRoof)hospitalRoof.userData.extraRoof.visible=!near;}
  if(bankRoof)bankRoof.visible=!(Math.abs(at.x-BANK.x)<18&&Math.abs(at.z-BANK.z)<14);
  if(bravoRoof)bravoRoof.visible=!(Math.abs(at.x-BRAVO.x)<30&&Math.abs(at.z-BRAVO.z)<18);
  if(!onFoot){watching=false;}
  if(basket.length&&!onFoot){basket.length=0;fillBasket();}
  if(busRide){
    // First-person view from the passenger seat; drag to look around.
    walker.position.set(busRide.group.position.x,-.66,busRide.group.position.z);walker.rotation.y=busRide.group.rotation.y;walker.visible=false;
    busRide.group.updateMatrixWorld(true);
    camera.position.set(.62,2.22,-1.05).applyMatrix4(busRide.group.matrixWorld);
    camTarget.set(.62+Math.sin(camYaw-.25)*12,1.7,-1.05+Math.cos(camYaw-.25)*12).applyMatrix4(busRide.group.matrixWorld);
    camera.near=.1;camera.updateProjectionMatrix();camera.lookAt(camTarget);
  }else if(watching){
    camera.position.set(STADIUM.x+Math.sin(camYaw)*66,Y+22,STADIUM.z+Math.cos(camYaw)*52);
    camera.lookAt(ball.position.x*.6+STADIUM.x*.4,Y,ball.position.z*.6+STADIUM.z*.4);walker.visible=false;
  }else if(onFoot&&!ride)walker.visible=true;
  streetClock-=dt;
  if(streetClock<=0){
    streetClock=.5;const me=(onFoot?walker:car).position,target=currentTarget();
    const here=streetAt(me.x,me.z),there=streetAt(target.x,target.z,80);
    streetHud.hidden=false;streetHud.innerHTML='';
    streetHud.append(`📍 ${here||'Adsız yol'}`,document.createElement('br'),`➜ ${there||target.name} • ${Math.round(Math.hypot(target.x-me.x,target.z-me.z))} m`);
  }
}

// ---------------- Online multiplayer (WebSocket) ----------------
const onlinePeers=new Map();
let onlineSocket=null,onlineSendTimer=0,onlinePlayerId=null;
const onlineStatusNode=document.querySelector('#onlineStatus');
const onlineCountNode=document.querySelector('#onlineCount');
const onlineJoinButton=document.querySelector('#onlineJoin');
const chatForm=document.querySelector('#chatForm');
const chatInput=document.querySelector('#chatInput');
const chatMessages=document.querySelector('#chatMessages');
const chatState=document.querySelector('#chatState');
function addChatMessage(name,message){
  const p=document.createElement('p');
  const b=document.createElement('b');b.textContent=String(name||'Sürücü').slice(0,18)+': ';
  p.append(b,document.createTextNode(String(message||'').slice(0,120)));
  if(chatMessages.querySelector('.chat-help'))chatMessages.innerHTML='';
  chatMessages.append(p);chatMessages.scrollTop=chatMessages.scrollHeight;
  while(chatMessages.children.length>40)chatMessages.firstElementChild.remove();
}
document.querySelector('#onlineChat header').onclick=()=>document.querySelector('#onlineChat').classList.toggle('open');
chatForm.addEventListener('submit',event=>{
  event.preventDefault();
  const message=chatInput.value.trim();
  if(!message)return;
  if(!onlineSocket||onlineSocket.readyState!==WebSocket.OPEN){toast('Mesaj göndərmək üçün ONLINE qoşul');return;}
  onlineSocket.send(JSON.stringify({type:'chat',message}));
  chatInput.value='';
});
function setOnlineStatus(label,connected=false){
  onlineStatusNode.textContent=label;
  onlineStatusNode.classList.toggle('connected',connected);
}
function makeRemoteCar(color=0x3b82f6){
  const root=new THREE.Group();
  const bodyMat=new THREE.MeshStandardMaterial({color,metalness:.55,roughness:.3});
  const glassMat=new THREE.MeshStandardMaterial({color:0x152c3a,metalness:.25,roughness:.18});
  const tireMat=new THREE.MeshStandardMaterial({color:0x090b0d,roughness:.95});
  const body=new THREE.Mesh(new THREE.BoxGeometry(1.9,.62,4.25),bodyMat);body.position.y=.68;root.add(body);
  const cabin=new THREE.Mesh(new THREE.BoxGeometry(1.48,.62,1.9),glassMat);cabin.position.set(0,1.23,-.18);root.add(cabin);
  for(const x of [-.91,.91])for(const z of [-1.35,1.35]){
    const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.34,.34,.18,14),tireMat);
    wheel.rotation.z=Math.PI/2;wheel.position.set(x,.36,z);root.add(wheel);
  }
  const lampMat=new THREE.MeshBasicMaterial({color:0xffe9bd});
  for(const x of [-.62,.62]){const lamp=new THREE.Mesh(new THREE.BoxGeometry(.32,.13,.04),lampMat);lamp.position.set(x,.76,2.14);root.add(lamp);}
  root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
  return root;
}
function removeRemote(id){const peer=onlinePeers.get(id);if(!peer)return;scene.remove(peer.group);onlinePeers.delete(id);onlineCountNode.textContent=`${onlinePeers.size} oyunçu`}
function applyRemoteState(data){
  if(!data||typeof data.id!=='string'||data.id===onlinePlayerId)return;
  let peer=onlinePeers.get(data.id);
  if(!peer){peer={group:makeRemoteCar(data.color||0x3b82f6),target:null,name:data.name||'Sürücü'};scene.add(peer.group);onlinePeers.set(data.id,peer);}
  peer.name=String(data.name||'Sürücü').slice(0,18);
  peer.target={x:Number(data.x)||0,z:Number(data.z)||0,yaw:Number(data.yaw)||0};
  onlineCountNode.textContent=`${onlinePeers.size+1} oyunçu`;
}
function connectOnline(){
  if(onlineSocket&&onlineSocket.readyState===WebSocket.OPEN){onlineSocket.close();return;}
  if(location.protocol==='file:'){toast('Online üçün oyunu serverdən açmaq lazımdır');return;}
  const name=(document.querySelector('#onlineName').value||'Sürücü').trim().slice(0,18)||'Sürücü';
  const scheme=location.protocol==='https:'?'wss:':'ws:';
  onlineSocket=new WebSocket(`${scheme}//${location.host}/ws`);
  setOnlineStatus('BAĞLANIR…');onlineJoinButton.textContent='GÖZLƏ…';onlineJoinButton.disabled=true;
  const connectingSocket=onlineSocket;
  const connectTimeout=setTimeout(()=>{
    if(connectingSocket===onlineSocket&&connectingSocket.readyState!==WebSocket.OPEN){
      setOnlineStatus('SERVERƏ ÇATILMIR');onlineJoinButton.textContent='YENİDƏN YOХLA';onlineJoinButton.disabled=false;
      try{connectingSocket.close();}catch{}
      toast('Server cavab vermədi. Serverin yayımlandığını və linkin düzgün olduğunu yoxla.');
    }
  },12000);
  onlineSocket.addEventListener('open',()=>{clearTimeout(connectTimeout);chatState.textContent='Çat aktivdir';onlineSocket.send(JSON.stringify({type:'join',name}));setOnlineStatus('ONLINE',true);onlineJoinButton.textContent='AYRIL';onlineJoinButton.disabled=false;toast('Online serverə qoşuldun!');});
  onlineSocket.addEventListener('message',event=>{
    let msg;try{msg=JSON.parse(event.data)}catch{return;}
    if(msg.type==='welcome'){onlinePlayerId=msg.id;(msg.players||[]).forEach(applyRemoteState);}
    else if(msg.type==='state')applyRemoteState(msg.player);
    else if(msg.type==='leave')removeRemote(msg.id);
    else if(msg.type==='count')onlineCountNode.textContent=`${msg.count} oyunçu`;
    else if(msg.type==='chat')addChatMessage(msg.name,msg.message);
  });
  onlineSocket.addEventListener('close',()=>{chatState.textContent='Offline';clearTimeout(connectTimeout);onlinePeers.forEach((_,id)=>removeRemote(id));onlinePlayerId=null;setOnlineStatus('OFFLINE');onlineJoinButton.textContent='ONLINE QOŞUL';onlineJoinButton.disabled=false;onlineCountNode.textContent='0 oyunçu';});
  onlineSocket.addEventListener('error',()=>{setOnlineStatus('SERVER XƏTASI');toast('Online serverə qoşulmaq olmadı');});
}
onlineJoinButton.addEventListener('click',connectOnline);
function updateOnline(dt){
  for(const peer of onlinePeers.values())if(peer.target){
    const t=peer.target;peer.group.position.x=THREE.MathUtils.damp(peer.group.position.x,t.x,9,dt);peer.group.position.z=THREE.MathUtils.damp(peer.group.position.z,t.z,9,dt);
    let delta=((t.yaw-peer.group.rotation.y+Math.PI*3)%(Math.PI*2))-Math.PI;
    peer.group.rotation.y+=delta*Math.min(1,dt*10);
  }
  if(!onlineSocket||onlineSocket.readyState!==WebSocket.OPEN)return;
  onlineSendTimer+=dt;if(onlineSendTimer<.05)return;onlineSendTimer=0;
  onlineSocket.send(JSON.stringify({type:'move',x:car.position.x,z:car.position.z,yaw:car.rotation.y,name:(document.querySelector('#onlineName').value||'Sürücü').slice(0,18),color:0x35a7ff}));
}

let runtimeErrorShown=false;
let fpsWindowStart=performance.now(),fpsFrames=0,lastQualityAdjust=0;
let renderScale=Math.min(devicePixelRatio,isMobile?0.85:1.0);
function adaptRenderQuality(now){
  fpsFrames++;
  const elapsed=now-fpsWindowStart;
  if(elapsed<2500)return;
  const fps=fpsFrames*1000/Math.max(1,elapsed);
  fpsFrames=0;fpsWindowStart=now;
  if(fps<27&&renderScale>.62&&now-lastQualityAdjust>6000){
    renderScale=Math.max(.62,renderScale*.82);
    renderer.setPixelRatio(renderScale);
    renderer.setSize(innerWidth,innerHeight,false);
    lastQualityAdjust=now;
    toast('Performans üçün qrafika avtomatik yüngülləşdirildi');
  }
}
function animate(now){
 requestAnimationFrame(animate);
 const dt=Math.min((now-last)/1000,.04);last=now;
 try{
   if(!isPaused){update(dt);updateCity(dt);updateExtraWorld(dt);}
   updateExtras(dt);
   const near=cameraMode===0?.5:.12;
   if(camera.near!==near){camera.near=near;camera.updateProjectionMatrix();}
   if(cameraMode===2){
    car.updateMatrixWorld(true);
    camera.position.set(DRIVER_X,seat.y,seat.z).applyMatrix4(car.matrixWorld);
    camTarget.set(DRIVER_X+Math.sin(camYaw)*24,seat.y-4.4,seat.z+Math.cos(camYaw)*24).applyMatrix4(car.matrixWorld);
    camera.lookAt(camTarget);updateDash(Math.round(Math.abs(speed)*3.6));
   }else if(cameraMode===1){
    car.updateMatrixWorld(true);
    const front=skin?VEHICLE_LENGTH[playerType()]/2+.3:1.5,height=skin?seat.y-.3:1.55;
    camera.position.set(0,height,front).applyMatrix4(car.matrixWorld);
    camTarget.set(Math.sin(camYaw)*28,height-.3,front+Math.cos(camYaw)*28).applyMatrix4(car.matrixWorld);
    camera.lookAt(camTarget);
   }else{
    const focus=onFoot?walker:car;
    const offset=new THREE.Vector3(0,onFoot&&!ride?3.2:7.2,onFoot&&!ride?-5.5:-13.5*Math.max(1,lengthScale*.75)).applyAxisAngle(UP,camYaw).applyQuaternion(focus.quaternion).add(focus.position);
    camera.position.lerp(offset,.14);camTarget.copy(focus.position).add(new THREE.Vector3(0,1.35,0));camera.lookAt(camTarget);
   }
   updateOnline(dt);
   renderer.render(scene,camera);
   adaptRenderQuality(now);
 }catch(error){
   console.error('Bakı 1:1 runtime error:',error);
   if(!runtimeErrorShown){runtimeErrorShown=true;toast('Oyun xətası: '+(error?.message||'naməlum xəta')+'. F12 Console-a bax.');}
 }
}
car.updateMatrixWorld(true);
requestAnimationFrame(animate);
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 0.85 : 1.0));renderer.setSize(innerWidth,innerHeight)});
Promise.allSettled([cityMapPromise,mapMaskPromise,mapWaterPromise]).then(results=>{
  const mapResult=results[0];
  if(mapResult.status==='rejected'){
    console.error('Bakı xəritəsi yüklənmədi:',mapResult.reason);
    fallbackGround.visible=true;
    toast('3D xəritə yüklənmədi; ehtiyat səth aktivdir');
  }else if(!mapCollisionReady||!mapWaterGrid){
    console.warn('Bina toqquşma maskası yüklənməyib; xəritə məhdud toqquşma ilə işləyəcək.');
    toast('Xəritə açıldı; bina toqquşma məlumatı tapılmadı');
  }else{
    toast('Bakı 3D xəritəsi və toqquşma məlumatı yükləndi');
  }
  mapMiniImage.decode().catch(()=>{}).then(buildCity);
  const loading=document.querySelector('#loading');
  if(loading){loading.classList.add('done');setTimeout(()=>loading.remove(),600);}
});
