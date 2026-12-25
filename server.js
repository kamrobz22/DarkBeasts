import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHmac, timingSafeEqual } from "node:crypto";

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = process.env.PORT || 3000;
const appUrl = (process.env.APP_URL || "https://darkbeasts.onrender.com").replace(/\/$/, "");
const botToken = process.env.BOT_TOKEN;
const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const supabaseKey = process.env.SUPABASE_SECRET_KEY || "";
let botUsername = process.env.BOT_USERNAME || "";

app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public")));

const allowedModels = new Set([
  "bog-monster.glb", "stone-golem.glb", "blind-stalker.glb",
  "werewolf.glb", "yeti.glb", "deep-lurker.glb"
]);
const modelCache = new Map();
app.get("/models/:file", async (req, res) => {
  const file = req.params.file;
  if (!allowedModels.has(file)) return res.sendStatus(404);
  try {
    if (!modelCache.has(file)) {
      modelCache.set(file, fetch("https://vinish-models.pages.dev/monsters/" + file)
        .then(async response => {
          if (!response.ok) throw new Error("Upstream model returned HTTP " + response.status);
          const type = response.headers.get("content-type") || "";
          if (type.includes("text/html")) throw new Error("Model host returned HTML instead of GLB");
          return Buffer.from(await response.arrayBuffer());
        })
        .catch(error => { modelCache.delete(file); throw error; }));
    }
    const bytes = await modelCache.get(file);
    res.set("Content-Type", "model/gltf-binary");
    res.set("Cache-Control", "public, max-age=86400");
    res.set("Content-Length", String(bytes.length));
    res.send(bytes);
  } catch (error) {
    console.error("3D model proxy failed:", file, error.message);
    res.status(502).json({ error: "3D model unavailable" });
  }
});

app.get("/healthz", (_req, res) => res.json({ ok: true, app: "NOVA CAPITAL" }));
app.get("/api/config", (_req, res) => res.json({
  appName: "NOVA CAPITAL",
  botUsername: process.env.BOT_USERNAME || "NexusRiseWorldBot",
  paymentsEnabled: true,
  persistenceEnabled: Boolean(supabaseUrl && supabaseKey)
}));

function verifyTelegramInitData(initData) {
  if (!botToken || !initData || typeof initData !== "string" || initData.length > 8192) {
    throw new Error("Telegram session unavailable");
  }
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash");
  const authDate = Number(params.get("auth_date"));
  if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash) || !Number.isFinite(authDate)) {
    throw new Error("Invalid Telegram session");
  }
  if (Math.abs(Date.now() / 1000 - authDate) > 86400) throw new Error("Telegram session expired");
  // Bot-token HMAC validation excludes only the hash field.
  // Keep every other field, including signature when Telegram supplies it.
  params.delete("hash");
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => key + "=" + value)
    .join("\n");
  const secretKey = createHmac("sha256", "WebAppData").update(botToken).digest();
  const calculated = createHmac("sha256", secretKey).update(dataCheckString).digest();
  const supplied = Buffer.from(receivedHash, "hex");
  if (supplied.length !== calculated.length || !timingSafeEqual(supplied, calculated)) {
    throw new Error("Telegram authentication failed");
  }
  const userText = params.get("user");
  if (!userText) throw new Error("Telegram user missing");
  const user = JSON.parse(userText);
  if (!user.id) throw new Error("Telegram user invalid");
  return user;
}

async function supabaseRequest(table, query = "", options = {}) {
  if (!supabaseUrl || !supabaseKey) throw new Error("Supabase environment variables are missing");
  const response = await fetch(`${supabaseUrl}/rest/v1/${table}${query}`, {
    method: options.method || "GET",
    headers: {
      apikey: supabaseKey,
      Authorization: "Bearer " + supabaseKey,
      "Content-Type": "application/json",
      Prefer: options.prefer || "return=representation"
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {})
  });
  const body = await response.text();
  if (!response.ok) {
    console.error("Supabase request failed:", table, response.status, body.slice(0, 500));
    throw new Error("Database request failed");
  }
  return body ? JSON.parse(body) : [];
}

async function requirePlayer(req, res, next) {
  try {
    const initData = req.get("X-Telegram-Init-Data") || "";
    const user = verifyTelegramInitData(initData);
    req.telegramUser = user;
    next();
  } catch (error) {
    res.status(401).json({ error: error.message });
  }
}

function requireAdmin(req, res, next) {
  const adminId = String(process.env.ADMIN_TELEGRAM_ID || "");
  if (!adminId || String(req.telegramUser?.id || "") !== adminId) {
    return res.status(403).json({ error: "Administrator access required" });
  }
  next();
}

app.get("/api/me", requirePlayer, async (req, res) => {
  try {
    const user = req.telegramUser;
    const rows = await supabaseRequest(
      "players",
      "?on_conflict=telegram_id&select=id,telegram_id,username,display_name,balance",
      {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=representation",
        body: [{
          telegram_id: user.id,
          username: user.username || null,
          display_name: [user.first_name, user.last_name].filter(Boolean).join(" ") || null
        }]
      }
    );
    const player = rows[0];
    if (!player) throw new Error("Player record could not be loaded");
    try {
      await supabaseRequest("rpc/process_referral", "", { method: "POST", body: { p_invitee_telegram_id: user.id } });
    } catch (referralError) {
      console.warn("Referral credit not processed yet:", referralError.message);
    }
    const progressRows = await supabaseRequest(
      "legacy_progress",
      "?player_id=eq." + encodeURIComponent(player.id) + "&select=legacy_level,achievements,relics,lore_discoveries"
    );
    let progress = progressRows[0];
    if (!progress) {
      const created = await supabaseRequest("legacy_progress", "?on_conflict=player_id&select=legacy_level,achievements,relics,lore_discoveries", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=representation",
        body: [{ player_id: player.id }]
      });
      progress = created[0] || null;
    }
    const beasts = await supabaseRequest(
      "beast_collection",
      "?player_id=eq." + encodeURIComponent(player.id) + "&select=beast_code,level,experience,acquired_at"
    );
    const gate = await supabaseRequest(
      "beast_gate_access",
      "?player_id=eq." + encodeURIComponent(player.id) + "&select=unlocked_at"
    );
    const deposits = await supabaseRequest(
      "deposits",
      "?player_id=eq." + encodeURIComponent(player.id) + "&select=id,network,amount,txid,status,created_at,reviewed_at&order=created_at.desc&limit=10"
    );
    const withdrawals = await supabaseRequest(
      "withdrawals",
      "?player_id=eq." + encodeURIComponent(player.id) + "&select=id,network,amount,wallet_address,status,admin_note,created_at,reviewed_at&order=created_at.desc&limit=10"
    );
    res.json({ player, progress, beasts, gateUnlocked: gate.length > 0, deposits, withdrawals });
  } catch (error) {
    console.error("Player load failed:", error.message);
    res.status(503).json({ error: "Could not load saved player data" });
  }
});

async function telegram(method, body = {}) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.description || `Telegram API error: ${response.status}`);
  return data.result;
}

app.get("/api/referral", requirePlayer, async (req, res) => {
  try {
    if (!botUsername) {
      const info = await telegram("getMe");
      botUsername = info.username || "";
    }
    if (!botUsername) return res.status(503).json({ error: "Bot username is not available yet" });
    const link = "https://t.me/" + botUsername + "?start=ref_" + req.telegramUser.id;
    res.json({ link, reward: 0.03 });
  } catch (error) {
    console.error("Referral link failed:", error.message);
    res.status(503).json({ error: "Could not create referral link" });
  }
});




app.get("/api/daily-checkin", requirePlayer, async (req,res) => {
  try {
    const rows=await supabaseRequest("players","?telegram_id=eq."+encodeURIComponent(req.telegramUser.id)+"&select=id");
    if(!rows[0]) return res.status(404).json({error:"Player profile not found"});
    const [history,allRewards]=await Promise.all([
      supabaseRequest("daily_checkins","?player_id=eq."+encodeURIComponent(rows[0].id)+"&select=checkin_date,streak_day,reward_points,created_at&order=checkin_date.desc&limit=7"),
      supabaseRequest("daily_checkins","?player_id=eq."+encodeURIComponent(rows[0].id)+"&select=reward_points")
    ]);
    const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Algiers",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    const total=allRewards.reduce((sum,row)=>sum+Number(row.reward_points||0),0);
    res.json({today,claimed:history.some(row=>row.checkin_date===today),history,total_points:total});
  } catch(error) {
    console.error("Daily check-in status failed:",error.message);
    res.status(503).json({error:"Could not load daily reward"});
  }
});
app.post("/api/daily-checkin/claim", requirePlayer, async (req,res) => {
  try {
    const result=await supabaseRequest("rpc/claim_daily_checkin","",{method:"POST",body:{
      p_telegram_id:req.telegramUser.id,p_timezone:"Africa/Algiers"
    }});
    res.json(result);
  } catch(error) {
    console.error("Daily check-in claim failed:",error.message);
    res.status(503).json({error:"Could not claim today's reward"});
  }
});

const novaPackages = [
  { code:"starter", name:"Starter", price:2, tier:"ENTRY", daily:"تُراجع المكافأة يومياً حسب نتيجة التداول الفعلية" },
  { code:"beauty", name:"Beauty", price:5, tier:"GROWTH", daily:"تُراجع المكافأة يومياً حسب نتيجة التداول الفعلية" },
  { code:"premium", name:"Premium", price:10, tier:"PREMIUM", daily:"تُراجع المكافأة يومياً حسب نتيجة التداول الفعلية" },
  { code:"deluxe", name:"Deluxe", price:20, tier:"ELITE", daily:"تُراجع المكافأة يومياً حسب نتيجة التداول الفعلية" },
  { code:"elite", name:"Elite", price:35, tier:"SIGNATURE", daily:"تُراجع المكافأة يومياً حسب نتيجة التداول الفعلية" },
  { code:"vip", name:"VIP", price:50, tier:"VIP", daily:"تُراجع المكافأة يومياً حسب نتيجة التداول الفعلية" }
];

app.get("/api/packages", requirePlayer, async (req,res) => {
  try {
    const players = await supabaseRequest("players","?telegram_id=eq."+encodeURIComponent(req.telegramUser.id)+"&select=id,balance");
    if (!players[0]) return res.status(404).json({error:"Player profile not found"});
    const playerId = players[0].id;
    const [purchases,rewards] = await Promise.all([
      supabaseRequest("nova_player_packages","?player_id=eq."+encodeURIComponent(playerId)+"&select=id,package_code,package_name,price_usd,status,purchased_at&order=purchased_at.desc"),
      supabaseRequest("nova_manual_rewards","?player_id=eq."+encodeURIComponent(playerId)+"&select=id,amount_usd,reward_date,admin_note,created_at&order=created_at.desc&limit=20")
    ]);
    res.json({packages:novaPackages, purchases, rewards, balance:players[0].balance});
  } catch(error) { console.error("NOVA packages load failed:",error.message); res.status(503).json({error:"Could not load packages"}); }
});

app.post("/api/packages/buy", requirePlayer, async (req,res) => {
  try {
    const code=String(req.body?.package_code||"");
    const item=novaPackages.find(p=>p.code===code);
    if(!item) return res.status(400).json({error:"Invalid package"});
    const result=await supabaseRequest("rpc/nova_buy_package","",{method:"POST",body:{
      p_telegram_id:req.telegramUser.id,p_package_code:item.code,p_package_name:item.name,p_price_usd:item.price
    }});
    res.status(201).json({ok:true,purchase:result});
  } catch(error) {
    const msg=error.message||"";
    const known=["Insufficient balance","An active package already exists","Player not found"];
    const reason=known.find(v=>msg.includes(v));
    res.status(reason?400:503).json({error:reason||"Could not purchase package"});
  }
});

app.get("/api/admin/packages", requirePlayer, requireAdmin, async (_req,res) => {
  try {
    const rows=await supabaseRequest("nova_player_packages","?status=eq.active&select=id,player_id,package_code,package_name,price_usd,purchased_at,players(telegram_id,username,display_name)&order=purchased_at.asc");
    res.json({purchases:rows});
  } catch(error) { console.error("Admin packages load failed:",error.message); res.status(503).json({error:"Could not load package accounts"}); }
});

app.post("/api/admin/rewards", requirePlayer, requireAdmin, async (req,res) => {
  try {
    const telegramId=String(req.body?.telegram_id||"");
    const amount=Number(req.body?.amount_usd);
    const purchaseId=req.body?.package_purchase_id?String(req.body.package_purchase_id):null;
    const note=String(req.body?.note||"Trading profit manually approved").slice(0,500);
    if(!/^\d{1,20}$/.test(telegramId)||!Number.isFinite(amount)||amount<=0||amount>100000) return res.status(400).json({error:"Enter a valid Telegram ID and reward amount"});
    if(purchaseId&&!/^[0-9a-f-]{36}$/i.test(purchaseId)) return res.status(400).json({error:"Invalid package reference"});
    const result=await supabaseRequest("rpc/nova_credit_manual_reward","",{method:"POST",body:{
      p_telegram_id:telegramId,p_amount_usd:amount,p_package_purchase_id:purchaseId,p_admin_note:note
    }});
    res.json({ok:true,result});
  } catch(error) {
    const msg=error.message||"";
    const known=["Invalid reward amount","Player not found","Active package not found"];
    const reason=known.find(v=>msg.includes(v));
    res.status(reason?400:503).json({error:reason||"Could not credit reward"});
  }
});

app.post("/api/deposits", requirePlayer, async (req, res) => {
  try {
    const network = String(req.body?.network || "");
    const amount = Number(req.body?.amount);
    const txid = String(req.body?.txid || "").trim();
    if (!["TON", "USDT_BEP20"].includes(network)) return res.status(400).json({ error: "Choose a supported network" });
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) return res.status(400).json({ error: "Enter a valid deposit amount" });
    if (txid.length < 8 || txid.length > 180) return res.status(400).json({ error: "Enter a valid transaction ID (TXID)" });
    const players = await supabaseRequest("players", "?telegram_id=eq." + encodeURIComponent(req.telegramUser.id) + "&select=id");
    if (!players[0]) return res.status(404).json({ error: "Player profile not found. Reopen the app." });
    const created = await supabaseRequest("deposits", "?select=id,network,amount,txid,status,created_at", {
      method: "POST", body: [{ player_id: players[0].id, network, amount, txid }],
      prefer: "return=representation"
    });
    res.status(201).json({ deposit: created[0], message: "Deposit submitted for manual review." });
  } catch (error) {
    const message = error.message || "";
    if (message.includes("Database request failed")) return res.status(409).json({ error: "This TXID may already have been submitted. Check your deposit history." });
    console.error("Deposit submission failed:", message);
    res.status(503).json({ error: "Could not submit deposit. Please try again." });
  }
});

app.get("/api/admin/deposits", requirePlayer, requireAdmin, async (_req, res) => {
  try {
    const rows = await supabaseRequest("deposits", "?status=eq.pending&select=id,player_id,network,amount,txid,created_at,players(telegram_id,username,display_name)&order=created_at.asc");
    res.json({ deposits: rows });
  } catch (error) {
    console.error("Admin deposits load failed:", error.message);
    res.status(503).json({ error: "Could not load pending deposits" });
  }
});

app.post("/api/admin/deposits/:id/review", requirePlayer, requireAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || "");
    const decision = String(req.body?.decision || "");
    if (!/^[0-9a-f-]{36}$/i.test(id) || !["approve", "reject"].includes(decision)) {
      return res.status(400).json({ error: "Invalid review request" });
    }
    if (decision === "approve") {
      const result = await supabaseRequest("rpc/approve_beast_deposit", "", { method: "POST", body: { p_deposit_id: id } });
      return res.json({ ok: true, result });
    }
    const rows = await supabaseRequest("deposits", "?id=eq." + encodeURIComponent(id) + "&status=eq.pending&select=id", {
      method: "PATCH", body: { status: "rejected", reviewed_at: new Date().toISOString() },
      prefer: "return=representation"
    });
    if (!rows.length) return res.status(409).json({ error: "Deposit was already reviewed or does not exist" });
    res.json({ ok: true, status: "rejected" });
  } catch (error) {
    console.error("Deposit review failed:", error.message);
    res.status(409).json({ error: "Could not review this deposit. It may already be processed." });
  }
});


app.post("/api/withdrawals", requirePlayer, async (req, res) => {
  try {
    const amount = Number(req.body?.amount);
    const network = String(req.body?.network || "");
    const walletAddress = String(req.body?.wallet_address || "").trim();
    if (!Number.isFinite(amount) || amount < 10 || amount > 100000) return res.status(400).json({ error: "Minimum withdrawal is $10." });
    if (!["TON", "USDT_BEP20"].includes(network)) return res.status(400).json({ error: "Choose TON or USDT BEP20." });
    if (walletAddress.length < 12 || walletAddress.length > 180) return res.status(400).json({ error: "Enter a valid wallet address." });
    const result = await supabaseRequest("rpc/request_beast_withdrawal", "", {
      method: "POST",
      body: { p_telegram_id: req.telegramUser.id, p_amount: amount, p_network: network, p_wallet_address: walletAddress }
    });
    res.status(201).json({ ok: true, result });
  } catch (error) {
    const msg = error.message || "";
    const known = ["Minimum withdrawal", "Insufficient balance", "Invalid wallet", "Unsupported network", "Player not found"];
    const message = known.find(x => msg.includes(x));
    res.status(message ? 400 : 503).json({ error: message ? msg : "Could not submit withdrawal request." });
  }
});

app.get("/api/admin/treasury", requirePlayer, requireAdmin, async (_req, res) => {
  try {
    const [config, pending, recent] = await Promise.all([
      supabaseRequest("treasury_config", "?id=eq.1&select=payout_cap_usd,total_paid_usd,updated_at"),
      supabaseRequest("withdrawals", "?status=eq.pending&select=id,player_id,network,amount,wallet_address,created_at,players(telegram_id,username,display_name)&order=created_at.asc"),
      supabaseRequest("withdrawals", "?status=in.(paid,rejected)&select=id,network,amount,status,admin_note,reviewed_at&order=reviewed_at.desc&limit=15")
    ]);
    res.json({ treasury: config[0] || null, pending, recent });
  } catch (error) {
    console.error("Treasury dashboard failed:", error.message);
    res.status(503).json({ error: "Could not load treasury dashboard." });
  }
});

app.post("/api/admin/withdrawals/:id/review", requirePlayer, requireAdmin, async (req, res) => {
  try {
    const id = String(req.params.id || "");
    const decision = String(req.body?.decision || "");
    const note = String(req.body?.note || "").slice(0, 500);
    if (!/^[0-9a-f-]{36}$/i.test(id) || !["paid", "reject"].includes(decision)) return res.status(400).json({ error: "Invalid review request." });
    const result = await supabaseRequest("rpc/review_beast_withdrawal", "", {
      method: "POST",
      body: { p_withdrawal_id: id, p_decision: decision, p_admin_note: note }
    });
    res.json({ ok: true, result });
  } catch (error) {
    const msg = error.message || "";
    res.status(409).json({ error: msg.includes("Configured payout cap") ? "Withdrawal processing is temporarily unavailable." : "Could not review this withdrawal." });
  }
});

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function startTelegramBot() {
  if (!botToken) {
    console.warn("BOT_TOKEN is missing; Telegram bot polling is disabled.");
    return;
  }
  let offset = 0;
  let retryDelay = 3000;
  try {
    const botInfo = await telegram("getMe");
    botUsername = botInfo.username || botUsername;
    await telegram("deleteWebhook", { drop_pending_updates: false });
    await telegram("setMyCommands", {
      commands: [
        { command: "start", description: "Enter NOVA CAPITAL" },
        { command: "help", description: "How to use NOVA CAPITAL" }
      ]
    });
    try {
      await telegram("setChatMenuButton", {
        menu_button: { type: "web_app", text: "OPEN NOVA CAPITAL", web_app: { url: appUrl } }
      });
    } catch (error) {
      console.warn("Could not set Telegram web app menu button:", error.message);
    }
    console.log("NOVA CAPITAL Telegram bot is running.");
  } catch (error) {
    console.error("Telegram bot setup failed:", error.message);
  }

  while (true) {
    try {
      const updates = await telegram("getUpdates", { offset, timeout: 25, allowed_updates: ["message"] });
      for (const update of updates) {
        offset = update.update_id + 1;
        const message = update.message;
        const chatId = message?.chat?.id;
        const text = message?.text?.trim() || "";
        if (!chatId || !text.startsWith("/")) continue;
        const command = text.split(/\s+/)[0].split("@")[0].toLowerCase();
        if (command === "/start") {
          const payload = text.split(/\s+/)[1] || "";
          const match = /^ref_(\d{1,20})$/.exec(payload);
          if (match && Number(match[1]) !== Number(chatId) && supabaseUrl && supabaseKey) {
            try {
              await supabaseRequest("referrals", "?on_conflict=invitee_telegram_id&select=id", {
                method: "POST",
                prefer: "resolution=ignore-duplicates,return=representation",
                body: [{ referrer_telegram_id: match[1], invitee_telegram_id: chatId, reward_amount: 0.03, status: "pending" }]
              });
              await supabaseRequest("rpc/process_referral", "", {
                method: "POST",
                body: { p_invitee_telegram_id: chatId }
              });
            } catch (referralError) {
              console.error("Could not save referral:", referralError.message);
            }
          }
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "⚡ مرحباً بك في NOVA CAPITAL.\n\nمن هنا يمكنك متابعة حسابك وإدارة الإيداع والسحب وسجل العمليات.\n\nWelcome to NOVA CAPITAL. Manage your balance, deposits, withdrawals and account activity.",
            reply_markup: { inline_keyboard: [[{ text: "⚡ OPEN NOVA CAPITAL", web_app: { url: appUrl } }]] }
          });
        } else if (command === "/help") {
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "NOVA CAPITAL — لإدارة حسابك افتح /start.\nUse /start to open your account dashboard."
          });
        }
      }
      retryDelay = 3000;
    } catch (error) {
      console.error("Telegram polling error:", error.message);
      await sleep(retryDelay);
      retryDelay = Math.min(retryDelay * 2, 30000);
    }
  }
}

app.listen(port, "0.0.0.0", () => {
  console.log(`NOVA CAPITAL listening on ${port}`);
  if (supabaseUrl && supabaseKey) console.log("Supabase persistence configured.");
  else console.warn("Supabase persistence disabled: add SUPABASE_URL and SUPABASE_SECRET_KEY.");
  startTelegramBot();
});
