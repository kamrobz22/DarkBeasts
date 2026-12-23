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

app.get("/healthz", (_req, res) => res.json({ ok: true, app: "DARK BEASTS" }));
app.get("/api/config", (_req, res) => res.json({
  appName: "DARK BEASTS",
  botUsername: process.env.BOT_USERNAME || "DarkBeastsWorldBot",
  paymentsEnabled: false,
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
    res.json({ player, progress, beasts });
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
        { command: "start", description: "Enter the Forbidden Forest" },
        { command: "help", description: "How to use DARK BEASTS" }
      ]
    });
    try {
      await telegram("setChatMenuButton", {
        menu_button: { type: "web_app", text: "ENTER THE FOREST", web_app: { url: appUrl } }
      });
    } catch (error) {
      console.warn("Could not set Telegram web app menu button:", error.message);
    }
    console.log("DARK BEASTS Telegram bot is running.");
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
            text: "🌑 Welcome to DARK BEASTS — Enter the Forbidden Forest.\n\nThe forest is waiting. Open the world and discover the creatures that lurk within.",
            reply_markup: { inline_keyboard: [[{ text: "🌲 ENTER THE FOREST", web_app: { url: appUrl } }]] }
          });
        } else if (command === "/help") {
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "Welcome to DARK BEASTS. Send /start to open the Forbidden Forest."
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
  console.log(`DARK BEASTS listening on ${port}`);
  if (supabaseUrl && supabaseKey) console.log("Supabase persistence configured.");
  else console.warn("Supabase persistence disabled: add SUPABASE_URL and SUPABASE_SECRET_KEY.");
  startTelegramBot();
});
