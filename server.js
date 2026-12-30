const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');
const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.glb':'model/gltf-binary','.fbx':'application/octet-stream','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.bin':'application/octet-stream','.webp':'image/webp','.svg':'image/svg+xml'};
const server = http.createServer((req,res)=>{
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { res.writeHead(400).end('Bad request'); return; }
  if (pathname === '/healthz') { res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify({ok:true,service:'baki-1-1-online'})); return; }
  if (pathname === '/') pathname = '/index.html';
  const file = path.resolve(ROOT, '.' + pathname);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end('Forbidden'); return; }
  fs.stat(file,(err,stat)=>{
    if(err || !stat.isFile()){res.writeHead(404,{'Content-Type':'text/plain'}).end('Not found');return;}
    res.writeHead(200,{'Content-Type':MIME[path.extname(file).toLowerCase()]||'application/octet-stream','Cache-Control':path.extname(file)==='.html'?'no-cache':'public, max-age=3600'});
    fs.createReadStream(file).pipe(res);
  });
});
const wss = new WebSocketServer({server,path:'/ws',maxPayload:2048});
const players = new Map();
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);
wss.on('close', () => clearInterval(heartbeat));
function send(ws,data){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(data));}
function broadcast(data,except){const payload=JSON.stringify(data);for(const client of wss.clients)if(client!==except&&client.readyState===WebSocket.OPEN)client.send(payload);}
wss.on('connection',ws=>{
  ws.isAlive = true;
  ws.on('pong',()=>{ ws.isAlive = true; });
  const id=randomUUID();
  ws.on('message',raw=>{
    let msg;try{msg=JSON.parse(raw.toString())}catch{return;}
    if(msg.type==='join'){
      const player={id,name:String(msg.name||'Sürücü').replace(/[<>]/g,'').slice(0,18),x:0,z:0,yaw:0,color:0x35a7ff};
      players.set(id,player);
      send(ws,{type:'welcome',id,players:[...players.values()].filter(p=>p.id!==id)});
      broadcast({type:'count',count:players.size});
    } else if(msg.type==='chat'&&players.has(id)){
      const message=String(msg.message||'').replace(/[<>]/g,'').trim().slice(0,120);
      if(message)broadcast({type:'chat',id,name:players.get(id).name,message});
    } else if(msg.type==='move'&&players.has(id)){
      const p=players.get(id);
      p.x=Number.isFinite(msg.x)?Math.max(-10000,Math.min(10000,msg.x)):p.x;
      p.z=Number.isFinite(msg.z)?Math.max(-10000,Math.min(10000,msg.z)):p.z;
      p.yaw=Number.isFinite(msg.yaw)?msg.yaw:p.yaw;
      p.name=String(msg.name||p.name).replace(/[<>]/g,'').slice(0,18);
      broadcast({type:'state',player:p},ws);
    }
  });
  ws.on('close',()=>{if(players.delete(id)){broadcast({type:'leave',id});broadcast({type:'count',count:players.size});}});
});
server.listen(PORT,'0.0.0.0',()=>console.log(`Baki 1:1 online server listening on ${PORT}`));
