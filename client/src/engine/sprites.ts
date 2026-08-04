/**
 * Procedural pixel-art sprites.
 * Characters are defined as 16x16 pixel matrices with a palette,
 * rendered to offscreen canvases for fast blitting in the game loop.
 */

export type PixelMap = string[]; // rows of palette keys, '.' = transparent

export interface Palette {
  [key: string]: string; // color key -> hex
}

export interface SpriteDef {
  map: PixelMap;
  palette: Palette;
}

// ─── Character templates (16x16) ────────────────────────────────────────────
// Base body: head (2 rows), torso (3 rows), arms (2), legs (2)
// Keys: H=hair, S=skin, T=shirt, P=pants, B=belt/shoes, E=eyes, O=outline

const TPL_IDLE_DOWN = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESEO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '...OTTTTTTO...',
  '....OTTTTO....',
  '...OS..OS.....',
  '...OS..OS.....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

const TPL_IDLE_UP = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESEO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '...OTTTTTTO...',
  '....OTTTTO....',
  '....OS..OS....',
  '....OS..OS....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

const TPL_IDLE_SIDE = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESO.....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '...OTTTTTTO...',
  '....OTTTTO....',
  '....OS..OS....',
  '....OS..OS....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Typing: arms forward toward a keyboard
const TPL_TYPE = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESEO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '..OSS..SSO....',
  '..OSS..SSO....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Thinking: hand on chin
const TPL_THINK = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESEO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '..OSS..SSO....',
  '..OSS..SSO....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Walk frames: legs alternate
const TPL_WALK1 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESEO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '...OTTTTTTO...',
  '....OTTTTO....',
  '...OS..OS.....',
  '...OS..OS.....',
  '..OPPPPPO.....',
  '..OP..OP......',
  '..PP..OP......',
  '..O....O......',
];

const TPL_WALK2 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESEO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '...OTTTTTTO...',
  '....OTTTTO....',
  '...OS..OS.....',
  '...OS..OS.....',
  '..OPPPPPO.....',
  '..OP..OP......',
  '....OP..PP....',
  '....O...O.....',
];

// Seated at desk — BACK VIEW (facing monitor, hands resting)
const TPL_SIT = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSSSSO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '....OTTTTO....',
  '..OS....OS....',
  '...OS..OS.....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OO...OO.....',
];

// Working at desk — BACK VIEW (facing the monitor, arms reaching to keyboard)
const TPL_WORK_UP = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSSSSO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '..OSS..SSO....',
  '..OSS..SSO....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Working variant 2 (shoulders shift = typing motion)
const TPL_WORK_UP2 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSSSSO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '..OSS..SSO....',
  '.OSS...SSO....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Thinking at desk — back view, head tilted
const TPL_THINK_UP = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSSSSO....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '..OSS..SSO....',
  '..OSS..SSO....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Drinking coffee — side view, mug raised to mouth / lowered
const TPL_DRINK1 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESO.....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '..OSS..SSO....',
  '..OSM..SSO....',
  '.OSMM.OPPPO....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];
const TPL_DRINK2 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESO.....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '...OS..OS.....',
  '..OSM..OS.....',
  '.OSMM.OPPPO....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Drinking water — side view, blue cup
const TPL_WATER1 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESO.....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '..OSW..SSO....',
  '..OSW..SSO....',
  '.OSWW.OPPPO....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];
const TPL_WATER2 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESO.....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '...OS..OS.....',
  '..OSW..OS.....',
  '.OSWW.OPPPO....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Admiring plant — front view, curious smile / hands up
const TPL_LOOK1 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....O^^^O.....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '...OS..OS.....',
  '.OS....OS.....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];
const TPL_LOOK2 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....O^^^O.....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '..OS....OS....',
  '.OS......OS...',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Chatting — side view, arm raised in gesture (2 frames)
const TPL_CHAT1 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESO.....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '..OSS..SSO....',
  '.OSS...SSO....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];
const TPL_CHAT2 = [
  '.....OOOO.....',
  '....OHHHHO....',
  '....OSSSSO....',
  '....OSESO.....',
  '....OSSSSO....',
  '.....OSSO.....',
  '....OTTTTO....',
  '...OTTTTTTO...',
  '..OTTTTTTTTO..',
  '...OTTTTTTO...',
  '.OSS..SSO.....',
  '.OSS..SSO.....',
  '....OPPPO.....',
  '...OPPPPPO....',
  '..OPP.O.PPO...',
  '..OO...OO.....',
];

// Standing (overflow agents) — back view, same as sit without chair
const TPL_STAND = TPL_SIT;

// ─── Palettes by character ──────────────────────────────────────────────────
// Each agent gets a distinct shirt color; hair/skin vary.

const BASE = {
  O: '#1a1a2e', // outline
  S: '#f2c9a0', // skin
  E: '#1a1a2e', // eyes
  B: '#2b2b3d', // shoes/belt
  P: '#3d4a5d', // pants
  M: '#6b4226', // coffee mug
  W: '#7fb4e8', // water cup
  '^': '#1a1a2e', // happy closed eyes
};

export const CHARACTER_PALETTES: Record<string, Palette> = {
  teal:    { ...BASE, H: '#2d2d3d', T: '#0e9f8a' },
  purple:  { ...BASE, H: '#5b3a29', T: '#8b5cf6' },
  green:   { ...BASE, H: '#c9a227', T: '#22c55e' },
  blue:    { ...BASE, H: '#3b3b3b', T: '#3b82f6' },
  red:     { ...BASE, H: '#1f1f2e', T: '#ef4444' },
  orange:  { ...BASE, H: '#6b4226', T: '#f97316' },
  pink:    { ...BASE, H: '#4a2542', T: '#ec4899' },
  cyan:    { ...BASE, H: '#264a6b', T: '#06b6d4' },
  lime:    { ...BASE, H: '#2d3d2d', T: '#84cc16' },
  amber:   { ...BASE, H: '#3d2d1a', T: '#eab308' },
};

export const CHARACTER_NAMES = Object.keys(CHARACTER_PALETTES);

// ─── Sprite sheet builder ───────────────────────────────────────────────────
// Frames per direction/state. We build a single offscreen canvas per
// (palette, state, frame) lazily and cache it.

export type CharState = 'idle' | 'walk' | 'type' | 'think' | 'sit' | 'drink' | 'water' | 'look' | 'chat' | 'stand';

const STATE_FRAMES: Record<CharState, PixelMap[]> = {
  idle: [TPL_IDLE_DOWN, TPL_IDLE_SIDE, TPL_IDLE_UP],
  walk: [TPL_WALK1, TPL_WALK2],
  type: [TPL_WORK_UP, TPL_WORK_UP2, TPL_WORK_UP, TPL_WORK_UP2],
  think: [TPL_THINK_UP, TPL_WORK_UP, TPL_THINK_UP, TPL_WORK_UP],
  sit: [TPL_SIT],
  drink: [TPL_DRINK1, TPL_DRINK2],
  water: [TPL_WATER1, TPL_WATER2],
  look: [TPL_LOOK1, TPL_LOOK2],
  chat: [TPL_CHAT1, TPL_CHAT2],
  stand: [TPL_STAND],
};

const cache = new Map<string, HTMLCanvasElement>();

export function getSpriteFrame(paletteKey: string, state: CharState, frame: number, scale = 4): HTMLCanvasElement {
  const frames = STATE_FRAMES[state];
  const idx = frame % frames.length;
  const key = `${paletteKey}:${state}:${idx}:${scale}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const map = frames[idx];
  const palette = CHARACTER_PALETTES[paletteKey] ?? CHARACTER_PALETTES.teal;
  const size = map.length;
  const canvas = document.createElement('canvas');
  canvas.width = size * scale;
  canvas.height = size * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  for (let y = 0; y < size; y++) {
    const row = map[y];
    for (let x = 0; x < row.length; x++) {
      const key = row[x];
      if (key === '.') continue;
      const color = palette[key];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  cache.set(key, canvas);
  return canvas;
}

// Pre-warm cache for a palette (all states/frames)
export function prewarmPalette(paletteKey: string) {
  (Object.keys(STATE_FRAMES) as CharState[]).forEach((state) => {
    STATE_FRAMES[state].forEach((_, i) => getSpriteFrame(paletteKey, state, i));
  });
}

export const SPRITE_SIZE = 16; // logical pixels
export const SPRITE_SCALE = 4; // rendered size: 64x64
export const SPRITE_RENDER = SPRITE_SIZE * SPRITE_SCALE;
