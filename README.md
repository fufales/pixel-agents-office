# 🏢 Pixel Agents Office

A real-time, **read-only** visualization of [OpenClaw](https://github.com/openclaw/openclaw) agents working inside a pixel-art office. Watch your agents sit at their desks, type away at their keyboards, think, and take coffee breaks — driven live by gateway events over WebSocket.

![Pixel Agents Office](docs/screenshot.png)

## ✨ Features

- **Live agent view** — every connected agent gets a desk, a character, and a status LED:
  - 🟢 `working` — typing at the keyboard (animated, back view, facing the monitor)
  - 🟡 `thinking` — pondering with a tilted head
  - 🟠 `waiting` — idle at the desk
  - 🔴 `error` — something went wrong
- **Animated monitors** — when an agent works, their monitor shows scrolling green terminal text with a blinking cursor (idle monitors stay blue).
- **Arrival animation** — new agents walk in through the office door and sit at their desk.
- **Break-spot activities** — idle agents wander to the coffee machine, water cooler, or plants, **linger there for 15–30s** and play an activity animation (sipping coffee, drinking water, admiring the plant) before walking back.
- **Agent conversations** — idle agents near each other strike up chats: they face each other, gesture, and exchange **emoji speech bubbles** (👋 💡 😂 ☕ …) with a cooldown so it never feels spammy.
- **Overflow collaboration** — when more agents connect than there are desks, extras stand around occupied desks and type along when the seated agent works.
- **Thought bubbles** — animated speech/thought bubbles appear above characters when they run tools, read files, or finish tasks (fade + bob + typing dots).
- **Interactive HUD** — click any character to open a read-only session panel (agent, session, activity history). Minimizable panel. Click to select; Esc to dismiss.
- **Office ambience** — day/night windows, coffee steam, server rack with blinking LEDs, wall clock, potted plants.
- **Procedural pixel sprites** — 100% original, generated in code (16×16 pixel matrices, 10 color palettes, 13+ states incl. drink/water/look/chat). No external assets, no license issues.

## 🔒 Read-Only by Design

This viewer is **strictly observe-only**. There is **no prompt input, no chat, no writes** — from the browser or anywhere else. Guaranteed twice:

1. **Gateway scope** — the server connects with only the `operator.read` scope.
2. **Server-side allowlist** — the WS proxy only forwards read-only methods:

   ```
   connect · agents.list · sessions.list · sessions.subscribe · sessions.unsubscribe
   health · status · models.list · usage.* · system-presence
   ```

   Anything else (e.g. `chat.send`) is rejected with `FORBIDDEN`. The gateway token never reaches the browser — it lives only in the server process.

## 🏗 Architecture

```
Browser (Canvas 2D + React)
   │  WSS /pixel-agents/ws
   ▼
Express + ws proxy (server/index.mjs, :3400)
   │  WSS, token from openclaw.json, scope operator.read
   ▼
OpenClaw Gateway (ws://127.0.0.1:18789)
```

- **Client** — Vite + React 19 + TypeScript + Zustand. Canvas 2D render loop (60 fps) in `client/src/engine/officeEngine.ts`; procedural sprites in `sprites.ts`; gateway events → character activity in `eventMapper.ts`.
- **Server** — Express (static `dist/` + WS proxy) in `server/index.mjs`. Reads the gateway token from `openclaw.json` at runtime (env vars can go stale after gateway restarts).

## 🚀 Quick Start

```bash
# 1. Install dependencies (workspaces: client + server)
npm install

# 2. Build the client (NOTE: devDeps are skipped when NODE_ENV=production)
NODE_ENV=development npm run build

# 3. Run the server (serves dist/ + WS proxy on :3400)
npm start
```

Open `http://localhost:3400/pixel-agents/`.

### Development mode

```bash
npm run dev
```

Vite dev server on `:5174` with WS proxy to `:3400`.

## 🧩 Gateway Event Mapping

The event mapper translates v4 gateway stream events into character activity:

| Gateway event | Character behavior |
|---|---|
| `agent` stream, `kind: tool/command`, `phase: start/update`, `status: running` | Typing at keyboard + working LED + tool bubble |
| `kind: thinking` | Pondering pose + thinking bubble |
| `phase: end`, `status: completed` | Result bubble ("Done: …") |
| `usage` (outputTokens/inputTokens deltas) | Token counter + brief "working" pulse |
| `session.observer` | Session panel updates |

## ☁️ Deployment

The app runs behind a **Cloudflare Tunnel** and is exposed at a public URL with zero DNS changes — the tunnel ingress rule routes `/pixel-agents/*` to `localhost:3400`:

```
https://<tunnel-hostname>/pixel-agents/
```

A keepalive cron revives the server (and rebuilds `dist/` if missing) every 5 minutes.

## 🧰 Tech Stack

| Layer | Tech |
|---|---|
| Client | Vite · React 19 · TypeScript · Zustand · Canvas 2D |
| Server | Node.js · Express · ws |
| Gateway | OpenClaw Gateway v4 WebSocket protocol |
| Deploy | Cloudflare Tunnel · keepalive cron |

## 📁 Project Layout

```
apps/pixel-agents/
├── client/
│   ├── src/
│   │   ├── engine/          # Canvas engine, sprites, event mapper
│   │   ├── gateway/         # Gateway v4 WS client (handshake, reconnect)
│   │   ├── store/           # Zustand store (agents, sessions, activity)
│   │   ├── components/      # HUD + read-only session panel
│   │   └── App.tsx          # Boot: agents.list + sessions.list + subscribe
│   ├── index.html
│   └── vite.config.ts       # base /pixel-agents/
├── server/
│   └── index.mjs            # Static server + read-only WS proxy (:3400)
├── docs/
│   └── screenshot.png
└── package.json             # npm workspaces
```

## 📄 License

Private repository. © 2026.
