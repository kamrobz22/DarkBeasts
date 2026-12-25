import * as THREE from "three";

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

// New 3D Nexus energy core — procedural Three.js scene.
const coreHost = document.getElementById("nexus-canvas");
if (coreHost) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.35, 7.4);
  const renderer = new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:"high-performance"});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(coreHost.clientWidth || 1, coreHost.clientHeight || 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.45;
  coreHost.appendChild(renderer.domElement);
  scene.add(new THREE.AmbientLight(0x9dbbff, 1.7));
  const cyanLight = new THREE.PointLight(0x00eaff, 90, 15); cyanLight.position.set(2,2,3); scene.add(cyanLight);
  const pinkLight = new THREE.PointLight(0xff2caa, 75, 14); pinkLight.position.set(-3,-1,-2); scene.add(pinkLight);
  const blueLight = new THREE.PointLight(0x465bff, 70, 14); blueLight.position.set(0,3,-3); scene.add(blueLight);
  const core = new THREE.Group(); scene.add(core);
  const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(1.05,5),new THREE.MeshPhysicalMaterial({color:0x426bff,metalness:.45,roughness:.16,emissive:0x123fff,emissiveIntensity:1.2,clearcoat:1,clearcoatRoughness:.08}));
  core.add(orb);
  const inner = new THREE.Mesh(new THREE.SphereGeometry(.58,48,48),new THREE.MeshBasicMaterial({color:0x00eaff}));
  core.add(inner);
  const ringMat = new THREE.MeshStandardMaterial({color:0x00eaff,metalness:.85,roughness:.18,emissive:0x00bfff,emissiveIntensity:1.4});
  for(let i=0;i<3;i++){
    const ring=new THREE.Mesh(new THREE.TorusGeometry(1.48+i*.12,.025,12,140),ringMat);
    ring.rotation.x=Math.PI/2+(i*.62);ring.rotation.y=i*.82;core.add(ring);
  }
  const pinkRing=new THREE.Mesh(new THREE.TorusGeometry(1.9,.012,8,150),new THREE.MeshBasicMaterial({color:0xff2caa}));
  pinkRing.rotation.set(.9,.2,.4);core.add(pinkRing);
  const particleGeo=new THREE.BufferGeometry();
  const particleCount=900, positions=new Float32Array(particleCount*3);
  for(let i=0;i<particleCount;i++){const radius=2.2+Math.random()*2.2;const angle=Math.random()*Math.PI*2;positions[i*3]=Math.cos(angle)*radius;positions[i*3+1]=(Math.random()-.5)*4;positions[i*3+2]=Math.sin(angle)*radius;}
  particleGeo.setAttribute("position",new THREE.BufferAttribute(positions,3));
  const particles=new THREE.Points(particleGeo,new THREE.PointsMaterial({color:0x66eaff,size:.018,transparent:true,opacity:.8}));
  scene.add(particles);
  let pointerX=0,pointerY=0;
  coreHost.addEventListener("pointermove",e=>{const r=coreHost.getBoundingClientRect();pointerX=((e.clientX-r.left)/r.width-.5)*.4;pointerY=((e.clientY-r.top)/r.height-.5)*.25;});
  const resize=new ResizeObserver(()=>{const w=Math.max(coreHost.clientWidth,1),h=Math.max(coreHost.clientHeight,1);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();});
  resize.observe(coreHost);
  const clock=new THREE.Clock();
  function animate(){if(!coreHost.isConnected){renderer.dispose();resize.disconnect();return;}const t=clock.getElapsedTime();core.rotation.y=t*.22+pointerX;core.rotation.x=Math.sin(t*.35)*.12+pointerY;orb.scale.setScalar(1+Math.sin(t*1.8)*.035);inner.scale.setScalar(.9+Math.sin(t*2.4)*.08);particles.rotation.y=-t*.035;cyanLight.intensity=75+Math.sin(t*2)*18;renderer.render(scene,camera);requestAnimationFrame(animate);}
  animate();
}


async function loadDailyCheckin(){
  const button=document.getElementById("daily-claim");
  if(!button||!tg?.initData)return;
  try{
    const response=await fetch("/api/daily-checkin",{headers:telegramHeaders(),cache:"no-store"});
    const data=await response.json();if(!response.ok)throw new Error(data.error||"Unavailable");
    document.getElementById("daily-points").textContent=String(data.total_points||0)+" PTS";
    const latest=data.history?.[0];const streak=latest?.streak_day||0;
    document.getElementById("daily-streak").textContent=currentLang==="ar"?"سلسلة الدخول: "+streak+"/7":"Login streak: "+streak+"/7";
    document.getElementById("daily-days").querySelectorAll("span").forEach((el,i)=>el.classList.toggle("done",i<streak));
    button.disabled=Boolean(data.claimed);button.textContent=data.claimed?(currentLang==="ar"?"تم استلام هدية اليوم":"TODAY'S GIFT CLAIMED"):(currentLang==="ar"?"استلام هدية اليوم":"CLAIM TODAY'S GIFT");
    document.getElementById("daily-status").textContent=data.claimed?(currentLang==="ar"?"عد غداً لمواصلة السلسلة.":"Come back tomorrow to continue your streak."):(currentLang==="ar"?"هدية اليوم جاهزة للاستلام.":"Today's gift is ready to claim.");
  }catch(error){document.getElementById("daily-status").textContent=error.message;}
}
document.getElementById("daily-claim")?.addEventListener("click",async()=>{
  const button=document.getElementById("daily-claim");button.disabled=true;
  try{
    const response=await fetch("/api/daily-checkin/claim",{method:"POST",headers:telegramHeaders(),body:"{}"});
    const result=await response.json();if(!response.ok)throw new Error(result.error||"Claim failed");
    if(result.claimed)showModal(currentLang==="ar"?"تم استلام الهدية":"GIFT CLAIMED",currentLang==="ar"?"حصلت على "+result.reward_points+" نقطة. يومك رقم "+result.streak_day+" من 7.":"You received "+result.reward_points+" points. Day "+result.streak_day+" of 7.");
    else showModal(currentLang==="ar"?"تم الاستلام مسبقاً":"ALREADY CLAIMED",currentLang==="ar"?"لقد استلمت هدية اليوم بالفعل.":"You have already claimed today's gift.");
    await loadDailyCheckin();
  }catch(error){button.disabled=false;showModal("DARK BEASTS",error.message);}
});
\nlet savedAccount = null;
let currentLang = "ar";
function updateAccountSummary() {
  if (!savedAccount) return;
  const balance = "$" + Number(savedAccount.player?.balance || 0).toFixed(2);
  ["hero-balance","account-balance"].forEach(id => { const el=document.getElementById(id); if(el) el.textContent=balance; });
  const deposits = savedAccount.deposits?.length || 0;
  const withdrawals = savedAccount.withdrawals?.length || 0;
  [["deposit-count",deposits],["account-deposits",deposits],["withdraw-count",withdrawals],["account-withdrawals",withdrawals]].forEach(([id,value])=>{const el=document.getElementById(id);if(el)el.textContent=String(value);});
}
function applyLanguage(lang) {
  currentLang = lang === "en" ? "en" : "ar";
  document.documentElement.lang = currentLang;
  document.documentElement.dir = currentLang === "ar" ? "rtl" : "ltr";
  document.body.dir = document.documentElement.dir;
  document.querySelectorAll("[data-ar][data-en]").forEach(el => { el.innerHTML = el.dataset[currentLang]; });
  const historyHeading = document.querySelector("#deposit-history h4");
  if (historyHeading) historyHeading.textContent = currentLang === "ar" ? "سجل الإيداعات" : "YOUR DEPOSIT HISTORY";
}
const languageSelect = document.getElementById("lang-switch");
languageSelect?.addEventListener("change", () => applyLanguage(languageSelect.value));
applyLanguage("ar");
let accountSyncMessage = "Checking Telegram session…";
async function loadSavedAccount() {
  if (!tg) {
    accountSyncMessage = "Telegram Web App was not detected by this page. Close it and reopen using the OPEN DARK BEASTS button inside Telegram.";
    return;
  }
  if (!tg.initData) {
    accountSyncMessage = "Telegram opened the page but did not provide a signed session. Reopen the app from the bot's OPEN DARK BEASTS button.";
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
    accountSyncMessage = currentLang === "ar" ? "تم ربط حساب تيليغرام بنجاح." : "Your Telegram account is connected.";
    updateAccountSummary();
    renderDepositDashboard();
    renderBeastGate();
    loadAdminDeposits();
    loadAdminTreasury();
    loadPackages();
    loadAdminPackages();
    loadDailyCheckin();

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
    showModal("☠ DARK BEASTS", "Withdrawals are reviewed and paid manually. A request reserves the amount from your available balance until it is paid or rejected.");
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
      collection: ["MY ACTIVITY", savedAccount ? ("DEPOSITS: " + (savedAccount.deposits?.length || 0) + "\nWITHDRAWALS: " + (savedAccount.withdrawals?.length || 0) + "\nYour account activity is saved in the Nexus database.") : "Open DARK BEASTS from the Telegram bot to securely load your saved activity."],
      help: ["HOW DARK BEASTS WORKS", "1. Open the mini app through Telegram. 2. Check your account and balance. 3. Use the displayed wallet address and matching network to deposit. 4. Submit your TXID for manual review. 5. Request a withdrawal from your account. Pending requests are not payments."],
      account: [currentLang === "ar" ? "بيانات الحساب" : "MY ACCOUNT", savedAccount ? (currentLang === "ar" ? ("معرّف تيليغرام: " + savedAccount.player.telegram_id + "\nالرصيد: $" + Number(savedAccount.player.balance).toFixed(2) + "\n\nحسابك وسجل عملياتك محفوظان.") : ("TELEGRAM ID: " + savedAccount.player.telegram_id + "\nBALANCE: $" + Number(savedAccount.player.balance).toFixed(2) + "\n\nYour account and transaction history are saved.")) : accountSyncMessage]
    };
    const [heading, message] = messages[action] || ["DARK BEASTS", "Explore the frontier, manage your account and track your transactions."];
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
    heading.textContent = currentLang === "ar" ? "سجل الإيداعات" : "YOUR DEPOSIT HISTORY";
    history.appendChild(heading);
    if (!savedAccount.deposits?.length) {
      const empty = document.createElement("p");
      empty.textContent = currentLang === "ar" ? "لا توجد إيداعات مسجلة حتى الآن." : "No deposit requests yet.";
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
    note.textContent = currentLang === "ar" ? "تم تأكيد الإيداع بنجاح." : "Your deposit has been confirmed.";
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
    status.textContent = currentLang === "ar" ? "تم تسجيل طلبك وهو بانتظار المراجعة. لم تتم إضافة المبلغ إلى رصيدك بعد." : "Submitted — waiting for manual confirmation. Your balance has not been credited yet.";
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
    summary.textContent = "Withdrawal requests are reviewed manually. Payment is confirmed only after the transfer is actually sent.";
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


async function loadPackages() {
  const grid=document.getElementById("package-grid");
  if(!grid||!tg?.initData) return;
  try {
    const response=await fetch("/api/packages",{headers:telegramHeaders(),cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(!response.ok) throw new Error(data.error||"Packages unavailable");
    if(savedAccount?.player) savedAccount.player.balance=Number(data.balance||0);
    updateAccountSummary();
    const active=(data.purchases||[]).find(p=>p.status==="active");
    grid.replaceChildren();
    data.packages.forEach((item,index)=>{
      const card=document.createElement("article");card.className="package-card";
      const portrait=document.createElement("div");portrait.className="package-portrait";portrait.setAttribute("role","img");portrait.setAttribute("aria-label",["European woman at a tropical beach","Scandinavian woman in a luxury hotel suite","Mediterranean woman aboard a yacht","French woman in a VIP lounge","British woman at a modern resort","Eastern European woman in a penthouse"][index%6]);
      const body=document.createElement("div");body.className="package-content";
      const tier=document.createElement("span");tier.className="package-tier";tier.textContent=item.tier;
      const name=document.createElement("h3");name.textContent=item.name;
      const price=document.createElement("div");price.className="package-price";price.textContent="$"+Number(item.price).toFixed(2);
      const daily=document.createElement("p");daily.className="package-daily";daily.textContent=currentLang==="ar"?"المكافأة اليومية تُحدد يدوياً حسب نتيجة التداول الفعلية، وقد لا تتوفر كل يوم.":"Daily reward is set manually from actual trading results and may not be available every day.";
      const button=document.createElement("button");button.className="package-buy";button.type="button";
      button.textContent=active?(active.package_code===item.code?(currentLang==="ar"?"باقتك الحالية":"YOUR ACTIVE PACKAGE"):(currentLang==="ar"?"لديك باقة نشطة":"ACTIVE PACKAGE EXISTS")):(currentLang==="ar"?"شراء الباقة":"BUY PACKAGE");
      button.disabled=Boolean(active);
      button.addEventListener("click",async()=>{
        if(!confirm((currentLang==="ar"?"شراء باقة ":"Purchase package ")+item.name+" · $"+Number(item.price).toFixed(2)+"?")) return;
        button.disabled=true;button.textContent=currentLang==="ar"?"جارٍ الشراء...":"PURCHASING...";
        try{
          const r=await fetch("/api/packages/buy",{method:"POST",headers:telegramHeaders(),body:JSON.stringify({package_code:item.code})});
          const result=await r.json().catch(()=>({}));
          if(!r.ok) throw new Error(result.error||"Purchase failed");
          showModal(currentLang==="ar"?"تم شراء الباقة":"PACKAGE PURCHASED",currentLang==="ar"?"تم خصم السعر من رصيدك وحفظ الباقة في حسابك. تُسجل المكافآت فقط بعد اعتمادها يدوياً.":"The package was purchased from your balance and saved. Rewards are credited only after manual approval.");
          await loadSavedAccount();await loadPackages();await loadAdminPackages();
        }catch(error){showModal(currentLang==="ar"?"تعذر شراء الباقة":"PURCHASE FAILED",error.message);button.disabled=false;button.textContent=currentLang==="ar"?"شراء الباقة":"BUY PACKAGE";}
      });
      body.append(tier,name,price,daily,button);card.append(portrait,body);grid.appendChild(card);
    });
    const own=document.getElementById("my-package-panel");own.replaceChildren();
    const ownHead=document.createElement("h3");ownHead.textContent=currentLang==="ar"?"باقتك وسجل الشراء":"YOUR PACKAGE";own.appendChild(ownHead);
    if(!(data.purchases||[]).length){const p=document.createElement("p");p.textContent=currentLang==="ar"?"لم تشترِ أي باقة بعد.":"No package purchased yet.";own.appendChild(p);}
    (data.purchases||[]).forEach(p=>{const row=document.createElement("div");row.className="package-history-row";row.textContent=p.package_name+" · $"+Number(p.price_usd).toFixed(2)+" · "+p.status.toUpperCase();own.appendChild(row);});
    const rewards=document.getElementById("my-reward-history");rewards.replaceChildren();
    const rh=document.createElement("h3");rh.textContent=currentLang==="ar"?"المكافآت المعتمدة":"APPROVED REWARDS";rewards.appendChild(rh);
    if(!(data.rewards||[]).length){const p=document.createElement("p");p.textContent=currentLang==="ar"?"لا توجد مكافآت معتمدة حتى الآن.":"No approved rewards yet.";rewards.appendChild(p);}
    (data.rewards||[]).forEach(item=>{const row=document.createElement("div");row.className="package-history-row";row.textContent=new Date(item.created_at).toLocaleDateString()+" · +$"+Number(item.amount_usd).toFixed(2);rewards.appendChild(row);});
  }catch(error){console.warn("NOVA packages unavailable:",error.message);grid.textContent=currentLang==="ar"?"تعذر تحميل الباقات. أعد فتح التطبيق.":"Could not load packages. Reopen the app.";}
}

async function loadAdminPackages(){
  const panel=document.getElementById("admin-packages"),list=document.getElementById("admin-package-list");
  if(!panel||!tg?.initData)return;
  try{
    const response=await fetch("/api/admin/packages",{headers:telegramHeaders(),cache:"no-store"});
    if(response.status===401||response.status===403)return;
    const data=await response.json();if(!response.ok)throw new Error(data.error||"Admin package list unavailable");
    panel.hidden=false;list.replaceChildren();
    if(!data.purchases?.length){list.textContent="No active packages.";return;}
    data.purchases.forEach(item=>{
      const row=document.createElement("div");row.className="admin-deposit-row";
      const who=item.players?.username?"@"+item.players.username:(item.players?.display_name||item.players?.telegram_id||item.player_id);
      const p=document.createElement("p");p.textContent=who+" · "+item.package_name+" · $"+Number(item.price_usd).toFixed(2)+" · ID "+item.id;
      const use=document.createElement("button");use.type="button";use.textContent="USE FOR REWARD";
      use.addEventListener("click",()=>{document.getElementById("reward-telegram-id").value=item.players?.telegram_id||"";document.getElementById("reward-package-id").value=item.id;});
      row.append(p,use);list.appendChild(row);
    });
  }catch(error){console.warn("Admin packages unavailable:",error.message);}
}
document.getElementById("admin-reward-form")?.addEventListener("submit",async event=>{
  event.preventDefault();
  const status=document.getElementById("admin-reward-status"),button=event.currentTarget.querySelector("button[type=submit]");
  button.disabled=true;status.textContent="Submitting manual credit…";
  try{
    const response=await fetch("/api/admin/rewards",{method:"POST",headers:telegramHeaders(),body:JSON.stringify({
      telegram_id:document.getElementById("reward-telegram-id").value.trim(),
      amount_usd:Number(document.getElementById("reward-amount").value),
      package_purchase_id:document.getElementById("reward-package-id").value.trim()||null,
      note:document.getElementById("reward-note").value.trim()
    })});
    const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Reward credit failed");
    status.textContent="Reward credited: +$"+Number(data.result?.amount_usd||0).toFixed(2)+" · new balance $"+Number(data.result?.new_balance||0).toFixed(2);
    event.currentTarget.reset();await loadAdminPackages();
  }catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
});
