const http = require("http");
const fs = require("fs");
const path = require("path");
const WebSocket = require("ws");

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 7;
const SAVE_FILE = path.join(__dirname, "player-data.json");
const EGG_RESPAWN_MS = 5 * 60 * 1000;
const eggDefs = [];
const worldZ = [-92, -28, 36, 100, 164];
const needs = [0, 18, 45, 90, 150];
const rates = [8, 18, 35, 70, 130];
for (let w = 0; w < 5; w++) {
  const x = w % 2 ? 17 : -17;
  for (let j = 0; j < 4; j++) {
    eggDefs.push({ id: eggDefs.length, x: x + (j % 2) * 2.4 - 1.2,
      z: worldZ[w] - 7 + Math.floor(j / 2) * 2.5,
      world: w, need: needs[w], rate: rates[w], name: ["星光蛋","恐龍蛋","海洋蛋","冰晶蛋","熔岩蛋"][w] });
  }
}
let saved = {};
try { saved = JSON.parse(fs.readFileSync(SAVE_FILE, "utf8")); } catch {}
const players = new Map();
const eggs = eggDefs.map(e => ({ ...e, ready: true, respawnAt: 0, holder: null }));

function persist() {
  const out = {};
  for (const [id, p] of players) out[id] = {
    coins: p.coins, speed: p.speed, storedEggs: p.storedEggs, pets: p.pets
  };
  saved = { ...saved, ...out };
  try { fs.writeFileSync(SAVE_FILE, JSON.stringify(saved, null, 2)); } catch (e) { console.error("save failed", e); }
}
function send(ws, obj) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj)); }
function stateFor(p) {
  return {
    me: { coins: Math.floor(p.coins), speed: p.speed, carrying: !!p.carrying,
      storedEggs: p.storedEggs.length, petCount: p.pets.length },
    eggs: eggs.map(e => ({ id: e.id, ready: e.ready })),
    players: [...players.values()].map(q => ({ id: q.id, name: q.name, x: q.x, y: q.y, z: q.z, yaw: q.yaw }))
  };
}
function broadcast() {
  for (const p of players.values()) send(p.ws, { type: "snapshot", state: stateFor(p) });
}
function notice(p, message) { send(p.ws, { type: "notice", message }); }
function playerIncome(p) { return p.pets.reduce((sum, pet) => sum + pet.rate, 0); }

function handleAction(p, msg) {
  if (msg.type === "move") {
    const x = Number(msg.x), y = Number(msg.y), z = Number(msg.z), yaw = Number(msg.yaw);
    if ([x,y,z,yaw].every(Number.isFinite)) {
      p.x = Math.max(-33, Math.min(33, x));
      p.y = Math.max(0, Math.min(12, y));
      p.z = Math.max(-119, Math.min(190, z));
      p.yaw = yaw;
    }
    return;
  }
  if (msg.type === "steal") {
    const e = eggs[Number(msg.eggId)];
    if (!e || !e.ready) return notice(p, "這顆蛋已被其他玩家拿走，等等再來！");
    if (p.carrying) return notice(p, "你手上已經有一顆蛋！");
    if (Math.hypot(p.x - e.x, p.z - e.z) > 7) return notice(p, "你離蛋太遠了！");
    if (p.speed < e.need) return notice(p, "速度不足！先到跑步機訓練。");
    e.ready = false; e.holder = p.id; e.respawnAt = Date.now() + EGG_RESPAWN_MS;
    p.carrying = { eggId: e.id, rate: e.rate, name: e.name };
    notice(p, "成功偷到 " + e.name + "！快帶回自己的基地！");
    broadcast(); return;
  }
  if (msg.type === "deposit") {
    if (!p.carrying) return notice(p, "你手上沒有蛋！");
    if (Math.hypot(p.x, p.z) > 17) return notice(p, "回到自己的基地才能放入蛋！");
    p.storedEggs.push(p.carrying); p.carrying = null;
    notice(p, "蛋已放入基地！按右側爪印孵化。"); persist(); broadcast(); return;
  }
  if (msg.type === "hatch") {
    if (!p.storedEggs.length) return notice(p, "先把蛋帶回基地！");
    const egg = p.storedEggs.shift();
    p.pets.push({ rate: egg.rate, name: egg.name });
    notice(p, "孵化成功！寵物開始替你賺錢。"); persist(); broadcast(); return;
  }
  if (msg.type === "train") {
    if (Math.hypot(p.x + 22, p.z) > 8) return;
    p.speed = Math.min(500, p.speed + 1);
    persist(); broadcast(); return;
  }
  if (msg.type === "buySpeed") {
    const cost = Math.round(80 * Math.pow(1.45, Math.max(0, p.speed - 5) / 5));
    if (p.coins < cost) return notice(p, "金幣不足！");
    p.coins -= cost; p.speed += 5;
    notice(p, "速度升級成功！目前速度 " + p.speed); persist(); broadcast(); return;
  }
}
const server = http.createServer((req, res) => {
  const pathname = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname;
  if (pathname === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('ok'); }
  let decoded; try { decoded = decodeURIComponent(pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  const publicRoot = path.resolve(__dirname, 'public');
  const file = path.resolve(publicRoot, decoded === '/' ? 'index.html' : `.${decoded}`);
  if (file !== publicRoot && !file.startsWith(publicRoot + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    const ext = path.extname(file);
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});
const wss = new WebSocket.Server({ server });
wss.on("connection", ws => {
  let player = null;
  ws.on("message", raw => {
    let msg; try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type === "join" && !player) {
      if (players.size >= MAX_PLAYERS) return send(ws, { type: "error", message: "公開大廳已滿，請稍後再試。" });
      const id = String(msg.playerId || ("p" + Math.random().toString(36).slice(2))).slice(0, 40);
      if (players.has(id)) return send(ws, { type: "error", message: "這個玩家識別碼已在遊戲中，請重新整理。" });
      const old = saved[id] || {};
      player = { id, ws, name: String(msg.name || "玩家").slice(0, 20),
        x: 0, y: 0, z: 7, yaw: 0, coins: Number(old.coins) || 250,
        speed: Number(old.speed) || 5, storedEggs: Array.isArray(old.storedEggs) ? old.storedEggs : [],
        pets: Array.isArray(old.pets) ? old.pets : [], carrying: null };
      players.set(id, player);
      send(ws, { type: "joined", playerId: id }); broadcast(); return;
    }
    if (player) handleAction(player, msg);
  });
  ws.on("close", () => {
    if (player) {
      if (player.carrying) {
        const e = eggs[player.carrying.eggId];
        if (e) { e.ready = true; e.holder = null; e.respawnAt = 0; }
      }
      players.delete(player.id); persist(); broadcast();
    }
  });
});
setInterval(() => {
  const now = Date.now();
  for (const e of eggs) if (!e.ready && e.respawnAt && now >= e.respawnAt) {
    e.ready = true; e.holder = null; e.respawnAt = 0;
  }
  for (const p of players.values()) p.coins += playerIncome(p);
  broadcast();
}, 1000);
setInterval(persist, 15000);
server.listen(PORT, () => console.log(`Steal Egg multiplayer server listening on ${PORT}`));