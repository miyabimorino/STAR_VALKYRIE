import { ATLAS_COLS, ATLAS_SIZE, TILE_SIZE, WebGLSpriteEngine } from '../engine/WebGLSpriteEngine';

// Tile ID constants (24x24 tiles in a 16-column grid inside a 512x512 atlas)
export const SPRITES = {
  // Player Normal (24x24, 4 animation patterns)
  PLAYER_IDLE_0: 0,
  PLAYER_IDLE_1: 1,
  PLAYER_LEFT: 2,
  PLAYER_RIGHT: 3,

  // Player Twin-Wing Powered (24x24, 4 animation patterns)
  PLAYER_PWR_IDLE_0: 4,
  PLAYER_PWR_IDLE_1: 5,
  PLAYER_PWR_LEFT: 6,
  PLAYER_PWR_RIGHT: 7,

  // Purser / Power-Up Ship (24x24, 4 animation patterns)
  PURSER_0: 8,
  PURSER_1: 9,
  PURSER_2: 10,
  PURSER_3: 11,

  // Projectiles (24x24 cells)
  SHOT_NORMAL_0: 12,
  SHOT_NORMAL_1: 13,
  SHOT_POWER_0: 14,
  SHOT_POWER_1: 15,

  // Enemy 1: Gira Spinner (24x24, 4 animation patterns)
  ENEMY_SPINNER_0: 16,
  ENEMY_SPINNER_1: 17,
  ENEMY_SPINNER_2: 18,
  ENEMY_SPINNER_3: 19,

  // Enemy 2: Swoop Interceptor (24x24, 4 animation patterns)
  ENEMY_SWOOP_0: 20,
  ENEMY_SWOOP_1: 21,
  ENEMY_SWOOP_2: 22,
  ENEMY_SWOOP_3: 23,

  // Enemy 3: Orbit Saucer (24x24, 4 animation patterns)
  ENEMY_SAUCER_0: 24,
  ENEMY_SAUCER_1: 25,
  ENEMY_SAUCER_2: 26,
  ENEMY_SAUCER_3: 27,

  // Enemy 4: Phantom Splitter (24x24, 4 animation patterns)
  ENEMY_PHANTOM_0: 28,
  ENEMY_PHANTOM_1: 29,
  ENEMY_PHANTOM_2: 30,
  ENEMY_PHANTOM_3: 31,

  // Explosion (24x24, 6 animation patterns)
  EXPLOSION_0: 32,
  EXPLOSION_1: 33,
  EXPLOSION_2: 34,
  EXPLOSION_3: 35,
  EXPLOSION_4: 36,
  EXPLOSION_5: 37,

  // Enemy Bullets (24x24, 4 animation patterns)
  EBULLET_0: 38,
  EBULLET_1: 39,
  EBULLET_2: 40,
  EBULLET_3: 41,

  // Ground Targets (24x24, multiple patterns)
  GROUND_TURRET_0: 42,
  GROUND_TURRET_1: 43,
  GROUND_BONUS_0: 44,
  GROUND_BONUS_1: 45,
  GROUND_BONUS_2: 46,
  GROUND_BONUS_3: 47,

  // Scrolling Megastructure Terrain Tiles (24x24)
  TILE_VOID: 48,
  TILE_PLATE_A: 49,
  TILE_PLATE_B: 50,
  TILE_CONDUIT_0: 51,
  TILE_CONDUIT_1: 52,
  TILE_EDGE_L: 53,
  TILE_EDGE_R: 54,
  TILE_CRATER: 55,
  TILE_REACTOR_0: 56,
  TILE_REACTOR_1: 57,
  TILE_DESTROYED: 58,

  // Boss "LARIOS CORE" (48x48 composed of 4 x 24x24 tiles, 4 anim states)
  // State 0: Armored Closed
  BOSS_TL_0: 64,
  BOSS_TR_0: 65,
  BOSS_BL_0: 66,
  BOSS_BR_0: 67,
  // State 1: Core Opening
  BOSS_TL_1: 68,
  BOSS_TR_1: 69,
  BOSS_BL_1: 70,
  BOSS_BR_1: 71,
  // State 2: Core Exposed A
  BOSS_TL_2: 72,
  BOSS_TR_2: 73,
  BOSS_BL_2: 74,
  BOSS_BR_2: 75,
  // State 3: Core Exposed B (pulsing)
  BOSS_TL_3: 76,
  BOSS_TR_3: 77,
  BOSS_BL_3: 78,
  BOSS_BR_3: 79,

  // Life Mini-icon (24x24)
  ICON_LIFE: 80,

  // Solid White Utility Cell (24x24)
  SOLID_WHITE: 255,
} as const;

const PALETTE: Record<string, string> = {
  '.': 'rgba(0,0,0,0)',
  'W': '#FFFFFF', // Pure white highlight
  'S': '#CBD5E1', // Silver hull
  'B': '#64748B', // Steel shadow
  'D': '#334155', // Dark steel
  'C': '#38BDF8', // Bright cyan plasma
  'c': '#0284C7', // Deep cyan
  'R': '#EF4444', // Arcade crimson
  'r': '#991B1B', // Dark crimson
  'O': '#F97316', // Thruster orange
  'Y': '#FACC15', // Gold / yellow core
  'G': '#22C55E', // Emerald bonus
  'g': '#15803D', // Deep emerald
  'P': '#A855F7', // Violet alien energy
  'p': '#6B21A8', // Deep violet
  'N': '#0F172A', // Deep navy plate
  'M': '#1E293B', // Mid slate plate
  'L': '#3B82F6', // Conduit blue
  'K': '#090D16', // Dark crater/shadow
};

function drawPattern(
  ctx: CanvasRenderingContext2D,
  tileId: number,
  rows: string[]
): void {
  const col = tileId % ATLAS_COLS;
  const row = Math.floor(tileId / ATLAS_COLS);
  const ox = col * TILE_SIZE;
  const oy = row * TILE_SIZE;

  for (let y = 0; y < 24; y++) {
    const line = rows[y] || '';
    for (let x = 0; x < 24; x++) {
      const ch = line[x] || '.';
      if (ch === '.') continue;
      const color = PALETTE[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  }
}

// Helper for crisp programmatic pixel drawing inside a 24x24 tile cell
function withTileCtx(
  ctx: CanvasRenderingContext2D,
  tileId: number,
  fn: (plot: (x: number, y: number, ch: string) => void, rect: (x: number, y: number, w: number, h: number, ch: string) => void) => void
): void {
  const col = tileId % ATLAS_COLS;
  const row = Math.floor(tileId / ATLAS_COLS);
  const ox = col * TILE_SIZE;
  const oy = row * TILE_SIZE;

  const plot = (x: number, y: number, ch: string) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= 24 || iy < 0 || iy >= 24) return;
    const c = PALETTE[ch];
    if (!c || ch === '.') return;
    ctx.fillStyle = c;
    ctx.fillRect(ox + ix, oy + iy, 1, 1);
  };

  const rect = (x: number, y: number, w: number, h: number, ch: string) => {
    const c = PALETTE[ch];
    if (!c || ch === '.') return;
    ctx.fillStyle = c;
    ctx.fillRect(ox + Math.round(x), oy + Math.round(y), Math.round(w), Math.round(h));
  };

  fn(plot, rect);
}

// Crisp 5x7 pixel font bitmaps rendered inside 8x8 cells at y = 400..431 in the 512x512 atlas
const FONT_CHARS: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  'A': ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  'B': ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  'C': ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  'D': ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  'E': ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  'F': ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  'G': ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  'H': ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  'I': ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  'J': ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  'K': ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  'L': ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  'M': ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  'N': ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  'O': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  'P': ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  'Q': ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  'R': ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  'S': ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  'T': ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  'U': ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  'V': ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  'W': ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  'X': ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  'Y': ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  'Z': ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  'α': ['00000', '01101', '10010', '10010', '10010', '01101', '00000'],
  'β': ['01110', '10001', '10001', '11110', '10001', '11110', '10000'],
  'γ': ['00000', '10001', '01010', '00100', '00100', '00100', '00000'],
  'δ': ['01110', '10000', '01100', '10010', '10010', '01100', '00000'],
  'ε': ['00000', '01110', '10000', '01100', '10000', '01110', '00000'],
  'ζ': ['11111', '00010', '01100', '10000', '01110', '00001', '00110'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

const FONT_KEYS = Object.keys(FONT_CHARS);
const FONT_BASE_Y = 400; // y = 400..431 in 512x512 atlas

export function drawPixelText(
  engine: WebGLSpriteEngine,
  text: string,
  x: number,
  y: number,
  color: { r?: number; g?: number; b?: number; a?: number } = {},
  scale = 1
): void {
  const upper = text.replace(/[a-z]/g, (c) => c.toUpperCase());
  const step = 6 * scale;
  for (let i = 0; i < upper.length; i++) {
    const ch = upper[i];
    const index = FONT_KEYS.indexOf(ch);
    if (index < 0) continue;
    const col = index % 32;
    const row = Math.floor(index / 32);
    engine.drawSubAtlas(
      col * 8,
      FONT_BASE_Y + row * 8,
      6,
      8,
      x + i * step,
      y,
      6 * scale,
      8 * scale,
      color
    );
  }
}

export function createSpriteAtlasCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create 2D context for sprite atlas.');
  }
  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

  // =========================================================
  // 1. PLAYER NORMAL FIGHTER (24x24, 4 animation patterns)
  // =========================================================
  const playerBase = [
    '...........WW...........',
    '...........WW...........',
    '..........WCCW..........',
    '..........WCCW..........',
    '.........WSWWSW.........',
    '.........WSSSWW.........',
    '........WSWWWWSS........',
    '........WCRSSRCW........',
    '.......WWCRCCRCWW.......',
    '.......WSSWWWWSSW.......',
    '......WWSSWWWWSSWW......',
    '.....WWWSSWWWWSSWWW.....',
    '....WWSSBSWWWWBSBSSW....',
    '...WWSSBBSWWWWBSSBBSW...',
    '..WWSBBSSWWCCWWSSBBSWW..',
    '.WWRBS.SSWWCCWWSS.SBRWW.',
    '.WRRS..SSWWWWWWSS..SRRW.',
    '.WW....SSWWWWWWSS....WW.',
    '.......SBBWWWWBBS.......',
    '.......SD..WW..DS.......',
  ];

  drawPattern(ctx, SPRITES.PLAYER_IDLE_0, [
    ...playerBase,
    '........OO....OO........',
    '........YY....YY........',
    '.........Y....Y.........',
    '........................',
  ]);

  drawPattern(ctx, SPRITES.PLAYER_IDLE_1, [
    ...playerBase,
    '........CC....CC........',
    '........WW....WW........',
    '........CC....CC........',
    '.........W....W.........',
  ]);

  drawPattern(ctx, SPRITES.PLAYER_LEFT, [
    '..........WW............',
    '..........WW............',
    '.........WCCW...........',
    '.........WCCW...........',
    '........WSWWSW..........',
    '........WSSSWW..........',
    '.......WSWWWWSS.........',
    '.......WCRSSRCW.........',
    '......WWCRCCRCWW........',
    '......WSSWWWWSSW........',
    '.....WWSSWWWWSSWW.......',
    '.....WWSSWWWWSSWWW......',
    '....WSSBSWWWWBSBSSW.....',
    '...WSSBBSWWWWBSSBBSW....',
    '...WSBBSSWWCCWWSSBBSWW..',
    '..WRBS.SSWWCCWWSS.SBRWW.',
    '..RRS..SSWWWWWWSS..SRRW.',
    '..W....SSWWWWWWSS....WW.',
    '.......SBBWWWWBBS.......',
    '.......SD..WW..DS.......',
    '........OO....OO........',
    '........YY....YY........',
    '.........Y....Y.........',
    '........................',
  ]);

  drawPattern(ctx, SPRITES.PLAYER_RIGHT, [
    '............WW..........',
    '............WW..........',
    '...........WCCW.........',
    '...........WCCW.........',
    '..........WSWWSW........',
    '..........WSSSWW........',
    '.........WSWWWWSS.......',
    '.........WCRSSRCW.......',
    '........WWCRCCRCWW......',
    '........WSSWWWWSSW......',
    '.......WWSSWWWWSSWW.....',
    '......WWWSSWWWWSSWW.....',
    '.....WSSBSWWWWBSBSSW....',
    '....WSSBBSWWWWBSSBBSW...',
    '..WWSSBBSWWCCWWSSBBWS...',
    '.WWRBS.SSWWCCWWSS.SBRW..',
    '.WRRS..SSWWWWWWSS..SRR..',
    '.WW....SSWWWWWWSS....W..',
    '.......SBBWWWWBBS.......',
    '.......SD..WW..DS.......',
    '........OO....OO........',
    '........YY....YY........',
    '.........Y....Y.........',
    '........................',
  ]);

  // =========================================================
  // 2. PLAYER POWERED TWIN-WING FIGHTER (24x24, 4 patterns)
  // =========================================================
  const playerPwrBase = [
    '..C..................C..',
    '..W........WW........W..',
    '.YCY.......WW.......YCY.',
    '.WYW......WCCW......WYW.',
    '.WCW.....WSWWSW.....WCW.',
    'WYCYW....WSSSWW....WYCYW',
    'WSWSW...WSWWWWSS...WSWSW',
    'WRSWW...WCRSSRCW...WWSRW',
    'WWSWW..WWCRCCRCWW..WWSWW',
    'WWSSW.WWSSWWWWSSWW.WSSWW',
    'WWSSWWWSSSWWWWSSSWWWSSWW',
    'WRSBSWSSSWWWWWSSSWWSBSRW',
    'WRSBBSBSWWWWWWWWBSBBBSRW',
    'WW.BBSSSWWWYYWWWSSSB..WW',
    '...BBSSSWWWYYWWWSSSB....',
    '....SSSSWWWWWWWWSSSS....',
    '....SSSSWWWWWWWWSSSS....',
    '....YSBBWWWWWWWWBBSY....',
    '....YSB..WWWWWW..BSY....',
    '.....SD....WW....DS.....',
  ];

  drawPattern(ctx, SPRITES.PLAYER_PWR_IDLE_0, [
    ...playerPwrBase,
    '......OOO......OOO......',
    '.......YY......YY.......',
    '........W......W........',
    '........................',
  ]);

  drawPattern(ctx, SPRITES.PLAYER_PWR_IDLE_1, [
    '...........WW...........',
    '..W........WW........W..',
    '.CYC......WCCW......CYC.',
    '.WCW......WCCW......WCW.',
    '.YCY.....WSWWSW.....YCY.',
    'WCWCW....WSSSWW....WCWCW',
    'WSWSW...WSWWWWSS...WSWSW',
    'WRSWW...WCRSSRCW...WWSRW',
    'WWSWW..WWCRCCRCWW..WWSWW',
    'WWSSW.WWSSWWWWSSWW.WSSWW',
    'WWSSWWWSSSWWWWSSSWWWSSWW',
    'WRSBSWSSSWWWWWSSSWWSBSRW',
    'WRSBBSBSWWWWWWWWBSBBBSRW',
    'WW.BBSSSWWWCCWWWSSSB..WW',
    '...BBSSSWWWCCWWWSSSB....',
    '....SSSSWWWWWWWWSSSS....',
    '....SSSSWWWWWWWWSSSS....',
    '....CSBBWWWWWWWWBBSC....',
    '....CSB..WWWWWW..BSC....',
    '.....SD....WW....DS.....',
    '......CCC......CCC......',
    '......WWW......WWW......',
    '.......CC......CC.......',
    '........................',
  ]);

  drawPattern(ctx, SPRITES.PLAYER_PWR_LEFT, [
    '.C.................C....',
    '.W........WW.......W....',
    'YCY.......WW......YCY...',
    'WYW......WCCW.....WYW...',
    'WCW.....WSWWSW....WCW...',
    'YCYW....WSSSWW...WYCYW..',
    'SWSW...WSWWWWSS..WSWSW..',
    'RSWW...WCRSSRCW..WWSRW..',
    'WSWW..WWCRCCRCWW.WWSWW..',
    'WSSW.WWSSWWWWSSWWWSSWW..',
    'WSSWWWSSSWWWWSSSWWSSWW..',
    'RSBSWSSSWWWWWSSSWBSBRW..',
    'RSBBSBSWWWWWWWWBSBBBSRW.',
    'W..BBSSSWWWYYWWWSSSB.WW.',
    '...BBSSSWWWYYWWWSSSB....',
    '....SSSSWWWWWWWWSSSS....',
    '....SSSSWWWWWWWWSSSS....',
    '....YSBBWWWWWWWWBBSY....',
    '....YSB..WWWWWW..BSY....',
    '.....SD....WW....DS.....',
    '......OOO......OO.......',
    '.......YY......Y........',
    '........W...............',
    '........................',
  ]);

  drawPattern(ctx, SPRITES.PLAYER_PWR_RIGHT, [
    '....C.................C.',
    '....W.......WW........W.',
    '...YCY......WW.......YCY',
    '...WYW.....WCCW......WYW',
    '...WCW....WSWWSW.....WCW',
    '..WYCYW...WSSSWW....WYCY',
    '..WSWSW..WSWWWWSS...WSWS',
    '..WRSWW..WCRSSRCW...WWSR',
    '..WWSWW.WWCRCCRCWW..WWSW',
    '..WWSSWWWSSWWWWSSWW.WSSW',
    '..WWSSWWSSSWWWWSSSWWWSSW',
    '..WRBSBWSSSWWWWWSSSWBSBR',
    '.WRSBBBSBWWWWWWWWBSBBSBR',
    '.WW.BSSSWWWYYWWWSSSB..WW',
    '....BSSSWWWYYWWWSSSB....',
    '....SSSSWWWWWWWWSSSS....',
    '....SSSSWWWWWWWWSSSS....',
    '....YSBBWWWWWWWWBBSY....',
    '....YSB..WWWWWW..BSY....',
    '.....SD....WW....DS.....',
    '.......OO......OOO......',
    '........Y......YY.......',
    '...............W........',
    '........................',
  ]);

  // =========================================================
  // 3. PURSER POWER-UP MODULE (24x24, 4 animation patterns)
  // =========================================================
  const purserColors = [
    ['Y', 'W', 'C'],
    ['C', 'Y', 'W'],
    ['O', 'W', 'C'],
    ['W', 'C', 'Y'],
  ];
  for (let f = 0; f < 4; f++) {
    const [outer, mid, core] = purserColors[f];
    withTileCtx(ctx, SPRITES.PURSER_0 + f, (plot) => {
      for (let y = 0; y < 24; y++) {
        for (let x = 0; x < 24; x++) {
          const dx = x - 11.5;
          const dy = y - 11.5;
          const dist = Math.hypot(dx, dy);
          if (dist > 11.2 || dist < 1.5 && f % 2 === 1) {
            if (dist < 1.5) plot(x, y, 'W');
            continue;
          }
          if (dist >= 9.6) plot(x, y, outer);
          else if (dist >= 7.6) plot(x, y, mid);
          else if (dist >= 5.2) plot(x, y, core);
          else if (dist >= 2.8) plot(x, y, mid);
          else plot(x, y, 'W');
        }
      }
      // 4 energy prongs rotating slightly across frames
      const rot = (f * Math.PI) / 4;
      for (let k = 0; k < 4; k++) {
        const a = rot + (k * Math.PI) / 2;
        for (let r = 8; r <= 11; r++) {
          plot(11.5 + Math.cos(a) * r, 11.5 + Math.sin(a) * r, 'W');
        }
      }
    });
  }

  // =========================================================
  // 4. PROJECTILES (24x24 cells)
  // =========================================================
  drawPattern(ctx, SPRITES.SHOT_NORMAL_0, [
    '......CC........CC......',
    '......WW........WW......',
    '......WW........WW......',
    '......CC........CC......',
    '......CC........CC......',
    '......cC........cC......',
    '......cC........cC......',
    '......c..........c......',
    '........................',
    '........................',
    '........................',
    '........................',
  ]);

  drawPattern(ctx, SPRITES.SHOT_NORMAL_1, [
    '......WW........WW......',
    '......CC........CC......',
    '......WW........WW......',
    '......WW........WW......',
    '......CC........CC......',
    '......CC........CC......',
    '......cC........cC......',
    '......c..........c......',
    '........................',
    '........................',
    '........................',
    '........................',
  ]);

  drawPattern(ctx, SPRITES.SHOT_POWER_0, [
    '..YY......WWWW......YY..',
    '..WW......CCCC......WW..',
    '..CC......WWWW......CC..',
    '..CC......WWWW......CC..',
    '..YY......CCCC......YY..',
    '..OO......cCCc......OO..',
    '..OO.......cc.......OO..',
    '...........c............',
    '........................',
    '........................',
    '........................',
    '........................',
  ]);

  drawPattern(ctx, SPRITES.SHOT_POWER_1, [
    '..WW......YYYY......WW..',
    '..CC......WWWW......CC..',
    '..WW......CCCC......WW..',
    '..YY......CCCC......YY..',
    '..OO......YYYY......OO..',
    '..OO......CCCC......OO..',
    '...........cc...........',
    '........................',
    '........................',
    '........................',
    '........................',
    '........................',
  ]);

  // =========================================================
  // 5. ENEMY 1: GIRA SPINNER (24x24, 4 rotation frames)
  // =========================================================
  for (let f = 0; f < 4; f++) {
    const baseAngle = (f * Math.PI) / 8;
    withTileCtx(ctx, SPRITES.ENEMY_SPINNER_0 + f, (plot) => {
      // 4 rotating metallic blades
      for (let b = 0; b < 4; b++) {
        const a = baseAngle + (b * Math.PI) / 2;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        const px = -sin;
        const py = cos;
        for (let r = 4; r <= 11.2; r += 0.5) {
          const halfW = r > 9 ? 1.2 : 2.1;
          for (let w = -halfW; w <= halfW; w += 0.5) {
            const ch = r > 9.5 ? 'W' : Math.abs(w) > 1.2 ? 'S' : 'R';
            plot(11.5 + cos * r + px * w, 11.5 + sin * r + py * w, ch);
          }
        }
      }
      // Central hub
      for (let y = 6; y <= 17; y++) {
        for (let x = 6; x <= 17; x++) {
          const d = Math.hypot(x - 11.5, y - 11.5);
          if (d <= 5.5) {
            plot(x, y, d > 4.2 ? 'S' : d > 2.6 ? 'Y' : f % 2 === 0 ? 'C' : 'W');
          }
        }
      }
    });
  }

  // =========================================================
  // 6. ENEMY 2: SWOOP INTERCEPTOR (24x24, 4 wing/thruster frames)
  // =========================================================
  for (let f = 0; f < 4; f++) {
    const wingSpread = f === 0 ? 10 : f === 1 ? 9 : f === 2 ? 8 : 9;
    withTileCtx(ctx, SPRITES.ENEMY_SWOOP_0 + f, (plot, rect) => {
      // Top thrusters
      const thrustColor = f % 2 === 0 ? 'O' : 'C';
      rect(9, 1, 2, 3, thrustColor);
      rect(13, 1, 2, 3, thrustColor);
      rect(9, 3, 2, 1, 'Y');
      rect(13, 3, 2, 1, 'Y');

      // Swept crimson-silver wings
      for (let y = 5; y <= 15; y++) {
        const t = (y - 5) / 10;
        const span = Math.round(wingSpread * (1 - t * 0.45));
        for (let dx = -span; dx <= span; dx++) {
          const ax = Math.abs(dx);
          let ch = 'R';
          if (ax >= span - 1) ch = 'W';
          else if (ax >= span - 3) ch = 'S';
          else if (ax <= 3) ch = y < 12 ? 'Y' : 'C';
          else if (ax <= 5) ch = 'R';
          plot(11.5 + dx, y, ch);
        }
      }
      // Forward nose cone
      rect(10, 16, 4, 4, 'S');
      rect(11, 16, 2, 5, 'W');
      plot(11, 21, 'R');
      plot(12, 21, 'R');
      // Core eye
      rect(10, 10, 4, 3, f === 1 ? 'W' : 'C');
    });
  }

  // =========================================================
  // 7. ENEMY 3: ORBIT SAUCER (24x24, 4 rim light frames)
  // =========================================================
  for (let f = 0; f < 4; f++) {
    withTileCtx(ctx, SPRITES.ENEMY_SAUCER_0 + f, (plot) => {
      for (let y = 0; y < 24; y++) {
        for (let x = 0; x < 24; x++) {
          const dx = x - 11.5;
          const dy = y - 11.5;
          const d = Math.hypot(dx, dy);
          if (d > 11.2) continue;
          if (d >= 9.7) {
            plot(x, y, 'S');
          } else if (d >= 5.5) {
            plot(x, y, 'B');
          } else if (d >= 4.2) {
            plot(x, y, 'W');
          } else if (d >= 2.1) {
            plot(x, y, f === 3 ? 'R' : 'G');
          } else {
            plot(x, y, f === 3 ? 'O' : 'W');
          }
        }
      }
      // 4 rotating rim beacons
      const colors = ['R', 'Y', 'C', 'G'];
      for (let k = 0; k < 4; k++) {
        const angle = (f * Math.PI) / 4 + (k * Math.PI) / 2;
        const bx = Math.round(11.5 + Math.cos(angle) * 7.5);
        const by = Math.round(11.5 + Math.sin(angle) * 7.5);
        const c = colors[(k + f) % colors.length];
        plot(bx, by, c);
        plot(bx + 1, by, c);
        plot(bx, by + 1, c);
        plot(bx + 1, by + 1, c);
      }
    });
  }

  // =========================================================
  // 8. ENEMY 4: PHANTOM SPLITTER (24x24, 4 energy phase frames)
  // =========================================================
  const phantomPalettes = [
    ['P', 'C', 'Y', 'W'],
    ['W', 'P', 'Y', 'C'],
    ['C', 'P', 'W', 'Y'],
    ['Y', 'W', 'P', 'C'],
  ];
  for (let f = 0; f < 4; f++) {
    const [cOuter, cMid, cInner, cCore] = phantomPalettes[f];
    withTileCtx(ctx, SPRITES.ENEMY_PHANTOM_0 + f, (plot) => {
      for (let y = 0; y < 24; y++) {
        for (let x = 0; x < 24; x++) {
          const manhattan = Math.abs(x - 11.5) + Math.abs(y - 11.5);
          if (manhattan > 11.2) continue;
          if (manhattan >= 9.2) plot(x, y, cOuter);
          else if (manhattan >= 6.8) plot(x, y, 'W');
          else if (manhattan >= 4.5) plot(x, y, cMid);
          else if (manhattan >= 2.2) plot(x, y, cInner);
          else plot(x, y, cCore);
        }
      }
    });
  }

  // =========================================================
  // 9. EXPLOSION (24x24, 6 animation patterns)
  // =========================================================
  for (let f = 0; f < 6; f++) {
    withTileCtx(ctx, SPRITES.EXPLOSION_0 + f, (plot) => {
      const outerR = 3.5 + f * 1.65;
      const innerR = Math.max(0, (f - 1.5) * 2.1);
      for (let y = 0; y < 24; y++) {
        for (let x = 0; x < 24; x++) {
          const dx = x - 11.5;
          const dy = y - 11.5;
          const d = Math.hypot(dx, dy);
          if (d > outerR || d < innerR) continue;
          const angle = Math.atan2(dy, dx);
          const spike = Math.abs(Math.sin(angle * 4 + f * 0.5));
          if (f >= 4 && spike < 0.55) continue;
          if (d < outerR * 0.45) plot(x, y, f < 2 ? 'W' : 'Y');
          else if (d < outerR * 0.75) plot(x, y, f < 3 ? 'Y' : 'O');
          else plot(x, y, f < 4 ? 'R' : 'r');
        }
      }
    });
  }

  // =========================================================
  // 10. ENEMY BULLETS (24x24, 4 pulsing frames, centered 8x8 orb)
  // =========================================================
  const bulletSchemes = [
    ['O', 'Y', 'W'],
    ['R', 'O', 'W'],
    ['C', 'W', 'W'],
    ['Y', 'O', 'W'],
  ];
  for (let f = 0; f < 4; f++) {
    const [bOuter, bMid, bCore] = bulletSchemes[f];
    withTileCtx(ctx, SPRITES.EBULLET_0 + f, (plot) => {
      const maxR = f === 1 ? 4.4 : 3.8;
      for (let y = 7; y <= 16; y++) {
        for (let x = 7; x <= 16; x++) {
          const d = Math.hypot(x - 11.5, y - 11.5);
          if (d > maxR) continue;
          if (d > maxR - 1.2) plot(x, y, bOuter);
          else if (d > 1.5) plot(x, y, bMid);
          else plot(x, y, bCore);
        }
      }
    });
  }

  // =========================================================
  // 11. GROUND TARGETS & MYSTERY BONUS PANELS (24x24)
  // =========================================================
  for (let f = 0; f < 2; f++) {
    withTileCtx(ctx, SPRITES.GROUND_TURRET_0 + f, (_plot, rect) => {
      rect(2, 2, 20, 20, 'D');
      rect(3, 3, 18, 18, 'B');
      rect(4, 4, 16, 16, 'S');
      rect(6, 6, 12, 12, 'D');
      rect(7, 7, 10, 10, f === 0 ? 'R' : 'Y');
      rect(9, 9, 6, 6, f === 0 ? 'O' : 'W');
      rect(10, 10, 4, 4, 'W');
      // Barrel
      rect(10, 18, 4, 5, f === 0 ? 'S' : 'C');
      rect(11, 21, 2, 2, f === 0 ? 'W' : 'C');
    });
  }

  const bonusFrames = [
    ['G', 'g', 'Y', 'W', 'C'],
    ['Y', 'g', 'C', 'W', 'G'],
    ['C', 'g', 'W', 'Y', 'G'],
    ['W', 'g', 'G', 'C', 'Y'],
  ];
  for (let f = 0; f < 4; f++) {
    const [b1, b2, b3, b4, b5] = bonusFrames[f];
    withTileCtx(ctx, SPRITES.GROUND_BONUS_0 + f, (_plot, rect) => {
      rect(1, 1, 22, 22, b1);
      rect(2, 2, 20, 20, b2);
      rect(4, 4, 16, 16, b3);
      rect(5, 5, 14, 14, b2);
      rect(7, 7, 10, 10, b1);
      rect(8, 8, 8, 8, b4);
      rect(10, 10, 4, 4, b5);
    });
  }

  // =========================================================
  // 12. SCROLLING MEGASTRUCTURE TERRAIN TILES (24x24)
  // =========================================================
  // TILE_VOID is left transparent

  withTileCtx(ctx, SPRITES.TILE_PLATE_A, (_plot, rect) => {
    rect(0, 0, 24, 24, 'M');
    rect(1, 1, 22, 21, 'N');
    rect(4, 4, 4, 4, 'D');
    rect(16, 4, 4, 4, 'D');
    rect(4, 15, 4, 4, 'D');
    rect(16, 15, 4, 4, 'D');
    rect(9, 9, 6, 6, 'M');
    rect(10, 10, 4, 4, 'D');
    rect(0, 23, 24, 1, 'K');
  });

  withTileCtx(ctx, SPRITES.TILE_PLATE_B, (_plot, rect) => {
    rect(0, 0, 24, 24, 'N');
    rect(1, 1, 22, 21, 'M');
    rect(2, 2, 20, 19, 'N');
    rect(5, 5, 3, 3, 'M');
    rect(16, 5, 3, 3, 'M');
    rect(5, 15, 3, 3, 'M');
    rect(16, 15, 3, 3, 'M');
    rect(8, 8, 8, 8, 'D');
    rect(10, 10, 4, 4, 'K');
    rect(0, 23, 24, 1, 'K');
  });

  for (let f = 0; f < 2; f++) {
    withTileCtx(ctx, SPRITES.TILE_CONDUIT_0 + f, (_plot, rect) => {
      rect(0, 0, 24, 24, 'N');
      rect(0, 5, 24, 2, 'M');
      rect(0, 17, 24, 2, 'M');
      rect(9, 0, 6, 24, 'M');
      rect(10, 0, 4, 24, 'L');
      rect(11, 0, 2, 24, f === 0 ? 'C' : 'L');
      if (f === 1) {
        rect(11, 4, 2, 4, 'C');
        rect(11, 15, 2, 4, 'C');
      }
      rect(0, 23, 24, 1, 'K');
    });
  }

  withTileCtx(ctx, SPRITES.TILE_EDGE_L, (_plot, rect) => {
    for (let y = 0; y < 24; y++) {
      const indent = 6 + Math.round(Math.sin(y * 0.5) * 2);
      rect(indent, y, 24 - indent, 1, 'N');
      rect(indent, y, 2, 1, 'D');
      rect(indent + 2, y, 1, 1, y % 4 === 0 ? 'S' : 'M');
    }
    rect(8, 23, 16, 1, 'K');
  });

  withTileCtx(ctx, SPRITES.TILE_EDGE_R, (_plot, rect) => {
    for (let y = 0; y < 24; y++) {
      const width = 18 - Math.round(Math.sin(y * 0.5) * 2);
      rect(0, y, width, 1, 'N');
      rect(width - 2, y, 2, 1, 'D');
      rect(width - 3, y, 1, 1, y % 4 === 0 ? 'S' : 'M');
    }
    rect(0, 23, 16, 1, 'K');
  });

  withTileCtx(ctx, SPRITES.TILE_CRATER, (plot, rect) => {
    rect(0, 0, 24, 24, 'N');
    rect(1, 1, 22, 22, 'M');
    for (let y = 3; y <= 20; y++) {
      for (let x = 3; x <= 20; x++) {
        const d = Math.hypot(x - 11.5, y - 11.5);
        if (d <= 8.2) plot(x, y, d > 6.5 ? 'D' : 'K');
      }
    }
  });

  for (let f = 0; f < 2; f++) {
    withTileCtx(ctx, SPRITES.TILE_REACTOR_0 + f, (_plot, rect) => {
      rect(0, 0, 24, 24, 'D');
      rect(2, 2, 20, 20, 'B');
      rect(3, 3, 18, 18, 'S');
      rect(5, 5, 14, 14, f === 0 ? 'C' : 'P');
      rect(7, 7, 10, 10, 'B');
      rect(8, 8, 8, 8, f === 0 ? 'P' : 'C');
      rect(10, 10, 4, 4, 'W');
    });
  }

  withTileCtx(ctx, SPRITES.TILE_DESTROYED, (_plot, rect) => {
    rect(0, 0, 24, 24, 'N');
    rect(2, 2, 20, 20, 'K');
    rect(4, 5, 5, 4, 'D');
    rect(14, 4, 5, 5, 'D');
    rect(9, 10, 6, 4, 'D');
    rect(5, 16, 6, 4, 'D');
    rect(15, 15, 4, 5, 'D');
  });

  // =========================================================
  // 13. BOSS "LARIOS CORE" (48x48 composed of 4 x 24x24 tiles, 4 states)
  // =========================================================
  for (let state = 0; state < 4; state++) {
    const baseTile = SPRITES.BOSS_TL_0 + state * 4;
    // Render full 48x48 boss onto a tiny scratch canvas then slice into 4 x 24x24 tiles
    const scratch = document.createElement('canvas');
    scratch.width = 48;
    scratch.height = 48;
    const sctx = scratch.getContext('2d')!;
    const sPlot = (x: number, y: number, ch: string) => {
      const c = PALETTE[ch];
      if (!c || ch === '.') return;
      sctx.fillStyle = c;
      sctx.fillRect(Math.round(x), Math.round(y), 1, 1);
    };

    for (let y = 0; y < 48; y++) {
      for (let x = 0; x < 48; x++) {
        const dx = x - 23.5;
        const dy = y - 23.5;
        const d = Math.hypot(dx, dy);
        if (d > 23.2) continue;

        if (d >= 21.6) {
          sPlot(x, y, 'W');
        } else if (d >= 19.2) {
          sPlot(x, y, 'S');
        } else if (d >= 13.0) {
          // Outer hull plating with crimson/cyan wing nodes
          const onBolt = Math.abs(dx) > 10 && Math.abs(dy) > 10 && Math.abs(Math.abs(dx) - Math.abs(dy)) < 3;
          if (onBolt) {
            sPlot(x, y, state >= 2 ? 'C' : 'R');
          } else {
            sPlot(x, y, (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? 'B' : 'D');
          }
        } else {
          // Central core chamber
          if (state === 0) {
            // Closed armor
            sPlot(x, y, Math.abs(dx) < 1.5 || Math.abs(dy) < 1.5 ? 'K' : 'S');
          } else if (state === 1) {
            // Armor parting
            const slit = 5;
            if (Math.abs(dx) < slit && Math.abs(dy) < slit) {
              sPlot(x, y, d < 3 ? 'W' : 'R');
            } else {
              sPlot(x, y, d > 11 ? 'S' : 'D');
            }
          } else {
            // Core fully exposed (State 2 & 3 pulsing)
            const pulse = state === 3;
            if (d >= 10.5) sPlot(x, y, 'K');
            else if (d >= 7.5) sPlot(x, y, pulse ? 'W' : 'R');
            else if (d >= 4.5) sPlot(x, y, pulse ? 'C' : 'O');
            else if (d >= 2.2) sPlot(x, y, pulse ? 'Y' : 'Y');
            else sPlot(x, y, 'W');
          }
        }
      }
    }

    // Copy 4 quadrants (24x24 each) into atlas
    const quadCoords = [
      [0, 0],
      [24, 0],
      [0, 24],
      [24, 24],
    ];
    for (let q = 0; q < 4; q++) {
      const tid = baseTile + q;
      const col = tid % ATLAS_COLS;
      const row = Math.floor(tid / ATLAS_COLS);
      ctx.drawImage(
        scratch,
        quadCoords[q][0],
        quadCoords[q][1],
        24,
        24,
        col * TILE_SIZE,
        row * TILE_SIZE,
        24,
        24
      );
    }
  }

  // =========================================================
  // 14. MINI LIFE ICON (24x24) & SOLID WHITE (24x24)
  // =========================================================
  drawPattern(ctx, SPRITES.ICON_LIFE, [
    '...........WW...........',
    '...........WW...........',
    '..........WCCW..........',
    '..........WCCW..........',
    '.........WSWWSW.........',
    '........WSWWWWSS........',
    '........WCRSSRCW........',
    '.......WWCRCCRCWW.......',
    '......WWSSWWWWSSWW......',
    '....WWSSBSWWWWBSBSSW....',
    '...WWSSBBSWWWWBSSBBSW...',
    '..WWRBS.SSWWWWSS.SBRWW..',
    '..WRRS..SSWWWWSS..SRRW..',
    '..WW....SBBWWBBS....WW..',
    '........OO....OO........',
    '........YY....YY........',
  ]);

  // Solid White Utility Tile (Slot 255)
  ctx.fillStyle = '#FFFFFF';
  const swCol = SPRITES.SOLID_WHITE % ATLAS_COLS;
  const swRow = Math.floor(SPRITES.SOLID_WHITE / ATLAS_COLS);
  ctx.fillRect(swCol * TILE_SIZE, swRow * TILE_SIZE, TILE_SIZE, TILE_SIZE);

  // =========================================================
  // 15. 8x8 ARCADE BITMAP FONT (y = 400..431)
  // =========================================================
  ctx.fillStyle = '#FFFFFF';
  for (let i = 0; i < FONT_KEYS.length; i++) {
    const ch = FONT_KEYS[i];
    const bitmap = FONT_CHARS[ch];
    const col = i % 32;
    const row = Math.floor(i / 32);
    const fx = col * 8;
    const fy = FONT_BASE_Y + row * 8;
    for (let y = 0; y < 7; y++) {
      const line = bitmap[y];
      for (let x = 0; x < 5; x++) {
        if (line[x] === '1') {
          ctx.fillRect(fx + x, fy + y, 1, 1);
        }
      }
    }
  }

  return canvas;
}

export interface SpriteCatalogEntry {
  id: string;
  label: string;
  category: 'player' | 'enemy' | 'terrain' | 'boss' | 'fx';
  frames: { tileId: number; name: string }[];
}

export const ARCADE_PALETTE_SWATCHES: { code: string; hex: string; label: string }[] = [
  { code: 'W', hex: '#FFFFFF', label: 'White' },
  { code: 'S', hex: '#CBD5E1', label: 'Silver' },
  { code: 'B', hex: '#64748B', label: 'Steel' },
  { code: 'D', hex: '#334155', label: 'Dark Steel' },
  { code: 'M', hex: '#1E293B', label: 'Slate Plate' },
  { code: 'N', hex: '#0F172A', label: 'Deep Navy' },
  { code: 'K', hex: '#090D16', label: 'Shadow' },
  { code: 'C', hex: '#38BDF8', label: 'Cyan Plasma' },
  { code: 'c', hex: '#0284C7', label: 'Deep Cyan' },
  { code: 'L', hex: '#3B82F6', label: 'Conduit Blue' },
  { code: 'R', hex: '#EF4444', label: 'Crimson' },
  { code: 'r', hex: '#991B1B', label: 'Dark Red' },
  { code: 'O', hex: '#F97316', label: 'Orange' },
  { code: 'Y', hex: '#FACC15', label: 'Gold' },
  { code: 'G', hex: '#22C55E', label: 'Emerald' },
  { code: 'g', hex: '#15803D', label: 'Deep Green' },
  { code: 'P', hex: '#A855F7', label: 'Violet' },
  { code: 'p', hex: '#6B21A8', label: 'Deep Violet' },
];

export const SPRITE_CATALOG: SpriteCatalogEntry[] = [
  {
    id: 'player_normal',
    label: '自機 (通常)',
    category: 'player',
    frames: [
      { tileId: SPRITES.PLAYER_IDLE_0, name: '待機 A' },
      { tileId: SPRITES.PLAYER_IDLE_1, name: '待機 B' },
      { tileId: SPRITES.PLAYER_LEFT, name: '左傾き' },
      { tileId: SPRITES.PLAYER_RIGHT, name: '右傾き' },
    ],
  },
  {
    id: 'player_powered',
    label: '自機 (ツイン強化)',
    category: 'player',
    frames: [
      { tileId: SPRITES.PLAYER_PWR_IDLE_0, name: '強化 A' },
      { tileId: SPRITES.PLAYER_PWR_IDLE_1, name: '強化 B' },
      { tileId: SPRITES.PLAYER_PWR_LEFT, name: '強化 左' },
      { tileId: SPRITES.PLAYER_PWR_RIGHT, name: '強化 右' },
    ],
  },
  {
    id: 'purser',
    label: 'パーサー (合体機)',
    category: 'player',
    frames: [
      { tileId: SPRITES.PURSER_0, name: 'Frame 1' },
      { tileId: SPRITES.PURSER_1, name: 'Frame 2' },
      { tileId: SPRITES.PURSER_2, name: 'Frame 3' },
      { tileId: SPRITES.PURSER_3, name: 'Frame 4' },
    ],
  },
  {
    id: 'enemy_spinner',
    label: '敵1: スピナー',
    category: 'enemy',
    frames: [
      { tileId: SPRITES.ENEMY_SPINNER_0, name: '回転 1' },
      { tileId: SPRITES.ENEMY_SPINNER_1, name: '回転 2' },
      { tileId: SPRITES.ENEMY_SPINNER_2, name: '回転 3' },
      { tileId: SPRITES.ENEMY_SPINNER_3, name: '回転 4' },
    ],
  },
  {
    id: 'enemy_swoop',
    label: '敵2: スウープ機',
    category: 'enemy',
    frames: [
      { tileId: SPRITES.ENEMY_SWOOP_0, name: '飛行 1' },
      { tileId: SPRITES.ENEMY_SWOOP_1, name: '飛行 2' },
      { tileId: SPRITES.ENEMY_SWOOP_2, name: '飛行 3' },
      { tileId: SPRITES.ENEMY_SWOOP_3, name: '飛行 4' },
    ],
  },
  {
    id: 'enemy_saucer',
    label: '敵3: ソーサー',
    category: 'enemy',
    frames: [
      { tileId: SPRITES.ENEMY_SAUCER_0, name: '回転灯 1' },
      { tileId: SPRITES.ENEMY_SAUCER_1, name: '回転灯 2' },
      { tileId: SPRITES.ENEMY_SAUCER_2, name: '回転灯 3' },
      { tileId: SPRITES.ENEMY_SAUCER_3, name: '警戒発光' },
    ],
  },
  {
    id: 'enemy_phantom',
    label: '敵4: ファントム',
    category: 'enemy',
    frames: [
      { tileId: SPRITES.ENEMY_PHANTOM_0, name: '位相 1' },
      { tileId: SPRITES.ENEMY_PHANTOM_1, name: '位相 2' },
      { tileId: SPRITES.ENEMY_PHANTOM_2, name: '位相 3' },
      { tileId: SPRITES.ENEMY_PHANTOM_3, name: '位相 4' },
    ],
  },
  {
    id: 'ground_targets',
    label: '地上施設・ボーナス',
    category: 'terrain',
    frames: [
      { tileId: SPRITES.GROUND_TURRET_0, name: '砲台 1' },
      { tileId: SPRITES.GROUND_TURRET_1, name: '砲台 2' },
      { tileId: SPRITES.TILE_REACTOR_0, name: '炉心 1' },
      { tileId: SPRITES.TILE_REACTOR_1, name: '炉心 2' },
      { tileId: SPRITES.GROUND_BONUS_0, name: 'ボーナス 1' },
      { tileId: SPRITES.GROUND_BONUS_1, name: 'ボーナス 2' },
      { tileId: SPRITES.GROUND_BONUS_2, name: 'ボーナス 3' },
      { tileId: SPRITES.GROUND_BONUS_3, name: 'ボーナス 4' },
    ],
  },
  {
    id: 'terrain_tiles',
    label: '地形タイル',
    category: 'terrain',
    frames: [
      { tileId: SPRITES.TILE_PLATE_A, name: '装甲 A' },
      { tileId: SPRITES.TILE_PLATE_B, name: '装甲 B' },
      { tileId: SPRITES.TILE_CONDUIT_0, name: '導線 1' },
      { tileId: SPRITES.TILE_CONDUIT_1, name: '導線 2' },
      { tileId: SPRITES.TILE_EDGE_L, name: '左端' },
      { tileId: SPRITES.TILE_EDGE_R, name: '右端' },
      { tileId: SPRITES.TILE_CRATER, name: 'クレーター' },
      { tileId: SPRITES.TILE_DESTROYED, name: '破壊跡' },
    ],
  },
  {
    id: 'boss_closed',
    label: 'ボス: 装甲閉鎖',
    category: 'boss',
    frames: [
      { tileId: SPRITES.BOSS_TL_0, name: '左上' },
      { tileId: SPRITES.BOSS_TR_0, name: '右上' },
      { tileId: SPRITES.BOSS_BL_0, name: '左下' },
      { tileId: SPRITES.BOSS_BR_0, name: '右下' },
    ],
  },
  {
    id: 'boss_open',
    label: 'ボス: コア露出',
    category: 'boss',
    frames: [
      { tileId: SPRITES.BOSS_TL_2, name: '左上 A' },
      { tileId: SPRITES.BOSS_TR_2, name: '右上 A' },
      { tileId: SPRITES.BOSS_BL_2, name: '左下 A' },
      { tileId: SPRITES.BOSS_BR_2, name: '右下 A' },
      { tileId: SPRITES.BOSS_TL_3, name: '左上 B' },
      { tileId: SPRITES.BOSS_TR_3, name: '右上 B' },
      { tileId: SPRITES.BOSS_BL_3, name: '左下 B' },
      { tileId: SPRITES.BOSS_BR_3, name: '右下 B' },
    ],
  },
  {
    id: 'shots_fx',
    label: 'ショット・敵弾',
    category: 'fx',
    frames: [
      { tileId: SPRITES.SHOT_NORMAL_0, name: '通常弾 1' },
      { tileId: SPRITES.SHOT_NORMAL_1, name: '通常弾 2' },
      { tileId: SPRITES.SHOT_POWER_0, name: '強化弾 1' },
      { tileId: SPRITES.SHOT_POWER_1, name: '強化弾 2' },
      { tileId: SPRITES.EBULLET_0, name: '敵弾 1' },
      { tileId: SPRITES.EBULLET_1, name: '敵弾 2' },
      { tileId: SPRITES.EBULLET_2, name: '敵弾 3' },
      { tileId: SPRITES.EBULLET_3, name: '敵弾 4' },
    ],
  },
  {
    id: 'explosions',
    label: '爆発パターン',
    category: 'fx',
    frames: [
      { tileId: SPRITES.EXPLOSION_0, name: '爆発 1' },
      { tileId: SPRITES.EXPLOSION_1, name: '爆発 2' },
      { tileId: SPRITES.EXPLOSION_2, name: '爆発 3' },
      { tileId: SPRITES.EXPLOSION_3, name: '爆発 4' },
      { tileId: SPRITES.EXPLOSION_4, name: '爆発 5' },
      { tileId: SPRITES.EXPLOSION_5, name: '爆発 6' },
    ],
  },
];

export const SPRITE_OVERRIDES_STORAGE_KEY = 'star_valkyrie_sprite_overrides_v1';

export function getTileOrigin(tileId: number): { ox: number; oy: number } {
  const col = tileId % ATLAS_COLS;
  const row = Math.floor(tileId / ATLAS_COLS);
  return { ox: col * TILE_SIZE, oy: row * TILE_SIZE };
}

export function getTileImageData(
  atlasCanvas: HTMLCanvasElement,
  tileId: number
): ImageData {
  const ctx = atlasCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D context unavailable');
  }
  const { ox, oy } = getTileOrigin(tileId);
  return ctx.getImageData(ox, oy, TILE_SIZE, TILE_SIZE);
}

export function putTileImageData(
  atlasCanvas: HTMLCanvasElement,
  tileId: number,
  imageData: ImageData
): void {
  const ctx = atlasCanvas.getContext('2d');
  if (!ctx) return;
  const { ox, oy } = getTileOrigin(tileId);
  ctx.putImageData(imageData, ox, oy);
}

export function encodeTileToDataUrl(
  atlasCanvas: HTMLCanvasElement,
  tileId: number
): string {
  const tmp = document.createElement('canvas');
  tmp.width = TILE_SIZE;
  tmp.height = TILE_SIZE;
  const tctx = tmp.getContext('2d');
  if (!tctx) return '';
  tctx.putImageData(getTileImageData(atlasCanvas, tileId), 0, 0);
  return tmp.toDataURL('image/png');
}

export function loadSpriteOverrides(): Record<number, string> {
  try {
    const raw = localStorage.getItem(SPRITE_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    const out: Record<number, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const id = Number(k);
      if (Number.isInteger(id) && id >= 0 && id < 255 && typeof v === 'string') {
        out[id] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveSpriteOverrides(overrides: Record<number, string>): void {
  try {
    localStorage.setItem(SPRITE_OVERRIDES_STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota errors
  }
}

export async function applySpriteOverridesToAtlas(
  atlasCanvas: HTMLCanvasElement,
  overrides: Record<number, string>
): Promise<void> {
  const ctx = atlasCanvas.getContext('2d');
  if (!ctx) return;

  const entries = Object.entries(overrides);
  if (entries.length === 0) return;

  await Promise.all(
    entries.map(([key, dataUrl]) => {
      const tileId = Number(key);
      if (!Number.isInteger(tileId) || !dataUrl) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const { ox, oy } = getTileOrigin(tileId);
          ctx.clearRect(ox, oy, TILE_SIZE, TILE_SIZE);
          ctx.drawImage(img, ox, oy, TILE_SIZE, TILE_SIZE);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = dataUrl;
      });
    })
  );
}

