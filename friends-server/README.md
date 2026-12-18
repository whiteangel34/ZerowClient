# ZerowClient friends server (optional)

ZerowClient's friends system works out of the box: players connect **directly to each
other** (encrypted WebRTC, like Essential) and only use a free public "broker" to find each
other. This folder is that broker, for when you want your own instead of the public one,
for example for more reliability.

It only introduces players. Game traffic, chat and friend lists never pass through it.

## Run it

Needs Node.js 18 or newer.

```bash
npm install
PORT=9000 node index.js
```

Settings (environment variables):

| Variable      | Default    | Meaning                                                   |
|---------------|------------|-----------------------------------------------------------|
| `PORT`        | `9000`     | Port to listen on (`SERVER_PORT` works too, for panels)   |
| `BIND`        | `0.0.0.0`  | Address to listen on (`::` for IPv6 + IPv4)               |
| `BROKER_PATH` | `/zerow`   | URL path                                                  |
| `BROKER_KEY`  | `peerjs`   | Shared key; change it to keep strangers off your broker   |
| `PROXIED`     | off        | Set `1` when it runs behind a reverse proxy (nginx etc.)  |

## On a game-server panel (Pterodactyl and similar)

1. Create a new server with the **Node.js** egg and give it one port (allocation).
2. Upload `index.js` and `package.json`, set the startup file to `index.js`.
3. Start it. The console shows `[zerow-broker] listening on 0.0.0.0:<port>/zerow`.

## Use it in ZerowClient

Launcher → **Settings** → **Friends network**:

```
ws://YOUR-SERVER-IP:PORT/zerow
```

With HTTPS in front (recommended): `wss://friends.example.com/zerow`.
If you changed `BROKER_KEY`, add it: `wss://friends.example.com/zerow?key=YOURKEY`.

**Everyone in your friend group must enter the same address**, otherwise they can't find
each other.

## Networks where direct connections fail

A few networks (some mobile, school or strict company networks) block direct connections.
For those, add a TURN relay under **Settings → Extra STUN / TURN**, e.g. a free
[coturn](https://github.com/coturn/coturn) on the same server:

```
turn:user:password@YOUR-SERVER-IP:3478
```
