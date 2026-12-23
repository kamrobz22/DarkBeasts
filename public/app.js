import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

const modal = document.getElementById("modal");
const title = document.getElementById("modal-title");
const copy = document.getElementById("modal-copy");
const close = () => { modal.classList.remove("open"); modal.setAttribute("aria-hidden", "true"); };
function showModal(heading, message) {
  title.textContent = heading;
  copy.textContent = message;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
}
document.getElementById("close-modal").addEventListener("click", close);
document.getElementById("modal-ok").addEventListener("click", close);
modal.addEventListener("click", event => { if (event.target === modal) close(); });

const creatures = [
  {name:"FANG", file:"werewolf.glb"},
  {name:"RAZOR", file:"blind-stalker.glb"},
  {name:"GORAK", file:"stone-golem.glb"},
  {name:"VENOM", file:"deep-lurker.glb"},
  {name:"SHADOW", file:"bog-monster.glb"},
  {name:"TITAN", file:"yeti.glb"}
];
const base = "https://vinish-models.pages.dev/monsters/";
const loader = new GLTFLoader();
const activeViewers = new Set();

function createViewer(host, creature) {
  if (host.dataset.loaded === "yes") return;
  host.dataset.loaded = "yes";
  const label = host.querySelector(".model-loading");
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b120d);
  scene.fog = new THREE.Fog(0x0b120d, 7, 16);

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  camera.position.set(0, 1.35, 5.7);
  const renderer = new THREE.WebGLRenderer({antialias:true, alpha:false, powerPreference:"low-power"});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  host.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xb8d4bd, 0x11170f, 2.0));
  const key = new THREE.DirectionalLight(0xd9e8d4, 3.2);
  key.position.set(3,5,4); scene.add(key);
  const rim = new THREE.PointLight(0x8f202b, 22, 9);
  rim.position.set(-3,2,1); scene.add(rim);
  const green = new THREE.PointLight(0x4d8b55, 15, 8);
  green.position.set(2,1,-3); scene.add(green);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(2.2,48),new THREE.MeshStandardMaterial({color:0x101a12,roughness:.95}));
  ground.rotation.x=-Math.PI/2; ground.position.y=-.02; scene.add(ground);

  let mixer=null, model=null, last=0;
  loader.load(base+creature.file, gltf=>{
    model=gltf.scene;
    const box=new THREE.Box3().setFromObject(model);
    const size=box.getSize(new THREE.Vector3());
    const center=box.getCenter(new THREE.Vector3());
    const scale=2.55/Math.max(size.y,0.01);
    model.scale.setScalar(scale);
    model.position.set(-center.x*scale,-box.min.y*scale,-center.z*scale);
    scene.add(model);
    if(gltf.animations?.length){
      mixer=new THREE.AnimationMixer(model);
      const idle=THREE.AnimationClip.findByName(gltf.animations,"Idle") || gltf.animations[0];
      mixer.clipAction(idle).play();
    }
    if(label) label.remove();
    resize();
  },undefined,()=>{
    if(label) label.textContent="CREATURE COULD NOT LOAD";
    host.classList.add("load-failed");
  });

  function resize(){
    const w=Math.max(host.clientWidth,1),h=Math.max(host.clientHeight,1);
    renderer.setSize(w,h,false); camera.aspect=w/h; camera.updateProjectionMatrix();
  }
  const observer=new ResizeObserver(resize); observer.observe(host);
  const tick=(time)=>{
    if(!host.isConnected){renderer.dispose();observer.disconnect();activeViewers.delete(tick);return;}
    const dt=Math.min((time-last)/1000||0,0.05);last=time;
    if(mixer)mixer.update(dt);
    if(model)model.rotation.y=Math.sin(time*.00028)*.16;
    renderer.render(scene,camera);
    requestAnimationFrame(tick);
  };
  activeViewers.add(tick);
  requestAnimationFrame(tick);
}

const observer=new IntersectionObserver(entries=>{
  entries.forEach(entry=>{
    if(entry.isIntersecting){
      const host=entry.target;
      const card=host.closest("[data-beast]");
      const creature=creatures.find(x=>x.name===card?.dataset.beast);
      if(creature) createViewer(host,creature);
      observer.unobserve(host);
    }
  });
},{rootMargin:"180px"});
document.querySelectorAll(".beast-model").forEach(host=>observer.observe(host));

document.querySelectorAll("[data-beast]").forEach(button=>{
  button.addEventListener("click",()=>{
    const name=button.dataset.beast;
    showModal(name,"The creature is alive in the 3D viewer. Drag its model to inspect it from every angle. Full creature actions will be added after the account and game systems are ready.");
  });
});
document.querySelectorAll("[data-action]").forEach(button=>{
  button.addEventListener("click",()=>{
    const action=button.dataset.action;
    const message=action==="deposit"
      ?"Deposits are not enabled in this preview. Payment addresses and confirmation logic will only be activated after secure payment verification is configured."
      :action==="withdraw"
      ?"Withdrawals are not enabled in this preview. The final flow will show eligibility, fees, network and transaction status before confirmation."
      :"Your Telegram-linked wallet and transaction history will appear here once account storage is configured.";
    showModal(action.toUpperCase(),message);
  });
});
fetch("/api/config").then(r=>r.json()).then(config=>{
  document.documentElement.dataset.app=config.appName;
}).catch(()=>{});
