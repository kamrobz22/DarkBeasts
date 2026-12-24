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
  {name:"FANG", file:"werewolf.glb", title:"THE MOON HUNTER", description:"A savage werewolf with amber eyes, long claws and a relentless hunting instinct.", animation:"Roar"},
  {name:"RAZOR", file:"blind-stalker.glb", title:"THE CAVE STALKER", description:"A blind predator that hunts by sound, with a jaw full of needle-sharp teeth.", animation:"Attack"},
  {name:"GORAK", file:"stone-golem.glb", title:"THE IRON COLOSSUS", description:"An ancient stone giant held together by a glowing core.", animation:"Roar"},
  {name:"VENOM", file:"deep-lurker.glb", title:"THE ABYSSAL HORROR", description:"A deep-sea creature with glass teeth, fins and a glowing lure.", animation:"Attack"},
  {name:"SHADOW", file:"bog-monster.glb", title:"THE SWAMP FIEND", description:"A moss-covered horror that emerges silently from the black marsh.", animation:"Roar"},
  {name:"TITAN", file:"yeti.glb", title:"THE FROST GIANT", description:"A towering mountain beast with heavy tusks and a brutal roar.", animation:"Roar"}
];
const base = "/models/";
const loader = new GLTFLoader();
const viewers = new Map();

function createViewer(host, creature) {
  if (host.dataset.loaded === "yes" || host.dataset.loading === "yes") return;
  host.dataset.loading = "yes";
  const label = host.querySelector(".model-loading");
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x080d09);
  scene.fog = new THREE.Fog(0x080d09, 9, 22);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 80);
  camera.position.set(0, 1.25, 5.8);
  camera.lookAt(0, 1.15, 0);
  const renderer = new THREE.WebGLRenderer({antialias:true, alpha:false, powerPreference:"low-power"});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  host.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xd9e8dc, 0x171b15, 2.2));
  const key = new THREE.DirectionalLight(0xf0f3e9, 3.4);
  key.position.set(3, 6, 5); scene.add(key);
  const rim = new THREE.PointLight(0xb52b36, 26, 11);
  rim.position.set(-3, 2.5, -1); scene.add(rim);
  const green = new THREE.PointLight(0x579b62, 18, 10);
  green.position.set(3, 1.5, -3); scene.add(green);
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(2.4, 64),
    new THREE.MeshStandardMaterial({color:0x101811, roughness:.96})
  );
  ground.rotation.x = -Math.PI/2;
  ground.position.y = -.025;
  scene.add(ground);

  let mixer = null, model = null, idleAction = null, actionNow = null, last = 0;
  let targetRotation = 0, dragging = false, pointerX = 0;

  const resize = () => {
    const w = Math.max(host.clientWidth, 1), h = Math.max(host.clientHeight, 1);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  resize();

  host.addEventListener("pointerdown", event => {
    dragging = true; pointerX = event.clientX;
    host.setPointerCapture?.(event.pointerId);
  });
  host.addEventListener("pointermove", event => {
    if (!dragging || !model) return;
    targetRotation += (event.clientX - pointerX) * .012;
    pointerX = event.clientX;
  });
  const stopDrag = () => { dragging = false; };
  host.addEventListener("pointerup", stopDrag);
  host.addEventListener("pointercancel", stopDrag);

  loader.load(base + creature.file, gltf => {
    model = gltf.scene;
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = 2.7 / Math.max(size.y, 0.01);
    model.scale.setScalar(scale);
    model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    scene.add(model);

    if (gltf.animations?.length) {
      mixer = new THREE.AnimationMixer(model);
      const idle = THREE.AnimationClip.findByName(gltf.animations, "Idle") || gltf.animations[0];
      idleAction = mixer.clipAction(idle);
      idleAction.play();
      actionNow = idleAction;
    }
    if (label) label.remove();
    host.dataset.loaded = "yes";
    host.dataset.loading = "no";
    viewers.set(creature.name, {mixer, model, animations:gltf.animations || [], idleAction, play:(name)=>{
      if (!mixer) return;
      const clip = THREE.AnimationClip.findByName(gltf.animations, name);
      if (!clip) return;
      const next = mixer.clipAction(clip).reset();
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
      actionNow?.crossFadeTo(next, .2, false);
      next.play();
      actionNow = next;
      mixer.addEventListener("finished", () => {
        if (actionNow !== idleAction) {
          idleAction?.reset().play();
          actionNow = idleAction;
        }
      }, {once:true});
    }});
  }, undefined, error => {
    console.error("DARK BEASTS model load failed:", creature.name, error);
    host.dataset.loading = "no";
    if (label) label.textContent = "MODEL FAILED — " + (error?.message || "LOAD ERROR").slice(0, 90).toUpperCase();
    host.addEventListener("click", () => {
      if (host.dataset.loaded !== "yes") createViewer(host, creature);
    }, {once:true});
  });

  const tick = time => {
    if (!host.isConnected) {
      renderer.dispose();
      resizeObserver.disconnect();
      return;
    }
    const dt = Math.min((time - last) / 1000 || 0, .05);
    last = time;
    mixer?.update(dt);
    if (model) {
      if (!dragging) targetRotation += .00018 * dt * 1000;
      model.rotation.y += (targetRotation - model.rotation.y) * .08;
    }
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

document.querySelectorAll("#beast-grid .beast-model").forEach((host, index) => {
  const creature = creatures[index];
  if (!creature) return;
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      createViewer(host, creature);
      observer.disconnect();
    }
  }, {rootMargin:"220px"});
  observer.observe(host);
});

// Two animated guardians watch the throne entrance.
const throneWarden = document.getElementById("throne-monster-one");
const throneKing = document.getElementById("throne-monster-two");
if (throneWarden) {
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      createViewer(throneWarden, creatures[2]);
      observer.disconnect();
    }
  }, {rootMargin:"220px"});
  observer.observe(throneWarden);
}
if (throneKing) {
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      createViewer(throneKing, creatures[5]);
      observer.disconnect();
    }
  }, {rootMargin:"220px"});
  observer.observe(throneKing);
}

document.querySelectorAll("[data-beast]").forEach(button => {
  button.addEventListener("click", () => {
    const creature = creatures.find(item => item.name === button.dataset.beast);
    if (!creature) return;
    const viewer = viewers.get(creature.name);
    if (viewer) {
      viewer.play(creature.animation);
      showModal(creature.name, creature.title + ". " + creature.description + " Drag the 3D creature to rotate it.");
    } else {
      showModal("CREATURE NOT READY", creature.name + " has not loaded yet. Wait for the model to appear, then inspect it again.");
    }
  });
});

let savedAccount = null;
let accountSyncMessage = "Checking Telegram session…";
async function loadSavedAccount() {
  if (!tg) {
    accountSyncMessage = "Telegram Web App was not detected by this page. Close it and reopen using the ENTER THE FOREST button inside Telegram.";
    return;
  }
  if (!tg.initData) {
    accountSyncMessage = "Telegram opened the page but did not provide a signed session. Reopen the app from the bot's ENTER THE FOREST button.";
    return;
  }
  try {
    const response = await fetch("/api/me", {
      headers: { "X-Telegram-Init-Data": tg.initData },
      cache: "no-store"
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      accountSyncMessage = "Telegram session received, but server verification failed (HTTP " + response.status + "). " + (detail.error || "Please try again.");
      throw new Error(accountSyncMessage);
    }
    savedAccount = await response.json();
    accountSyncMessage = "Your Telegram account is connected.";
    renderDepositDashboard();
    renderBeastGate();
    loadAdminDeposits();
    loadAdminTreasury();

  } catch (error) {
    console.warn("DARK BEASTS account sync unavailable:", error.message);
    if (accountSyncMessage === "Checking Telegram session…") {
      accountSyncMessage = "Could not reach the account service. Please try again.";
    }
  }
}
loadSavedAccount();

document.querySelectorAll("[data-withdraw]").forEach(button => {
  button.addEventListener("click", () => {
    showModal("☠ THE TREASURY", "Withdrawals are reviewed and paid manually. A request reserves the amount from your available balance until it is paid or rejected.");
    const modalBox = modal.querySelector(".modal");
    modalBox.querySelector("#withdraw-controls")?.remove();
    const controls = document.createElement("form");
    controls.id = "withdraw-controls";
    controls.innerHTML = '<label for="withdraw-amount">AMOUNT · USD (MINIMUM $10)</label><input id="withdraw-amount" type="number" min="10" step="0.01" placeholder="Enter amount" required><label for="withdraw-network">PAYOUT NETWORK</label><select id="withdraw-network"><option value="TON">TON</option><option value="USDT_BEP20">USDT BEP20</option></select><label for="withdraw-wallet">YOUR RECEIVING WALLET</label><input id="withdraw-wallet" type="text" minlength="12" maxlength="180" placeholder="Paste your wallet address" required><p id="withdraw-error" role="alert"></p><button class="primary-btn" id="withdraw-check" type="submit"><span>SUBMIT MANUAL REQUEST</span><b>☠</b></button>';
    modalBox.querySelector("#modal-ok").before(controls);
    modalBox.querySelector("#modal-ok").hidden = true;
    controls.addEventListener("submit", async event => {
      event.preventDefault();
      const submit = controls.querySelector("#withdraw-check");
      const error = controls.querySelector("#withdraw-error");
      const amount = Number(controls.querySelector("#withdraw-amount").value);
      if (!Number.isFinite(amount) || amount < 10) { error.textContent = "MINIMUM WITHDRAWAL IS $10."; return; }
      if (!tg?.initData) { error.textContent = "OPEN THE APP THROUGH TELEGRAM FIRST."; return; }
      submit.disabled = true; error.textContent = "SENDING REQUEST…";
      try {
        const response = await fetch("/api/withdrawals", {
          method: "POST", headers: { ...telegramHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({ amount, network: controls.querySelector("#withdraw-network").value, wallet_address: controls.querySelector("#withdraw-wallet").value.trim() })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Request failed.");
        error.textContent = "REQUEST SAVED. PAYMENT IS MANUAL; YOUR BALANCE IS RESERVED.";
        await loadSavedAccount();
        submit.textContent = "REQUEST SUBMITTED";
      } catch (err) { error.textContent = err.message; submit.disabled = false; }
    });
  });
});

document.querySelectorAll("[data-action]").forEach(button => {
  button.addEventListener("click", () => {
    const action = button.dataset.action;
    const messages = {
      collection: ["MY COLLECTION", savedAccount ? (savedAccount.beasts.length ? savedAccount.beasts.map(beast => beast.beast_code + " — LEVEL " + beast.level).join("\n") : "Your collection is connected and saved. No creatures have been added to your account yet.") : "Open DARK BEASTS from the Telegram bot to securely load your saved collection."],
      help: ["HOW TO PLAY", "1. Explore the six creatures. 2. Drag a creature left or right to rotate its 3D model. 3. Tap INSPECT CREATURE to read its story and trigger its action animation when available."],
      account: ["MY ACCOUNT", savedAccount ? ("TELEGRAM ID: " + savedAccount.player.telegram_id + "\nBALANCE: $" + Number(savedAccount.player.balance).toFixed(2) + "\nLEGACY LEVEL: " + (savedAccount.progress?.legacy_level || 1) + "\nBLOOD GATE: " + (savedAccount.gateUnlocked ? "UNLOCKED" : "SEALED") + "\n\nYour player profile and deposit history are saved in the cloud.") : accountSyncMessage + " Open the app through Telegram to load your account."]
    };
    const [heading, message] = messages[action] || ["DARK BEASTS", "Explore the creatures and inspect their 3D models."];
    showModal(heading, message);
  });
});
fetch("/api/config").then(r => r.json()).then(config => {
  document.documentElement.dataset.app = config.appName;
}).catch(() => {});

// Deposit wallet copy controls
 document.querySelectorAll("[data-copy]").forEach(button => {
  button.addEventListener("click", async () => {
    const address = button.dataset.copy;
    try {
      await navigator.clipboard.writeText(address);
      const previous = button.innerHTML;
      button.textContent = "ADDRESS COPIED ✓";
      setTimeout(() => { button.innerHTML = previous; }, 1800);
    } catch {
      showModal("COPY UNAVAILABLE", "Please select and copy the wallet address manually: " + address);
    }
  });
});


// Referral link: reward is credited once when a new user opens the bot from the invite link.
document.querySelectorAll("[data-referral]").forEach(button => {
  button.addEventListener("click", async () => {
    if (!tg?.initData) {
      showModal("TELEGRAM REQUIRED", "Open DARK BEASTS from Telegram to create your personal invitation link.");
      return;
    }
    button.disabled = true;
    const oldText = button.textContent;
    button.textContent = "CREATING LINK…";
    try {
      const response = await fetch("/api/referral", {
        headers: { "X-Telegram-Init-Data": tg.initData },
        cache: "no-store"
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.link) throw new Error(data.error || "Referral link unavailable");
      await navigator.clipboard.writeText(data.link);
      showModal("INVITATION COPIED", "Your personal DARK BEASTS link has been copied. You earn $0.03 when a new person opens the bot through your link. Each Telegram account is counted once.");
    } catch (error) {
      showModal("INVITATION LINK", error.message + (error.message.includes("clipboard") ? "\\n\\n" : ""));
    } finally {
      button.disabled = false;
      button.textContent = oldText;
    }
  });
});

function telegramHeaders() {
  return { "Content-Type": "application/json", "X-Telegram-Init-Data": tg?.initData || "" };
}

function renderDepositDashboard() {
  const history = document.getElementById("deposit-history");
  if (history && savedAccount) {
    history.replaceChildren();
    const heading = document.createElement("h4");
    heading.textContent = "YOUR DEPOSIT HISTORY";
    history.appendChild(heading);
    if (!savedAccount.deposits?.length) {
      const empty = document.createElement("p");
      empty.textContent = "No deposit requests yet.";
      history.appendChild(empty);
    } else {
      savedAccount.deposits.forEach(item => {
        const row = document.createElement("div");
        row.className = "deposit-history-row";
        const detail = document.createElement("span");
        detail.textContent = item.network.replace("_", " ") + " · $" + Number(item.amount).toFixed(2);
        const status = document.createElement("strong");
        status.textContent = item.status.toUpperCase();
        status.dataset.status = item.status;
        row.append(detail, status);
        history.appendChild(row);
      });
    }
  }
  if (savedAccount?.gateUnlocked) {
    const note = document.createElement("p");
    note.className = "gate-unlocked";
    note.textContent = "THE BLOOD GATE IS OPEN — your deposit has been confirmed.";
    history?.prepend(note);
  }
  loadAdminDeposits();
  renderBeastGate();
}

function renderBeastGate() {
  const unlocked = Boolean(savedAccount?.gateUnlocked);
  const locked = document.getElementById("gate-locked");
  const open = document.getElementById("gate-unlocked");
  if (locked) locked.hidden = unlocked;
  if (open) open.hidden = !unlocked;
}
document.getElementById("gate-peek")?.addEventListener("click", () => {
  const secret = document.getElementById("gate-secret");
  const button = document.getElementById("gate-peek");
  if (!secret || !button) return;
  secret.hidden = !secret.hidden;
  button.innerHTML = secret.hidden ? "REVEAL A SECRET FROM WITHIN <b>⌄</b>" : "HIDE THE SECRET <b>⌃</b>";
});
renderBeastGate();

const depositForm = document.getElementById("deposit-form");
depositForm?.addEventListener("submit", async event => {
  event.preventDefault();
  const button = document.getElementById("deposit-submit-btn");
  const status = document.getElementById("deposit-status");
  const old = button.textContent;
  button.disabled = true;
  button.textContent = "SENDING OFFERING…";
  status.textContent = "";
  try {
    const response = await fetch("/api/deposits", {
      method: "POST",
      headers: telegramHeaders(),
      body: JSON.stringify({
        network: document.getElementById("deposit-network").value,
        amount: Number(document.getElementById("deposit-amount").value),
        txid: document.getElementById("deposit-txid").value.trim()
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Deposit submission failed");
    status.textContent = "SUBMITTED — waiting for manual confirmation. Your balance has not been credited yet.";
    depositForm.reset();
    await loadSavedAccount();
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = old;
  }
});

async function loadAdminDeposits() {
  const panel = document.getElementById("admin-deposits");
  const list = document.getElementById("admin-deposit-list");
  if (!panel || !tg?.initData) return;
  try {
    const response = await fetch("/api/admin/deposits", { headers: telegramHeaders(), cache: "no-store" });
    if (response.status === 403 || response.status === 401) return;
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Admin list unavailable");
    panel.hidden = false;
    list.replaceChildren();
    if (!data.deposits.length) {
      list.textContent = "No pending deposits.";
      return;
    }
    data.deposits.forEach(item => {
      const card = document.createElement("article");
      card.className = "admin-deposit-row";
      const who = item.players?.username ? "@" + item.players.username : (item.players?.display_name || item.players?.telegram_id || item.player_id);
      const info = document.createElement("p");
      info.textContent = who + " · " + item.network + " · $" + Number(item.amount).toFixed(2) + " · " + item.txid;
      const approve = document.createElement("button");
      approve.type = "button"; approve.textContent = "APPROVE & CREDIT";
      const reject = document.createElement("button");
      reject.type = "button"; reject.textContent = "REJECT";
      const act = async decision => {
        approve.disabled = reject.disabled = true;
        try {
          const result = await fetch("/api/admin/deposits/" + encodeURIComponent(item.id) + "/review", {
            method: "POST", headers: telegramHeaders(), body: JSON.stringify({ decision })
          });
          const payload = await result.json().catch(() => ({}));
          if (!result.ok) throw new Error(payload.error || "Review failed");
          card.remove();
          if (!list.children.length) list.textContent = "No pending deposits.";
        } catch (error) {
          showModal("REVIEW FAILED", error.message);
          approve.disabled = reject.disabled = false;
        }
      };
      approve.addEventListener("click", () => act("approve"));
      reject.addEventListener("click", () => act("reject"));
      card.append(info, approve, reject);
      list.appendChild(card);
    });
  } catch (error) {
    console.warn("Admin deposits unavailable:", error.message);
  }
}

async function loadAdminTreasury() {
  const panel = document.getElementById("admin-treasury");
  const summary = document.getElementById("treasury-summary");
  const list = document.getElementById("admin-withdrawal-list");
  if (!panel || !tg?.initData) return;
  try {
    const response = await fetch("/api/admin/treasury", { headers: telegramHeaders(), cache: "no-store" });
    if (response.status === 401 || response.status === 403) return;
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Treasury unavailable");
    panel.hidden = false;
    const cap = Number(data.treasury?.payout_cap_usd || 10000);
    const paid = Number(data.treasury?.total_paid_usd || 0);
    summary.textContent = "PAYOUT CAP: $" + cap.toFixed(2) + " · PAID: $" + paid.toFixed(2) + " · REMAINING CAP: $" + Math.max(0, cap-paid).toFixed(2) + ". This is a configured ceiling, not proof of wallet funding.";
    list.replaceChildren();
    if (!data.pending.length) { list.textContent = "No pending withdrawal requests."; return; }
    data.pending.forEach(item => {
      const row = document.createElement("article"); row.className = "admin-deposit-row";
      const who = item.players?.username ? "@" + item.players.username : (item.players?.display_name || item.players?.telegram_id || item.player_id);
      const info = document.createElement("p");
      info.textContent = who + " · $" + Number(item.amount).toFixed(2) + " · " + item.network + " · " + item.wallet_address;
      const paidBtn = document.createElement("button"); paidBtn.textContent = "MARK PAID";
      const rejectBtn = document.createElement("button"); rejectBtn.textContent = "REJECT & REFUND";
      const act = async decision => {
        paidBtn.disabled = rejectBtn.disabled = true;
        try {
          const r = await fetch("/api/admin/withdrawals/" + encodeURIComponent(item.id) + "/review", {
            method:"POST",headers:{...telegramHeaders(),"Content-Type":"application/json"},
            body:JSON.stringify({decision,note:decision==="paid"?"Manual payment confirmed by administrator.":"Rejected; balance refunded."})
          });
          const result = await r.json().catch(()=>({}));
          if(!r.ok) throw new Error(result.error || "Review failed");
          row.remove(); await loadAdminTreasury();
        } catch(err) { showModal("TREASURY ACTION FAILED",err.message); paidBtn.disabled=rejectBtn.disabled=false; }
      };
      paidBtn.addEventListener("click",()=>act("paid"));
      rejectBtn.addEventListener("click",()=>act("reject"));
      row.append(info,paidBtn,rejectBtn); list.appendChild(row);
    });
  } catch(error) { console.warn("Treasury admin unavailable:",error.message); }
}
