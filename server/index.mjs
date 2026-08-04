/**
 * Pixel Agents — Gateway v4 WebSocket Proxy
 *
 * Responsibilities:
 *  1. Serve the built React client (dist/) under /pixel-agents/
 *  2. Accept browser WS connections at /pixel-agents/ws
 *  3. Proxy to OpenClaw Gateway (127.0.0.1:18789) with server-side token injection
 *  4. Enforce READ-ONLY: method allowlist + operator.read scope only
 *
 * Browser never sees the gateway token. No writes possible.
 */
import express from 'express';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3400;
const GATEWAY_WS = process.env.GATEWAY_WS || 'ws://127.0.0.1:18789';

// ─── Gateway token: *** openclaw.json config only. Never env: env vars are
// visible to every process via /proc/*/environ (argv via ps aux). ───
function readGatewayToken() {
  const candidates = [
    join(homedir(), '.openclaw', 'openclaw.json'),
    process.env.OPENCLAW_HOME ? join(process.env.OPENCLAW_HOME, 'openclaw.json') : null,
    join(__dirname, '../../../../openclaw.json')
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (existsSync(p)) {
        const cfg = JSON.parse(readFileSync(p, 'utf8'));
        if (cfg?.gateway?.auth?.token) return cfg.gateway.auth.token;
      }
    } catch { /* try next */ }
  }
  return null; // No env fallback: token only from the config file
}
const GATEWAY_TOKEN = readGatewayToken();
if (!GATEWAY_TOKEN) {
  console.warn('[pixel-agents] WARNING: no gateway token found; WS proxy will fail auth');
}

// ─── Read-only method allowlist (browser-facing; 'connect' is server-only) ───
const ALLOWED_METHODS = new Set([
  'agents.list',
  'sessions.list',
  'sessions.subscribe',
  'sessions.unsubscribe',
  'health',
  'status',
  'models.list',
  'usage.status',
  'usage.cost',
  'system-presence',
  'gateway.identity.get'
]);

// ─── App + HTTP server ───
const app = express();
const server = createServer(app);

// Security headers (defense in depth; CSP blocks injected scripts)
app.use((_req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.removeHeader('X-Powered-By');
  next();
});

// Static client (production build)
const distDir = join(__dirname, '../client/dist');
app.use('/pixel-agents', express.static(distDir, { index: 'index.html' }));
app.get('/pixel-agents/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));

// SPA fallback for the base path (generic 503: no internal build paths leaked)
app.get('/pixel-agents/*', (_req, res) => {
  const index = join(distDir, 'index.html');
  if (existsSync(index)) res.sendFile(index);
  else res.status(503).send('Service temporarily unavailable');
});

// ─── Browser-facing WebSocket server ───
const wss = new WebSocketServer({ noServer: true });

// Origin allowlist: localhost dev + same-origin. Additional trusted origins
// (e.g. a public tunnel host) can be added via ALLOWED_ORIGIN_SUFFIXES
// (comma-separated hostname suffixes, e.g. ".example.com").
function isTrustedOrigin(origin) {
  if (!origin) return true; // non-browser clients (curl/ws CLI) have no Origin header
  const extraSuffixes = (process.env.ALLOWED_ORIGIN_SUFFIXES || '')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  try {
    const u = new URL(origin);
    const host = u.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1'
      || extraSuffixes.some((s) => host.endsWith(s));
  } catch {
    return false;
  }
}

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/pixel-agents/ws' && url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  // Reject cross-site WebSocket hijacking (CSWSH)
  if (!isTrustedOrigin(req.headers.origin)) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

// ─── Gateway connection (single upstream, multiplexed) ───
let gw = null;        // gateway WebSocket
let gwQueue = [];     // frames queued while connecting
let nextId = 1;
const pending = new Map();  // requestId -> {resolve, reject, timer}
const listeners = new Set(); // browser sockets

function connectGateway() {
  console.log('[pixel-agents] connecting to gateway', GATEWAY_WS);
  const ws = new WebSocket(GATEWAY_WS);

  ws.on('open', () => {
    console.log('[pixel-agents] gateway socket open; waiting for connect.challenge');
    gw = ws;
    // Handshake: gateway sends connect.challenge first, then we reply with connect
  });

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch { return; }

    // Handle pre-connect challenge
    if (msg.type === 'event' && msg.event === 'connect.challenge') {
      const { nonce, ts } = msg.payload || {};
      console.log('[pixel-agents] connect.challenge received, nonce:', nonce);
      const connectFrame = {
        type: 'req',
        id: String(nextId++),
        method: 'connect',
        params: {
          minProtocol: 4,
          maxProtocol: 4,
          client: {
            id: 'gateway-client',
            version: '1.0.0',
            platform: 'linux',
            mode: 'backend'
          },
          role: 'operator',
          scopes: ['operator.read'],
          caps: [],
          commands: [],
          permissions: {},
          auth: { token: GATEWAY_TOKEN },
          locale: 'en-US',
          userAgent: 'pixel-agents/1.0.0'
          // device omitted: trusted same-process backend client on loopback
        }
      };
      // Track connect in pending so we can resolve on hello-ok
      pending.set(connectFrame.id, {
        resolve: (res) => {
          const scopes = res?.payload?.auth?.scopes || [];
          console.log('[pixel-agents] hello-ok, scopes:', JSON.stringify(scopes));
          for (const q of gwQueue) sendRaw(q.frame).then(q.resolve, q.reject);
          gwQueue = [];
        },
        reject: (e) => {
          console.error('[pixel-agents] connect handshake failed:', e.message);
          for (const q of gwQueue) q.reject(e);
          gwQueue = [];
        },
        timer: setTimeout(() => {
          pending.delete(connectFrame.id);
          console.error('[pixel-agents] connect handshake TIMEOUT');
        }, 10000)
      });
      if (gw && gw.readyState === WebSocket.OPEN) {
        gw.send(JSON.stringify(connectFrame));
        console.log('[pixel-agents] connect frame sent, id:', connectFrame.id);
      } else {
        console.error('[pixel-agents] cannot send connect: gw not open');
      }
      return;
    }

    if (msg.type === 'res' && msg.id) {
      const p = pending.get(msg.id);
      if (p) {
        clearTimeout(p.timer);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || 'gateway error'));
        else p.resolve(msg);
      }
    } else if (msg.type === 'event') {
      // Broadcast event to all browser sockets
      const payload = JSON.stringify(msg);
      for (const sock of listeners) {
        if (sock.readyState === WebSocket.OPEN) sock.send(payload);
      }
    }
  });

  ws.on('close', () => {
    console.warn('[pixel-agents] gateway connection closed; retrying in 3s');
    gw = null;
    // Reject pending
    for (const [, p] of pending) { clearTimeout(p.timer); p.reject(new Error('gateway disconnected')); }
    pending.clear();
    setTimeout(connectGateway, 3000);
  });

  ws.on('error', (e) => {
    console.error('[pixel-agents] gateway ws error:', e.message);
  });
}

function sendRaw(frame) {
  return new Promise((resolve, reject) => {
    if (!gw || gw.readyState !== WebSocket.OPEN) {
      // Queue until connected
      gwQueue.push({ frame, resolve, reject });
      return;
    }
    const id = frame.id;
    if (id && frame.method !== 'connect') {
      pending.set(id, { resolve, reject, timer: setTimeout(() => {
        pending.delete(id);
        reject(new Error('gateway timeout for ' + frame.method));
      }, 15000) });
    }
    gw.send(JSON.stringify(frame));
  });
}

/**
 * Relay a browser request to the gateway.
 * Enforces: method must be in allowlist; id must be a string; generic errors
 * (gateway error text is never forwarded verbatim — may contain internal info).
 */
function relay(sock, frame) {
  if (!frame || frame.type !== 'req') return;
  const method = frame.method;
  if (!ALLOWED_METHODS.has(method)) {
    sock.send(JSON.stringify({
      type: 'res',
      id: frame.id ?? String(nextId++),
      error: { code: 'FORBIDDEN', message: 'method not allowed (read-only viewer)' }
    }));
    return;
  }
  // Ensure string id (protocol v4 requirement)
  const id = String(frame.id ?? nextId++);
  sendRaw({ ...frame, id }).then((res) => {
    if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(res));
  }).catch(() => {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify({ type: 'res', id, error: { code: 'ERROR', message: 'gateway request failed' } }));
    }
  });
}

// ─── Connection hardening: per-IP rate limit + max frame size ───
const MAX_CONNS_PER_IP = 8;
const MAX_FRAME_BYTES = 64 * 1024; // 64 KB
const ipCounts = new Map();

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

wss.on('connection', (sock, req) => {
  const ip = clientIp(req);
  const count = (ipCounts.get(ip) || 0) + 1;
  if (count > MAX_CONNS_PER_IP) {
    console.warn(`[pixel-agents] connection limit exceeded for ${ip}; rejecting`);
    sock.close(1008, 'too many connections');
    return;
  }
  ipCounts.set(ip, count);
  console.log('[pixel-agents] browser connected');
  listeners.add(sock);

  sock.on('message', (data) => {
    if (data.length > MAX_FRAME_BYTES) {
      sock.close(1009, 'frame too large');
      return;
    }
    let frame;
    try { frame = JSON.parse(data.toString()); } catch { return; }
    relay(sock, frame);
  });

  const drop = () => {
    listeners.delete(sock);
    const n = (ipCounts.get(ip) || 1) - 1;
    if (n <= 0) ipCounts.delete(ip); else ipCounts.set(ip, n);
  };
  sock.on('close', drop);
  sock.on('error', drop);

  // Send initial hello (no internal URLs/ports exposed)
  sock.send(JSON.stringify({
    type: 'event',
    event: 'pixel-agents.hello',
    payload: { readOnly: true, ts: Date.now() }
  }));
});

// ─── Start ───
connectGateway();
// Bind loopback only: the Cloudflare tunnel (same host) reaches it via localhost.
// 0.0.0.0 would expose the proxy to every container/host on the network.
server.listen(PORT, '127.0.0.1', () => {
  console.log(`[pixel-agents] proxy listening on http://127.0.0.1:${PORT}`);
  console.log(`[pixel-agents] static: ${distDir}`);
});
