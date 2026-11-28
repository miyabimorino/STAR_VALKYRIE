export type GameMode = 'TITLE' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export type EnemySpawnKind = 'spinner' | 'swoop' | 'saucer' | 'phantom' | 'purser';
export type EnemyFormation = 'single' | 'v_squad' | 'line_3';
export type GroundPlacementKind = 'turret' | 'reactor' | 'bonus';

export interface HudSnapshot {
  mode: GameMode;
  score: number;
  highScore: number;
  lives: number;
  areaIndex: number;
  areaSymbol: string;
  poweredUp: boolean;
  areaProgress: number; // 0..1
  bossActive: boolean;
  bossHpRatio: number;
  enemiesDestroyed: number;
  bonusChain: number;
  usingCustomStage: boolean;
}

export interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  fire: boolean;
  autoFire: boolean;
  // Continuous relative swipe delta in logical 240x320 coordinates
  touchDeltaX: number;
  touchDeltaY: number;
  touchActive: boolean;
  // Absolute PC mouse pointer target in logical 240x320 coordinates
  pointerTargetX: number | null;
  pointerTargetY: number | null;
  pointerDown: boolean;
}

export interface CustomGroundPlacement {
  row: number;
  col: number; // 0..9
  kind: GroundPlacementKind;
}

export interface CustomEnemySpawn {
  id: string;
  row: number;
  col: number; // 0..9
  kind: EnemySpawnKind;
  formation: EnemyFormation;
}

export interface CustomStageData {
  version: number;
  enabled: boolean;
  totalRows: number; // e.g., 108 rows of 24px = 2592px
  rows: number[][]; // [row][col] = SPRITES terrain tileId
  groundTargets: CustomGroundPlacement[];
  enemySpawns: CustomEnemySpawn[];
}

export type SpriteOverridesMap = Record<number, string>; // tileId -> 24x24 PNG data URL
