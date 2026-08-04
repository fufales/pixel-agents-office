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
const WINDOW_SPOT = { x: 5.5, y: 0.45 };
const MEETING_CIRCLE = { x: OFFICE_W / 2, y: OFFICE_H - TILE * 2.4 };
const SERVER = { x: 12.6, y: 10.0 };

// Gathering emoji pool (social/office vibes)
const GATHER_EMOJIS = ['🤝', '💬', '😂', '🔥', '🚀', '💡', '☕', '🎉', '🤔', '👀', '👍', '🙌', '🗣️', '💭', '✨', '🫡', '😎', '🧠', '⚡', '🙃'];

// Add random offset to avoid agents stacking on the same spot
function jitter(base: number, amount = 20): number {
  return base + (Math.random() - 0.5) * amount * 2;
}

// Entrance (bottom-left, near the door — aligned with new door position)
const ENTRANCE = { x: 1.2 * TILE, y: 10.4 * TILE };
// Exit: just past the door, outside the office — characters vanish here
const EXIT = { x: 0.4 * TILE, y: 10.9 * TILE };

// Bubble max width = desk pixel width (TILE * 1.6)
const DESK_PX_WIDTH = TILE * 1.6; // ~102.4px — bubbles must not exceed this

// Minimum idle time before agent can roam/gather/converse (ms)
const MIN_IDLE_MS = 8_000; // 8 seconds after work — office feels alive

// Idle time before an agent walks out of the office (can come back on new work)
const IDLE_EXIT_MS = 60_000; // 60s idle → leave; tunable

// Watchdog cadence: full self-heal sweep every N seconds
const WATCHDOG_EVERY_MS = 5_000;

// Stuck-walking threshold: if a walk makes no progress for this long, force-reset
const WALK_STUCK_MS = 15_000;

// Overflow standing positions near a desk (slot 1 = left, slot 2 = right)
const OVERFLOW_OFFSETS = [
  { dx: -30, dy: -6 },   // slot 1: left of the seated agent
  { dx: 30, dy: -6 },    // slot 2: right of the seated agent
  { dx: -30, dy: -52 },  // slot 3: behind-left (standing near desk edge)
  { dx: 30, dy: -52 },   // slot 4: behind-right
];

// Chat emoji pool (office/tech-appropriate)
const CHAT_EMOJIS = ['👋', '💬', '🤔', '😂', '🫡', '🤝', '💡', '🔥', '☕', '✅', '🚀', '🐛', '💻', '🎉', '😎', '🧠', '👀', '⚡', '🗿', '🙃'];

// Break spot activity config: state per spot + linger duration range
const BREAK_ACTIVITY: Record<string, { state: CharState; lingerMin: number; lingerMax: number }> = {
  coffee:   { state: 'drink',   lingerMin: 12, lingerMax: 28 },
  water:    { state: 'water',   lingerMin: 8,  lingerMax: 18 },
  plant:    { state: 'look',    lingerMin: 10, lingerMax: 22 },
  window:   { state: 'look',    lingerMin: 8,  lingerMax: 18 },
  stretch:  { state: 'stand',   lingerMin: 5,  lingerMax: 15 },
  pace:     { state: 'walk',    lingerMin: 10, lingerMax: 22 },
  visit:    { state: 'chat',    lingerMin: 5,  lingerMax: 12 },
};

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
  breakSpot: string | null;    // 'coffee' | 'water' | 'plant' | 'window' | 'stretch' | 'pace' | 'visit'
  linger: number;              // seconds remaining at break spot (0 = not lingering)
  idleSince: number;           // timestamp when agent last became idle (for 60s cooldown)
  paceWaypoints: { x: number; y: number }[]; // multi-stop pace break
  paceWpIdx: number;           // current waypoint index
  fidgetTimer: number;         // countdown to next desk fidget
  arriving: boolean;           // walked in from entrance, still on the way
  slot: number;                // 0 = seated, 1+ = overflow standing
  deskIdx: number;             // desk index assigned
  mirror: boolean;             // flip sprite horizontally (facing left)
  conversation: string | null; // partner agentId
  convStep: number;
  convTimer: number;
  convCooldown: number;        // seconds until eligible to chat again
  convEmojis: string[];        // queued emoji exchanges
  gathering: boolean;          // in a multi-agent circle gathering
  gatherSlot: number;          // position in the circle (0..N-1)
  gatherLeader: boolean;       // started the gathering
  gatherTimer: number;         // countdown to next emoji turn
  gatherStep: number;          // current round
  gatherEmoji: string;         // my emoji for this round
  departing: boolean;          // walking out the door (lifecycle exit)
  _walkStartedAt: number;      // timestamp when the current walk began (watchdog)
  _lastForcedAction: number;   // timestamp of last forced idle action (watchdog)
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
  private convScanTimer = 0;
  private gatherScanTimer = 0;
  private roamTimer = 0;
  private monitorScroll = 0;
  private watchdogTimer = 0;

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

  /** Debug snapshot for E2E tests: exact character positions + lifecycle. */
  debugSnapshot() {
    const store = useOfficeStore.getState();
    return [...this.chars.values()].map((ch) => ({
      agentId: ch.agentId,
      x: Math.round(ch.x), y: Math.round(ch.y),
      deskIdx: ch.deskIdx, slot: ch.slot,
      state: ch.state, walking: ch.walking,
      arriving: ch.arriving, departing: ch.departing,
      presence: store.agents[ch.agentId]?.presence,
      principal: !!store.agents[ch.agentId]?.principal,
    }));
  }

  /** Seat position (front of desk, facing the monitor) in pixels */
  private seatPos(desk: Desk): { x: number; y: number } {
    return { x: (desk.x + 0.6) * TILE, y: (desk.y + 1.45) * TILE };
  }

  /** Position for a given slot at a desk (0 = seated, 1+ = overflow standing) */
  private slotPos(desk: Desk, slot: number): { x: number; y: number } {
    if (slot <= 0) return this.seatPos(desk);
    const seat = this.seatPos(desk);
    const off = OVERFLOW_OFFSETS[(slot - 1) % OVERFLOW_OFFSETS.length];
    return { x: seat.x + off.dx, y: seat.y + off.dy };
  }

  // ── Update ────────────────────────────────────────────────────────────────
  private update(dt: number) {
    const store = useOfficeStore.getState();
    // Only agents physically in the office are animated. 'gone' agents are
    // out of the scene (roster only) until new work pulls them back in.
    const agents = Object.values(store.agents).filter((a) => a.presence !== 'gone');

    // Watchdog: self-healing sweep so nobody ever freezes
    this.watchdogTimer -= dt;
    if (this.watchdogTimer <= 0) {
      this.watchdogTimer = WATCHDOG_EVERY_MS / 1000;
      this.watchdogCheck();
    }

    // Assign desks + slots: first 8 agents get their own desk (slot 0 = seated),
    // extra agents become overflow (slot 1+) standing around a desk.
    const slots = this.assignSlots(agents);
    for (const d of this.desks) d.agentId = null;
    for (const a of agents) {
      const s = slots.get(a.id);
      if (s && s.slot === 0) {
        const d = this.desks[s.desk];
        if (d) d.agentId = a.id;
      }
    }

    // Ensure a character exists for every present agent (walks in from the door)
    for (const a of agents) {
      const s = slots.get(a.id);
      if (!s) continue;
      const desk = this.desks[s.desk];
      let ch = this.chars.get(a.id);
      if (!ch) {
        const seat = this.slotPos(desk, s.slot);
        ch = {
          agentId: a.id, x: ENTRANCE.x, y: ENTRANCE.y,
          targetX: seat.x, targetY: seat.y,
          state: 'walk', frame: 0, frameTimer: 0, walking: true,
          bubble: null, bubbleStack: [], sitBlink: Math.random() * 3,
          roaming: false, breakSpot: null, linger: 0,
          idleSince: Date.now(),
          paceWaypoints: [], paceWpIdx: 0,
          fidgetTimer: 5 + Math.random() * 3,
          arriving: true, slot: s.slot, deskIdx: s.desk, mirror: false,
          conversation: null, convStep: 0, convTimer: 0, convCooldown: 0, convEmojis: [],
          gathering: false, gatherSlot: 0, gatherLeader: false, gatherTimer: 0, gatherStep: 0, gatherEmoji: '',
          departing: false, _walkStartedAt: Date.now(), _lastForcedAction: 0,
        };
        this.chars.set(a.id, ch);
      } else {
        // Keep slot updated; if the slot changed (agents joined/left), reposition
        if (ch.slot !== s.slot && !ch.walking && !ch.arriving && !ch.conversation && ch.linger <= 0) {
          ch.slot = s.slot;
          ch.deskIdx = s.desk;
          ch.breakSpot = null;
          const seat = this.slotPos(desk, s.slot);
          this.goTo(ch, seat.x, seat.y);
        } else {
          ch.slot = s.slot;
          ch.deskIdx = s.desk;
        }
      }
      this.updateCharacter(ch, a, dt);
    }

    // Remove characters whose agent disappeared or left the office
    for (const [id, ch] of this.chars) {
      if (!store.agents[id] || store.agents[id].presence === 'gone') this.chars.delete(id);
    }

    // Ambient wandering: idle agents stand up and move around the office.
    // Higher frequency: one roll every ~1.5s, ~45% chance each roll.
    this.roamTimer -= dt;
    if (this.roamTimer <= 0) {
      this.roamTimer = 1.0;
      if (Math.random() < 0.55) {
        const idle = agents.filter((a) => a.state === 'idle');
        if (idle.length) {
          const a = idle[Math.floor(Math.random() * idle.length)];
          const ch = this.chars.get(a.id);
          if (ch && !ch.walking && !ch.linger && !ch.conversation && !ch.gathering
            && ch.idleSince > 0 && Date.now() - ch.idleSince >= MIN_IDLE_MS) {
            const spots: string[] = ['coffee', 'water', 'plant', 'window', 'stretch', 'pace', 'visit'];
            const spot = spots[Math.floor(Math.random() * spots.length)];
            if (spot === 'stretch') {
              // Stand up and stretch right behind the desk
              const desk = this.desks[ch.deskIdx];
              const seat = this.seatPos(desk);
              this.goTo(ch, jitter(seat.x, 15), seat.y - TILE * 0.5);
              ch.roaming = true;
              ch.breakSpot = 'stretch';
            } else if (spot === 'window') {
              this.goTo(ch, jitter(WINDOW_SPOT.x * TILE, 30), WINDOW_SPOT.y * TILE);
              ch.roaming = true;
              ch.breakSpot = 'window';
            } else if (spot === 'pace') {
              // Walk a short loop: 2 random waypoints then back to desk
              const seat = this.slotPos(this.desks[ch.deskIdx], ch.slot);
              const wp: { x: number; y: number }[] = [];
              for (let k = 0; k < 2; k++) {
                wp.push({
                  x: (1.5 + Math.random() * 11) * TILE,
                  y: (2.5 + Math.random() * 7) * TILE,
                });
              }
              ch.paceWaypoints = wp;
              ch.paceWpIdx = 0;
              this.goTo(ch, wp[0].x, wp[0].y);
              ch.roaming = true;
              ch.breakSpot = 'pace';
            } else if (spot === 'visit') {
              // Visit another idle agent at their desk
              const otherAgents = agents.filter((oa) => oa.id !== a.id && oa.state === 'idle');
              if (otherAgents.length > 0) {
                const target = otherAgents[Math.floor(Math.random() * otherAgents.length)];
                const targetCh = this.chars.get(target.id);
                if (targetCh && !targetCh.walking && targetCh.linger <= 0 && !targetCh.conversation && !targetCh.gathering) {
                  const tSeat = this.slotPos(this.desks[targetCh.deskIdx], targetCh.slot);
                  this.goTo(ch, jitter(tSeat.x + 30, 12), tSeat.y - 10); // stand beside, not on top
                  ch.roaming = true;
                  ch.breakSpot = 'visit';
                  // Greet bubble on arrival (set in linger logic)
                } else {
                  // Fallback: stretch instead
                  const desk = this.desks[ch.deskIdx];
                  const seat = this.seatPos(desk);
                  this.goTo(ch, jitter(seat.x, 15), seat.y - TILE * 0.5);
                  ch.roaming = true;
                  ch.breakSpot = 'stretch';
                }
              } else {
                // No one to visit, stretch instead
                const desk = this.desks[ch.deskIdx];
                const seat = this.seatPos(desk);
                this.goTo(ch, jitter(seat.x, 15), seat.y - TILE * 0.5);
                ch.roaming = true;
                ch.breakSpot = 'stretch';
              }
            } else {
              const p = spot === 'coffee' ? COFFEE : spot === 'water' ? WATER : PLANT1;
              this.goTo(ch, jitter(p.x * TILE, 22), jitter(p.y * TILE, 14));
              ch.roaming = true;
              ch.breakSpot = spot;
            }
          }
        }
      }
    }

    // Conversation scan (every ~6s)
    this.convScanTimer -= dt;
    if (this.convScanTimer <= 0) {
      this.convScanTimer = 6;
      this.scanForConversations();
    }

    // Gathering scan (every ~10s) — 3+ idle agents gather in the meeting circle
    this.gatherScanTimer -= dt;
    if (this.gatherScanTimer <= 0) {
      this.gatherScanTimer = 7;
      this.scanForGatherings();
    }

    // Monitor scroll animation
    this.monitorScroll += dt * 14;
  }

  /** Persistent desk ownership: agentId -> desk index.
   *  An agent KEEPS their desk until they leave the office; newcomers take
   *  the lowest free desk. Prevents desk shifting (which caused two agents
   *  to end up in the same chair when busy agents couldn't reposition). */
  private deskOwners = new Map<string, number>();

  /** Assign each present agent a desk index + slot.
   *  Slot 0 = seated; extra claims on the same desk (only when more than
   *  DESKS agents are present) become overflow standing slots. */
  private assignSlots(agents: OfficeAgent[]): Map<string, { desk: number; slot: number }> {
    const map = new Map<string, { desk: number; slot: number }>();
    const presentIds = new Set(agents.map((a) => a.id));
    const DESKS = this.desks.length;

    // Release desks of agents who left the office
    for (const id of [...this.deskOwners.keys()]) {
      if (!presentIds.has(id)) this.deskOwners.delete(id);
    }

    // Claim the lowest free desk for newcomers (existing owners keep theirs)
    const used = new Set(this.deskOwners.values());
    for (const a of agents) {
      if (this.deskOwners.has(a.id)) continue;
      let free = -1;
      for (let d = 0; d < DESKS; d++) {
        if (!used.has(d)) { free = d; break; }
      }
      if (free === -1) free = DESKS - 1; // all full → overflow on the last desk
      this.deskOwners.set(a.id, free);
      used.add(free);
    }

    // Build slots: first claim per desk sits, further claims stand (overflow)
    const perDesk = new Map<number, number>();
    for (const a of agents) {
      const desk = this.deskOwners.get(a.id)!;
      const slot = perDesk.get(desk) ?? 0;
      perDesk.set(desk, slot + 1);
      map.set(a.id, { desk, slot });
    }
    return map;
  }

  /** Set a walk target and (re)arm the stuck-walk watchdog clock. */
  private goTo(ch: CharacterAnim, x: number, y: number) {
    ch.targetX = x;
    ch.targetY = y;
    ch._walkStartedAt = Date.now();
    ch.walking = true;
  }

  private updateCharacter(ch: CharacterAnim, a: OfficeAgent, dt: number) {
    ch.frameTimer += dt;
    if (ch.convCooldown > 0) ch.convCooldown -= dt;

    // Track idle timestamp — reset on work, set on first idle frame
    if (a.state !== 'idle') {
      ch.idleSince = 0;
    } else if (ch.idleSince === 0) {
      ch.idleSince = Date.now();
    }

    // ── Lifecycle: idle too long → walk out (infinite loop: new work revives) ──
    // Only sub-agents/visitors leave; principal agents are permanent residents.
    // No need to wait for a seated moment: the leaving block below interrupts
    // any roam/linger/conversation and heads for the door.
    if (!a.principal && a.presence === 'present' && a.state === 'idle' && ch.idleSince > 0
      && Date.now() - ch.idleSince > IDLE_EXIT_MS) {
      useOfficeStore.getState().setPresence(a.id, 'leaving');
      ch.departing = true;
    }

    // ── Lifecycle: leaving → drop everything, head for the door ──────────
    // Driven by ch.departing (not the store snapshot) so the same-frame
    // transition works even though `a` is a stale object reference.
    if (ch.departing) {
      if (ch.conversation) {
        const partner = this.chars.get(ch.conversation);
        if (partner && partner.conversation === ch.agentId) {
          partner.conversation = null;
          partner.bubble = null;
          partner.convCooldown = 5 + Math.random() * 10;
        }
        ch.conversation = null;
        ch.bubble = null;
      }
      if (ch.gathering) this.leaveGathering(ch);
      ch.gathering = false;
      ch.gatherLeader = false;
      ch.linger = 0;
      ch.roaming = false;
      ch.breakSpot = null;
      this.goTo(ch, EXIT.x, EXIT.y);
    }

    // ── Force return to desk when work arrives ──────────────────────────
    // If the agent just started working (not idle), interrupt any non-work
    // activity — including a walk-out in progress (revived mid-exit).
    const isBusy = a.state !== 'idle' && a.state !== 'error';
    if (isBusy && (ch.conversation || ch.linger > 0 || ch.gathering || ch.departing)) {
      // End conversation immediately, notify the partner
      if (ch.conversation) {
        const partner = this.chars.get(ch.conversation);
        if (partner && partner.conversation === ch.agentId) {
          partner.conversation = null;
          partner.bubble = null;
          partner.convCooldown = 5 + Math.random() * 10;
        }
        ch.conversation = null;
        ch.bubble = null;
      }
      // End break/linger, rush back to desk
      if (ch.linger > 0) {
        ch.linger = 0;
        ch.roaming = false;
        ch.breakSpot = null;
      }
      // Leave gathering
      if (ch.gathering) {
        this.leaveGathering(ch);
      }
      ch.departing = false;
      const seat = this.slotPos(this.desks[ch.deskIdx], ch.slot);
      this.goTo(ch, seat.x, seat.y);
      ch.mirror = ch.targetX < ch.x;
    }

    // Conversation state machine (takes priority over desk/break logic)
    if (ch.conversation) {
      this.updateConversation(ch, dt);
    }

    // Gathering state machine (walk to circle, exchange emojis)
    if (ch.gathering && !ch.walking) {
      this.updateGathering(ch, dt);
    }

    // Walking movement (arrival walk-in, break spot trips, overflow repositioning)
    if (ch.walking) {
      const dx = ch.targetX - ch.x;
      const dy = ch.targetY - ch.y;
      const dist = Math.hypot(dx, dy);
      const speed = 120; // px/s
      if (dist < 4) {
        ch.walking = false;
        if (ch.arriving) {
          // Arrived at desk after walking in from the entrance
          ch.arriving = false;
          ch.state = ch.slot === 0 ? 'sit' : 'stand';
        } else if (ch.departing) {
          // Reached the door — leave the office (update loop removes the char)
          useOfficeStore.getState().setPresence(ch.agentId, 'gone');
        } else if (ch.roaming) {
          // Arrived at break spot -> handle based on break type
          if (ch.breakSpot === 'pace') {
            // Move to next waypoint or go back
            ch.paceWpIdx++;
            if (ch.paceWpIdx < ch.paceWaypoints.length) {
              this.goTo(ch, ch.paceWaypoints[ch.paceWpIdx].x, ch.paceWaypoints[ch.paceWpIdx].y);
              // Brief pause at waypoint
              setTimeout(() => { /* keep alive */ }, 1500);
            } else {
              // Done pacing, go back to desk
              ch.roaming = false;
              ch.breakSpot = null;
              const seat = this.slotPos(this.desks[ch.deskIdx], ch.slot);
              this.goTo(ch, seat.x, seat.y);
            }
          } else {
            ch.roaming = false;
            const cfg = BREAK_ACTIVITY[ch.breakSpot ?? 'coffee'] ?? BREAK_ACTIVITY.coffee;
            ch.linger = cfg.lingerMin + Math.random() * (cfg.lingerMax - cfg.lingerMin);
            ch.state = cfg.state;
            // Visit greeting: show a 👋 bubble on arrival
            if (ch.breakSpot === 'visit') {
              ch.bubble = {
                agentId: ch.agentId, type: 'idle', text: '👋',
                createdAt: Date.now(), ttl: 2000, floatOffset: Math.random() * 6.28,
              };
            }
          }
        } else {
          // Arrived back at desk
          ch.state = ch.slot === 0 ? 'sit' : 'stand';
        }
      } else {
        ch.x += (dx / dist) * speed * dt;
        ch.y += (dy / dist) * speed * dt;
        ch.state = 'walk';
        ch.mirror = dx < 0;
        if (ch.frameTimer > 0.15) { ch.frameTimer = 0; ch.frame++; }
      }
      this.updateBubbles(ch, a, dt);
      return;
    }

    // Lingering at a break spot: play the activity animation, then go back
    if (ch.linger > 0) {
      ch.linger -= dt;
      const cfg = BREAK_ACTIVITY[ch.breakSpot ?? 'coffee'] ?? BREAK_ACTIVITY.coffee;
      ch.state = cfg.state;
      if (ch.frameTimer > 0.5) { ch.frameTimer = 0; ch.frame++; }
      if (ch.linger <= 0) {
        // Go back to the desk
        const s = this.assignSlots([a]).get(a.id)!;
        const desk = this.desks[s.desk];
        const seat = this.slotPos(desk, s.slot);
        this.goTo(ch, seat.x, seat.y);
        ch.breakSpot = null;
      }
      this.updateBubbles(ch, a, dt);
      return;
    }

    // In conversation: show chat sprite, face partner
    if (ch.conversation) {
      const partner = this.chars.get(ch.conversation);
      ch.state = 'chat';
      ch.mirror = partner ? partner.x < ch.x : ch.mirror;
      if (ch.frameTimer > 0.25) { ch.frameTimer = 0; ch.frame++; }
      this.updateBubbles(ch, a, dt);
      return;
    }

    // In gathering: stand facing the meeting circle center
    if (ch.gathering) {
      ch.state = 'chat';
      ch.mirror = ch.x > MEETING_CIRCLE.x;
      if (ch.frameTimer > 0.25) { ch.frameTimer = 0; ch.frame++; }
      // Gathering bubble is fully managed by updateGathering — don't clobber
      return;
    }

    // State from activity — sitting at the desk facing the monitor
    const act = a.activity;
    if (ch.slot !== 0) {
      // Overflow agent: stand near the desk; type along when the desk is busy
      ch.state = 'stand';
      const primary = this.desks[ch.deskIdx]?.agentId;
      const pa = primary ? useOfficeStore.getState().agents[primary] : null;
      if (pa && (pa.state === 'working' || pa.state === 'thinking')) {
        ch.state = 'type';
        if (ch.frameTimer > 0.35) { ch.frameTimer = 0; ch.frame++; }
      }
    } else if (a.state === 'waiting') {
      ch.state = 'think';
    } else if (act?.bubbleType === 'tool') {
      ch.state = 'type';      // typing away at the keyboard (back view)
    } else if (act?.bubbleType === 'thinking' || act?.bubbleType === 'processing') {
      ch.state = 'think';     // pondering / 🧠 processing (back view, head tilted)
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

    // Bubble management
    this.updateBubbles(ch, a, dt);

    // Idle desk fidgeting: seated idle agents occasionally stretch or turn head
    if (ch.state === 'sit' && a.state === 'idle') {
      ch.fidgetTimer -= dt;
      if (ch.fidgetTimer <= 0) {
        ch.fidgetTimer = 5 + Math.random() * 3; // every 5-8s
        if (Math.random() < 0.5) {
          ch.state = 'type'; // quick arm stretch (reuse type sprite for 1 frame)
        } else {
          ch.mirror = !ch.mirror; // quick head turn
        }
        // Reset after a beat
        setTimeout(() => {
          if (this.chars.has(ch.agentId)) {
            ch.state = 'sit';
            ch.mirror = false;
          }
        }, 400);
      }
    } else if (a.state !== 'idle') {
      ch.fidgetTimer = 5 + Math.random() * 3; // reset timer while working
    }
  }

  /** Small helper: current slot of an agent (0 = seated). */
  // ── Conversation system ───────────────────────────────────────────────────
  private scanForConversations() {
    const store = useOfficeStore.getState();
    const chars = [...this.chars.values()];
    for (let i = 0; i < chars.length; i++) {
      const a = chars[i];
      const agentA = store.agents[a.agentId];
      if (!agentA || agentA.state !== 'idle' || a.walking || a.linger > 0 || a.conversation || a.gathering || a.idleSince === 0 || Date.now() - a.idleSince < MIN_IDLE_MS || a.convCooldown > 0) continue;
      for (let j = i + 1; j < chars.length; j++) {
        const b = chars[j];
        const agentB = store.agents[b.agentId];
        if (!agentB || agentB.state !== 'idle' || b.walking || b.linger > 0 || b.conversation || b.gathering || b.idleSince === 0 || Date.now() - b.idleSince < MIN_IDLE_MS || b.convCooldown > 0) continue;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < TILE * 3.2) {
          this.startConversation(a, b);
          return;
        }
      }
    }
  }

  private randomEmoji(): string {
    return CHAT_EMOJIS[Math.floor(Math.random() * CHAT_EMOJIS.length)];
  }

  /** Start a chat between two idle neighbors. `a` leads the timing. */
  private startConversation(a: CharacterAnim, b: CharacterAnim) {
    const exchanges = 1 + Math.floor(Math.random() * 3); // 1-3 emoji exchanges
    a.conversation = b.agentId;
    b.conversation = a.agentId;
    a.convStep = 0;
    b.convStep = 0;
    a.convTimer = 1.0;  // a speaks first
    b.convTimer = 0;
    a.convCooldown = 0;
    b.convCooldown = 0;
    a.convEmojis = Array.from({ length: exchanges }, () => this.randomEmoji());
    b.convEmojis = Array.from({ length: exchanges }, () => this.randomEmoji());
    // Show a's first emoji right away
    a.bubble = { agentId: a.agentId, type: 'idle', text: a.convEmojis[0], createdAt: Date.now(), ttl: 2000, floatOffset: Math.random() * 6.28 };
  }

  /** Advance the shared conversation clock. Only the leader (who started it) drives steps. */
  private updateConversation(ch: CharacterAnim, dt: number) {
    const partner = this.chars.get(ch.conversation!);
    // If partner vanished or left the convo, wrap up
    if (!partner || partner.conversation !== ch.agentId) {
      ch.conversation = null;
      ch.convCooldown = 30 + Math.random() * 30;
      return;
    }
    // Only the leader advances the shared step counter
    const leader = ch.agentId < partner.agentId ? ch : partner;
    if (ch !== leader) {
      // Non-leader: just expire own bubble, mirror nothing else
      if (ch.bubble && Date.now() - ch.bubble.createdAt > ch.bubble.ttl) ch.bubble = null;
      return;
    }
    leader.convTimer -= dt;
    if (leader.convTimer > 0) return;
    const totalSteps = leader.convEmojis.length * 2;
    leader.convStep++;
    if (leader.convStep >= totalSteps) {
      // Done — both walk away happy
      ch.conversation = null;
      partner.conversation = null;
      ch.convCooldown = 30 + Math.random() * 30;
      partner.convCooldown = 30 + Math.random() * 30;
      ch.bubble = null;
      partner.bubble = null;
      return;
    }
    // Even step -> leader speaks; odd step -> partner speaks
    const idx = Math.floor(leader.convStep / 2);
    if (leader.convStep % 2 === 0) {
      leader.bubble = { agentId: leader.agentId, type: 'idle', text: leader.convEmojis[idx], createdAt: Date.now(), ttl: 2000, floatOffset: Math.random() * 6.28 };
      partner.bubble = null;
    } else {
      partner.bubble = { agentId: partner.agentId, type: 'idle', text: partner.convEmojis[idx], createdAt: Date.now(), ttl: 2000, floatOffset: Math.random() * 6.28 };
      leader.bubble = null;
    }
    leader.convTimer = 1.2 + Math.random() * 0.6;
  }

  // ── Gathering system (multi-agent circle meetings) ──────────────────────

  /** Positions for N agents around the meeting circle */
  private gatherPositions(n: number): { x: number; y: number }[] {
    const cx = MEETING_CIRCLE.x;
    const cy = MEETING_CIRCLE.y;
    const radius = TILE * 1.8;
    const positions: { x: number; y: number }[] = [];
    const startAngle = -Math.PI / 2; // start from top
    for (let i = 0; i < n; i++) {
      const angle = startAngle + (2 * Math.PI / n) * i;
      positions.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
    }
    return positions;
  }

  /** Scan for 3+ idle, free agents to start a gathering */
  private scanForGatherings() {
    const chars = [...this.chars.values()];
    // Find candidates: idle store state, not walking, not lingering, not in convo/gathering, cooldown ok
    const candidates = chars.filter((ch) => {
      const a = useOfficeStore.getState().agents[ch.agentId];
      return a && a.state === 'idle' && !ch.walking && ch.linger <= 0
        && !ch.conversation && !ch.gathering && ch.convCooldown <= 0
        && ch.idleSince > 0 && Date.now() - ch.idleSince >= MIN_IDLE_MS;
    });
    if (candidates.length < 3) return;
    // 35% chance to start a gathering
    if (Math.random() > 0.35) return;
    const n = Math.min(candidates.length, 5); // max 5 participants
    const picked = candidates.slice(0, n);
    this.startGathering(picked);
  }

  /** Initiate a gathering: assign circle positions, walk agents there */
  private startGathering(participants: CharacterAnim[]) {
    const n = participants.length;
    const positions = this.gatherPositions(n);
    const totalRounds = 6 + Math.floor(Math.random() * 5); // 6-10 rounds
    participants.forEach((ch, i) => {
      ch.gathering = true;
      ch.gatherSlot = i;
      ch.gatherLeader = i === 0;
      ch.gatherStep = 0;
      ch.gatherTimer = 0;
      ch.gatherEmoji = '';
      ch.bubble = null;
      ch.conversation = null;
      if (ch.linger > 0) { ch.linger = 0; ch.roaming = false; ch.breakSpot = null; }
      this.goTo(ch, jitter(positions[i].x, 16), jitter(positions[i].y, 12));
      ch.roaming = false;
    });
    // Store totalRounds in the leader's gatherStep temporarily as metadata
    participants[0].gatherStep = -(totalRounds * n);
    participants[0].gatherTimer = 1.2; // leader starts after a longer beat
  }

  /** Advance gathering: all agents show emojis, speaker shows thoughts */
  private updateGathering(ch: CharacterAnim, dt: number) {
    const all = [...this.chars.values()].filter((c) => c.gathering);
    if (all.length < 2) {
      ch.gathering = false;
      ch.gatherLeader = false;
      ch.bubble = null;
      ch.convCooldown = 30 + Math.random() * 30;
      const seat = this.slotPos(this.desks[ch.deskIdx], ch.slot);
      this.goTo(ch, seat.x, seat.y);
      return;
    }
    if (all.some((c) => c.walking)) return;
    all.sort((a, b) => a.gatherSlot - b.gatherSlot);
    const leader = all.find((c) => c.gatherLeader) || all[0];
    const totalRounds = Math.abs(Math.floor((leader.gatherStep) / all.length)) || 6;
    const totalSteps = totalRounds * all.length;

    // ── Every agent gets a fresh emoji bubble every ~4s ──
    all.forEach((c) => {
      if (!c.bubble || Date.now() - c.bubble.createdAt > 4000) {
        c.bubble = {
          agentId: c.agentId, type: 'idle',
          text: GATHER_EMOJIS[Math.floor(Math.random() * GATHER_EMOJIS.length)],
          createdAt: Date.now(), ttl: 5000, floatOffset: Math.random() * 6.28,
        };
      }
    });

    // Only leader advances speaker turn
    if (ch !== leader) {
      ch.mirror = ch.x > MEETING_CIRCLE.x;
      return;
    }
    leader.gatherTimer -= dt;
    if (leader.gatherTimer > 0) return;
    const step = Math.abs(leader.gatherStep);
    if (step >= totalSteps) {
      all.forEach((c) => {
        c.gathering = false;
        c.gatherLeader = false;
        c.bubble = null;
        c.gatherEmoji = '';
        c.convCooldown = 30 + Math.random() * 30;
        const seat = this.slotPos(this.desks[c.deskIdx], c.slot);
        this.goTo(c, seat.x, seat.y);
      });
      return;
    }
    // Speaker shows a thought bubble (overrides their emoji temporarily)
    const speakerIdx = step % all.length;
    const speaker = all[speakerIdx];
    const thoughts = ['Hmm...', 'Interesting!', 'What do you think?', 'I see!', 'Good point!', 'Wait, what?', 'Let me think...', 'Oh really?', 'Nice!', 'Tell me more...', 'Got it!', 'No way!'];
    speaker.bubble = {
      agentId: speaker.agentId, type: 'thinking',
      text: thoughts[Math.floor(Math.random() * thoughts.length)],
      createdAt: Date.now(), ttl: 3500, floatOffset: Math.random() * 6.28,
    };
    leader.gatherTimer = 2.5 + Math.random() * 2; // 2.5-4.5s between speakers
    leader.gatherStep = -(step + 1);
  }

  /** Agent leaves gathering mid-session (forced by work) */
  private leaveGathering(ch: CharacterAnim) {
    ch.gathering = false;
    ch.gatherLeader = false;
    ch.bubble = null;
    ch.convCooldown = 5 + Math.random() * 10;
    // Walk back to desk
    const seat = this.slotPos(this.desks[ch.deskIdx], ch.slot);
    this.goTo(ch, seat.x, seat.y);
  }

  // ── Watchdog: self-healing idle loop ────────────────────────────────────
  // Guarantees no character ever freezes. Runs every WATCHDOG_EVERY_MS.
  private watchdogCheck() {
    const now = Date.now();
    const store = useOfficeStore.getState();
    const removals: string[] = [];

    for (const [id, ch] of this.chars) {
      const agent = store.agents[id];
      if (!agent || agent.presence === 'gone') { removals.push(id); continue; }

      // 1. Stuck walking (no arrival in WALK_STUCK_MS) → force-resolve.
      if (ch.walking && now - ch._walkStartedAt > WALK_STUCK_MS) {
        if (ch.departing) {
          // Stuck while leaving → just finish the exit
          removals.push(id);
          store.setPresence(id, 'gone');
          console.warn('[watchdog]', id, 'stuck leaving; removed');
        } else {
          // Teleport back to desk and resume normal life
          const seat = this.slotPos(this.desks[ch.deskIdx], ch.slot);
          ch.x = seat.x; ch.y = seat.y;
          ch.targetX = seat.x; ch.targetY = seat.y;
          ch.walking = false; ch.arriving = false; ch.roaming = false;
          ch.linger = 0; ch.breakSpot = null;
          ch.paceWaypoints = []; ch.paceWpIdx = 0;
          ch.state = ch.slot === 0 ? 'sit' : 'stand';
          ch._walkStartedAt = 0;
          console.warn('[watchdog]', id, 'stuck walking; teleported to desk');
        }
      }

      // 2. Conversation partner vanished → force end.
      if (ch.conversation) {
        const partner = this.chars.get(ch.conversation);
        if (!partner || partner.conversation !== id) {
          ch.conversation = null;
          ch.bubble = null;
          ch.convCooldown = 15;
          if (!ch.walking) {
            const seat = this.slotPos(this.desks[ch.deskIdx], ch.slot);
            this.goTo(ch, seat.x, seat.y);
          }
        }
      }

      // 3. Gathering with too few members → leave.
      if (ch.gathering) {
        const count = [...this.chars.values()].filter((c) => c.gathering).length;
        if (count < 2) this.leaveGathering(ch);
      }

      // 4. Idle forever with no action → force an idle activity (infinite loop).
      if (agent.state === 'idle' && !ch.walking && ch.linger <= 0
        && !ch.conversation && !ch.gathering && !ch.departing && ch.idleSince > 0) {
        const idleDur = now - ch.idleSince;
        if (idleDur > 30_000 && now - (ch._lastForcedAction || 0) > 15_000) {
          this.forceIdleAction(ch);
          ch._lastForcedAction = now;
        }
      }
    }

    // 5. Seat collision sweep: nobody may share a chair. If two settled
    //    characters overlap, the one away from their own seat walks back to it.
    const settled = [...this.chars.values()].filter((c) =>
      !c.walking && c.linger <= 0 && !c.conversation && !c.gathering && !c.departing);
    for (let i = 0; i < settled.length; i++) {
      for (let j = i + 1; j < settled.length; j++) {
        const a = settled[i];
        const b = settled[j];
        if (Math.abs(a.x - b.x) >= 20 || Math.abs(a.y - b.y) >= 20) continue;
        const seatB = this.slotPos(this.desks[b.deskIdx], b.slot);
        const atOwnSeat = Math.abs(b.x - seatB.x) < 8 && Math.abs(b.y - seatB.y) < 8;
        const seatA = this.slotPos(this.desks[a.deskIdx], a.slot);
        const aAtOwnSeat = Math.abs(a.x - seatA.x) < 8 && Math.abs(a.y - seatA.y) < 8;
        if (!b.departing && (aAtOwnSeat ? !atOwnSeat : true)) {
          // b is the displaced one (or both displaced) — send b to their own seat
          this.goTo(b, seatB.x, seatB.y);
          b.breakSpot = null;
        } else if (!a.departing) {
          this.goTo(a, seatA.x, seatA.y);
          a.breakSpot = null;
        }
      }
    }

    for (const id of removals) this.chars.delete(id);
  }

  /** Pick a random idle activity so agents NEVER just sit frozen. */
  private forceIdleAction(ch: CharacterAnim) {
    const desk = this.desks[ch.deskIdx];
    const seat = this.slotPos(desk, ch.slot);
    const actions: (() => void)[] = [
      // 1. Stretch at desk (quick sprite swap)
      () => {
        ch.state = 'type';
        setTimeout(() => { if (this.chars.has(ch.agentId)) { ch.state = 'sit'; } }, 800);
      },
      // 2. Quick coffee run
      () => { this.goTo(ch, jitter(COFFEE.x * TILE, 22), jitter(COFFEE.y * TILE, 14)); ch.roaming = true; ch.breakSpot = 'coffee'; },
      // 3. Water cooler
      () => { this.goTo(ch, jitter(WATER.x * TILE, 22), jitter(WATER.y * TILE, 14)); ch.roaming = true; ch.breakSpot = 'water'; },
      // 4. Look out the window
      () => { this.goTo(ch, jitter(WINDOW_SPOT.x * TILE, 30), WINDOW_SPOT.y * TILE); ch.roaming = true; ch.breakSpot = 'window'; },
      // 5. Pace a small loop around the desk
      () => {
        ch.paceWaypoints = [
          { x: (1.5 + Math.random() * 11) * TILE, y: (2.5 + Math.random() * 7) * TILE },
          { x: (1.5 + Math.random() * 11) * TILE, y: (2.5 + Math.random() * 7) * TILE },
        ];
        ch.paceWpIdx = 0;
        this.goTo(ch, ch.paceWaypoints[0].x, ch.paceWaypoints[0].y);
        ch.roaming = true;
        ch.breakSpot = 'pace';
      },
      // 6. Visit a neighbor (if anyone is idle)
      () => {
        const others = [...this.chars.values()]
          .filter((c) => c.agentId !== ch.agentId && !c.walking && c.linger <= 0 && !c.conversation && !c.gathering);
        if (others.length > 0) {
          const target = others[Math.floor(Math.random() * others.length)];
          const tSeat = this.slotPos(this.desks[target.deskIdx], target.slot);
          this.goTo(ch, jitter(tSeat.x + 30, 12), tSeat.y - 10);
          ch.roaming = true;
          ch.breakSpot = 'visit';
        } else {
          ch.mirror = !ch.mirror;
          setTimeout(() => { if (this.chars.has(ch.agentId)) ch.mirror = false; }, 600);
        }
      },
      // 7. Desk fidget (head turn + keyboard tap)
      () => {
        ch.mirror = !ch.mirror;
        setTimeout(() => { if (this.chars.has(ch.agentId)) ch.mirror = false; }, 600);
      },
    ];
    actions[Math.floor(Math.random() * actions.length)]();
  }

  private updateBubbles(ch: CharacterAnim, a: OfficeAgent, dt: number) {
    // During a conversation, emoji bubbles are managed by the chat system —
    // activity bubbles must not clobber them.
    if (ch.conversation) {
      // Let the chat system own the bubble entirely
      return;
    }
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
    this.drawMonitorScreens();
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

  /** Animated monitor screens: idle = blue, working = scrolling terminal text. */
  private drawMonitorScreens() {
    const { ctx } = this;
    const store = useOfficeStore.getState();
    for (const d of this.desks) {
      const x = d.x * TILE;
      const y = d.y * TILE;
      const sx = x + TILE * 0.35 + 5;
      const sy = y + 15;
      const sw = TILE * 0.9 - 10;
      const sh = TILE * 0.4 - 5;
      const agent = d.agentId ? store.agents[d.agentId] : null;
      const busy = !!agent && (agent.state === 'working' || agent.state === 'thinking');

      if (!busy) {
        // Idle monitor: soft blue
        ctx.fillStyle = '#3b82f6';
        ctx.fillRect(sx, sy, sw, sh);
        continue;
      }

      // Busy: scrolling terminal lines (green on dark)
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx, sy, sw, sh);
      ctx.clip();
      ctx.fillStyle = '#0a0f18';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.font = '9px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lines = [
        '> npm run build',
        '✓ built in 1.02s',
        '> node index.mjs',
        'watching 4 agents...',
        '> git push origin main',
        '✓ 1 file changed',
        '> openclaw status',
        '● gateway online',
      ];
      const lineH = 11;
      const off = this.monitorScroll % (lines.length * lineH);
      ctx.fillStyle = 'rgba(61, 240, 155, 0.85)';
      for (let i = 0; i <= lines.length; i++) {
        const idx = (Math.floor(this.monitorScroll / (lines.length * lineH)) + i) % lines.length;
        const ly = sy + sh - lineH - off + i * lineH;
        ctx.fillText(lines[idx], sx + 4, ly);
      }
      // blinking cursor
      if (Math.floor(this.time * 2) % 2 === 0) {
        ctx.fillStyle = '#3df09b';
        ctx.fillRect(sx + 4, sy + sh - lineH + 1, 5, 8);
      }
      // green glow
      ctx.shadowColor = 'rgba(61, 240, 155, 0.5)';
      ctx.shadowBlur = 10;
      ctx.strokeStyle = 'rgba(61, 240, 155, 0.6)';
      ctx.lineWidth = 1;
      ctx.strokeRect(sx - 1, sy - 1, sw + 2, sh + 2);
      ctx.restore();
    }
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

    // Door (bottom-left, flush with the corner)
    g.fillStyle = '#5a4632';
    g.fillRect(TILE * 0.05, OFFICE_H - TILE * 0.65, TILE * 1.1, TILE * 0.65);
    g.fillStyle = '#d4a853';
    // Door knob
    g.beginPath();
    g.arc(TILE * 0.95, OFFICE_H - TILE * 0.33, 4, 0, Math.PI * 2);
    g.fill();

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

    // Monitor bezel only (screen content animates per-frame in drawMonitorScreens)
    const agent = d.agentId ? useOfficeStore.getState().agents[d.agentId] : null;
    g.fillStyle = '#1c1c28';
    g.fillRect(x + TILE * 0.35, y + 10, TILE * 0.9, TILE * 0.5);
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

    // Chair in front of the desk (visible when nobody is seated there)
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

      ctx.save();
      if (ch.mirror) {
        ctx.translate(ch.x, 0);
        ctx.scale(-1, 1);
        ctx.translate(-ch.x, 0);
      }
      ctx.drawImage(sprite, px, py);

      // Chair in front of seated agent — covers the static chair behind them
      const seated = ch.state === 'sit' || ch.state === 'type' || ch.state === 'think';
      if (seated) {
        const cx = px + SPRITE_RENDER / 2;
        const cy = py + SPRITE_RENDER - 10;
        const cw = 32;
        // Cover the static chair first with floor color
        ctx.fillStyle = '#303345';
        ctx.fillRect(cx - cw / 2, cy - 18, cw, 28);
        // Seat cushion
        ctx.fillStyle = '#3a3f52';
        ctx.fillRect(cx - cw / 2 + 1, cy + 2, cw - 2, 8);
        // Backrest
        ctx.fillStyle = '#4a5068';
        this.roundRect(ctx, cx - cw / 2 + 1, cy - 10, cw - 2, 14, 4);
        ctx.fill();
        ctx.strokeStyle = '#3a3f52';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        // Armrests
        ctx.fillStyle = '#3a3f52';
        ctx.fillRect(cx - cw / 2 - 2, cy - 8, 5, 5);
        ctx.fillRect(cx + cw / 2 - 3, cy - 8, 5, 5);
      }

      // selection highlight
      const sel = useOfficeStore.getState().selectedAgent;
      if (sel === ch.agentId) {
        ctx.strokeStyle = '#3df09b';
        ctx.lineWidth = 2;
        ctx.strokeRect(px - 3, py - 3, SPRITE_RENDER + 6, SPRITE_RENDER + 6);
      }
      ctx.restore();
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
      const by = ch.y - SPRITE_RENDER - 24 + bob; // raised 14px higher

      // measure + clamp to desk width
      ctx.font = '11px Inter, sans-serif';
      const rawTw = ctx.measureText(bubble.text).width;
      let displayText = bubble.text;
      let tw = rawTw;
      // Truncate if text wider than desk
      while (tw + 28 > DESK_PX_WIDTH && displayText.length > 4) {
        displayText = displayText.slice(0, -1);
        tw = ctx.measureText(displayText + '…').width;
      }
      if (displayText !== bubble.text) displayText += '…';
      const bw = Math.min(Math.max(tw + 28, 96), DESK_PX_WIDTH);
      const bh = 30;

      ctx.save();
      ctx.globalAlpha = alpha;

      const isChat = !!ch.conversation && /\p{Extended_Pictographic}/u.test(bubble.text);

      if (isChat) {
        // chat speech bubble: round, white-ish, big emoji
        const cw = 44;
        const chh = 40;
        this.roundRect(ctx, bx - cw / 2, by - chh, cw, chh, 14);
        ctx.fillStyle = 'rgba(240, 244, 255, 0.96)';
        ctx.fill();
        ctx.strokeStyle = '#8b5cf6';
        ctx.lineWidth = 2;
        ctx.stroke();
        // stem
        ctx.beginPath();
        ctx.moveTo(bx - 6, by + chh - 3);
        ctx.lineTo(bx + 6, by + chh - 3);
        ctx.lineTo(bx, by + chh + 4);
        ctx.closePath();
        ctx.fillStyle = 'rgba(240, 244, 255, 0.96)';
        ctx.fill();
        ctx.strokeStyle = '#8b5cf6';
        ctx.stroke();
        // emoji text
        ctx.font = '22px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(bubble.text, bx, by - chh / 2 + 2);
      } else if (bubble.type === 'processing') {
        // 🧠 Brain emoji with pulse animation — LLM thinking/streaming
        const pulse = 1 + 0.3 * Math.sin(this.time * 4.2 + bubble.floatOffset);
        const glow = 0.3 + 0.2 * Math.sin(this.time * 3.5 + bubble.floatOffset);
        const brainSize = 28 * pulse;
        // Glow circle behind brain
        ctx.fillStyle = `rgba(139, 92, 246, ${glow})`;
        ctx.beginPath();
        ctx.arc(bx, by - brainSize / 2 - 6, brainSize / 2 + 8, 0, Math.PI * 2);
        ctx.fill();
        // Brain emoji
        ctx.font = `${brainSize}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🧠', bx, by - brainSize / 2 - 6);
        // "Thinking…" text below
        ctx.font = '10px Inter, sans-serif';
        ctx.fillStyle = '#c4b5fd';
        ctx.fillText('Thinking…', bx, by + 4);
        // Orbiting dots
        for (let i = 0; i < 3; i++) {
          const angle = this.time * 2 + i * (Math.PI * 2 / 3);
          const or = brainSize / 2 + 14;
          const ox = bx + Math.cos(angle) * or;
          const oy = by - brainSize / 2 - 6 + Math.sin(angle) * or;
          const dp = 0.3 + 0.5 * Math.abs(Math.sin(this.time * 3 + i * 1.5));
          ctx.globalAlpha = alpha * dp;
          ctx.fillStyle = '#a78bfa';
          ctx.beginPath();
          ctx.arc(ox, oy, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = alpha;
      } else if (bubble.type === 'thinking' || bubble.type === 'idle') {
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
        ctx.arc(bx - 2, by + bh + 4, 3.5, 0, Math.PI * 2);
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
        ctx.fillText(displayText, bx, by - bh / 2 + 17);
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
        ctx.lineTo(bx, by + bh + 4);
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
        ctx.fillText(displayText, bx, by - bh / 2 + 1);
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
    const present = agents.filter((a) => a.presence !== 'gone');
    const active = present.filter((a) => a.state !== 'idle').length;
    ctx.fillStyle = 'rgba(13, 17, 23, 0.85)';
    ctx.fillRect(0, 0, w, 34);
    ctx.fillStyle = '#8b949e';
    ctx.font = '11px Inter, sans-serif';
    ctx.textAlign = 'left';
    const status = store.connection === 'open' ? '● LIVE' : store.connection === 'connecting' ? '◌ CONNECTING' : '○ OFFLINE';
    ctx.fillStyle = store.connection === 'open' ? '#3df09b' : '#f5d442';
    ctx.fillText(status, 12, 22);
    ctx.fillStyle = '#8b949e';
    ctx.fillText(`  ${present.length} in office · ${active} busy · ${store.totalTokens.toLocaleString()} tokens`, 90, 22);
    ctx.textAlign = 'right';
    ctx.fillText('READ-ONLY', w - 12, 22);
  }
}
