import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  TILE_SIZE,
  WebGLSpriteEngine,
} from '../engine/WebGLSpriteEngine';
import { soundEngine } from './sound';
import { drawPixelText, PURSER_BARRIER_ATLAS, SPRITES } from './spriteAtlas';
import {
  CustomEnemySpawn,
  CustomStageData,
  GameMode,
  HudSnapshot,
  InputState,
} from './types';

const HIGH_SCORE_STORAGE_KEY = 'star_valkyrie_hiscore_v1';
const AREA_SYMBOLS = ['α', 'β', 'γ', 'δ', 'ε', 'ζ'];
const AREA_LENGTH = 2600; // Vertical scroll distance in logical pixels before boss
const MAP_COLS = 10; // 10 * 24 = 240px exact logical width

type EnemyKind = 'spinner' | 'swoop' | 'saucer' | 'phantom';
type GroundKind = 'turret' | 'reactor' | 'bonus';

interface Star {
  x: number;
  y: number;
  speed: number;
  brightness: number;
  size: number;
}

interface PlayerShot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  frameTimer: number;
}

interface Enemy {
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  age: number;
  phase: number;
  fireCooldown: number;
  flashTimer: number;
  score: number;
}

interface EnemyBullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
}

interface GroundTarget {
  kind: GroundKind;
  col: number;
  rowIndex: number;
  hp: number;
  destroyed: boolean;
  flashTimer: number;
  fireCooldown: number;
}

interface PurserPickup {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

interface Explosion {
  x: number;
  y: number;
  age: number;
  duration: number;
  scale: number;
}

interface FloatingPopup {
  text: string;
  x: number;
  y: number;
  age: number;
  duration: number;
  r: number;
  g: number;
  b: number;
}

interface BossState {
  active: boolean;
  x: number;
  y: number;
  targetY: number;
  vx: number;
  hp: number;
  maxHp: number;
  age: number;
  state: 'entering' | 'closed' | 'opening' | 'open';
  stateTimer: number;
  fireTimer: number;
  flashTimer: number;
  retreatTimer: number;
}

export class StarValkyrieGame {
  private engine: WebGLSpriteEngine;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private mode: GameMode = 'TITLE';
  private score = 0;
  private highScore = 0;
  private nextExtendScore = 20000;
  private lives = 3;
  private areaIndex = 0;
  private enemiesDestroyed = 0;
  private bonusChain = 0;

  // Player state
  private playerX = (LOGICAL_WIDTH - TILE_SIZE) / 2;
  private playerY = LOGICAL_HEIGHT - 44;
  private playerBank: -1 | 0 | 1 = 0;
  private bankHoldTimer = 0;
  private twinBank: -1 | 0 | 1 = 0;
  private twinBankHoldTimer = 0;
  private twinCount = 0; // 0..2
  private twinAngle = -Math.PI / 2;
  private twinOrbitRx = 16;
  private twinOrbitRy = 4;
  private invulnTimer = 0;
  private respawnTimer = 0;
  private fireCooldown = 0;

  private getTwinPositions(): { x: number; y: number; sinY: number }[] {
    if (this.twinCount <= 0) return [];
    const centerY = this.playerY - (this.twinCount >= 2 ? 26 : 24);
    const angles =
      this.twinCount >= 2 ? [this.twinAngle, this.twinAngle + Math.PI] : [this.twinAngle];
    return angles.map((angle) => {
      const sinY = Math.sin(angle);
      return {
        x: this.playerX + Math.cos(angle) * this.twinOrbitRx,
        y: centerY + sinY * this.twinOrbitRy,
        sinY,
      };
    });
  }

  // Scroll & level generation
  private scrollY = 0;
  private areaScroll = 0;
  private scrollSpeed = 52; // px/sec
  private terrainRows = new Map<number, number[]>();
  private groundTargets: GroundTarget[] = [];
  private highestGeneratedRow = -1;

  // Wave director
  private waveTimer = 0;
  private waveCounter = 0;
  private purserSpawnedInArea = false;
  private areaClearTimer = 0;
  private warningTimer = 0;

  // Custom stage support
  private customStage: CustomStageData | null = null;
  private triggeredCustomSpawns = new Set<string>();

  // Entities
  private stars: Star[] = [];
  private shots: PlayerShot[] = [];
  private enemies: Enemy[] = [];
  private bullets: EnemyBullet[] = [];
  private pursers: PurserPickup[] = [];
  private explosions: Explosion[] = [];
  private popups: FloatingPopup[] = [];
  private boss: BossState = this.createEmptyBoss();

  private globalTime = 0;
  private hudSyncTimer = 0;

  constructor(engine: WebGLSpriteEngine, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.engine = engine;
    this.onHudUpdate = onHudUpdate;
    this.highScore = this.loadHighScore();
    this.initStars();
    this.ensureTerrainCoverage();
    this.emitHud();
  }

  private createEmptyBoss(): BossState {
    return {
      active: false,
      x: LOGICAL_WIDTH / 2 - TILE_SIZE,
      y: -52,
      targetY: 36,
      vx: 38,
      hp: 60,
      maxHp: 60,
      age: 0,
      state: 'entering',
      stateTimer: 0,
      fireTimer: 0.8,
      flashTimer: 0,
      retreatTimer: 22,
    };
  }

  private loadHighScore(): number {
    try {
      const raw = localStorage.getItem(HIGH_SCORE_STORAGE_KEY);
      const parsed = raw ? parseInt(raw, 10) : 0;
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 10000;
    } catch {
      return 10000;
    }
  }

  private saveHighScore(val: number): void {
    try {
      localStorage.setItem(HIGH_SCORE_STORAGE_KEY, String(val));
    } catch {
      // Ignore storage failures in private browsing
    }
  }

  public resetHighScore(): void {
    this.highScore = 10000;
    this.saveHighScore(10000);
    this.emitHud();
  }

  private initStars(): void {
    this.stars = [];
    for (let i = 0; i < 64; i++) {
      const layer = i % 3;
      this.stars.push({
        x: Math.floor(Math.random() * LOGICAL_WIDTH),
        y: Math.floor(Math.random() * LOGICAL_HEIGHT),
        speed: layer === 0 ? 20 : layer === 1 ? 38 : 66,
        brightness: layer === 0 ? 0.35 : layer === 1 ? 0.65 : 0.95,
        size: layer === 2 ? 2 : 1,
      });
    }
  }

  public getMode(): GameMode {
    return this.mode;
  }

  public startNewGame(): void {
    soundEngine.unlock();
    this.mode = 'PLAYING';
    this.score = 0;
    this.nextExtendScore = 20000;
    this.lives = 3;
    this.areaIndex = 0;
    this.enemiesDestroyed = 0;
    this.bonusChain = 0;

    this.playerX = (LOGICAL_WIDTH - TILE_SIZE) / 2;
    this.playerY = LOGICAL_HEIGHT - 44;
    this.playerBank = 0;
    this.bankHoldTimer = 0;
    this.twinBank = 0;
    this.twinBankHoldTimer = 0;
    this.twinCount = 0;
    this.twinOrbitRx = 16;
    this.twinOrbitRy = 4;
    this.invulnTimer = 2.0;
    this.respawnTimer = 0;
    this.fireCooldown = 0;

    this.shots = [];
    this.enemies = [];
    this.bullets = [];
    this.pursers = [];
    this.explosions = [];
    this.popups = [];
    this.boss = this.createEmptyBoss();

    this.resetArea(0);
    this.addPopup(`AREA ${this.getAreaSymbol()}`, LOGICAL_WIDTH / 2 - 22, 120, 1.8, 0.22, 0.74, 0.97);
    this.emitHud();
  }

  public setCustomStage(stage: CustomStageData | null): void {
    this.customStage = stage;
    if (this.mode === 'TITLE') {
      this.scrollY = 0;
      this.terrainRows.clear();
      this.groundTargets = [];
      this.highestGeneratedRow = -1;
      if (stage && stage.enabled) {
        this.loadCustomGroundTargets(stage);
      }
      this.ensureTerrainCoverage();
    }
    this.emitHud();
  }

  private isUsingCustomStage(): boolean {
    return Boolean(this.customStage && this.customStage.enabled);
  }

  private getCurrentAreaLength(): number {
    if (this.isUsingCustomStage() && this.customStage) {
      return Math.max(16, this.customStage.totalRows) * TILE_SIZE;
    }
    return AREA_LENGTH;
  }

  private loadCustomGroundTargets(stage: CustomStageData): void {
    this.groundTargets = stage.groundTargets.map((gt) => ({
      kind: gt.kind,
      col: gt.col,
      rowIndex: gt.row,
      hp: gt.kind === 'reactor' ? 3 : gt.kind === 'turret' ? 2 : 1,
      destroyed: false,
      flashTimer: 0,
      fireCooldown: 0.9 + ((gt.row + gt.col) % 5) * 0.2,
    }));
  }

  public togglePause(): void {
    if (this.mode === 'PLAYING') {
      this.mode = 'PAUSED';
      this.emitHud();
    } else if (this.mode === 'PAUSED') {
      this.mode = 'PLAYING';
      this.emitHud();
    }
  }

  private resetArea(areaIdx: number): void {
    this.areaIndex = areaIdx;
    this.areaScroll = 0;
    this.waveTimer = 1.2;
    this.waveCounter = 0;
    this.purserSpawnedInArea = false;
    this.areaClearTimer = 0;
    this.warningTimer = 0;
    this.scrollSpeed = Math.min(82, 52 + areaIdx * 5);
    this.boss = this.createEmptyBoss();
    this.triggeredCustomSpawns.clear();

    if (this.isUsingCustomStage() && this.customStage) {
      this.scrollY = 0;
      this.terrainRows.clear();
      this.highestGeneratedRow = -1;
      this.loadCustomGroundTargets(this.customStage);
      this.ensureTerrainCoverage();
    }
  }

  public getAreaSymbol(): string {
    return AREA_SYMBOLS[this.areaIndex % AREA_SYMBOLS.length];
  }

  private addScore(points: number): void {
    this.score += points;
    if (this.score > this.highScore) {
      this.highScore = this.score;
      this.saveHighScore(this.highScore);
    }
    while (this.score >= this.nextExtendScore) {
      this.lives = Math.min(9, this.lives + 1);
      this.nextExtendScore += this.nextExtendScore === 20000 ? 30000 : 50000;
      soundEngine.playPowerUp();
      this.addPopup('1UP!', this.playerX - 4, this.playerY - 12, 1.4, 0.3, 1, 0.45);
    }
  }

  private addPopup(
    text: string,
    x: number,
    y: number,
    duration = 0.9,
    r = 1,
    g = 0.9,
    b = 0.25
  ): void {
    this.popups.push({ text, x, y, age: 0, duration, r, g, b });
  }

  private spawnExplosion(x: number, y: number, scale = 1): void {
    this.explosions.push({
      x,
      y,
      age: 0,
      duration: 0.36,
      scale,
    });
  }

  // Deterministic procedural alien continent generator per 24px row
  private ensureTerrainCoverage(): void {
    const baseRow = Math.floor(this.scrollY / TILE_SIZE);
    const neededTopRow = baseRow + 17;

    while (this.highestGeneratedRow < neededTopRow) {
      this.highestGeneratedRow++;
      const rIdx = this.highestGeneratedRow;

      if (this.isUsingCustomStage() && this.customStage) {
        const srcRow = this.customStage.rows[rIdx];
        const rowTiles = srcRow
          ? [...srcRow]
          : new Array(MAP_COLS).fill(SPRITES.TILE_VOID);
        this.terrainRows.set(rIdx, rowTiles);
        continue;
      }

      const rowTiles: number[] = new Array(MAP_COLS).fill(SPRITES.TILE_VOID);

      // Smooth continent island width & center using trigonometric waves
      const waveA = Math.sin(rIdx * 0.18);
      const waveB = Math.cos(rIdx * 0.085);
      const gapWave = Math.sin(rIdx * 0.06 + 1.2);

      // Periodic open space gaps between floating continents
      if (gapWave > -0.68) {
        const center = 5 + Math.round(waveA * 1.5 + waveB * 1.0);
        const halfWidth = 2 + Math.round((waveB + 1) * 1.1);
        const leftCol = Math.max(0, center - halfWidth);
        const rightCol = Math.min(MAP_COLS - 1, center + halfWidth);

        for (let c = leftCol; c <= rightCol; c++) {
          if (c === leftCol) {
            rowTiles[c] = SPRITES.TILE_EDGE_L;
          } else if (c === rightCol) {
            rowTiles[c] = SPRITES.TILE_EDGE_R;
          } else if (c === center && rIdx % 2 === 0) {
            rowTiles[c] = SPRITES.TILE_CONDUIT_0;
          } else if ((c + rIdx) % 7 === 0) {
            rowTiles[c] = SPRITES.TILE_CRATER;
          } else {
            rowTiles[c] = (c + rIdx) % 2 === 0 ? SPRITES.TILE_PLATE_A : SPRITES.TILE_PLATE_B;
          }
        }

        // Place destructible ground structures on interior tiles (only during active play)
        if (rIdx > 6 && rightCol - leftCol >= 3) {
          const hash = Math.abs((rIdx * 73856093) ^ (this.areaIndex * 19349663)) % 100;
          if (hash < 16) {
            const targetCol = leftCol + 1 + (hash % Math.max(1, rightCol - leftCol - 1));
            if (targetCol !== center) {
              const kind: GroundKind =
                hash < 4 ? 'bonus' : hash < 10 ? 'reactor' : 'turret';
              this.groundTargets.push({
                kind,
                col: targetCol,
                rowIndex: rIdx,
                hp: kind === 'reactor' ? 3 : kind === 'turret' ? 2 : 1,
                destroyed: false,
                flashTimer: 0,
                fireCooldown: 1.0 + (hash % 10) * 0.12,
              });
            }
          }
        }
      }

      this.terrainRows.set(rIdx, rowTiles);
    }

    // Prune scrolled-off rows
    const minKeepRow = baseRow - 4;
    for (const key of this.terrainRows.keys()) {
      if (key < minKeepRow) {
        this.terrainRows.delete(key);
      }
    }
    this.groundTargets = this.groundTargets.filter((gt) => gt.rowIndex >= minKeepRow);
  }

  public step(dt: number, input: InputState): void {
    this.globalTime += dt;

    if (this.mode === 'TITLE') {
      input.touchDeltaX = 0;
      input.touchDeltaY = 0;
      // Attract mode: smooth background continent & star scroll
      this.scrollY += 38 * dt;
      this.updateStars(dt, 0.75);
      this.ensureTerrainCoverage();
      return;
    }

    if (this.mode === 'PAUSED') {
      input.touchDeltaX = 0;
      input.touchDeltaY = 0;
      return;
    }

    if (this.mode === 'GAME_OVER') {
      input.touchDeltaX = 0;
      input.touchDeltaY = 0;
      this.scrollY += 20 * dt;
      this.updateStars(dt, 0.4);
      this.updateExplosions(dt);
      this.updatePopups(dt);
      this.ensureTerrainCoverage();
      return;
    }

    // PLAYING mode
    const activeScrollSpeed = this.boss.active ? this.scrollSpeed * 0.38 : this.scrollSpeed;
    this.scrollY += activeScrollSpeed * dt;
    if (!this.boss.active && this.areaClearTimer <= 0) {
      this.areaScroll += activeScrollSpeed * dt;
    }

    this.ensureTerrainCoverage();
    this.updateStars(dt, this.boss.active ? 0.55 : 1.0);
    this.updatePlayer(dt, input);
    this.updateShots(dt);
    this.updateWaveDirector(dt);
    this.updateEnemies(dt);
    this.updateGroundTargets(dt);
    this.updateBoss(dt);
    this.updateEnemyBullets(dt);
    this.updatePursers(dt);
    this.updateExplosions(dt);
    this.updatePopups(dt);

    // Clear remaining delta after applying
    input.touchDeltaX = 0;
    input.touchDeltaY = 0;

    this.hudSyncTimer += dt;
    if (this.hudSyncTimer >= 0.08) {
      this.hudSyncTimer = 0;
      this.emitHud();
    }
  }

  private updateStars(dt: number, speedMult: number): void {
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      s.y += s.speed * speedMult * dt;
      if (s.y >= LOGICAL_HEIGHT) {
        s.y -= LOGICAL_HEIGHT;
        s.x = Math.floor(Math.random() * LOGICAL_WIDTH);
      }
    }
  }

  private updatePlayer(dt: number, input: InputState): void {
    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    }

    if (this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.playerX = (LOGICAL_WIDTH - TILE_SIZE) / 2;
        this.playerY = LOGICAL_HEIGHT - 44;
        this.playerBank = 0;
        this.bankHoldTimer = 0;
        this.twinBank = 0;
        this.twinBankHoldTimer = 0;
        this.invulnTimer = 2.4;
      }
      return;
    }

    const prevX = this.playerX;
    const moveSpeed = this.twinCount > 0 ? 136 : 122;
    let dx = 0;
    let dy = 0;
    if (input.left) dx -= 1;
    if (input.right) dx += 1;
    if (input.up) dy -= 1;
    if (input.down) dy += 1;

    if (dx !== 0 && dy !== 0) {
      const inv = 0.70710678;
      dx *= inv;
      dy *= inv;
    }

    this.playerX += dx * moveSpeed * dt + input.touchDeltaX;
    this.playerY += dy * moveSpeed * dt + input.touchDeltaY;

    const minPlayerY = this.twinCount >= 2 ? 46 : this.twinCount === 1 ? 42 : 20;
    this.playerX = Math.max(4, Math.min(LOGICAL_WIDTH - TILE_SIZE - 4, this.playerX));
    this.playerY = Math.max(minPlayerY, Math.min(LOGICAL_HEIGHT - TILE_SIZE - 6, this.playerY));

    const frameDeltaX = this.playerX - prevX;

    // Banking sprite animation state with short hold timer to prevent flicker between pointer frames
    if (frameDeltaX < -0.35 || dx < -0.1) {
      this.playerBank = -1;
      this.bankHoldTimer = 0.085;
    } else if (frameDeltaX > 0.35 || dx > 0.1) {
      this.playerBank = 1;
      this.bankHoldTimer = 0.085;
    } else if (this.bankHoldTimer > 0) {
      this.bankHoldTimer = Math.max(0, this.bankHoldTimer - dt);
      if (this.bankHoldTimer === 0) {
        this.playerBank = 0;
      }
    } else {
      this.playerBank = 0;
    }

    // Twin banking state: takes longer to return to center (Pattern 1) after left/right movement
    const twinHoldDuration = 0.45;
    if (frameDeltaX < -0.35 || dx < -0.1) {
      this.twinBank = -1;
      this.twinBankHoldTimer = twinHoldDuration;
    } else if (frameDeltaX > 0.35 || dx > 0.1) {
      this.twinBank = 1;
      this.twinBankHoldTimer = twinHoldDuration;
    } else if (this.twinBankHoldTimer > 0) {
      this.twinBankHoldTimer = Math.max(0, this.twinBankHoldTimer - dt);
      if (this.twinBankHoldTimer === 0) {
        this.twinBank = 0;
      }
    } else {
      this.twinBank = 0;
    }

    if (this.twinCount > 0) {
      this.twinAngle = (this.twinAngle + Math.PI * 1.15 * dt) % (Math.PI * 2);
      const targetRx = this.twinCount >= 2 ? 28 : 16;
      const targetRy = this.twinCount >= 2 ? 8 : 4;
      const blend = Math.min(1, dt * 8);
      this.twinOrbitRx += (targetRx - this.twinOrbitRx) * blend;
      this.twinOrbitRy += (targetRy - this.twinOrbitRy) * blend;
    }

    // Firing (Auto-Fire toggle, PC mouse click, or active smartphone touch swipe)
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    const wantsFire = input.fire || input.autoFire || input.pointerDown || input.touchActive;

    const maxShots = this.twinCount >= 2 ? 24 : this.twinCount === 1 ? 16 : 8;
    if (wantsFire && this.fireCooldown <= 0 && this.shots.length < maxShots) {
      this.fireCooldown = 0.115;
      this.shots.push({
        x: this.playerX,
        y: this.playerY - 10,
        vx: 0,
        vy: -320,
        frameTimer: 0,
      });

      const twins = this.getTwinPositions();
      for (let i = 0; i < twins.length; i++) {
        this.shots.push({
          x: twins[i].x,
          y: twins[i].y - 10,
          vx: 0,
          vy: -320,
          frameTimer: 0,
        });
      }

      soundEngine.playShot(this.twinCount > 0);
    }
  }

  private updateShots(dt: number): void {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.frameTimer += dt;
      if (s.y < -24 || s.x < -24 || s.x > LOGICAL_WIDTH + 24) {
        this.shots.splice(i, 1);
      }
    }
  }

  private updateWaveDirector(dt: number): void {
    if (this.areaClearTimer > 0) {
      this.areaClearTimer -= dt;
      if (this.areaClearTimer <= 0) {
        this.resetArea(this.areaIndex + 1);
        this.addPopup(`AREA ${this.getAreaSymbol()}`, LOGICAL_WIDTH / 2 - 22, 120, 1.8, 0.22, 0.74, 0.97);
        this.emitHud();
      }
      return;
    }

    if (this.warningTimer > 0) {
      this.warningTimer -= dt;
      if (this.warningTimer <= 0 && !this.boss.active) {
        this.spawnBoss();
      }
      return;
    }

    if (this.boss.active) {
      return;
    }

    if (this.isUsingCustomStage() && this.customStage) {
      const triggerScroll = this.scrollY + LOGICAL_HEIGHT;
      for (let i = 0; i < this.customStage.enemySpawns.length; i++) {
        const sp = this.customStage.enemySpawns[i];
        if (this.triggeredCustomSpawns.has(sp.id)) continue;
        if (sp.row * TILE_SIZE <= triggerScroll) {
          this.triggeredCustomSpawns.add(sp.id);
          this.spawnCustomEnemyPlacement(sp);
        }
      }

      if (this.areaScroll >= this.getCurrentAreaLength()) {
        this.warningTimer = 2.1;
        soundEngine.playPowerUp();
      }
      return;
    }

    // Trigger Purser support capsule around 45% of area scroll
    if (!this.purserSpawnedInArea && this.areaScroll > AREA_LENGTH * 0.45) {
      this.purserSpawnedInArea = true;
      this.pursers.push({
        x: 28 + Math.random() * (LOGICAL_WIDTH - 80),
        y: -24,
        vx: (Math.random() > 0.5 ? 1 : -1) * 28,
        vy: 52,
      });
    }

    // Check if boss should arrive
    if (this.areaScroll >= AREA_LENGTH) {
      this.warningTimer = 2.1;
      soundEngine.playPowerUp();
      return;
    }

    this.waveTimer -= dt;
    if (this.waveTimer <= 0) {
      this.spawnWave();
      const baseInterval = Math.max(1.35, 2.5 - this.areaIndex * 0.16);
      this.waveTimer = baseInterval + Math.random() * 0.5;
    }
  }

  private spawnCustomEnemyPlacement(sp: CustomEnemySpawn): void {
    const baseX = Math.max(4, Math.min(LOGICAL_WIDTH - TILE_SIZE - 4, sp.col * TILE_SIZE));
    if (sp.kind === 'purser') {
      this.pursers.push({
        x: baseX,
        y: -24,
        vx: baseX < LOGICAL_WIDTH / 2 ? 24 : -24,
        vy: 52,
      });
      return;
    }

    const kind = sp.kind;
    const hpBase =
      kind === 'saucer'
        ? 3 + Math.floor(this.areaIndex / 2)
        : kind === 'phantom'
          ? 2
          : 1 + (this.areaIndex >= 3 ? 1 : 0);
    const score =
      kind === 'saucer' ? 500 : kind === 'phantom' ? 400 : kind === 'swoop' ? 300 : 200;
    const vy = kind === 'swoop' ? 84 : kind === 'saucer' ? 48 : kind === 'phantom' ? 66 : 74;

    if (sp.formation === 'v_squad') {
      for (let i = -1; i <= 1; i++) {
        const x = Math.max(4, Math.min(LOGICAL_WIDTH - TILE_SIZE - 4, baseX + i * 26));
        this.enemies.push({
          kind,
          x,
          y: -26 - Math.abs(i) * 18,
          vx: kind === 'saucer' ? (i === 0 ? 18 : i * 20) : 0,
          vy: vy + this.areaIndex * 4,
          hp: hpBase,
          maxHp: hpBase,
          age: 0,
          phase: i * 0.6,
          fireCooldown: 0.9 + Math.abs(i) * 0.3,
          flashTimer: 0,
          score,
        });
      }
    } else if (sp.formation === 'line_3') {
      for (let i = 0; i < 3; i++) {
        this.enemies.push({
          kind,
          x: baseX,
          y: -26 - i * 26,
          vx: kind === 'saucer' ? (baseX < LOGICAL_WIDTH / 2 ? 22 : -22) : 0,
          vy: vy + this.areaIndex * 4,
          hp: hpBase,
          maxHp: hpBase,
          age: i * 0.2,
          phase: i * 0.5,
          fireCooldown: 0.8 + i * 0.3,
          flashTimer: 0,
          score,
        });
      }
    } else {
      this.enemies.push({
        kind,
        x: baseX,
        y: -26,
        vx: kind === 'saucer' ? (baseX < LOGICAL_WIDTH / 2 ? 22 : -22) : 0,
        vy: vy + this.areaIndex * 4,
        hp: hpBase,
        maxHp: hpBase,
        age: 0,
        phase: 0,
        fireCooldown: 0.9,
        flashTimer: 0,
        score,
      });
    }
  }

  private spawnWave(): void {
    this.waveCounter++;
    const pattern = (this.waveCounter + this.areaIndex) % 5;
    const difficultyHp = this.areaIndex >= 3 ? 2 : 1;

    if (pattern === 0) {
      // V-Formation Spinners
      const cx = 64 + Math.random() * (LOGICAL_WIDTH - 152);
      for (let i = -2; i <= 2; i++) {
        this.enemies.push({
          kind: 'spinner',
          x: cx + i * 26,
          y: -26 - Math.abs(i) * 18,
          vx: 0,
          vy: 74 + this.areaIndex * 5,
          hp: 1,
          maxHp: 1,
          age: 0,
          phase: i * 0.6,
          fireCooldown: 1.0 + Math.random() * 1.2,
          flashTimer: 0,
          score: 200,
        });
      }
    } else if (pattern === 1) {
      // Sine-wave Swoop Interceptors from left or right
      const fromLeft = this.waveCounter % 2 === 0;
      const startX = fromLeft ? 34 : LOGICAL_WIDTH - 58;
      for (let i = 0; i < 4; i++) {
        this.enemies.push({
          kind: 'swoop',
          x: startX,
          y: -26 - i * 28,
          vx: fromLeft ? 48 : -48,
          vy: 86 + this.areaIndex * 4,
          hp: difficultyHp,
          maxHp: difficultyHp,
          age: i * 0.25,
          phase: fromLeft ? 0 : Math.PI,
          fireCooldown: 0.7 + i * 0.3,
          flashTimer: 0,
          score: 300,
        });
      }
    } else if (pattern === 2) {
      // Orbit Saucers (tougher, fire aimed shots)
      for (let i = 0; i < 2; i++) {
        const x = i === 0 ? 40 : LOGICAL_WIDTH - 64;
        this.enemies.push({
          kind: 'saucer',
          x,
          y: -28 - i * 20,
          vx: i === 0 ? 22 : -22,
          vy: 48,
          hp: 3 + Math.floor(this.areaIndex / 2),
          maxHp: 3 + Math.floor(this.areaIndex / 2),
          age: 0,
          phase: i * 1.5,
          fireCooldown: 0.9,
          flashTimer: 0,
          score: 500,
        });
      }
    } else if (pattern === 3) {
      // Phantom Splitters diving toward player X
      for (let i = 0; i < 3; i++) {
        this.enemies.push({
          kind: 'phantom',
          x: 24 + i * 84,
          y: -26 - i * 16,
          vx: 0,
          vy: 66,
          hp: 2,
          maxHp: 2,
          age: 0,
          phase: i,
          fireCooldown: 1.1 + i * 0.2,
          flashTimer: 0,
          score: 400,
        });
      }
    } else {
      // Mixed flanker stream
      for (let i = 0; i < 6; i++) {
        const side = i % 2 === 0 ? 16 : LOGICAL_WIDTH - 40;
        this.enemies.push({
          kind: 'spinner',
          x: side,
          y: -24 - i * 24,
          vx: i % 2 === 0 ? 32 : -32,
          vy: 78,
          hp: 1,
          maxHp: 1,
          age: 0,
          phase: i,
          fireCooldown: 1.2 + Math.random(),
          flashTimer: 0,
          score: 200,
        });
      }
    }
  }

  private spawnEnemyBullet(x: number, y: number, speed: number, angle?: number): void {
    if (this.bullets.length >= 48) return;
    let vx = 0;
    let vy = speed;
    if (angle !== undefined) {
      vx = Math.cos(angle) * speed;
      vy = Math.sin(angle) * speed;
    } else {
      const dx = this.playerX + 12 - (x + 12);
      const dy = this.playerY + 12 - (y + 12);
      const len = Math.hypot(dx, dy) || 1;
      vx = (dx / len) * speed;
      vy = (dy / len) * speed;
    }
    this.bullets.push({ x, y, vx, vy, age: 0 });
  }

  private updateEnemies(dt: number): void {
    const bulletSpeed = Math.min(155, 92 + this.areaIndex * 9);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.age += dt;
      if (e.flashTimer > 0) e.flashTimer = Math.max(0, e.flashTimer - dt);

      if (e.kind === 'spinner') {
        e.x += (e.vx + Math.sin(e.age * 4 + e.phase) * 32) * dt;
        e.y += e.vy * dt;
      } else if (e.kind === 'swoop') {
        e.x += Math.sin(e.age * 3.2 + e.phase) * 95 * dt;
        e.y += e.vy * dt;
      } else if (e.kind === 'saucer') {
        e.x += e.vx * dt;
        if (e.x < 10 || e.x > LOGICAL_WIDTH - 34) e.vx *= -1;
        e.y += (e.y < 88 ? e.vy : e.vy * 0.45) * dt;
      } else if (e.kind === 'phantom') {
        const pull = Math.sign(this.playerX - e.x) * 38;
        e.x += pull * dt;
        e.y += e.vy * dt;
      }

      // Enemy firing
      e.fireCooldown -= dt;
      if (e.fireCooldown <= 0 && e.y > 12 && e.y < LOGICAL_HEIGHT - 85 && this.respawnTimer <= 0) {
        if (e.kind === 'saucer') {
          this.spawnEnemyBullet(e.x, e.y + 6, bulletSpeed);
          e.fireCooldown = Math.max(0.85, 1.5 - this.areaIndex * 0.08);
        } else if (e.kind === 'phantom') {
          const baseAngle = Math.atan2(this.playerY - e.y, this.playerX - e.x);
          this.spawnEnemyBullet(e.x, e.y, bulletSpeed * 0.95, baseAngle - 0.18);
          this.spawnEnemyBullet(e.x, e.y, bulletSpeed * 0.95, baseAngle + 0.18);
          e.fireCooldown = 1.65;
        } else if (Math.random() < 0.65) {
          this.spawnEnemyBullet(e.x, e.y, bulletSpeed * 0.9);
          e.fireCooldown = 1.8;
        } else {
          e.fireCooldown = 1.2;
        }
      }

      // Shot collision against enemy (24x24)
      let destroyed = false;
      for (let j = this.shots.length - 1; j >= 0; j--) {
        const s = this.shots[j];
        if (
          s.x + 2 < e.x + 22 &&
          s.x + 22 > e.x + 2 &&
          s.y < e.y + 22 &&
          s.y + 12 > e.y + 2
        ) {
          this.shots.splice(j, 1);
          e.hp -= 1;
          e.flashTimer = 0.09;
          if (e.hp <= 0) {
            destroyed = true;
            this.enemiesDestroyed++;
            this.addScore(e.score);
            this.spawnExplosion(e.x, e.y, 1);
            soundEngine.playExplosion(false);
            break;
          } else {
            soundEngine.playHit();
          }
        }
      }

      if (destroyed) {
        this.enemies.splice(i, 1);
        continue;
      }

      // Player collision
      if (this.checkPlayerHitbox(e.x + 3, e.y + 3, 18, 18)) {
        this.handlePlayerHit();
        this.spawnExplosion(e.x, e.y, 1);
        this.enemies.splice(i, 1);
        continue;
      }

      if (e.y > LOGICAL_HEIGHT + 28) {
        this.enemies.splice(i, 1);
      }
    }
  }

  private getGroundScreenY(rowIndex: number): number {
    return LOGICAL_HEIGHT - ((rowIndex + 1) * TILE_SIZE - this.scrollY);
  }

  private updateGroundTargets(dt: number): void {
    const bulletSpeed = Math.min(130, 82 + this.areaIndex * 7);

    for (let i = 0; i < this.groundTargets.length; i++) {
      const gt = this.groundTargets[i];
      if (gt.destroyed) continue;
      if (gt.flashTimer > 0) gt.flashTimer = Math.max(0, gt.flashTimer - dt);

      const gx = gt.col * TILE_SIZE;
      const gy = this.getGroundScreenY(gt.rowIndex);
      if (gy < -TILE_SIZE || gy > LOGICAL_HEIGHT) continue;

      // Ground turrets fire slow aimed shots
      if (gt.kind === 'turret' && gy > 16 && gy < LOGICAL_HEIGHT - 90 && this.respawnTimer <= 0) {
        gt.fireCooldown -= dt;
        if (gt.fireCooldown <= 0) {
          this.spawnEnemyBullet(gx, gy, bulletSpeed);
          gt.fireCooldown = Math.max(1.2, 2.2 - this.areaIndex * 0.12);
        }
      }

      // Hit by player shots
      for (let j = this.shots.length - 1; j >= 0; j--) {
        const s = this.shots[j];
        if (
          s.x + 2 < gx + 22 &&
          s.x + 22 > gx + 2 &&
          s.y < gy + 22 &&
          s.y + 12 > gy + 2
        ) {
          this.shots.splice(j, 1);
          gt.hp -= 1;
          gt.flashTimer = 0.09;
          if (gt.hp <= 0) {
            gt.destroyed = true;
            this.spawnExplosion(gx, gy, 1);
            if (gt.kind === 'bonus') {
              this.bonusChain++;
              const bonusPts = Math.min(5000, 1000 * this.bonusChain);
              this.addScore(bonusPts);
              this.addPopup(`+${bonusPts}`, gx - 2, gy, 1.0, 0.25, 0.95, 0.5);
              soundEngine.playBonus();
            } else {
              const pts = gt.kind === 'reactor' ? 500 : 300;
              this.addScore(pts);
              this.addPopup(`+${pts}`, gx, gy, 0.75, 1, 0.85, 0.3);
              soundEngine.playExplosion(false);
            }
            break;
          } else {
            soundEngine.playHit();
          }
        }
      }
    }
  }

  private spawnBoss(): void {
    const hp = 48 + this.areaIndex * 18;
    this.boss = {
      active: true,
      x: LOGICAL_WIDTH / 2 - TILE_SIZE,
      y: -52,
      targetY: 36,
      vx: 38 + this.areaIndex * 5,
      hp,
      maxHp: hp,
      age: 0,
      state: 'entering',
      stateTimer: 0,
      fireTimer: 1.0,
      flashTimer: 0,
      retreatTimer: 26,
    };
  }

  private updateBoss(dt: number): void {
    const b = this.boss;
    if (!b.active) return;

    b.age += dt;
    if (b.flashTimer > 0) b.flashTimer = Math.max(0, b.flashTimer - dt);

    if (b.state === 'entering') {
      b.y += 42 * dt;
      if (b.y >= b.targetY) {
        b.y = b.targetY;
        b.state = 'closed';
        b.stateTimer = 2.0;
      }
      return;
    }

    // Horizontal patrol (48px wide boss)
    b.x += b.vx * dt;
    if (b.x < 12) {
      b.x = 12;
      b.vx = Math.abs(b.vx);
    } else if (b.x > LOGICAL_WIDTH - 60) {
      b.x = LOGICAL_WIDTH - 60;
      b.vx = -Math.abs(b.vx);
    }

    b.stateTimer -= dt;
    if (b.state === 'closed' && b.stateTimer <= 0) {
      b.state = 'opening';
      b.stateTimer = 0.65;
    } else if (b.state === 'opening' && b.stateTimer <= 0) {
      b.state = 'open';
      b.stateTimer = 4.2;
    } else if (b.state === 'open' && b.stateTimer <= 0) {
      b.state = 'closed';
      b.stateTimer = 1.8;
    }

    // Boss attacks
    b.fireTimer -= dt;
    if (b.fireTimer <= 0 && this.respawnTimer <= 0) {
      const bulletSpeed = Math.min(150, 96 + this.areaIndex * 8);
      if (b.state === 'open') {
        // 3-way core spread
        const centerX = b.x + 12;
        const centerY = b.y + 24;
        const aim = Math.atan2(this.playerY - centerY, this.playerX - centerX);
        this.spawnEnemyBullet(centerX, centerY, bulletSpeed, aim - 0.25);
        this.spawnEnemyBullet(centerX, centerY, bulletSpeed, aim);
        this.spawnEnemyBullet(centerX, centerY, bulletSpeed, aim + 0.25);
        b.fireTimer = Math.max(0.55, 0.95 - this.areaIndex * 0.06);
      } else {
        // Closed phase spawns twin flank shots
        this.spawnEnemyBullet(b.x, b.y + 18, bulletSpeed * 0.85, Math.PI * 0.55);
        this.spawnEnemyBullet(b.x + 24, b.y + 18, bulletSpeed * 0.85, Math.PI * 0.45);
        b.fireTimer = 1.1;
      }
    }

    // Player shots hitting boss (48x48)
    for (let j = this.shots.length - 1; j >= 0; j--) {
      const s = this.shots[j];
      if (
        s.x + 2 < b.x + 44 &&
        s.x + 22 > b.x + 4 &&
        s.y < b.y + 44 &&
        s.y + 14 > b.y + 4
      ) {
        this.shots.splice(j, 1);
        const dmg = b.state === 'open' ? 1 : 0.35;
        b.hp -= dmg;
        b.flashTimer = 0.08;
        soundEngine.playHit();

        if (b.hp <= 0) {
          b.active = false;
          const clearBonus = Math.min(50000, 10000 * (this.areaIndex + 1));
          this.addScore(clearBonus);
          this.enemiesDestroyed++;
          this.bullets = [];
          this.spawnExplosion(b.x, b.y, 1.3);
          this.spawnExplosion(b.x + TILE_SIZE, b.y, 1.3);
          this.spawnExplosion(b.x, b.y + TILE_SIZE, 1.3);
          this.spawnExplosion(b.x + TILE_SIZE, b.y + TILE_SIZE, 1.3);
          this.addPopup(`CLEAR +${clearBonus}`, LOGICAL_WIDTH / 2 - 42, b.y + 16, 2.2, 1, 0.9, 0.2);
          soundEngine.playExplosion(true);
          soundEngine.playAreaClear();
          this.areaClearTimer = 2.6;
          this.emitHud();
          return;
        }
      }
    }

    // Retreat timer (classic Star Force Larios escape if not destroyed)
    b.retreatTimer -= dt;
    if (b.retreatTimer <= 0) {
      b.active = false;
      this.addPopup('AREA COMPLETE', LOGICAL_WIDTH / 2 - 38, 110, 1.8, 0.7, 0.85, 1);
      soundEngine.playAreaClear();
      this.areaClearTimer = 2.2;
    }
  }

  private updateEnemyBullets(dt: number): void {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.age += dt;

      // Bullet cell is 24x24, visible orb is centered 8x8 at +8,+8
      if (this.checkPlayerHitbox(b.x + 9, b.y + 9, 6, 6)) {
        this.bullets.splice(i, 1);
        this.handlePlayerHit();
        continue;
      }

      if (b.x < -24 || b.x > LOGICAL_WIDTH + 24 || b.y < -24 || b.y > LOGICAL_HEIGHT + 24) {
        this.bullets.splice(i, 1);
      }
    }
  }

  private updatePursers(dt: number): void {
    for (let i = this.pursers.length - 1; i >= 0; i--) {
      const p = this.pursers[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.x < 8 || p.x > LOGICAL_WIDTH - 32) {
        p.vx *= -1;
      }

      // Dock with player (24x24)
      if (
        this.respawnTimer <= 0 &&
        this.playerX < p.x + 22 &&
        this.playerX + 22 > p.x + 2 &&
        this.playerY < p.y + 22 &&
        this.playerY + 22 > p.y + 2
      ) {
        this.pursers.splice(i, 1);
        if (this.twinCount < 2) {
          if (this.twinCount === 0) {
            this.twinAngle = -Math.PI / 2;
            this.twinOrbitRx = 16;
            this.twinOrbitRy = 4;
            this.twinBank = this.playerBank;
            this.twinBankHoldTimer = this.playerBank !== 0 ? 0.45 : 0;
          }
          this.twinCount = Math.min(2, this.twinCount + 1);
          this.addScore(2000);
          const label = this.twinCount >= 2 ? 'TWIN ×2 +2000' : 'TWIN POWER +2000';
          this.addPopup(label, Math.max(10, p.x - 24), p.y - 6, 1.2, 0.3, 0.9, 1);
        } else {
          this.addScore(3000);
          this.addPopup('MAX TWIN +3000', Math.max(10, p.x - 24), p.y - 6, 1.2, 1, 0.85, 0.3);
        }
        soundEngine.playPowerUp();
        this.emitHud();
        continue;
      }

      if (p.y > LOGICAL_HEIGHT + 24) {
        this.pursers.splice(i, 1);
      }
    }
  }

  private checkPlayerHitbox(rx: number, ry: number, rw: number, rh: number): boolean {
    if (this.respawnTimer > 0 || this.invulnTimer > 0) return false;
    // Forgiving 10x10 central cockpit hitbox inside the 24x24 fighter
    const px = this.playerX + 7;
    const py = this.playerY + 7;
    const pw = 10;
    const ph = 10;
    return px < rx + rw && px + pw > rx && py < ry + rh && py + ph > ry;
  }

  private handlePlayerHit(): void {
    if (this.invulnTimer > 0 || this.respawnTimer > 0) return;

    if (this.twinCount > 0) {
      // One Twin unit absorbs 1 hit!
      const twins = this.getTwinPositions();
      const lostTwin = twins[twins.length - 1] ?? { x: this.playerX, y: this.playerY - 24 };
      this.twinCount = Math.max(0, this.twinCount - 1);
      this.invulnTimer = 1.8;
      this.spawnExplosion(lostTwin.x, lostTwin.y, 1.1);
      this.addPopup(
        'TWIN LOST',
        Math.max(8, lostTwin.x - 18),
        Math.max(20, lostTwin.y - 6),
        1.0,
        1,
        0.55,
        0.2
      );
      soundEngine.playExplosion(false);
      this.emitHud();
      return;
    }

    this.lives--;
    this.bonusChain = 0;
    this.spawnExplosion(this.playerX, this.playerY, 1.5);
    soundEngine.playPlayerDeath();

    if (this.lives <= 0) {
      this.mode = 'GAME_OVER';
      this.respawnTimer = 999;
      this.emitHud();
    } else {
      this.respawnTimer = 1.25;
      this.emitHud();
    }
  }

  private updateExplosions(dt: number): void {
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.age += dt;
      if (ex.age >= ex.duration) {
        this.explosions.splice(i, 1);
      }
    }
  }

  private updatePopups(dt: number): void {
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += dt;
      pop.y -= 18 * dt;
      if (pop.age >= pop.duration) {
        this.popups.splice(i, 1);
      }
    }
  }

  private emitHud(): void {
    this.onHudUpdate({
      mode: this.mode,
      score: this.score,
      highScore: this.highScore,
      lives: Math.max(0, this.lives),
      areaIndex: this.areaIndex,
      areaSymbol: this.getAreaSymbol(),
      twinCount: this.twinCount,
      areaProgress: Math.min(1, this.areaScroll / this.getCurrentAreaLength()),
      bossActive: this.boss.active,
      bossHpRatio: this.boss.active ? Math.max(0, this.boss.hp / this.boss.maxHp) : 0,
      enemiesDestroyed: this.enemiesDestroyed,
      bonusChain: this.bonusChain,
      usingCustomStage: this.isUsingCustomStage(),
    });
  }

  public render(): void {
    const e = this.engine;
    // Deep cosmic indigo-black sky
    e.beginFrame(0.025, 0.032, 0.075);

    // 1. Parallax Starfield
    for (let i = 0; i < this.stars.length; i++) {
      const s = this.stars[i];
      e.drawRect(s.x, s.y, s.size, s.size, s.brightness * 0.85, s.brightness * 0.92, s.brightness);
    }

    // 2. Scrolling 24x24 Megastructure Continent Terrain
    const baseRow = Math.floor(this.scrollY / TILE_SIZE);
    const conduitFrame = Math.floor(this.globalTime * 4) % 2;
    for (let r = baseRow - 1; r <= baseRow + 15; r++) {
      const rowTiles = this.terrainRows.get(r);
      if (!rowTiles) continue;
      const screenY = this.getGroundScreenY(r);
      for (let c = 0; c < MAP_COLS; c++) {
        let tile = rowTiles[c];
        if (tile === SPRITES.TILE_VOID) continue;
        if (tile === SPRITES.TILE_CONDUIT_0 && conduitFrame === 1) {
          tile = SPRITES.TILE_CONDUIT_1;
        }
        e.drawSprite(tile, c * TILE_SIZE, screenY);
      }
    }

    // 3. Ground Targets (Turrets, Reactors, Mystery Bonus Panels)
    const groundPulse = Math.floor(this.globalTime * 6);
    for (let i = 0; i < this.groundTargets.length; i++) {
      const gt = this.groundTargets[i];
      const gx = gt.col * TILE_SIZE;
      const gy = this.getGroundScreenY(gt.rowIndex);
      if (gy < -TILE_SIZE || gy > LOGICAL_HEIGHT) continue;

      if (gt.destroyed) {
        e.drawSprite(SPRITES.TILE_DESTROYED, gx, gy);
        continue;
      }

      let tileId: number = SPRITES.GROUND_TURRET_0;
      if (gt.kind === 'turret') {
        tileId = groundPulse % 2 === 0 ? SPRITES.GROUND_TURRET_0 : SPRITES.GROUND_TURRET_1;
      } else if (gt.kind === 'reactor') {
        tileId = groundPulse % 2 === 0 ? SPRITES.TILE_REACTOR_0 : SPRITES.TILE_REACTOR_1;
      } else if (gt.kind === 'bonus') {
        tileId = SPRITES.GROUND_BONUS_0 + (groundPulse % 4);
      }

      e.drawSprite(tileId, gx, gy, TILE_SIZE, TILE_SIZE, {
        flash: gt.flashTimer > 0 ? 1 : 0,
      });
    }

    // 4. Purser Power-Up Capsules (24x24, static 1 pattern + periodic barrier circle)
    const barrierColors: [number, number, number][] = [
      [0.22, 0.82, 1.0],  // Cyan
      [1.0, 0.86, 0.22],  // Gold
      [0.96, 0.34, 0.9],  // Magenta
      [0.26, 0.96, 0.56], // Emerald
    ];
    const [br, bg, bb] = barrierColors[Math.floor(this.globalTime * 5) % barrierColors.length];
    const barrierOffset = (PURSER_BARRIER_ATLAS.size - TILE_SIZE) / 2;
    for (let i = 0; i < this.pursers.length; i++) {
      const p = this.pursers[i];
      e.drawSprite(SPRITES.PURSER_0, p.x, p.y);
      e.drawSubAtlas(
        PURSER_BARRIER_ATLAS.px,
        PURSER_BARRIER_ATLAS.py,
        PURSER_BARRIER_ATLAS.size,
        PURSER_BARRIER_ATLAS.size,
        p.x - barrierOffset,
        p.y - barrierOffset,
        PURSER_BARRIER_ATLAS.size,
        PURSER_BARRIER_ATLAS.size,
        { r: br, g: bg, b: bb, a: 0.88 }
      );
    }

    // 5. Player Shots (24x24 cells)
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      const f = Math.floor(s.frameTimer * 24) % 2;
      e.drawSprite(SPRITES.SHOT_NORMAL_0 + f, s.x, s.y);
    }

    // 6. Air Enemies (24x24, 4 animation patterns per type)
    for (let i = 0; i < this.enemies.length; i++) {
      const en = this.enemies[i];
      const animIdx = Math.floor(en.age * 10) % 4;
      let baseTile: number = SPRITES.ENEMY_SPINNER_0;
      if (en.kind === 'swoop') baseTile = SPRITES.ENEMY_SWOOP_0;
      else if (en.kind === 'saucer') baseTile = SPRITES.ENEMY_SAUCER_0;
      else if (en.kind === 'phantom') baseTile = SPRITES.ENEMY_PHANTOM_0;

      e.drawSprite(baseTile + animIdx, en.x, en.y, TILE_SIZE, TILE_SIZE, {
        flash: en.flashTimer > 0 ? 1 : 0,
      });
    }

    // 7. Area Boss "LARIOS CORE" (48x48 composed of 4 x 24x24 tiles)
    if (this.boss.active) {
      const b = this.boss;
      let bossPhase = 0;
      if (b.state === 'opening') bossPhase = 1;
      else if (b.state === 'open') bossPhase = 2 + (Math.floor(b.age * 10) % 2);
      const base = SPRITES.BOSS_TL_0 + bossPhase * 4;
      const flash = b.flashTimer > 0 ? 1 : 0;

      e.drawSprite(base + 0, b.x, b.y, TILE_SIZE, TILE_SIZE, { flash });
      e.drawSprite(base + 1, b.x + TILE_SIZE, b.y, TILE_SIZE, TILE_SIZE, { flash });
      e.drawSprite(base + 2, b.x, b.y + TILE_SIZE, TILE_SIZE, TILE_SIZE, { flash });
      e.drawSprite(base + 3, b.x + TILE_SIZE, b.y + TILE_SIZE, TILE_SIZE, TILE_SIZE, { flash });

      // Boss HP bar cleanly tucked above boss
      const ratio = Math.max(0, b.hp / b.maxHp);
      e.drawRect(b.x, b.y - 5, 48, 3, 0.12, 0.14, 0.22, 0.9);
      e.drawRect(b.x, b.y - 5, Math.ceil(48 * ratio), 3, 0.95, 0.25, 0.25, 1);
    }

    // 8. Player Fighter + Orbiting Twin Unit (centered 24px above player, rx=16, ry=4)
    if (this.mode !== 'TITLE' && this.mode !== 'GAME_OVER' && this.respawnTimer <= 0) {
      const blinkSkip = this.invulnTimer > 0 && Math.floor(this.invulnTimer * 18) % 2 === 0;
      if (!blinkSkip) {
        const thrusterFrame = Math.floor(this.globalTime * 16) % 2;

        if (this.twinCount > 0) {
          const twins = this.getTwinPositions().sort((a, b) => a.sinY - b.sinY);
          let twinTile: number;
          if (this.twinBank < 0) twinTile = SPRITES.PLAYER_PWR_1;
          else if (this.twinBank > 0) twinTile = SPRITES.PLAYER_PWR_2;
          else twinTile = SPRITES.PLAYER_PWR_0;
          for (let i = 0; i < twins.length; i++) {
            e.drawSprite(twinTile, twins[i].x, twins[i].y);
          }
        }

        let playerTile: number;
        if (this.playerBank < 0) playerTile = SPRITES.PLAYER_LEFT;
        else if (this.playerBank > 0) playerTile = SPRITES.PLAYER_RIGHT;
        else playerTile = SPRITES.PLAYER_IDLE_0 + thrusterFrame;
        e.drawSprite(playerTile, this.playerX, this.playerY);
      }
    }

    // 9. Enemy Bullets (24x24, 4 pulsing frames)
    for (let i = 0; i < this.bullets.length; i++) {
      const b = this.bullets[i];
      const f = Math.floor(b.age * 14) % 4;
      e.drawSprite(SPRITES.EBULLET_0 + f, b.x, b.y);
    }

    // 10. Explosions (24x24, 6 animation patterns)
    for (let i = 0; i < this.explosions.length; i++) {
      const ex = this.explosions[i];
      const frame = Math.min(5, Math.floor((ex.age / ex.duration) * 6));
      const size = Math.round(TILE_SIZE * ex.scale);
      const offset = Math.round((size - TILE_SIZE) / 2);
      e.drawSprite(SPRITES.EXPLOSION_0 + frame, ex.x - offset, ex.y - offset, size, size);
    }

    // 11. Floating Pixel Popups
    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      const alpha = Math.max(0, 1 - Math.pow(pop.age / pop.duration, 2));
      drawPixelText(e, pop.text, pop.x, pop.y, {
        r: pop.r,
        g: pop.g,
        b: pop.b,
        a: alpha,
      });
    }

    // 12. In-Canvas Arcade Top Score Bar + Warning Banner (rendered directly inside 240x320)
    if (this.mode !== 'TITLE') {
      // Subtle top scrim for crisp pixel HUD legibility
      e.drawRect(0, 0, LOGICAL_WIDTH, 16, 0.02, 0.03, 0.07, 0.72);
      const scoreStr = String(this.score).padStart(7, '0');
      const hiStr = String(this.highScore).padStart(7, '0');
      drawPixelText(e, `1P ${scoreStr}`, 6, 4, { r: 0.95, g: 0.98, b: 1 });
      drawPixelText(e, `HI ${hiStr}`, 90, 4, { r: 0.98, g: 0.8, b: 0.25 });
      drawPixelText(e, `AREA ${this.getAreaSymbol()}`, 186, 4, { r: 0.3, g: 0.82, b: 1 });

      // Bottom-left mini fighter icons
      const shownLives = Math.min(5, Math.max(0, this.lives - 1));
      for (let i = 0; i < shownLives; i++) {
        e.drawSprite(SPRITES.ICON_LIFE, 4 + i * 16, LOGICAL_HEIGHT - 18, 16, 16);
      }

      if (this.warningTimer > 0 && Math.floor(this.warningTimer * 8) % 2 === 0) {
        e.drawRect(36, 134, LOGICAL_WIDTH - 72, 26, 0.55, 0.06, 0.08, 0.86);
        drawPixelText(e, 'WARNING!!', 72, 139, { r: 1, g: 0.92, b: 0.3 }, 2);
      }
    }

    e.endFrame();
  }
}
