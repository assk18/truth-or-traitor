# Truth or Traitor — multiplayer starter

A mobile-friendly real-time browser game starter using Node.js, Express and Socket.IO.

## Run locally
1. Install Node.js 18 or newer.
2. In this folder run: `npm install`
3. Run: `npm start`
4. Open `http://localhost:3000` on the host device.
5. For friends on other networks, deploy this project to a Node-compatible host with WebSocket support and share the public URL.

## Game flow
- Create a room; share the six-character code.
- Friends join from their phones.
- Host starts once at least 3 players have joined.
- The server assigns 1 traitor for 3–11 players, 2 for 12–100.
- Ten trivia rounds, followed by a vote each round.
- Host advances the phases.

## Important prototype notes
This is a starter implementation, not a production-ready service. It has no account system, persistent database, moderation tools, reconnect/session recovery, rate limiting, or anti-cheat protections. Room state is held in memory and is lost when the server restarts. The host currently advances rounds manually. Deploy behind HTTPS and add persistence and abuse protection before using it for a large public event.
