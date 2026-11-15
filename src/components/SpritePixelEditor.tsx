import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  PaintBucket,
  Pencil,
  Pipette,
  Play,
  RotateCcw,
  Undo2,
  Upload,
} from 'lucide-react';
import { TILE_SIZE } from '../engine/WebGLSpriteEngine';
import {
  ARCADE_PALETTE_SWATCHES,
  encodeTileToDataUrl,
  getTileImageData,
  getTileOrigin,
  putTileImageData,
  SPRITE_CATALOG,
} from '../game/spriteAtlas';
import { SpriteOverridesMap } from '../game/types';
import { TilePreviewThumb } from './StageMapEditor';

interface SpritePixelEditorProps {
  atlasCanvas: HTMLCanvasElement;
  defaultAtlasCanvas: HTMLCanvasElement;
  atlasVersion: number;
  overrides: SpriteOverridesMap;
  onUpdateSprite: (tileId: number, dataUrl: string) => void;
  onResetSprite: (tileId: number) => void;
  onResetAllSprites: () => void;
  onPlayGame: () => void;
}

type PixelTool = 'pen' | 'erase' | 'fill' | 'eyedropper';

const CANVAS_DRAW_SIZE = 360; // 24 * 15 = 360px
const PIXEL_CELL = CANVAS_DRAW_SIZE / TILE_SIZE; // 15px

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b, 255];
}

function rgbaToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export const SpritePixelEditor: React.FC<SpritePixelEditorProps> = ({
  atlasCanvas,
  defaultAtlasCanvas,
  atlasVersion,
  overrides,
  onUpdateSprite,
  onResetSprite,
  onResetAllSprites,
  onPlayGame,
}) => {
  const editorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const animPreviewRef = useRef<HTMLCanvasElement | null>(null);
  const importPngRef = useRef<HTMLInputElement | null>(null);
  const paintingRef = useRef(false);
  const undoStackRef = useRef<ImageData[]>([]);

  const [selectedEntryId, setSelectedEntryId] = useState<string>(SPRITE_CATALOG[0].id);
  const [selectedTileId, setSelectedTileId] = useState<number>(SPRITE_CATALOG[0].frames[0].tileId);
  const [tool, setTool] = useState<PixelTool>('pen');
  const [activeColor, setActiveColor] = useState<string>('#38BDF8');
  const [showGrid, setShowGrid] = useState(true);
  const [animFps, setAnimFps] = useState(8);
  const [cursorCoord, setCursorCoord] = useState<string>('X: 0, Y: 0');

  const selectedEntry = useMemo(
    () => SPRITE_CATALOG.find((e) => e.id === selectedEntryId) ?? SPRITE_CATALOG[0],
    [selectedEntryId]
  );

  // Switch frame when entry changes
  const handleSelectEntry = (entryId: string) => {
    const entry = SPRITE_CATALOG.find((e) => e.id === entryId);
    if (!entry) return;
    setSelectedEntryId(entryId);
    setSelectedTileId(entry.frames[0].tileId);
    undoStackRef.current = [];
  };

  const handleSelectTile = (tileId: number) => {
    setSelectedTileId(tileId);
    undoStackRef.current = [];
  };

  // Draw the 24x24 pixel grid onto the editor canvas
  const drawEditorGrid = useCallback(() => {
    const canvas = editorCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = getTileImageData(atlasCanvas, selectedTileId);
    const data = imgData.data;

    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const idx = (y * TILE_SIZE + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];

        // Checkerboard background for transparency
        const checker = (x + y) % 2 === 0 ? '#0C1220' : '#131C30';
        ctx.fillStyle = checker;
        ctx.fillRect(x * PIXEL_CELL, y * PIXEL_CELL, PIXEL_CELL, PIXEL_CELL);

        if (a > 0) {
          ctx.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
          ctx.fillRect(x * PIXEL_CELL, y * PIXEL_CELL, PIXEL_CELL, PIXEL_CELL);
        }
      }
    }

    if (showGrid) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
      ctx.lineWidth = 1;
      for (let i = 1; i < TILE_SIZE; i++) {
        const pos = i * PIXEL_CELL + 0.5;
        ctx.beginPath();
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, CANVAS_DRAW_SIZE);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(0, pos);
        ctx.lineTo(CANVAS_DRAW_SIZE, pos);
        ctx.stroke();
      }
      // Center crosshair guide (12px mark)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
      ctx.beginPath();
      ctx.moveTo(12 * PIXEL_CELL + 0.5, 0);
      ctx.lineTo(12 * PIXEL_CELL + 0.5, CANVAS_DRAW_SIZE);
      ctx.moveTo(0, 12 * PIXEL_CELL + 0.5);
      ctx.lineTo(CANVAS_DRAW_SIZE, 12 * PIXEL_CELL + 0.5);
      ctx.stroke();
    }
  }, [atlasCanvas, atlasVersion, selectedTileId, showGrid]);

  useEffect(() => {
    drawEditorGrid();
  }, [drawEditorGrid]);

  // Live animation loop previewing all frames of selected character
  useEffect(() => {
    let frameIndex = 0;
    const frames = selectedEntry.frames;
    const drawFrame = () => {
      const c = animPreviewRef.current;
      if (!c) return;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const tid = frames[frameIndex % frames.length].tileId;
      const { ox, oy } = getTileOrigin(tid);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(atlasCanvas, ox, oy, TILE_SIZE, TILE_SIZE, 0, 0, c.width, c.height);
    };

    drawFrame();
    const intervalMs = Math.max(50, Math.round(1000 / animFps));
    const id = window.setInterval(() => {
      frameIndex = (frameIndex + 1) % frames.length;
      drawFrame();
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [animFps, atlasCanvas, atlasVersion, selectedEntry]);

  const pushUndoSnapshot = () => {
    const snap = getTileImageData(atlasCanvas, selectedTileId);
    undoStackRef.current.push(snap);
    if (undoStackRef.current.length > 25) {
      undoStackRef.current.shift();
    }
  };

  const commitTileChange = (imgData: ImageData) => {
    putTileImageData(atlasCanvas, selectedTileId, imgData);
    const dataUrl = encodeTileToDataUrl(atlasCanvas, selectedTileId);
    onUpdateSprite(selectedTileId, dataUrl);
    drawEditorGrid();
  };

  const handleUndo = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    commitTileChange(prev);
  };

  const applyPixelAt = (px: number, py: number, forceErase = false) => {
    if (px < 0 || px >= TILE_SIZE || py < 0 || py >= TILE_SIZE) return;
    const imgData = getTileImageData(atlasCanvas, selectedTileId);
    const data = imgData.data;
    const idx = (py * TILE_SIZE + px) * 4;

    if (tool === 'eyedropper' && !forceErase) {
      const a = data[idx + 3];
      if (a > 0) {
        setActiveColor(rgbaToHex(data[idx], data[idx + 1], data[idx + 2]));
        setTool('pen');
      }
      return;
    }

    if (tool === 'fill' && !forceErase) {
      const targetR = data[idx];
      const targetG = data[idx + 1];
      const targetB = data[idx + 2];
      const targetA = data[idx + 3];
      const [newR, newG, newB, newA] = hexToRgba(activeColor);
      if (
        targetR === newR &&
        targetG === newG &&
        targetB === newB &&
        targetA === newA
      ) {
        return;
      }

      const stack: [number, number][] = [[px, py]];
      const visited = new Uint8Array(TILE_SIZE * TILE_SIZE);
      while (stack.length > 0) {
        const [cx, cy] = stack.pop()!;
        const vIdx = cy * TILE_SIZE + cx;
        if (visited[vIdx]) continue;
        visited[vIdx] = 1;
        const pIdx = vIdx * 4;
        if (
          data[pIdx] !== targetR ||
          data[pIdx + 1] !== targetG ||
          data[pIdx + 2] !== targetB ||
          data[pIdx + 3] !== targetA
        ) {
          continue;
        }
        data[pIdx] = newR;
        data[pIdx + 1] = newG;
        data[pIdx + 2] = newB;
        data[pIdx + 3] = newA;

        if (cx > 0) stack.push([cx - 1, cy]);
        if (cx < TILE_SIZE - 1) stack.push([cx + 1, cy]);
        if (cy > 0) stack.push([cx, cy - 1]);
        if (cy < TILE_SIZE - 1) stack.push([cx, cy + 1]);
      }
      commitTileChange(imgData);
      return;
    }

    // Pen or Erase
    if (forceErase || tool === 'erase') {
      if (data[idx + 3] === 0) return;
      data[idx] = 0;
      data[idx + 1] = 0;
      data[idx + 2] = 0;
      data[idx + 3] = 0;
    } else {
      const [r, g, b, a] = hexToRgba(activeColor);
      if (data[idx] === r && data[idx + 1] === g && data[idx + 2] === b && data[idx + 3] === a) {
        return;
      }
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }

    commitTileChange(imgData);
  };

  const getPixelCoord = (clientX: number, clientY: number) => {
    const canvas = editorCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * TILE_SIZE);
    const y = Math.floor(((clientY - rect.top) / rect.height) * TILE_SIZE);
    if (x < 0 || x >= TILE_SIZE || y < 0 || y >= TILE_SIZE) return null;
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const coord = getPixelCoord(e.clientX, e.clientY);
    if (!coord) return;
    setCursorCoord(`X: ${coord.x}, Y: ${coord.y}`);
    if (tool !== 'eyedropper') {
      pushUndoSnapshot();
    }
    paintingRef.current = tool === 'pen' || tool === 'erase';
    e.currentTarget.setPointerCapture(e.pointerId);
    applyPixelAt(coord.x, coord.y, e.button === 2);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const coord = getPixelCoord(e.clientX, e.clientY);
    if (!coord) return;
    setCursorCoord(`X: ${coord.x}, Y: ${coord.y}`);
    if (!paintingRef.current) return;
    applyPixelAt(coord.x, coord.y, (e.buttons & 2) !== 0);
  };

  const handlePointerUp = () => {
    paintingRef.current = false;
  };

  const handleFlip = (axis: 'h' | 'v') => {
    pushUndoSnapshot();
    const src = getTileImageData(atlasCanvas, selectedTileId);
    const dst = new ImageData(TILE_SIZE, TILE_SIZE);
    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const sx = axis === 'h' ? TILE_SIZE - 1 - x : x;
        const sy = axis === 'v' ? TILE_SIZE - 1 - y : y;
        const sIdx = (sy * TILE_SIZE + sx) * 4;
        const dIdx = (y * TILE_SIZE + x) * 4;
        dst.data[dIdx] = src.data[sIdx];
        dst.data[dIdx + 1] = src.data[sIdx + 1];
        dst.data[dIdx + 2] = src.data[sIdx + 2];
        dst.data[dIdx + 3] = src.data[sIdx + 3];
      }
    }
    commitTileChange(dst);
  };

  const handleResetCurrent = () => {
    pushUndoSnapshot();
    const defImg = getTileImageData(defaultAtlasCanvas, selectedTileId);
    putTileImageData(atlasCanvas, selectedTileId, defImg);
    onResetSprite(selectedTileId);
    drawEditorGrid();
  };

  const handleExportPng = () => {
    const dataUrl = encodeTileToDataUrl(atlasCanvas, selectedTileId);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `sprite-${selectedTileId}.png`;
    a.click();
  };

  const handleImportPng = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        pushUndoSnapshot();
        const tmp = document.createElement('canvas');
        tmp.width = TILE_SIZE;
        tmp.height = TILE_SIZE;
        const tctx = tmp.getContext('2d');
        if (!tctx) return;
        tctx.imageSmoothingEnabled = false;
        tctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
        tctx.drawImage(img, 0, 0, TILE_SIZE, TILE_SIZE);
        const imgData = tctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE);
        commitTileChange(imgData);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="w-full max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[260px_auto_1fr] gap-5 items-start">
      {/* Left Column: Character & Animation Frame Selector */}
      <div className="bg-[#0F1420] border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wider text-slate-300">
            スプライト一覧 (24×24)
          </h2>
          <span className="text-[11px] font-mono-arcade text-slate-500">
            編集済 {Object.keys(overrides).length}
          </span>
        </div>

        <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
          {SPRITE_CATALOG.map((entry) => {
            const active = entry.id === selectedEntry.id;
            const hasOverride = entry.frames.some((f) => Boolean(overrides[f.tileId]));
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => handleSelectEntry(entry.id)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/15 border-sky-400 text-white'
                    : 'bg-[#090D16] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <TilePreviewThumb
                    atlasCanvas={atlasCanvas}
                    atlasVersion={atlasVersion}
                    tileId={entry.frames[0].tileId}
                  />
                  <span className="truncate font-medium">{entry.label}</span>
                </div>
                <span className="text-[10px] font-mono-arcade text-slate-400 shrink-0">
                  {hasOverride ? '★ ' : ''}
                  {entry.frames.length}F
                </span>
              </button>
            );
          })}
        </div>

        {/* Live Animation Preview */}
        <div className="border-t border-slate-800 pt-3 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">アニメーション再生</span>
            <span className="font-mono-arcade text-slate-400">{animFps} FPS</span>
          </div>
          <div className="flex items-center gap-4 bg-[#070910] border border-slate-800 rounded-lg p-3">
            <canvas
              ref={animPreviewRef}
              width={72}
              height={72}
              className="w-[72px] h-[72px] rounded bg-[#05070D] border border-slate-800 pixelated-canvas shrink-0"
            />
            <div className="flex-1 space-y-2">
              <input
                type="range"
                aria-label="アニメーション再生速度"
                min={2}
                max={16}
                value={animFps}
                onChange={(e) => setAnimFps(Number(e.target.value))}
                className="w-full accent-sky-400 cursor-pointer"
              />
              <p className="text-[11px] text-slate-400 leading-snug">
                3×拡大プレビュー ({selectedEntry.frames.length}パターン)
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Center Column: 24x24 Pixel Canvas */}
      <div className="bg-[#0F1420] border border-slate-800 rounded-xl p-4 flex flex-col items-center gap-3">
        {/* Animation Frames Strip */}
        <div className="w-full flex flex-wrap items-center gap-1.5">
          {selectedEntry.frames.map((frame) => {
            const active = frame.tileId === selectedTileId;
            return (
              <button
                key={frame.tileId}
                type="button"
                onClick={() => handleSelectTile(frame.tileId)}
                className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/20 border-sky-400 text-white'
                    : 'bg-[#090D16] border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                <TilePreviewThumb
                  atlasCanvas={atlasCanvas}
                  atlasVersion={atlasVersion}
                  tileId={frame.tileId}
                />
                <span>{frame.name}</span>
              </button>
            );
          })}
        </div>

        <div className="w-full flex items-center justify-between text-xs font-mono-arcade text-slate-400">
          <span>{cursorCoord}</span>
          <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-300">
            <input
              type="checkbox"
              checked={showGrid}
              onChange={(e) => setShowGrid(e.target.checked)}
              className="accent-sky-400 cursor-pointer"
            />
            <span>グリッド</span>
          </label>
        </div>

        <canvas
          ref={editorCanvasRef}
          width={CANVAS_DRAW_SIZE}
          height={CANVAS_DRAW_SIZE}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full max-w-[360px] aspect-square rounded-lg border border-slate-700 pixelated-canvas cursor-crosshair touch-none"
          style={{ touchAction: 'none' }}
        />

        <p className="text-[11px] text-slate-400">
          左ドラッグで描画 · 右クリックで消去 · 変更は即座にWebGLへ反映
        </p>
      </div>

      {/* Right Column: Drawing Tools, Arcade Palette & Actions */}
      <div className="bg-[#0F1420] border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <span className="text-xs font-semibold text-slate-300">描画ツール</span>
          <button
            type="button"
            onClick={onPlayGame}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-display font-bold text-xs tracking-wider transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            <span>このスプライトでプレイ</span>
          </button>
        </div>

        {/* Tools */}
        <div className="grid grid-cols-4 gap-2">
          {(
            [
              { id: 'pen', label: 'ペン', Icon: Pencil },
              { id: 'erase', label: '消去', Icon: Eraser },
              { id: 'fill', label: '塗潰', Icon: PaintBucket },
              { id: 'eyedropper', label: 'スポイト', Icon: Pipette },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTool(id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                tool === id
                  ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                  : 'bg-[#090D16] border-slate-800 text-slate-300 hover:border-slate-600'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Transform & Undo */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleUndo}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs text-slate-200 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>戻す</span>
          </button>
          <button
            type="button"
            onClick={() => handleFlip('h')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs text-slate-200 cursor-pointer"
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
            <span>左右反転</span>
          </button>
          <button
            type="button"
            onClick={() => handleFlip('v')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs text-slate-200 cursor-pointer"
          >
            <FlipVertical2 className="w-3.5 h-3.5" />
            <span>上下反転</span>
          </button>
        </div>

        {/* Color Palette */}
        <div className="space-y-2.5 border-t border-slate-800 pt-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">カラーパレット</span>
            <label className="inline-flex items-center gap-2 text-xs font-mono-arcade text-slate-300 cursor-pointer">
              <span>{activeColor.toUpperCase()}</span>
              <input
                type="color"
                aria-label="カスタムカラー選択"
                value={activeColor}
                onChange={(e) => {
                  setActiveColor(e.target.value);
                  if (tool === 'erase') setTool('pen');
                }}
                className="w-7 h-7 rounded border border-slate-600 bg-transparent cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-6 gap-2">
            {ARCADE_PALETTE_SWATCHES.map((sw) => {
              const selected = activeColor.toUpperCase() === sw.hex.toUpperCase() && tool !== 'erase';
              return (
                <button
                  key={sw.code}
                  type="button"
                  title={sw.label}
                  onClick={() => {
                    setActiveColor(sw.hex);
                    if (tool === 'erase') setTool('pen');
                  }}
                  className={`h-8 rounded-md border transition-transform cursor-pointer ${
                    selected ? 'border-white scale-105 ring-2 ring-sky-400' : 'border-slate-700'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              );
            })}
          </div>
        </div>

        {/* Import / Export / Reset */}
        <div className="border-t border-slate-800 pt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportPng}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs text-slate-200 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PNG保存</span>
          </button>

          <button
            type="button"
            onClick={() => importPngRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs text-slate-200 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>PNG読込</span>
          </button>

          <button
            type="button"
            onClick={handleResetCurrent}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-amber-500/60 text-xs text-slate-200 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
            <span>このコマを初期化</span>
          </button>

          <button
            type="button"
            onClick={onResetAllSprites}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#090D16] hover:border-rose-500/60 text-xs text-slate-200 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
            <span>全スプライト初期化</span>
          </button>

          <input
            ref={importPngRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleImportPng}
            className="hidden"
          />
        </div>
      </div>
    </div>
  );
};
