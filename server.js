import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/healthz", (_req, res) => res.json({ ok: true, app: "DARK BEASTS" }));
app.get("/api/config", (_req, res) => res.json({
  appName: "DARK BEASTS",
  botUsername: process.env.BOT_USERNAME || "DarkBeastsWorldBot",
  paymentsEnabled: false
}));

app.listen(port, "0.0.0.0", () => console.log(`DARK BEASTS listening on ${port}`));
