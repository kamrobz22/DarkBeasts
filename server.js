import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = process.env.PORT || 3000;
const appUrl = (process.env.APP_URL || "https://darkbeasts.onrender.com").replace(/\/$/, "");
const botToken = process.env.BOT_TOKEN;

app.use(express.json());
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
    res.status(502).json({ error: "3D model unavailable", detail: error.message });
  }
});


app.get("/healthz", (_req, res) => res.json({ ok: true, app: "DARK BEASTS" }));
app.get("/api/config", (_req, res) => res.json({
  appName: "DARK BEASTS",
  botUsername: process.env.BOT_USERNAME || "DarkBeastsWorldBot",
  paymentsEnabled: false
}));

async function telegram(method, body = {}) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(data.description || `Telegram API error: ${response.status}`);
  }
  return data.result;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function startTelegramBot() {
  if (!botToken) {
    console.warn("BOT_TOKEN is missing; Telegram bot polling is disabled.");
    return;
  }

  let offset = 0;
  let retryDelay = 3000;

  try {
    await telegram("deleteWebhook", { drop_pending_updates: false });
    await telegram("setMyCommands", {
      commands: [
        { command: "start", description: "Enter the Forbidden Forest" },
        { command: "help", description: "How to use DARK BEASTS" }
      ]
    });
    // Keep the Telegram chat menu pointed at the Mini App.
    try {
      await telegram("setChatMenuButton", {
        menu_button: {
          type: "web_app",
          text: "ENTER THE FOREST",
          web_app: { url: appUrl }
        }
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
      const updates = await telegram("getUpdates", {
        offset,
        timeout: 25,
        allowed_updates: ["message"]
      });

      for (const update of updates) {
        offset = update.update_id + 1;
        const message = update.message;
        const chatId = message?.chat?.id;
        const text = message?.text?.trim() || "";
        if (!chatId || !text.startsWith("/")) continue;

        const command = text.split(/\s+/)[0].split("@")[0].toLowerCase();
        if (command === "/start") {
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "🌑 Welcome to DARK BEASTS — Enter the Forbidden Forest.\n\nThe forest is waiting. Open the world and discover the creatures that lurk within.",
            reply_markup: {
              inline_keyboard: [[
                { text: "🌲 ENTER THE FOREST", url: appUrl }
              ]]
            }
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
  startTelegramBot();
});
