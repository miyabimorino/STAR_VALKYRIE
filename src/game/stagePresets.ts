import { SPRITES } from './spriteAtlas';
import { CustomEnemySpawn, CustomGroundPlacement, CustomStageData } from './types';

export const CUSTOM_STAGE_STORAGE_KEY = 'star_valkyrie_custom_stage_v1';
export const STAGE_COLS = 10;
export const DEFAULT_STAGE_ROWS = 108; // 108 * 24 = 2592px scroll before Boss

export const TERRAIN_BRUSH_TILES: { tileId: number; label: string }[] = [
  { tileId: SPRITES.TILE_VOID, label: '宇宙空間 (消去)' },
  { tileId: SPRITES.TILE_PLATE_A, label: '装甲プレート A' },
  { tileId: SPRITES.TILE_PLATE_B, label: '装甲プレート B' },
  { tileId: SPRITES.TILE_CONDUIT_0, label: 'エネルギー導線' },
  { tileId: SPRITES.TILE_EDGE_L, label: '大陸 左エッジ' },
  { tileId: SPRITES.TILE_EDGE_R, label: '大陸 右エッジ' },
  { tileId: SPRITES.TILE_CRATER, label: 'クレーター' },
];

export function createDefaultCustomStage(enabled = false): CustomStageData {
  const rows: number[][] = [];
  const groundTargets: CustomGroundPlacement[] = [];
  const enemySpawns: CustomEnemySpawn[] = [];

  for (let r = 0; r < DEFAULT_STAGE_ROWS; r++) {
    const row = new Array<number>(STAGE_COLS).fill(SPRITES.TILE_VOID);
    const waveA = Math.sin(r * 0.18);
    const waveB = Math.cos(r * 0.085);
    const gapWave = Math.sin(r * 0.06 + 1.2);

    if (r >= 2 && gapWave > -0.68) {
      const center = 5 + Math.round(waveA * 1.5 + waveB * 1.0);
      const halfWidth = 2 + Math.round((waveB + 1) * 1.1);
      const leftCol = Math.max(0, center - halfWidth);
      const rightCol = Math.min(STAGE_COLS - 1, center + halfWidth);

      for (let c = leftCol; c <= rightCol; c++) {
        if (c === leftCol) {
          row[c] = SPRITES.TILE_EDGE_L;
        } else if (c === rightCol) {
          row[c] = SPRITES.TILE_EDGE_R;
        } else if (c === center && r % 2 === 0) {
          row[c] = SPRITES.TILE_CONDUIT_0;
        } else if ((c + r) % 7 === 0) {
          row[c] = SPRITES.TILE_CRATER;
        } else {
          row[c] = (c + r) % 2 === 0 ? SPRITES.TILE_PLATE_A : SPRITES.TILE_PLATE_B;
        }
      }

      if (r > 6 && rightCol - leftCol >= 3) {
        const hash = Math.abs(r * 73856093) % 100;
        if (hash < 16) {
          const targetCol = leftCol + 1 + (hash % Math.max(1, rightCol - leftCol - 1));
          if (targetCol !== center) {
            const kind = hash < 4 ? 'bonus' : hash < 10 ? 'reactor' : 'turret';
            groundTargets.push({ row, col: targetCol, kind } as unknown as CustomGroundPlacement);
          }
        }
      }
    }
    rows.push(row);
  }

  // Fix row index in groundTargets (above loop shadowed `row` variable name)
  groundTargets.length = 0;
  for (let r = 7; r < DEFAULT_STAGE_ROWS - 4; r++) {
    const rowArr = rows[r];
    let leftCol = -1;
    let rightCol = -1;
    for (let c = 0; c < STAGE_COLS; c++) {
      if (rowArr[c] !== SPRITES.TILE_VOID) {
        if (leftCol === -1) leftCol = c;
        rightCol = c;
      }
    }
    if (leftCol !== -1 && rightCol - leftCol >= 3) {
      const hash = Math.abs(r * 73856093) % 100;
      if (hash < 16) {
        const targetCol = leftCol + 1 + (hash % Math.max(1, rightCol - leftCol - 1));
        if (rowArr[targetCol] !== SPRITES.TILE_CONDUIT_0) {
          const kind = hash < 4 ? 'bonus' : hash < 10 ? 'reactor' : 'turret';
          groundTargets.push({ row: r, col: targetCol, kind });
        }
      }
    }
  }

  // Seed scripted enemy waves across the 108 rows
  const waveSchedule: Omit<CustomEnemySpawn, 'id'>[] = [
    { row: 8, col: 4, kind: 'spinner', formation: 'v_squad' },
    { row: 16, col: 2, kind: 'swoop', formation: 'line_3' },
    { row: 24, col: 7, kind: 'saucer', formation: 'single' },
    { row: 24, col: 2, kind: 'saucer', formation: 'single' },
    { row: 32, col: 5, kind: 'phantom', formation: 'line_3' },
    { row: 40, col: 3, kind: 'spinner', formation: 'v_squad' },
    { row: 48, col: 4, kind: 'purser', formation: 'single' },
    { row: 55, col: 7, kind: 'swoop', formation: 'line_3' },
    { row: 63, col: 2, kind: 'saucer', formation: 'single' },
    { row: 63, col: 7, kind: 'saucer', formation: 'single' },
    { row: 71, col: 5, kind: 'phantom', formation: 'v_squad' },
    { row: 80, col: 4, kind: 'spinner', formation: 'v_squad' },
    { row: 88, col: 2, kind: 'swoop', formation: 'line_3' },
    { row: 94, col: 7, kind: 'saucer', formation: 'single' },
    { row: 98, col: 4, kind: 'phantom', formation: 'line_3' },
  ];

  waveSchedule.forEach((w, idx) => {
    enemySpawns.push({
      id: `spawn_${idx + 1}`,
      ...w,
    });
  });

  return {
    version: 1,
    enabled,
    totalRows: DEFAULT_STAGE_ROWS,
    rows,
    groundTargets,
    enemySpawns,
  };
}

export function createBlankCustomStage(totalRows = DEFAULT_STAGE_ROWS): CustomStageData {
  const rows: number[][] = [];
  for (let r = 0; r < totalRows; r++) {
    rows.push(new Array<number>(STAGE_COLS).fill(SPRITES.TILE_VOID));
  }
  return {
    version: 1,
    enabled: true,
    totalRows,
    rows,
    groundTargets: [],
    enemySpawns: [],
  };
}

export function sanitizeStageData(raw: unknown): CustomStageData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<CustomStageData>;
  if (!Array.isArray(obj.rows) || obj.rows.length < 16 || obj.rows.length > 400) {
    return null;
  }

  const totalRows = obj.rows.length;
  const rows: number[][] = obj.rows.map((r) => {
    if (!Array.isArray(r)) return new Array(STAGE_COLS).fill(SPRITES.TILE_VOID);
    const out: number[] = [];
    for (let c = 0; c < STAGE_COLS; c++) {
      const val = Number(r[c]);
      out.push(Number.isInteger(val) && val >= 0 ? val : SPRITES.TILE_VOID);
    }
    return out;
  });

  const groundTargets: CustomGroundPlacement[] = Array.isArray(obj.groundTargets)
    ? obj.groundTargets
        .filter(
          (g): g is CustomGroundPlacement =>
            !!g &&
            typeof g === 'object' &&
            Number.isInteger(g.row) &&
            g.row >= 0 &&
            g.row < totalRows &&
            Number.isInteger(g.col) &&
            g.col >= 0 &&
            g.col < STAGE_COLS &&
            (g.kind === 'turret' || g.kind === 'reactor' || g.kind === 'bonus')
        )
        .map((g) => ({ row: g.row, col: g.col, kind: g.kind }))
    : [];

  const enemySpawns: CustomEnemySpawn[] = Array.isArray(obj.enemySpawns)
    ? obj.enemySpawns
        .filter(
          (e): e is CustomEnemySpawn =>
            !!e &&
            typeof e === 'object' &&
            Number.isInteger(e.row) &&
            e.row >= 0 &&
            e.row < totalRows &&
            Number.isInteger(e.col) &&
            e.col >= 0 &&
            e.col < STAGE_COLS &&
            (e.kind === 'spinner' ||
              e.kind === 'swoop' ||
              e.kind === 'saucer' ||
              e.kind === 'phantom' ||
              e.kind === 'purser')
        )
        .map((e, idx) => ({
          id: typeof e.id === 'string' && e.id ? e.id : `spawn_${idx}_${Date.now()}`,
          row: e.row,
          col: e.col,
          kind: e.kind,
          formation:
            e.formation === 'v_squad' || e.formation === 'line_3'
              ? e.formation
              : 'single',
        }))
    : [];

  return {
    version: 1,
    enabled: Boolean(obj.enabled),
    totalRows,
    rows,
    groundTargets,
    enemySpawns,
  };
}

export function loadCustomStage(): CustomStageData {
  try {
    const raw = localStorage.getItem(CUSTOM_STAGE_STORAGE_KEY);
    if (!raw) return createDefaultCustomStage(false);
    const parsed = sanitizeStageData(JSON.parse(raw));
    return parsed ?? createDefaultCustomStage(false);
  } catch {
    return createDefaultCustomStage(false);
  }
}

export function saveCustomStage(stage: CustomStageData): void {
  try {
    localStorage.setItem(CUSTOM_STAGE_STORAGE_KEY, JSON.stringify(stage));
  } catch {
    // Ignore storage quota errors
  }
}
