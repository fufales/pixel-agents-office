/**
 * Canvas 2D office engine.
 * Renders: floor, walls, desks, decorations, characters (animated), thought bubbles.
 * Read-only visualization — no input handling beyond click-to-select.
 */
import { useOfficeStore, OfficeAgent, AgentActivity } from '../store/officeStore';
import { getSpriteFrame, CharState, SPRITE_RENDER, CHARACTER_PALETTES } from './sprites';

// ─── Layout constants (tile = 64px) ─────────────────────────────────────────
export const TILE = 64;
export const OFFICE_W = 1280;   // logical width
export const OFFICE_H = 720;    // logical height

export interface Desk {
  index: number;
  x: number; // tile coords
  y: number;
  agentId: string | null;
}

// Desk positions (rows of 4), coffee/water/plants
const DESK_POSITIONS = [
  { x: 1.5, y: 3.5 }, { x: 4.5, y: 3.5 }, { x: 7.5, y: 3.5 }, { x: 10.5, y: 3.5 },
  { x: 1.5, y: 7.5 }, { x: 4.5, y: 7.5 }, { x: 7.5, y: 7.5 }, { x: 10.5, y: 7.5 },
];

const COFFEE = { x: 13.2, y: 4.5 };
const WATER = { x: 13.2, y: 7.5 };
const PLANT1 = { x: 13.2, y: 2.2 };
const PLANT2 = { x: 0.6, y: 10.2 };
const SERVER = { x: 12.6, y: 10.0 };

export interface Bubble {
  agentId: string;
  type: NonNullable<AgentActivity['bubbleType']>;
  text: string;
  createdAt: number;
  ttl: number;
  floatOffset: number;
}

interface CharacterAnim {
  agentId: string;
  x: number; y: number;        // pixel pos (feet center)
  targetX: number; targetY: number;
  state: CharState;
  frame: number;
  frameTimer: number;
  walking: boolean;
  bubble: Bubble | null;
  bubbleStack: Bubble[];
  sitBlink: number;
  roaming: boolean;            // walking to/from a break spot
}

export class OfficeEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private last = 0;
  private time = 0;
  private chars = new Map<string, CharacterAnim>();
  private officeCanvas: HTMLCanvasElement | null = null;
  private destroyed = false;
  private desks: Desk[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
    this.resize();
    this.buildDesks();
    window.addEventListener('resize', this.resize);
    canvas.addEventListener('click', this.onClick);
  }

  private resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.canvas.width = w * dpr;
    this.canvas.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  private buildDesks() {
    this.desks = DESK_POSITIONS.map((p, i) => ({
      index: i, x: p.x, y: p.y, agentId: null,
    }));
  }

  private onClick = (e: MouseEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const scale = this.viewScale();
    const ox = (this.canvas.clientWidth - OFFICE_W * scale) / 2;
    const oy = (this.canvas.clientHeight - OFFICE_H * scale) / 2;
    // Hit test characters
    for (const ch of this.chars.values()) {
      const cx = ox + ch.x * scale;
      const cy = oy + ch.y * scale;
      if (Math.abs(mx - cx) < 40 * scale && Math.abs(my - cy) < 50 * scale) {
        useOfficeStore.getState().selectAgent(ch.agentId);
        return;
      }
    }
    useOfficeStore.getState().selectAgent(null);
  };

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    this.canvas.removeEventListener('click', this.onClick);
  }

  start() {
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.destroyed) return;
      const dt = Math.min((now - this.last) / 1000, 0.05);
      this.last = now;
      this.time += dt;
      this.update(dt);
      this.render();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Seat position (front of desk, facing the monitor) in pixels */
  private seatPos(desk: Desk): { x: number; y: number } {
    return { x: (desk.x + 0.6) * TILE, y: (desk.y + 1.45) * TILE };
  }

  // ── Update ────────────────────────────────────────────────────────────────
  private update(dt: number) {
    const store = useOfficeStore.getState();
    const agents = Object.values(store.agents);

    // Map agent -> desk
    for (const d of this.desks) d.agentId = null;
    for (const a of agents) {
      const d = this.desks[a.desk % this.desks.length];
      if (d) d.agentId = a.id;
    }

    // Ensure a character exists for every agent
    for (const a of agents) {
      let ch = this.chars.get(a.id);
      if (!ch) {
        const desk = this.desks[a.desk % this.desks.length];
        const seat = this.seatPos(desk);
        ch = {
          agentId: a.id, x: seat.x, y: seat.y, targetX: seat.x, targetY: seat.y,
          state: 'sit', frame: 0, frameTimer: 0, walking: false,
          bubble: null, bubbleStack: [], sitBlink: Math.random() * 3, roaming: false,
        };
        this.chars.set(a.id, ch);
      }
      this.updateCharacter(ch, a, dt);
    }

    // Remove characters whose agent disappeared
    for (const [id, ch] of this.chars) {
      if (!store.agents[id]) this.chars.delete(id);
    }

    // Ambient wandering: idle agents occasionally walk to coffee/water
    if (Math.random() < 0.004) {
      const idle = agents.filter((a) => a.state === 'idle');
      if (idle.length) {
        const a = idle[Math.floor(Math.random() * idle.length)];
        const ch = this.chars.get(a.id);
        if (ch && !ch.walking) {
          const spot = [COFFEE, WATER, PLANT1][Math.floor(Math.random() * 3)];
          ch.targetX = spot.x * TILE;
          ch.targetY = spot.y * TILE;
          ch.walking = true;
          ch.roaming = true;
        }
      }
    }
  }

  private updateCharacter(ch: CharacterAnim, a: OfficeAgent, dt: number) {
    ch.frameTimer += dt;

    // Walking movement
    if (ch.walking) {
      const dx = ch.targetX - ch.x;
      const dy = ch.targetY - ch.y;
      const dist = Math.hypot(dx, dy);
      const speed = 120; // px/s
      if (dist < 4) {
        ch.walking = false;
        if (ch.roaming) {
          // arrived at break spot -> go back to seat
          ch.roaming = false;
          const desk = this.desks[a.desk % this.desks.length];
          const seat = this.seatPos(desk);
          ch.targetX = seat.x;
          ch.targetY = seat.y;
          ch.walking = true;
        } else {
          ch.state = 'sit';
        }
      } else {
        ch.x += (dx / dist) * speed * dt;
        ch.y += (dy / dist) * speed * dt;
        ch.state = 'walk';
        if (ch.frameTimer > 0.15) { ch.frameTimer = 0; ch.frame++; }
      }
    } else {
      // State from activity — sitting at the desk facing the monitor
      const act = a.activity;
      if (a.state === 'waiting') {
        ch.state = 'think';
      } else if (act?.bubbleType === 'tool') {
        ch.state = 'type';      // typing away at the keyboard (back view)
      } else if (act?.bubbleType === 'thinking') {
        ch.state = 'think';     // pondering (back view, head tilted)
      } else if (act?.bubbleType === 'result' || act?.bubbleType === 'error') {
        ch.state = 'sit';
      } else {
        ch.state = 'sit';
      }
      // Animate frames
      if (ch.state === 'type' || ch.state === 'think') {
        if (ch.frameTimer > 0.35) { ch.frameTimer = 0; ch.frame++; }
      } else if (ch.state === 'idle') {
        if (ch.frameTimer > 0.5) { ch.frameTimer = 0; ch.frame++; }
      }
    }

    // Bubble management
    this.updateBubbles(ch, a, dt);
  }

  private updateBubbles(ch: CharacterAnim, a: OfficeAgent, dt: number) {
    const act = a.activity;
    // Create/replace bubble from activity
    if (act && act.bubbleType && act.text) {
      const want = `${act.bubbleType}:${act.text}`;
      if (!ch.bubble || ch.bubble.text !== act.text) {
        ch.bubble = {
          agentId: a.id,
          type: act.bubbleType,
          text: act.text,
          createdAt: Date.now(),
          ttl: act.bubbleType === 'error' ? 5000 : act.bubbleType === 'result' ? 3000 : 8000,
          floatOffset: Math.random() * 6.28,
        };
      }
    } else if (!act) {
      // Fade out stale bubble
      if (ch.bubble && Date.now() - ch.bubble.createdAt > 2500) {
        // Keep idle thoughts occasionally
        if (Math.random() < 0.003) {
          const quips = ['☕ coffee...', '💭 hmm...', '📋 backlog', '🖥️ commit?', '🧠 thinking', '☕ more coffee'];
          ch.bubble = {
            agentId: a.id, type: 'idle', text: quips[Math.floor(Math.random() * quips.length)],
            createdAt: Date.now(), ttl: 3500, floatOffset: Math.random() * 6.28,
          };
        } else {
          ch.bubble = null;
        }
      }
    }
    // Expire by TTL
    if (ch.bubble && Date.now() - ch.bubble.createdAt > ch.bubble.ttl) {
      ch.bubble = null;
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────
  private viewScale(): number {
    return Math.min(
      (this.canvas.clientWidth || 1) / OFFICE_W,
      (this.canvas.clientHeight || 1) / OFFICE_H,
    ) * 0.98;
  }

  private render() {
    const { ctx, canvas } = this;
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, w, h);

    const scale = this.viewScale();
    const ox = (w - OFFICE_W * scale) / 2;
    const oy = (h - OFFICE_H * scale) / 2;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    this.drawOffice();
    this.drawCharacters();
    this.drawBubbles();
    this.drawForeground();

    ctx.restore();

    // HUD-ish status strip
    this.drawStatusStrip(w);
  }

  private drawOffice() {
    const { ctx } = this;
    if (!this.officeCanvas) this.officeCanvas = this.buildOfficeCanvas();
    ctx.drawImage(this.officeCanvas, 0, 0);
  }

  /** Pre-render static office to an offscreen canvas (drawn once) */
  private buildOfficeCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = OFFICE_W;
    c.height = OFFICE_H;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;

    // Floor
    g.fillStyle = '#2a2d3a';
    g.fillRect(0, 0, OFFICE_W, OFFICE_H);
    const tileColors = ['#33364a', '#303345'];
    for (let ty = 0; ty < OFFICE_H / TILE; ty++) {
      for (let tx = 0; tx < OFFICE_W / TILE; tx++) {
        g.fillStyle = tileColors[(tx + ty) % 2];
        g.fillRect(tx * TILE, ty * TILE, TILE, TILE);
        g.strokeStyle = 'rgba(0,0,0,0.15)';
        g.strokeRect(tx * TILE + 0.5, ty * TILE + 0.5, TILE, TILE);
      }
    }
    // Carpet under desks area
    g.fillStyle = 'rgba(60, 60, 90, 0.35)';
    g.fillRect(TILE, TILE * 2.2, TILE * 11.4, TILE * 7.6);

    // Walls (top + left + right)
    g.fillStyle = '#3d4258';
    g.fillRect(0, 0, OFFICE_W, 0.6 * TILE);            // top wall
    g.fillRect(0, 0, 0.6 * TILE, OFFICE_H);            // left wall
    g.fillRect(OFFICE_W - 0.6 * TILE, 0, 0.6 * TILE, OFFICE_H); // right wall
    // Wall trim
    g.fillStyle = '#4a5068';
    g.fillRect(0, 0.6 * TILE - 6, OFFICE_W, 6);

    // Windows on top wall (day/night tint)
    const hour = new Date().getHours();
    const isNight = hour < 7 || hour >= 19;
    const sky = isNight ? '#1a2340' : '#7fb4e8';
    for (let i = 0; i < 5; i++) {
      const wx = TILE * (0.9 + i * 2.5);
      g.fillStyle = sky;
      g.fillRect(wx, 8, TILE * 1.2, TILE * 0.45);
      g.strokeStyle = '#5a6078';
      g.lineWidth = 3;
      g.strokeRect(wx, 8, TILE * 1.2, TILE * 0.45);
      // cross bars
      g.beginPath();
      g.moveTo(wx + TILE * 0.6, 8); g.lineTo(wx + TILE * 0.6, 8 + TILE * 0.45);
      g.moveTo(wx, 8 + TILE * 0.22); g.lineTo(wx + TILE * 1.2, 8 + TILE * 0.22);
      g.stroke();
    }

    // Desks
    for (const d of this.desks) {
      this.drawDesk(g, d);
    }

    // Coffee machine
    this.drawCoffee(g);
    // Water cooler
    this.drawWater(g);
    // Plants
    this.drawPlant(g, PLANT1.x * TILE, PLANT1.y * TILE);
    this.drawPlant(g, PLANT2.x * TILE, PLANT2.y * TILE);
    // Server rack
    this.drawServer(g);

    // Wall clock
    g.fillStyle = '#222';
    g.beginPath();
    g.arc(OFFICE_W - TILE * 1.3, 0.38 * TILE, 16, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#888';
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = '#fff';
    g.font = 'bold 12px monospace';
    g.textAlign = 'center';
    const now = new Date();
    g.fillText(`${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`, OFFICE_W - TILE * 1.3, 0.38 * TILE + 4);

    // Door (bottom-left)
    g.fillStyle = '#5a4632';
    g.fillRect(TILE * 0.8, OFFICE_H - TILE * 0.55, TILE * 1.2, TILE * 0.55);
    g.fillStyle = '#8a6f4d';
    g.fillRect(TILE * 0.8, OFFICE_H - TILE * 0.55, TILE * 0.2, TILE * 0.55);

    return c;
  }

  private drawDesk(g: CanvasRenderingContext2D, d: Desk) {
    const x = d.x * TILE;
    const y = d.y * TILE;
    // Desk top
    g.fillStyle = '#6b4f35';
    g.fillRect(x, y, TILE * 1.6, TILE * 0.9);
    g.fillStyle = '#7d5e40';
    g.fillRect(x + 4, y + 4, TILE * 1.6 - 8, TILE * 0.9 - 8);
    // Desk legs
    g.fillStyle = '#4a3524';
    g.fillRect(x + 6, y + TILE * 0.9, 10, TILE * 0.35);
    g.fillRect(x + TILE * 1.6 - 16, y + TILE * 0.9, 10, TILE * 0.35);

    // Monitor (with glow when agent busy) — faces DOWN toward the seated agent
    const agent = d.agentId ? useOfficeStore.getState().agents[d.agentId] : null;
    const busy = agent?.state === 'working' || agent?.state === 'thinking';
    g.fillStyle = '#1c1c28';
    g.fillRect(x + TILE * 0.35, y + 10, TILE * 0.9, TILE * 0.5);
    g.fillStyle = busy ? '#3df09b' : '#3b82f6';
    g.fillRect(x + TILE * 0.35 + 5, y + 15, TILE * 0.9 - 10, TILE * 0.4 - 5);
    if (busy) {
      g.shadowColor = '#3df09b';
      g.shadowBlur = 12;
      g.fillRect(x + TILE * 0.35 + 5, y + 15, TILE * 0.9 - 10, TILE * 0.4 - 5);
      g.shadowBlur = 0;
    }
    // Monitor stand
    g.fillStyle = '#444';
    g.fillRect(x + TILE * 0.75, y + TILE * 0.5 + 4, 8, 12);
    g.fillRect(x + TILE * 0.55, y + TILE * 0.5 + 14, TILE * 0.5, 6);
    // Keyboard at the near edge of the desk (where the agent's hands are)
    g.fillStyle = '#333';
    g.fillRect(x + TILE * 0.35, y + TILE * 0.9 - 16, TILE * 0.9, 11);
    // Desk name plate
    g.fillStyle = '#222';
    g.fillRect(x + 6, y + 6, 90, 16);
    g.fillStyle = '#8ecbff';
    g.font = 'bold 11px "Press Start 2P", monospace';
    g.textAlign = 'left';
    if (agent) g.fillText(agent.name.slice(0, 10), x + 12, y + 18);
    else g.fillText('—', x + 12, y + 18);

    // Status LED
    if (agent) {
      const ledColor = agent.state === 'working' ? '#3df09b'
        : agent.state === 'thinking' ? '#f5d442'
        : agent.state === 'waiting' ? '#f97316'
        : agent.state === 'error' ? '#ef4444' : '#5a6078';
      g.fillStyle = ledColor;
      g.beginPath();
      g.arc(x + TILE * 1.45, y + 8, 5, 0, Math.PI * 2);
      g.fill();
      if (agent.state === 'working') {
        g.shadowColor = ledColor; g.shadowBlur = 10; g.fill(); g.shadowBlur = 0;
      }
    }

    // Chair in front of the desk (where the agent sits, facing the monitor)
    const seatX = x + TILE * 0.6;
    const seatY = y + TILE * 1.18;
    g.fillStyle = '#3a3f52';
    g.fillRect(seatX - 12, seatY, 24, 22);          // seat cushion
    g.fillStyle = '#4a5068';
    g.fillRect(seatX - 12, seatY - 4, 24, 8);       // backrest
    g.fillStyle = '#333';
    g.fillRect(seatX - 15, seatY + 18, 6, 12);      // legs
    g.fillRect(seatX + 9, seatY + 18, 6, 12);
  }

  private drawCoffee(g: CanvasRenderingContext2D) {
    const x = COFFEE.x * TILE, y = COFFEE.y * TILE;
    g.fillStyle = '#333';
    g.fillRect(x, y, TILE * 0.9, TILE * 0.9);
    g.fillStyle = '#555';
    g.fillRect(x + 4, y - 8, TILE * 0.9 - 8, 10);
    // cup + steam
    g.fillStyle = '#e8e8e8';
    g.fillRect(x + 12, y + 14, 22, 18);
    g.fillStyle = '#6b4226';
    g.fillRect(x + 14, y + 16, 18, 12);
    // steam particles animated via alpha
    const t = this.time;
    for (let i = 0; i < 3; i++) {
      const sy = y + 8 - ((t * 12 + i * 14) % 28);
      const sx = x + 20 + Math.sin(t * 2 + i) * 6;
      if (sy > y - 20) {
        g.globalAlpha = 0.5 * (1 - (y + 8 - sy) / 40);
        g.fillStyle = '#ddd';
        g.fillRect(sx, sy, 4, 4);
      }
    }
    g.globalAlpha = 1;
    // label
    g.fillStyle = '#0e9f8a';
    g.fillRect(x + 6, y + 4, 8, 8);
    g.fillStyle = '#fff';
    g.font = '8px monospace';
    g.fillText('☕', x + 14, y + 34);
  }

  private drawWater(g: CanvasRenderingContext2D) {
    const x = WATER.x * TILE, y = WATER.y * TILE;
    g.fillStyle = '#4a6fa5';
    g.fillRect(x + 14, y, 30, TILE * 0.9);
    g.fillStyle = '#7fb4e8';
    g.fillRect(x + 18, y + 6, 22, TILE * 0.9 - 10);
    g.fillStyle = '#2e4a70';
    g.fillRect(x + 20, y + 10, 18, 10);
    g.fillStyle = '#666';
    g.fillRect(x + 6, y + TILE * 0.9, 46, 10);
    g.fillStyle = '#eee';
    g.font = '10px monospace';
    g.fillText('💧', x + 18, y + TILE * 0.9 - 14);
  }

  private drawPlant(g: CanvasRenderingContext2D, x: number, y: number) {
    // pot
    g.fillStyle = '#8a5a3a';
    g.fillRect(x + 14, y + 40, 36, 24);
    g.fillStyle = '#a06a44';
    g.fillRect(x + 10, y + 36, 44, 8);
    // leaves (sway)
    const sway = Math.sin(this.time * 1.5 + x) * 2;
    g.fillStyle = '#2f8f4a';
    for (let i = 0; i < 5; i++) {
      const lx = x + 22 + i * 8;
      const ly = y + 34 - (i % 3) * 6;
      g.fillRect(lx + sway, ly, 7, 16);
      g.fillStyle = i % 2 ? '#3aa85a' : '#2f8f4a';
    }
    g.fillStyle = '#2f8f4a';
    g.fillRect(x + 24 + sway, y + 14, 16, 24);
  }

  private drawServer(g: CanvasRenderingContext2D) {
    const x = SERVER.x * TILE, y = SERVER.y * TILE;
    g.fillStyle = '#1a1a24';
    g.fillRect(x, y, TILE * 1.5, TILE * 1.2);
    // rack slots
    for (let i = 0; i < 5; i++) {
      g.fillStyle = '#26263a';
      g.fillRect(x + 6, y + 6 + i * 16, TILE * 1.5 - 12, 10);
      // blinking LEDs
      const blink = Math.sin(this.time * 3 + i * 1.7) > 0;
      g.fillStyle = blink ? '#3df09b' : '#1d5c3a';
      g.fillRect(x + TILE * 1.5 - 18, y + 8 + i * 16, 6, 6);
    }
    g.fillStyle = '#7fb4e8';
    g.font = '10px "Press Start 2P", monospace';
    g.fillText('GATEWAY', x + 14, y + TILE * 1.2 + 16);
  }

  // ── Characters ────────────────────────────────────────────────────────────
  private drawCharacters() {
    const { ctx } = this;
    const chars = [...this.chars.values()].sort((a, b) => a.y - b.y);
    for (const ch of chars) {
      const agent = useOfficeStore.getState().agents[ch.agentId];
      if (!agent) continue;
      const palette = agent.palette;
      const sprite = getSpriteFrame(palette, ch.state, ch.frame);
      const px = ch.x - SPRITE_RENDER / 2;
      const py = ch.y - SPRITE_RENDER + 8; // feet anchor
      ctx.drawImage(sprite, px, py);

      // selection highlight
      const sel = useOfficeStore.getState().selectedAgent;
      if (sel === ch.agentId) {
        ctx.strokeStyle = '#3df09b';
        ctx.lineWidth = 2;
        ctx.strokeRect(px - 3, py - 3, SPRITE_RENDER + 6, SPRITE_RENDER + 6);
      }
    }
  }

  private drawBubbles() {
    const { ctx } = this;
    for (const ch of this.chars.values()) {
      if (!ch.bubble) continue;
      const agent = useOfficeStore.getState().agents[ch.agentId];
      const bubble = ch.bubble;

      const age = Date.now() - bubble.createdAt;
      const fadeIn = Math.min(age / 180, 1);
      const fadeOut = Math.max(0, Math.min(1, (bubble.ttl - age) / 250));
      const alpha = Math.min(fadeIn, fadeOut);

      const bob = Math.sin(this.time * 2 + bubble.floatOffset) * 3;
      const bx = ch.x;
      const by = ch.y - SPRITE_RENDER - 10 + bob;

      // measure
      ctx.font = '11px Inter, sans-serif';
      const tw = ctx.measureText(bubble.text).width;
      const bw = Math.max(tw + 28, 96);
      const bh = 30;

      ctx.save();
      ctx.globalAlpha = alpha;

      if (bubble.type === 'thinking' || bubble.type === 'idle') {
        // thought cloud: rounded pill + tail circles
        this.roundRect(ctx, bx - bw / 2, by - bh, bw, bh, 12);
        ctx.fillStyle = 'rgba(20, 22, 34, 0.92)';
        ctx.fill();
        ctx.strokeStyle = '#8b5cf6';
        ctx.lineWidth = 2;
        ctx.stroke();
        // tail circles
        ctx.fillStyle = 'rgba(20, 22, 34, 0.92)';
        ctx.beginPath();
        ctx.arc(bx - 10, by + bh - 2, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(bx - 2, by + bh + 7, 3.5, 0, Math.PI * 2);
        ctx.fill();
        // pulsing dots
        for (let i = 0; i < 3; i++) {
          const pulse = 0.4 + 0.6 * Math.abs(Math.sin(this.time * 3 + i * 1.2));
          ctx.globalAlpha = alpha * pulse;
          ctx.fillStyle = '#c4b5fd';
          ctx.beginPath();
          ctx.arc(bx - bw / 2 + 14 + i * 14, by - bh / 2 + 6, 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(bubble.text, bx, by - bh / 2 + 17);
      } else {
        // tool/result/error bubble: rectangle with small stem
        this.roundRect(ctx, bx - bw / 2, by - bh, bw, bh, 6);
        const bg = bubble.type === 'error' ? 'rgba(120, 30, 34, 0.92)'
          : bubble.type === 'result' ? 'rgba(20, 70, 40, 0.92)'
          : 'rgba(18, 24, 40, 0.92)';
        ctx.fillStyle = bg;
        ctx.fill();
        const border = bubble.type === 'error' ? '#ef4444'
          : bubble.type === 'result' ? '#3df09b' : '#3b82f6';
        ctx.strokeStyle = border;
        ctx.lineWidth = 2;
        ctx.stroke();
        // stem
        ctx.beginPath();
        ctx.moveTo(bx - 5, by + bh - 2);
        ctx.lineTo(bx + 5, by + bh - 2);
        ctx.lineTo(bx, by + bh + 8);
        ctx.closePath();
        ctx.fillStyle = bg;
        ctx.fill();
        ctx.strokeStyle = border;
        ctx.stroke();
        // text
        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '11px Inter, sans-serif';
        ctx.fillText(bubble.text, bx, by - bh / 2 + 1);
      }
      ctx.restore();
    }
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  private drawForeground() {
    // subtle vignette
    const { ctx, canvas } = this;
    const grad = ctx.createRadialGradient(
      OFFICE_W / 2, OFFICE_H / 2, OFFICE_H * 0.4,
      OFFICE_W / 2, OFFICE_H / 2, OFFICE_H * 0.95,
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, OFFICE_W, OFFICE_H);
  }

  private drawStatusStrip(w: number) {
    const { ctx } = this;
    const store = useOfficeStore.getState();
    const agents = Object.values(store.agents);
    const active = agents.filter((a) => a.state !== 'idle').length;
    ctx.fillStyle = 'rgba(13, 17, 23, 0.85)';
    ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = '#8b949e';
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'left';
    const status = store.connection === 'open' ? '● LIVE' : store.connection === 'connecting' ? '◌ CONNECTING' : '○ OFFLINE';
    ctx.fillStyle = store.connection === 'open' ? '#3df09b' : '#f5d442';
    ctx.fillText(status, 12, 22);
    ctx.fillStyle = '#8b949e';
    ctx.fillText(`  ${agents.length} agents · ${active} busy · ${store.totalTokens.toLocaleString()} tokens`, 90, 22);
    ctx.textAlign = 'right';
    ctx.fillText('READ-ONLY', w - 12, 22);
  }
}
