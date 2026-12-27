const http=require("http");
const fs=require("fs");
const path=require("path");
const WebSocket=require("ws");
const PORT=process.env.PORT||3000,MAX_PLAYERS=7,SAVE_FILE=path.join(__dirname,"player-data.json"),EGG_RESPAWN_MS=5*60*1000;
const worlds=[
{name:"森林蛋",z:-92,need:0,rate:8},{name:"湖泊蛋",z:-28,need:18,rate:18},
{name:"沙漠蛋",z:36,need:45,rate:35},{name:"叢林蛋",z:100,need:90,rate:70},
{name:"冰晶蛋",z:164,need:150,rate:130},{name:"熔岩蛋",z:228,need:230,rate:220},
{name:"深淵蛋",z:292,need:340,rate:350},{name:"史前蛋",z:356,need:480,rate:500},
{name:"宇宙蛋",z:420,need:650,rate:750},{name:"櫻花蛋",z:484,need:850,rate:1100}
];
const eggDefs=[];
worlds.forEach((w,wi)=>{const x=wi%2?17:-17;for(let j=0;j<4;j++)eggDefs.push({id:eggDefs.length,x:x+(j%2)*2.4-1.2,z:w.z-7+Math.floor(j/2)*2.5,world:wi,need:w.need,rate:w.rate,name:w.name});});
let saved={};try{saved=JSON.parse(fs.readFileSync(SAVE_FILE,"utf8"))}catch{}
const players=new Map(),eggs=eggDefs.map(e=>({...e,ready:true,respawnAt:0,holder:null}));
function persist(){const out={...saved};for(const [id,p] of players)out[id]={coins:p.coins,speed:p.speed,storedEggs:p.storedEggs,pets:p.pets};saved=out;try{fs.writeFileSync(SAVE_FILE,JSON.stringify(saved,null,2))}catch(e){console.error("save failed",e)}}
function send(ws,obj){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(obj))}
function income(p){return p.pets.reduce((s,pet)=>s+pet.rate,0)}
function stateFor(p){const ranked=[...players.values()].sort((a,b)=>b.coins-a.coins).map(q=>({id:q.id,name:q.name,coins:Math.floor(q.coins),speed:q.speed}));return{me:{coins:Math.floor(p.coins),speed:p.speed,carrying:!!p.carrying,storedEggs:p.storedEggs.length,petCount:p.pets.length,pets:p.pets,carriedEggId:p.carrying?p.carrying.eggId:null},eggs:eggs.map(e=>({id:e.id,ready:e.ready})),players:[...players.values()].map(q=>({id:q.id,name:q.name,x:q.x,y:q.y,z:q.z,yaw:q.yaw})),leaderboard:ranked}}
function broadcast(){for(const p of players.values())send(p.ws,{type:"snapshot",state:stateFor(p)})}
function notice(p,message){send(p.ws,{type:"notice",message})}
function handle(p,m){
 if(m.type==="move"){const x=Number(m.x),y=Number(m.y),z=Number(m.z),yaw=Number(m.yaw);if([x,y,z,yaw].every(Number.isFinite)){p.x=Math.max(-33,Math.min(33,x));p.y=Math.max(0,Math.min(12,y));p.z=Math.max(-155,Math.min(510,z));p.yaw=yaw}return}
 if(m.type==="steal"){const e=eggs[Number(m.eggId)];if(!e||!e.ready)return notice(p,"這顆蛋已被拿走，等刷新！");if(p.carrying)return notice(p,"你手上已經有一顆蛋！");if(Math.hypot(p.x-e.x,p.z-e.z)>7)return notice(p,"你離蛋太遠了！");// Speed is no longer a requirement for stealing eggs.e.ready=false;e.holder=p.id;e.respawnAt=Date.now()+EGG_RESPAWN_MS;p.carrying={eggId:e.id,rate:e.rate,name:e.name};notice(p,"偷到"+e.name+"！守護者醒來了，快逃回基地！");broadcast();return}
 if(m.type==="drop"){if(!p.carrying)return;const e=eggs[p.carrying.eggId];if(e){e.ready=true;e.holder=null;e.respawnAt=0}p.carrying=null;notice(p,"你失去了蛋！");broadcast();return}
 if(m.type==="deposit"){if(!p.carrying)return notice(p,"你手上沒有蛋！");if(Math.hypot(p.x,p.z+132)>18)return notice(p,"回到自己的基地才能放入蛋！");p.storedEggs.push(p.carrying);p.carrying=null;notice(p,"蛋已放入基地！按爪印孵化。");persist();broadcast();return}
 if(m.type==="hatch"){if(!p.storedEggs.length)return notice(p,"先把蛋帶回基地！");const egg=p.storedEggs.shift();p.pets.push({rate:egg.rate,name:egg.name});notice(p,"孵化成功！寵物開始替你賺錢。");persist();broadcast();return}
 if(m.type==="train"){if(Math.hypot(p.x+22,p.z+132)>8)return;const now=Date.now();if(now-(p.lastTrainAt||0)<950)return;p.lastTrainAt=now;p.speed=Math.min(1000,p.speed+1);persist();broadcast();return}
 if(m.type==="buySpeed"){const cost=Math.round(80*Math.pow(1.45,Math.max(0,p.speed-5)/5));if(p.coins<cost)return notice(p,"金幣不足！");p.coins-=cost;p.speed=Math.min(1000,p.speed+5);notice(p,"速度升級成功！目前速度 "+p.speed);persist();broadcast();return}
}
const server=http.createServer((req,res)=>{const pathname=new URL(req.url,`http://${req.headers.host||"localhost"}`).pathname;if(pathname==="/health"){res.writeHead(200,{"Content-Type":"text/plain; charset=utf-8"});return res.end("ok")}let decoded;try{decoded=decodeURIComponent(pathname)}catch{res.writeHead(400);return res.end("Bad request")}const root=path.resolve(__dirname,"public"),file=path.resolve(root,decoded==="/"?"index.html":`.${decoded}`);if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403);return res.end("Forbidden")}fs.readFile(file,(err,data)=>{if(err){res.writeHead(404);return res.end("Not found")}const ext=path.extname(file),types={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".json":"application/json; charset=utf-8"};res.writeHead(200,{"Content-Type":types[ext]||"application/octet-stream","Cache-Control":"no-store"});res.end(data)})});
const wss=new WebSocket.Server({server});
wss.on("connection",ws=>{let p=null;ws.on("message",raw=>{let m;try{m=JSON.parse(raw.toString())}catch{return}if(m.type==="join"&&!p){if(players.size>=MAX_PLAYERS)return send(ws,{type:"error",message:"大廳已滿，請稍後再試。"});const id=String(m.playerId||("p"+Math.random().toString(36).slice(2))).slice(0,40);if(players.has(id))return send(ws,{type:"error",message:"這個玩家識別碼已在遊戲中，請關閉其他遊戲分頁後重新整理。"});const old=saved[id]||{};p={id,ws,name:String(m.name||"玩家").slice(0,20),x:0,y:0,z:-132,yaw:Math.PI,coins:Number(old.coins)||250,speed:Number(old.speed)||5,storedEggs:Array.isArray(old.storedEggs)?old.storedEggs:[],pets:Array.isArray(old.pets)?old.pets:[],carrying:null};players.set(id,p);send(ws,{type:"joined",playerId:id});broadcast();return}if(p)handle(p,m)});ws.on("close",()=>{if(p){if(p.carrying){const e=eggs[p.carrying.eggId];if(e){e.ready=true;e.holder=null;e.respawnAt=0}}players.delete(p.id);persist();broadcast()}})});
setInterval(()=>{const now=Date.now();for(const e of eggs)if(!e.ready&&e.respawnAt&&now>=e.respawnAt){e.ready=true;e.holder=null;e.respawnAt=0}for(const p of players.values())p.coins+=income(p);broadcast()},1000);
setInterval(persist,15000);
server.listen(PORT,()=>console.log("Steal Egg 10-biome multiplayer server listening on "+PORT));
