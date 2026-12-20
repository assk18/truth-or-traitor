const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static("public"));

const questions = [
  ["Which planet has the most moons currently confirmed?", ["Jupiter", "Saturn", "Mars", "Neptune"], 1],
  ["What is the chemical symbol for gold?", ["Ag", "Gd", "Au", "Go"], 2],
  ["Which animal has three hearts?", ["Octopus", "Shark", "Dolphin", "Penguin"], 0],
  ["What is the capital of Canada?", ["Toronto", "Vancouver", "Ottawa", "Montreal"], 2],
  ["Which ocean is the largest?", ["Atlantic", "Indian", "Arctic", "Pacific"], 3],
  ["How many sides does a dodecagon have?", ["10", "11", "12", "14"], 2],
  ["Which language is primarily spoken in Brazil?", ["Spanish", "Portuguese", "French", "Italian"], 1],
  ["What is the hardest natural substance?", ["Quartz", "Diamond", "Granite", "Titanium"], 1],
  ["Which instrument measures atmospheric pressure?", ["Thermometer", "Barometer", "Hygrometer", "Anemometer"], 1],
  ["Which country is home to the ancient city of Petra?", ["Egypt", "Jordan", "Greece", "Turkey"], 1]
];

const rooms = new Map();
const makeCode = () => crypto.randomBytes(3).toString("hex").toUpperCase();

function publicRoom(room) {
  return {
    code: room.code, hostId: room.hostId, phase: room.phase,
    players: [...room.players.values()].map(p => ({ id:p.id, name:p.name, score:p.score, connected:p.connected })),
    round: room.round, totalRounds: questions.length,
    question: room.phase === "question" ? { text:questions[room.round][0], options:questions[room.round][1] } : null,
    votes: room.votes.size
  };
}
function emitRoom(room) { io.to(room.code).emit("room:update", publicRoom(room)); }
function sendPrivateRole(socket, room) {
  const p = room.players.get(socket.id);
  if (p) socket.emit("game:role", { role:p.role, note:p.role === "traitor" ? "Blend in. Mislead the team without revealing yourself." : "Answer carefully and identify the traitors." });
}
function assignRoles(room) {
  const ids = [...room.players.keys()].sort(() => Math.random() - .5);
  const count = room.players.size >= 12 ? 2 : 1;
  ids.forEach((id, i) => room.players.get(id).role = i < count ? "traitor" : "agent");
}
function startRound(room) {
  room.phase = "question";
  room.answers.clear();
  room.votes.clear();
  io.to(room.code).emit("round:question", { round:room.round+1, total:questions.length, text:questions[room.round][0], options:questions[room.round][1] });
  emitRoom(room);
}

io.on("connection", socket => {
  socket.on("room:create", ({name}, cb) => {
    const code = makeCode();
    const room = { code, hostId:socket.id, phase:"lobby", round:0, players:new Map(), answers:new Map(), votes:new Map() };
    room.players.set(socket.id, { id:socket.id, name:String(name||"Host").slice(0,20), score:0, role:"agent", connected:true });
    rooms.set(code, room); socket.join(code);
    cb({ok:true, code, room:publicRoom(room)});
    emitRoom(room);
  });

  socket.on("room:join", ({code,name}, cb) => {
    const room = rooms.get(String(code||"").toUpperCase());
    if (!room) return cb({ok:false,error:"Room not found. Check the code."});
    if (room.phase !== "lobby") return cb({ok:false,error:"This game has already started."});
    if (room.players.size >= 100) return cb({ok:false,error:"Room is full (100 players max)."});
    const cleanName = String(name||"Player").trim().slice(0,20) || "Player";
    if ([...room.players.values()].some(p => p.name.toLowerCase() === cleanName.toLowerCase())) return cb({ok:false,error:"That name is already taken."});
    room.players.set(socket.id, {id:socket.id,name:cleanName,score:0,role:"agent",connected:true});
    socket.join(room.code); cb({ok:true,room:publicRoom(room)}); emitRoom(room);
  });

  socket.on("game:start", ({code}, cb) => {
    const room = rooms.get(code);
    if (!room || room.hostId !== socket.id) return cb?.({ok:false,error:"Only the host can start."});
    if (room.players.size < 3) return cb?.({ok:false,error:"At least 3 players are required."});
    assignRoles(room); room.round = 0; room.phase = "question";
    room.players.forEach((p,id) => { const s=io.sockets.sockets.get(id); if(s) sendPrivateRole(s,room); });
    cb?.({ok:true}); startRound(room);
  });

  socket.on("answer:submit", ({code,choice}, cb) => {
    const room=rooms.get(code);
    if(!room || room.phase!=="question" || !room.players.has(socket.id)) return cb?.({ok:false,error:"Round is not accepting answers."});
    if(room.answers.has(socket.id)) return cb?.({ok:false,error:"Answer already submitted."});
    if(!Number.isInteger(choice) || choice<0 || choice>3) return cb?.({ok:false,error:"Invalid answer."});
    room.answers.set(socket.id,choice);
    const p=room.players.get(socket.id);
    if(p.role==="agent" && choice===questions[room.round][2]) p.score+=100;
    cb?.({ok:true});
    io.to(room.code).emit("round:progress",{answered:room.answers.size,total:room.players.size});
    emitRoom(room);
  });

  socket.on("vote:submit", ({code,targetId}, cb) => {
    const room=rooms.get(code);
    if(!room || room.phase!=="voting" || !room.players.has(socket.id) || !room.players.has(targetId)) return cb?.({ok:false,error:"Vote unavailable."});
    if(socket.id===targetId) return cb?.({ok:false,error:"You cannot vote for yourself."});
    if(room.votes.has(socket.id)) return cb?.({ok:false,error:"You already voted."});
    room.votes.set(socket.id,targetId); cb?.({ok:true});
    io.to(room.code).emit("vote:progress",{voted:room.votes.size,total:room.players.size});
    if(room.votes.size===room.players.size) finishVote(room);
  });

  socket.on("host:advance", ({code}, cb) => {
    const room=rooms.get(code);
    if(!room || room.hostId!==socket.id) return cb?.({ok:false,error:"Only host can advance."});
    if(room.phase==="question") {
      room.phase="voting";
      io.to(room.code).emit("phase:voting",{players:[...room.players.values()].map(p=>({id:p.id,name:p.name}))});
      emitRoom(room); cb?.({ok:true});
    } else if(room.phase==="results") {
      if(room.round+1>=questions.length) {
        room.phase="finished";
        io.to(room.code).emit("game:finished",{players:[...room.players.values()].map(p=>({name:p.name,score:p.score,role:p.role})).sort((a,b)=>b.score-a.score)});
        emitRoom(room);
      } else { room.round++; startRound(room); cb?.({ok:true}); }
    } else cb?.({ok:false,error:"Cannot advance yet."});
  });

  socket.on("disconnect", () => {
    for(const room of rooms.values()) {
      const p=room.players.get(socket.id);
      if(p) { p.connected=false; emitRoom(room); }
    }
  });
});

function finishVote(room) {
  const tally={}; room.votes.forEach(id=>tally[id]=(tally[id]||0)+1);
  const max=Math.max(0,...Object.values(tally));
  const accused=Object.keys(tally).filter(id=>tally[id]===max);
  const caught=accused.length===1 && room.players.get(accused[0]).role==="traitor";
  if(caught) room.players.get(accused[0]).score+=250;
  room.phase="results";
  io.to(room.code).emit("round:results",{
    correctIndex:questions[room.round][2],
    caught,
    accused:accused.map(id=>room.players.get(id).name),
    traitors:[...room.players.values()].filter(p=>p.role==="traitor").map(p=>p.name),
    players:[...room.players.values()].map(p=>({id:p.id,name:p.name,score:p.score,role:p.role})).sort((a,b)=>b.score-a.score)
  });
  emitRoom(room);
}

const port=process.env.PORT||3000;
server.listen(port,()=>console.log(`Truth or Traitor running on ${port}`));
