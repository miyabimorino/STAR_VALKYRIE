import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  Eraser,
  Play,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { TILE_SIZE } from '../engine/WebGLSpriteEngine';
import {
  createBlankCustomStage,
  createDefaultCustomStage,
  STAGE_COLS,
  TERRAIN_BRUSH_TILES,
} from '../game/stagePresets';
import { getTileOrigin, SPRITES } from '../game/spriteAtlas';
import {
  CustomStageData,
  EnemyFormation,
  EnemySpawnKind,
  GroundPlacementKind,
} from '../game/types';

interface StageMapEditorProps {
  stage: CustomStageData;
  atlasCanvas: HTMLCanvasElement;
  atlasVersion: number;
  onChangeStage: (next: CustomStageData) => void;
  onTestPlay: () => void;
}

type ToolCategory = 'terrain' | 'ground' | 'enemy';

const VISIBLE_ROWS = 15;
const CELL_PX = 30; // 10 * 30 = 300px wide, 15 * 30 = 450px tall

const GROUND_BRUSHES: { kind: GroundPlacementKind | 'erase'; label: string; tileId: number }[] = [
  { kind: 'turret', label: '地上砲台', tileId: SPRITES.GROUND_TURRET_0 },
  { kind: 'reactor', label: 'リアクター', tileId: SPRITES.TILE_REACTOR_0 },
  { kind: 'bonus', label: 'ボーナス', tileId: SPRITES.GROUND_BONUS_0 },
  { kind: 'erase', label: '施設消去', tileId: SPRITES.TILE_VOID },
];

const ENEMY_BRUSHES: { kind: EnemySpawnKind | 'erase'; label: string; tileId: number }[] = [
  { kind: 'spinner', label: 'スピナー', tileId: SPRITES.ENEMY_SPINNER_0 },
  { kind: 'swoop', label: 'スウープ', tileId: SPRITES.ENEMY_SWOOP_0 },
  { kind: 'saucer', label: 'ソーサー', tileId: SPRITES.ENEMY_SAUCER_0 },
  { kind: 'phantom', label: 'ファントム', tileId: SPRITES.ENEMY_PHANTOM_0 },
  { kind: 'purser', label: 'パーサー', tileId: SPRITES.PURSER_0 },
  { kind: 'erase', label: '敵消去', tileId: SPRITES.TILE_VOID },
];

function getEnemyTileId(kind: EnemySpawnKind): number {
  switch (kind) {
    case 'spinner':
      return SPRITES.ENEMY_SPINNER_0;
    case 'swoop':
      return SPRITES.ENEMY_SWOOP_0;
    case 'saucer':
      return SPRITES.ENEMY_SAUCER_0;
    case 'phantom':
      return SPRITES.ENEMY_PHANTOM_0;
    case 'purser':
      return SPRITES.PURSER_0;
  }
}

function getGroundTileId(kind: GroundPlacementKind): number {
  switch (kind) {
    case 'turret':
      return SPRITES.GROUND_TURRET_0;
    case 'reactor':
      return SPRITES.TILE_REACTOR_0;
    case 'bonus':
      return SPRITES.GROUND_BONUS_0;
  }
}

export const StageMapEditor: React.FC<StageMapEditorProps> = ({
  stage,
  atlasCanvas,
  atlasVersion,
  onChangeStage,
  onTestPlay,
}) => {
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const paintingRef = useRef(false);
  const lastCellRef = useRef<string>('');

  const [viewBottomRow, setViewBottomRow] = useState(0);
  const [category, setCategory] = useState<ToolCategory>('terrain');
  const [terrainBrush, setTerrainBrush] = useState<number>(SPRITES.TILE_PLATE_A);
  const [groundBrush, setGroundBrush] = useState<GroundPlacementKind | 'erase'>('turret');
  const [enemyBrush, setEnemyBrush] = useState<EnemySpawnKind | 'erase'>('spinner');
  const [formation, setFormation] = useState<EnemyFormation>('v_squad');
  const [hoverInfo, setHoverInfo] = useState<string>('Row 0, Col 0');
  const [importError, setImportError] = useState<string | null>(null);

  const maxBottomRow = Math.max(0, stage.totalRows - VISIBLE_ROWS);

  // Render visible 10 x 15 slice of the stage onto the 2D canvas
  const redrawMap = useCallback(() => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#060913';
    ctx.fillRect(0, 0, STAGE_COLS * CELL_PX, VISIBLE_ROWS * CELL_PX);

    // Draw stars/grid backdrop
    for (let vRow = 0; vRow < VISIBLE_ROWS; vRow++) {
      // Top of editor canvas = higher row index (flight direction UP)
      const rIdx = viewBottomRow + (VISIBLE_ROWS - 1 - vRow);
      if (rIdx < 0 || rIdx >= stage.totalRows) continue;
      const py = vRow * CELL_PX;

      const rowTiles = stage.rows[rIdx];
      for (let c = 0; c < STAGE_COLS; c++) {
        const px = c * CELL_PX;
        const tileId = rowTiles ? rowTiles[c] : SPRITES.TILE_VOID;
        if (tileId !== SPRITES.TILE_VOID) {
          const { ox, oy } = getTileOrigin(tileId);
          ctx.drawImage(
            atlasCanvas,
            ox,
            oy,
            TILE_SIZE,
            TILE_SIZE,
            px,
            py,
            CELL_PX,
            CELL_PX
          );
        }

        // Subtle grid lines
        ctx.strokeStyle =
          rIdx === 13 ? 'rgba(56, 189, 248, 0.35)' : 'rgba(148, 163, 184, 0.14)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, CELL_PX - 1, CELL_PX - 1);
      }

      // Row number marker on left edge
      ctx.fillStyle = rIdx < 14 ? 'rgba(56, 189, 248, 0.75)' : 'rgba(148, 163, 184, 0.55)';
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillText(String(rIdx), 3, py + 11);
    }

    // Draw ground targets in visible range
    for (const gt of stage.groundTargets) {
      if (gt.row < viewBottomRow || gt.row >= viewBottomRow + VISIBLE_ROWS) continue;
      const vRow = VISIBLE_ROWS - 1 - (gt.row - viewBottomRow);
      const px = gt.col * CELL_PX;
      const py = vRow * CELL_PX;
      const { ox, oy } = getTileOrigin(getGroundTileId(gt.kind));
      ctx.drawImage(atlasCanvas, ox, oy, TILE_SIZE, TILE_SIZE, px, py, CELL_PX, CELL_PX);
      ctx.strokeStyle = gt.kind === 'bonus' ? '#22C55E' : '#F59E0B';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 1.5, py + 1.5, CELL_PX - 3, CELL_PX - 3);
    }

    // Draw enemy spawns in visible range
    for (const sp of stage.enemySpawns) {
      if (sp.row < viewBottomRow || sp.row >= viewBottomRow + VISIBLE_ROWS) continue;
      const vRow = VISIBLE_ROWS - 1 - (sp.row - viewBottomRow);
      const px = sp.col * CELL_PX;
      const py = vRow * CELL_PX;
      const { ox, oy } = getTileOrigin(getEnemyTileId(sp.kind));
      ctx.drawImage(
        atlasCanvas,
        ox,
        oy,
        TILE_SIZE,
        TILE_SIZE,
        px + 2,
        py + 2,
        CELL_PX - 4,
        CELL_PX - 4
      );
      ctx.strokeStyle = sp.kind === 'purser' ? '#38BDF8' : '#FB7185';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 1, py + 1, CELL_PX - 2, CELL_PX - 2);

      if (sp.formation !== 'single') {
        ctx.fillStyle = sp.kind === 'purser' ? '#38BDF8' : '#FB7185';
        ctx.fillRect(px + CELL_PX - 12, py + 1, 11, 10);
        ctx.fillStyle = '#070910';
        ctx.font = 'bold 8px "IBM Plex Mono", monospace';
        ctx.fillText(sp.formation === 'v_squad' ? 'V' : 'x3', px + CELL_PX - 11, py + 9);
      }
    }
  }, [atlasCanvas, atlasVersion, stage, viewBottomRow]);

  useEffect(() => {
    redrawMap();
  }, [redrawMap]);

  const applyCellEdit = (col: number, row: number, forceErase = false) => {
    if (col < 0 || col >= STAGE_COLS || row < 0 || row >= stage.totalRows) return;

    const next: CustomStageData = {
      ...stage,
      enabled: true,
      rows: stage.rows.map((r, idx) => (idx === row ? [...r] : r)),
      groundTargets: [...stage.groundTargets],
      enemySpawns: [...stage.enemySpawns],
    };

    if (category === 'terrain') {
      next.rows[row][col] = forceErase ? SPRITES.TILE_VOID : terrainBrush;
    } else if (category === 'ground') {
      const filtered = next.groundTargets.filter((g) => !(g.row === row && g.col === col));
      if (!forceErase && groundBrush !== 'erase') {
        // Ensure there is terrain beneath placed ground target if void
        if (next.rows[row][col] === SPRITES.TILE_VOID) {
          next.rows[row][col] = SPRITES.TILE_PLATE_A;
        }
        filtered.push({ row, col, kind: groundBrush });
      }
      next.groundTargets = filtered;
    } else if (category === 'enemy') {
      const filtered = next.enemySpawns.filter((e) => !(e.row === row && e.col === col));
      if (!forceErase && enemyBrush !== 'erase') {
        filtered.push({
          id: `sp_${row}_${col}_${Date.now().toString(36)}`,
          row,
          col,
          kind: enemyBrush,
          formation: enemyBrush === 'purser' ? 'single' : formation,
        });
      }
      next.enemySpawns = filtered;
    }

    onChangeStage(next);
  };

  const getCellFromPointer = (clientX: number, clientY: number) => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * (STAGE_COLS * CELL_PX);
    const y = ((clientY - rect.top) / rect.height) * (VISIBLE_ROWS * CELL_PX);
    const col = Math.floor(x / CELL_PX);
    const vRow = Math.floor(y / CELL_PX);
    const row = viewBottomRow + (VISIBLE_ROWS - 1 - vRow);
    if (col < 0 || col >= STAGE_COLS || row < 0 || row >= stage.totalRows) return null;
    return { col, row };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    paintingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const cell = getCellFromPointer(e.clientX, e.clientY);
    if (cell) {
      lastCellRef.current = `${cell.row},${cell.col}`;
      setHoverInfo(`Row ${cell.row} · Col ${cell.col}`);
      applyCellEdit(cell.col, cell.row, e.button === 2);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cell = getCellFromPointer(e.clientX, e.clientY);
    if (!cell) return;
    setHoverInfo(`Row ${cell.row} · Col ${cell.col}`);
    if (!paintingRef.current) return;
    const key = `${cell.row},${cell.col}`;
    if (key !== lastCellRef.current) {
      lastCellRef.current = key;
      applyCellEdit(cell.col, cell.row, (e.buttons & 2) !== 0);
    }
  };

  const handlePointerUp = () => {
    paintingRef.current = false;
    lastCellRef.current = '';
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 2 : -2;
    setViewBottomRow((prev) => Math.max(0, Math.min(maxBottomRow, prev + delta)));
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(stage, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'star-valkyrie-stage.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || !Array.isArray(parsed.rows)) {
          setImportError('無効なステージJSONファイルです。');
          return;
        }
        setImportError(null);
        onChangeStage({ ...parsed, enabled: true });
      } catch {
        setImportError('JSONの読み込みに失敗しました。');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-5 items-start">
      {/* Left: Interactive 10-Column Map Canvas + Vertical Scrubber */}
      <div className="bg-[#0F1420] border border-slate-800 rounded-xl p-4 flex flex-col items-center gap-3">
        <div className="w-full flex items-center justify-between text-xs font-mono-arcade text-slate-300">
          <span>{hoverInfo}</span>
          <span className="text-slate-400">
            Rows {viewBottomRow}–{Math.min(stage.totalRows - 1, viewBottomRow + VISIBLE_ROWS - 1)} / {stage.totalRows}
          </span>
        </div>

        <div className="flex items-stretch gap-3">
          <canvas
            ref={mapCanvasRef}
            width={STAGE_COLS * CELL_PX}
            height={VISIBLE_ROWS * CELL_PX}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            className="rounded-lg border border-slate-700/80 pixelated-canvas cursor-crosshair touch-none max-w-full h-auto"
            style={{ touchAction: 'none' }}
          />

          {/* Vertical Stage Scrubber */}
          <div className="flex flex-col items-center justify-between py-1 gap-2">
            <button
              type="button"
              aria-label="上へスクロール"
              onClick={() => setViewBottomRow((r) => Math.min(maxBottomRow, r + 5))}
              className="w-9 h-9 rounded-lg border border-slate-700 bg-[#0A0E18] hover:border-slate-500 flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <ChevronUp className="w-4 h-4" />
            </button>

            <input
              type="range"
              aria-label="ステージ行スクロール"
              min={0}
              max={maxBottomRow}
              value={viewBottomRow}
              onChange={(e) => setViewBottomRow(Number(e.target.value))}
              className="h-64 accent-sky-400 cursor-pointer"
              style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
            />

            <button
              type="button"
              aria-label="下へスクロール"
              onClick={() => setViewBottomRow((r) => Math.max(0, r - 5))}
              className="w-9 h-9 rounded-lg border border-slate-700 bg-[#0A0E18] hover:border-slate-500 flex items-center justify-center text-slate-300 cursor-pointer"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="w-full flex items-center justify-between text-[11px] text-slate-400">
          <span>ドラッグで連続配置 · 右クリックで消去</span>
          <span>上方向へ進行 (10列×24px)</span>
        </div>
      </div>

      {/* Right: Brush & Placement Tools */}
      <div className="bg-[#0F1420] border border-slate-800 rounded-xl p-5 space-y-5">
        {/* Enable & Test Play Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={stage.enabled}
              onChange={(e) => onChangeStage({ ...stage, enabled: e.target.checked })}
              className="w-4 h-4 accent-sky-400 rounded cursor-pointer"
            />
            <span>ゲームにカスタム地形・敵配置を適用</span>
          </label>

          <button
            type="button"
            onClick={() => {
              if (!stage.enabled) onChangeStage({ ...stage, enabled: true });
              onTestPlay();
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-display font-bold text-xs tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            <span>このステージでプレイ</span>
          </button>
        </div>

        {/* Layer / Brush Category Selector */}
        <div className="space-y-3">
          <div className="flex items-center gap-1 p-1 bg-[#090D16] rounded-lg border border-slate-800 w-fit">
            {(
              [
                { id: 'terrain', label: '1. 地形タイル' },
                { id: 'ground', label: '2. 地上施設' },
                { id: 'enemy', label: '3. 空中敵・パーサー' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === tab.id
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Terrain Brushes */}
          {category === 'terrain' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {TERRAIN_BRUSH_TILES.map((b) => {
                const active = terrainBrush === b.tileId;
                return (
                  <button
                    key={b.tileId}
                    type="button"
                    onClick={() => setTerrainBrush(b.tileId)}
                    className={`flex items-center gap-2.5 p-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-500/15 border-sky-400 text-white'
                        : 'bg-[#090D16] border-slate-800 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <TilePreviewThumb atlasCanvas={atlasCanvas} atlasVersion={atlasVersion} tileId={b.tileId} />
                    <span className="truncate">{b.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Ground Target Brushes */}
          {category === 'ground' && (
            <div className="space-y-2">
              <p className="text-xs text-slate-400">
                砲台 (300pt) · リアクター (500pt) · ボーナス対象 (最大5000pt)
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {GROUND_BRUSHES.map((b) => {
                  const active = groundBrush === b.kind;
                  return (
                    <button
                      key={b.kind}
                      type="button"
                      onClick={() => setGroundBrush(b.kind)}
                      className={`flex items-center gap-2 p-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-500/15 border-amber-400 text-white'
                          : 'bg-[#090D16] border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {b.kind === 'erase' ? (
                        <Eraser className="w-5 h-5 text-slate-400 shrink-0" />
                      ) : (
                        <TilePreviewThumb atlasCanvas={atlasCanvas} atlasVersion={atlasVersion} tileId={b.tileId} />
                      )}
                      <span className="truncate">{b.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Enemy Spawn Brushes */}
          {category === 'enemy' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {ENEMY_BRUSHES.map((b) => {
                  const active = enemyBrush === b.kind;
                  return (
                    <button
                      key={b.kind}
                      type="button"
                      onClick={() => setEnemyBrush(b.kind)}
                      className={`flex items-center gap-2 p-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-rose-500/15 border-rose-400 text-white'
                          : 'bg-[#090D16] border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {b.kind === 'erase' ? (
                        <Eraser className="w-5 h-5 text-slate-400 shrink-0" />
                      ) : (
                        <TilePreviewThumb atlasCanvas={atlasCanvas} atlasVersion={atlasVersion} tileId={b.tileId} />
                      )}
                      <span className="truncate">{b.label}</span>
                    </button>
                  );
                })}
              </div>

              {enemyBrush !== 'erase' && enemyBrush !== 'purser' && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-xs text-slate-400 shrink-0">編隊パターン:</span>
                  <div className="flex items-center gap-1 p-1 bg-[#090D16] rounded-lg border border-slate-800">
                    {(
                      [
                        { id: 'single', label: '単体' },
                        { id: 'v_squad', label: 'V字 (3機)' },
                        { id: 'line_3', label: '縦列 (3機)' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFormation(f.id)}
                        className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap cursor-pointer ${
                          formation === f.id
                            ? 'bg-slate-700 text-white font-medium'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Summary Counts */}
        <div className="border-t border-slate-800 pt-3 flex flex-wrap items-center gap-4 text-xs font-mono-arcade text-slate-400">
          <span>地上施設: {stage.groundTargets.length}</span>
          <span>敵編隊ポイント: {stage.enemySpawns.length}</span>
          <span>ボス到達行: Row {stage.totalRows}</span>
        </div>

        {/* Utility Actions */}
        <div className="border-t border-slate-800 pt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeStage(createDefaultCustomStage(true))}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs text-slate-200 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>標準ステージ生成</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeStage(createBlankCustomStage(stage.totalRows))}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-rose-500/60 text-xs text-slate-200 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-400" />
            <span>白紙クリア</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs text-slate-200 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON保存</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs text-slate-200 transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>JSON読込</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>

        {importError && <p className="text-xs text-rose-400">{importError}</p>}
      </div>
    </div>
  );
};

interface TilePreviewThumbProps {
  atlasCanvas: HTMLCanvasElement;
  atlasVersion: number;
  tileId: number;
}

export const TilePreviewThumb: React.FC<TilePreviewThumbProps> = ({
  atlasCanvas,
  atlasVersion,
  tileId,
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    if (tileId !== SPRITES.TILE_VOID) {
      const { ox, oy } = getTileOrigin(tileId);
      ctx.drawImage(atlasCanvas, ox, oy, TILE_SIZE, TILE_SIZE, 0, 0, TILE_SIZE, TILE_SIZE);
    }
  }, [atlasCanvas, atlasVersion, tileId]);

  return (
    <canvas
      ref={ref}
      width={TILE_SIZE}
      height={TILE_SIZE}
      className="w-6 h-6 rounded bg-[#05070D] border border-slate-700/70 pixelated-canvas shrink-0"
    />
  );
};
