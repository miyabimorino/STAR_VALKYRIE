import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Download,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  PaintBucket,
  Pencil,
  Pipette,
  Play,
  RotateCcw,
  SquareDashed,
  Undo2,
  Upload,
  X,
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

type PixelTool = 'pen' | 'erase' | 'fill' | 'eyedropper' | 'select' | 'paste';

interface RectSelection {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ClipboardBuffer {
  w: number;
  h: number;
  originX: number;
  originY: number;
  pixels: Uint8ClampedArray;
  sourceLabel: string;
}

interface FloatingPaste {
  x: number;
  y: number;
  w: number;
  h: number;
  pixels: Uint8ClampedArray;
}

const CANVAS_DRAW_SIZE = 360; // 24 * 15 = 360px
const PIXEL_CELL = CANVAS_DRAW_SIZE / TILE_SIZE; // 15px

const EDITOR_BG_COLOR_STORAGE_KEY = 'star_valkyrie_editor_bg_color';
const EDITOR_BG_CHECKER_STORAGE_KEY = 'star_valkyrie_editor_bg_checker';
const DEFAULT_TRANSPARENT_BG = '#0C1220';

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

function getTransparentBackdropColors(hex: string, useChecker: boolean): [string, string, boolean] {
  const normalized = /^#[0-9A-Fa-f]{6}$/.test(hex) ? hex.toUpperCase() : DEFAULT_TRANSPARENT_BG;
  const [r, g, b] = hexToRgba(normalized);
  const lum = (r * 299 + g * 587 + b * 114) / 1000;
  const isLight = lum > 160;
  if (!useChecker) {
    return [normalized, normalized, isLight];
  }
  if (normalized === DEFAULT_TRANSPARENT_BG) {
    return ['#0C1220', '#131C30', false];
  }
  const delta = lum < 128 ? 18 : -18;
  const clampByte = (v: number) => Math.max(0, Math.min(255, v));
  const alt = rgbaToHex(clampByte(r + delta), clampByte(g + delta), clampByte(b + delta));
  return [normalized, alt, isLight];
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
  const selectAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const pasteDragRef = useRef<{
    startCoord: { x: number; y: number };
    startPos: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const undoStackRef = useRef<ImageData[]>([]);

  const [selectedEntryId, setSelectedEntryId] = useState<string>(SPRITE_CATALOG[0].id);
  const [selectedTileId, setSelectedTileId] = useState<number>(SPRITE_CATALOG[0].frames[0].tileId);
  const [tool, setTool] = useState<PixelTool>('pen');
  const [activeColor, setActiveColor] = useState<string>('#38BDF8');
  const [showGrid, setShowGrid] = useState(true);
  const [animFps, setAnimFps] = useState(8);
  const [cursorCoord, setCursorCoord] = useState<string>('X: 0, Y: 0');
  const [selection, setSelection] = useState<RectSelection | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardBuffer | null>(null);
  const [floatingPaste, setFloatingPaste] = useState<FloatingPaste | null>(null);
  const [skipTransparentPaste, setSkipTransparentPaste] = useState(false);
  const [jsonCopied, setJsonCopied] = useState(false);
  const [transparentBgColor, setTransparentBgColor] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(EDITOR_BG_COLOR_STORAGE_KEY);
      if (saved && /^#[0-9A-Fa-f]{6}$/.test(saved)) return saved.toUpperCase();
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TRANSPARENT_BG;
  });
  const [transparentChecker, setTransparentChecker] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(EDITOR_BG_CHECKER_STORAGE_KEY);
      if (saved === '0') return false;
    } catch {
      // ignore storage errors
    }
    return true;
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(EDITOR_BG_COLOR_STORAGE_KEY, transparentBgColor);
      window.localStorage.setItem(EDITOR_BG_CHECKER_STORAGE_KEY, transparentChecker ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [transparentBgColor, transparentChecker]);

  const overrideCount = useMemo(() => Object.keys(overrides).length, [overrides]);

  const selectedEntry = useMemo(
    () => SPRITE_CATALOG.find((e) => e.id === selectedEntryId) ?? SPRITE_CATALOG[0],
    [selectedEntryId]
  );

  const activeFrameIndex = useMemo(() => {
    const idx = selectedEntry.frames.findIndex((f) => f.tileId === selectedTileId);
    return idx >= 0 ? idx : 0;
  }, [selectedEntry, selectedTileId]);

  const activeFrame = selectedEntry.frames[activeFrameIndex] ?? selectedEntry.frames[0];

  // Switch frame when entry changes (preserve clipboard so cross-sprite/pattern paste works)
  const handleSelectEntry = (entryId: string) => {
    const entry = SPRITE_CATALOG.find((e) => e.id === entryId);
    if (!entry) return;
    setSelectedEntryId(entryId);
    setSelectedTileId(entry.frames[0].tileId);
    undoStackRef.current = [];
    selectAnchorRef.current = null;
    pasteDragRef.current = null;
    setSelection(null);
    setFloatingPaste(null);
    if (tool === 'paste') setTool('pen');
  };

  const handleSelectTile = (tileId: number) => {
    setSelectedTileId(tileId);
    undoStackRef.current = [];
    selectAnchorRef.current = null;
    pasteDragRef.current = null;
    setSelection(null);
    setFloatingPaste(null);
    if (tool === 'paste') setTool('pen');
  };

  const handleStepFrame = (delta: -1 | 1) => {
    const total = selectedEntry.frames.length;
    if (total <= 1) return;
    const nextIdx = (activeFrameIndex + delta + total) % total;
    handleSelectTile(selectedEntry.frames[nextIdx].tileId);
  };

  // Draw the 24x24 pixel grid onto the editor canvas
  const drawEditorGrid = useCallback(() => {
    const canvas = editorCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = getTileImageData(atlasCanvas, selectedTileId);
    const data = imgData.data;
    const [bgEven, bgOdd, isLightBg] = getTransparentBackdropColors(
      transparentBgColor,
      transparentChecker
    );

    for (let y = 0; y < TILE_SIZE; y++) {
      for (let x = 0; x < TILE_SIZE; x++) {
        const idx = (y * TILE_SIZE + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];

        // Customizable transparent backdrop (solid or checkerboard)
        ctx.fillStyle = (x + y) % 2 === 0 ? bgEven : bgOdd;
        ctx.fillRect(x * PIXEL_CELL, y * PIXEL_CELL, PIXEL_CELL, PIXEL_CELL);

        if (a > 0) {
          ctx.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
          ctx.fillRect(x * PIXEL_CELL, y * PIXEL_CELL, PIXEL_CELL, PIXEL_CELL);
        }
      }
    }

    // Floating paste pixel layer (exact 1:1 preview with drag/nudge positioning)
    if (floatingPaste) {
      for (let row = 0; row < floatingPaste.h; row++) {
        const dy = floatingPaste.y + row;
        if (dy < 0 || dy >= TILE_SIZE) continue;
        for (let col = 0; col < floatingPaste.w; col++) {
          const dx = floatingPaste.x + col;
          if (dx < 0 || dx >= TILE_SIZE) continue;
          const pIdx = (row * floatingPaste.w + col) * 4;
          const r = floatingPaste.pixels[pIdx];
          const g = floatingPaste.pixels[pIdx + 1];
          const b = floatingPaste.pixels[pIdx + 2];
          const a = floatingPaste.pixels[pIdx + 3];
          if (a === 0) {
            if (!skipTransparentPaste) {
              ctx.fillStyle = (dx + dy) % 2 === 0 ? bgEven : bgOdd;
              ctx.fillRect(dx * PIXEL_CELL, dy * PIXEL_CELL, PIXEL_CELL, PIXEL_CELL);
            }
            continue;
          }
          if (a < 255) {
            ctx.fillStyle = (dx + dy) % 2 === 0 ? bgEven : bgOdd;
            ctx.fillRect(dx * PIXEL_CELL, dy * PIXEL_CELL, PIXEL_CELL, PIXEL_CELL);
          }
          ctx.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
          ctx.fillRect(dx * PIXEL_CELL, dy * PIXEL_CELL, PIXEL_CELL, PIXEL_CELL);
        }
      }
    }

    if (showGrid) {
      ctx.strokeStyle = isLightBg ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 163, 184, 0.22)';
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
      ctx.strokeStyle = isLightBg ? 'rgba(2, 132, 199, 0.5)' : 'rgba(56, 189, 248, 0.35)';
      ctx.beginPath();
      ctx.moveTo(12 * PIXEL_CELL + 0.5, 0);
      ctx.lineTo(12 * PIXEL_CELL + 0.5, CANVAS_DRAW_SIZE);
      ctx.moveTo(0, 12 * PIXEL_CELL + 0.5);
      ctx.lineTo(CANVAS_DRAW_SIZE, 12 * PIXEL_CELL + 0.5);
      ctx.stroke();
    }

    if (floatingPaste) {
      const rx = floatingPaste.x * PIXEL_CELL;
      const ry = floatingPaste.y * PIXEL_CELL;
      const rw = floatingPaste.w * PIXEL_CELL;
      const rh = floatingPaste.h * PIXEL_CELL;
      ctx.save();
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 3;
      ctx.strokeRect(rx + 1, ry + 1, Math.max(1, rw - 2), Math.max(1, rh - 2));
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 1.75;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(rx + 1, ry + 1, Math.max(1, rw - 2), Math.max(1, rh - 2));
      ctx.restore();
    } else if (selection) {
      // Active rectangular selection marquee
      const sx = selection.x * PIXEL_CELL;
      const sy = selection.y * PIXEL_CELL;
      const sw = selection.w * PIXEL_CELL;
      const sh = selection.h * PIXEL_CELL;
      ctx.save();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 2;
      ctx.strokeRect(sx + 1, sy + 1, Math.max(1, sw - 2), Math.max(1, sh - 2));
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(sx + 1, sy + 1, Math.max(1, sw - 2), Math.max(1, sh - 2));
      ctx.restore();
    }
  }, [
    atlasCanvas,
    atlasVersion,
    floatingPaste,
    selectedTileId,
    selection,
    showGrid,
    skipTransparentPaste,
    transparentBgColor,
    transparentChecker,
  ]);

  useEffect(() => {
    drawEditorGrid();
  }, [drawEditorGrid]);

  // Live animation loop previewing all frames of selected character
  useEffect(() => {
    let frameIndex = 0;
    const frames = selectedEntry.frames;
    const [bgEven, bgOdd] = getTransparentBackdropColors(transparentBgColor, transparentChecker);
    const drawFrame = () => {
      const c = animPreviewRef.current;
      if (!c) return;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const tid = frames[frameIndex % frames.length].tileId;
      const { ox, oy } = getTileOrigin(tid);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, c.width, c.height);
      if (bgEven === bgOdd) {
        ctx.fillStyle = bgEven;
        ctx.fillRect(0, 0, c.width, c.height);
      } else {
        const cell = c.width / TILE_SIZE;
        for (let y = 0; y < TILE_SIZE; y++) {
          for (let x = 0; x < TILE_SIZE; x++) {
            ctx.fillStyle = (x + y) % 2 === 0 ? bgEven : bgOdd;
            ctx.fillRect(x * cell, y * cell, cell, cell);
          }
        }
      }
      ctx.drawImage(atlasCanvas, ox, oy, TILE_SIZE, TILE_SIZE, 0, 0, c.width, c.height);
    };

    drawFrame();
    if (frames.length <= 1) return;
    const intervalMs = Math.max(50, Math.round(1000 / animFps));
    const id = window.setInterval(() => {
      frameIndex = (frameIndex + 1) % frames.length;
      drawFrame();
    }, intervalMs);

    return () => window.clearInterval(id);
  }, [animFps, atlasCanvas, atlasVersion, selectedEntry, transparentBgColor, transparentChecker]);

  const pushUndoSnapshot = useCallback(() => {
    const snap = getTileImageData(atlasCanvas, selectedTileId);
    undoStackRef.current.push(snap);
    if (undoStackRef.current.length > 25) {
      undoStackRef.current.shift();
    }
  }, [atlasCanvas, selectedTileId]);

  const commitTileChange = useCallback(
    (imgData: ImageData) => {
      putTileImageData(atlasCanvas, selectedTileId, imgData);
      const dataUrl = encodeTileToDataUrl(atlasCanvas, selectedTileId);
      onUpdateSprite(selectedTileId, dataUrl);
      drawEditorGrid();
    },
    [atlasCanvas, drawEditorGrid, onUpdateSprite, selectedTileId]
  );

  const pasteBufferAt = useCallback(
    (pixels: Uint8ClampedArray, w: number, h: number, targetX: number, targetY: number) => {
      pushUndoSnapshot();
      const imgData = getTileImageData(atlasCanvas, selectedTileId);
      for (let row = 0; row < h; row++) {
        const dy = targetY + row;
        if (dy < 0 || dy >= TILE_SIZE) continue;
        for (let col = 0; col < w; col++) {
          const dx = targetX + col;
          if (dx < 0 || dx >= TILE_SIZE) continue;
          const srcIdx = (row * w + col) * 4;
          const a = pixels[srcIdx + 3];
          if (skipTransparentPaste && a === 0) continue;
          const dstIdx = (dy * TILE_SIZE + dx) * 4;
          imgData.data[dstIdx] = pixels[srcIdx];
          imgData.data[dstIdx + 1] = pixels[srcIdx + 1];
          imgData.data[dstIdx + 2] = pixels[srcIdx + 2];
          imgData.data[dstIdx + 3] = a;
        }
      }
      commitTileChange(imgData);
    },
    [atlasCanvas, commitTileChange, pushUndoSnapshot, selectedTileId, skipTransparentPaste]
  );

  const clampFloatingPos = useCallback((x: number, y: number, w: number, h: number) => {
    return {
      x: Math.max(-(w - 1), Math.min(TILE_SIZE - 1, x)),
      y: Math.max(-(h - 1), Math.min(TILE_SIZE - 1, y)),
    };
  }, []);

  const startFloatingPaste = useCallback(
    (atX?: number, atY?: number) => {
      if (!clipboard) return;
      const pos = clampFloatingPos(
        atX ?? clipboard.originX,
        atY ?? clipboard.originY,
        clipboard.w,
        clipboard.h
      );
      setFloatingPaste({
        x: pos.x,
        y: pos.y,
        w: clipboard.w,
        h: clipboard.h,
        pixels: clipboard.pixels,
      });
      setSelection(null);
      setTool('paste');
    },
    [clampFloatingPos, clipboard]
  );

  const commitFloatingPaste = useCallback(
    (nextTool: PixelTool = 'pen') => {
      if (!floatingPaste) return;
      pasteBufferAt(
        floatingPaste.pixels,
        floatingPaste.w,
        floatingPaste.h,
        floatingPaste.x,
        floatingPaste.y
      );
      const sx = Math.max(0, floatingPaste.x);
      const sy = Math.max(0, floatingPaste.y);
      const ex = Math.min(TILE_SIZE, floatingPaste.x + floatingPaste.w);
      const ey = Math.min(TILE_SIZE, floatingPaste.y + floatingPaste.h);
      setFloatingPaste(null);
      pasteDragRef.current = null;
      if (ex > sx && ey > sy) {
        setSelection({ x: sx, y: sy, w: ex - sx, h: ey - sy });
      }
      setTool(nextTool);
    },
    [floatingPaste, pasteBufferAt]
  );

  const cancelFloatingPaste = useCallback((nextTool: PixelTool = 'pen') => {
    setFloatingPaste(null);
    pasteDragRef.current = null;
    setTool(nextTool);
  }, []);

  const handlePasteSameOrigin = useCallback(() => {
    if (!clipboard) return;
    setFloatingPaste(null);
    pasteDragRef.current = null;
    pasteBufferAt(clipboard.pixels, clipboard.w, clipboard.h, clipboard.originX, clipboard.originY);
    setSelection({
      x: clipboard.originX,
      y: clipboard.originY,
      w: clipboard.w,
      h: clipboard.h,
    });
    if (tool === 'paste') {
      setTool('pen');
    }
  }, [clipboard, pasteBufferAt, tool]);

  const nudgeFloatingPaste = useCallback(
    (dx: number, dy: number) => {
      setFloatingPaste((prev) => {
        if (!prev) return null;
        const pos = clampFloatingPos(prev.x + dx, prev.y + dy, prev.w, prev.h);
        return { ...prev, x: pos.x, y: pos.y };
      });
    },
    [clampFloatingPos]
  );

  const handleUndo = useCallback(() => {
    if (floatingPaste) {
      cancelFloatingPaste('pen');
      return;
    }
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    commitTileChange(prev);
  }, [cancelFloatingPaste, commitTileChange, floatingPaste]);

  const handleCopySelection = useCallback(
    (rectOverride?: RectSelection) => {
      const targetRect = rectOverride ?? selection;
      if (!targetRect) return;
      const imgData = getTileImageData(atlasCanvas, selectedTileId);
      const pixels = new Uint8ClampedArray(targetRect.w * targetRect.h * 4);
      for (let row = 0; row < targetRect.h; row++) {
        for (let col = 0; col < targetRect.w; col++) {
          const srcIdx = ((targetRect.y + row) * TILE_SIZE + (targetRect.x + col)) * 4;
          const dstIdx = (row * targetRect.w + col) * 4;
          pixels[dstIdx] = imgData.data[srcIdx];
          pixels[dstIdx + 1] = imgData.data[srcIdx + 1];
          pixels[dstIdx + 2] = imgData.data[srcIdx + 2];
          pixels[dstIdx + 3] = imgData.data[srcIdx + 3];
        }
      }
      setClipboard({
        w: targetRect.w,
        h: targetRect.h,
        originX: targetRect.x,
        originY: targetRect.y,
        pixels,
        sourceLabel: `${selectedEntry.label} #${activeFrameIndex + 1}`,
      });
    },
    [activeFrameIndex, atlasCanvas, selectedEntry.label, selectedTileId, selection]
  );

  const handleSelectAll = () => {
    if (floatingPaste) {
      commitFloatingPaste('select');
    } else {
      setTool('select');
    }
    setSelection({ x: 0, y: 0, w: TILE_SIZE, h: TILE_SIZE });
  };

  const handleSelectTool = (nextTool: PixelTool) => {
    if (nextTool === 'paste') {
      if (!clipboard) return;
      if (!floatingPaste) {
        startFloatingPaste();
      } else {
        setTool('paste');
      }
      return;
    }
    if (floatingPaste) {
      commitFloatingPaste(nextTool);
      return;
    }
    setTool(nextTool);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        if (selection) {
          e.preventDefault();
          handleCopySelection();
        }
      } else if (mod && e.key.toLowerCase() === 'v') {
        if (clipboard && !floatingPaste) {
          e.preventDefault();
          startFloatingPaste();
        }
      } else if (floatingPaste && e.key === 'Enter') {
        e.preventDefault();
        commitFloatingPaste('pen');
      } else if (floatingPaste && e.key === 'ArrowLeft') {
        e.preventDefault();
        nudgeFloatingPaste(-1, 0);
      } else if (floatingPaste && e.key === 'ArrowRight') {
        e.preventDefault();
        nudgeFloatingPaste(1, 0);
      } else if (floatingPaste && e.key === 'ArrowUp') {
        e.preventDefault();
        nudgeFloatingPaste(0, -1);
      } else if (floatingPaste && e.key === 'ArrowDown') {
        e.preventDefault();
        nudgeFloatingPaste(0, 1);
      } else if (e.key === 'Escape') {
        if (floatingPaste) {
          cancelFloatingPaste('pen');
        } else {
          setSelection(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    cancelFloatingPaste,
    clipboard,
    commitFloatingPaste,
    floatingPaste,
    handleCopySelection,
    handleUndo,
    nudgeFloatingPaste,
    selection,
    startFloatingPaste,
  ]);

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

  const getPixelCoord = (clientX: number, clientY: number, clamp = false) => {
    const canvas = editorCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    let x = Math.floor(((clientX - rect.left) / rect.width) * TILE_SIZE);
    let y = Math.floor(((clientY - rect.top) / rect.height) * TILE_SIZE);
    if (clamp) {
      x = Math.max(0, Math.min(TILE_SIZE - 1, x));
      y = Math.max(0, Math.min(TILE_SIZE - 1, y));
      return { x, y };
    }
    if (x < 0 || x >= TILE_SIZE || y < 0 || y >= TILE_SIZE) return null;
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const coord = getPixelCoord(e.clientX, e.clientY);
    if (!coord) return;
    setCursorCoord(`X: ${coord.x}, Y: ${coord.y}`);

    if (tool === 'select') {
      selectAnchorRef.current = coord;
      setSelection({ x: coord.x, y: coord.y, w: 1, h: 1 });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (tool === 'paste') {
      if (!floatingPaste) {
        if (!clipboard) return;
        const pos = clampFloatingPos(
          Math.round(coord.x - clipboard.w / 2),
          Math.round(coord.y - clipboard.h / 2),
          clipboard.w,
          clipboard.h
        );
        setFloatingPaste({
          x: pos.x,
          y: pos.y,
          w: clipboard.w,
          h: clipboard.h,
          pixels: clipboard.pixels,
        });
        pasteDragRef.current = {
          startCoord: coord,
          startPos: pos,
          moved: false,
        };
      } else {
        pasteDragRef.current = {
          startCoord: coord,
          startPos: { x: floatingPaste.x, y: floatingPaste.y },
          moved: false,
        };
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (tool !== 'eyedropper') {
      pushUndoSnapshot();
    }
    paintingRef.current = tool === 'pen' || tool === 'erase';
    e.currentTarget.setPointerCapture(e.pointerId);
    applyPixelAt(coord.x, coord.y, e.button === 2);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (selectAnchorRef.current) {
      const coord = getPixelCoord(e.clientX, e.clientY, true);
      if (!coord) return;
      const anchor = selectAnchorRef.current;
      const minX = Math.min(anchor.x, coord.x);
      const minY = Math.min(anchor.y, coord.y);
      const w = Math.abs(coord.x - anchor.x) + 1;
      const h = Math.abs(coord.y - anchor.y) + 1;
      setSelection({ x: minX, y: minY, w, h });
      setCursorCoord(`X: ${coord.x}, Y: ${coord.y} (${w}×${h})`);
      return;
    }

    if (pasteDragRef.current && floatingPaste) {
      const coord = getPixelCoord(e.clientX, e.clientY, true);
      if (!coord) return;
      const drag = pasteDragRef.current;
      const dx = coord.x - drag.startCoord.x;
      const dy = coord.y - drag.startCoord.y;
      if (dx !== 0 || dy !== 0) {
        drag.moved = true;
      }
      const nextPos = clampFloatingPos(
        drag.startPos.x + dx,
        drag.startPos.y + dy,
        floatingPaste.w,
        floatingPaste.h
      );
      setFloatingPaste((prev) => (prev ? { ...prev, x: nextPos.x, y: nextPos.y } : null));
      setCursorCoord(`貼付位置 X: ${nextPos.x}, Y: ${nextPos.y}`);
      return;
    }

    const coord = getPixelCoord(e.clientX, e.clientY);
    if (!coord) return;
    setCursorCoord(`X: ${coord.x}, Y: ${coord.y}`);

    if (!paintingRef.current) return;
    applyPixelAt(coord.x, coord.y, (e.buttons & 2) !== 0);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pasteDragRef.current && floatingPaste) {
      const drag = pasteDragRef.current;
      if (!drag.moved) {
        const coord = getPixelCoord(e.clientX, e.clientY);
        if (coord) {
          const inside =
            coord.x >= floatingPaste.x &&
            coord.x < floatingPaste.x + floatingPaste.w &&
            coord.y >= floatingPaste.y &&
            coord.y < floatingPaste.y + floatingPaste.h;
          if (!inside) {
            const nextPos = clampFloatingPos(
              Math.floor(coord.x - floatingPaste.w / 2),
              Math.floor(coord.y - floatingPaste.h / 2),
              floatingPaste.w,
              floatingPaste.h
            );
            setFloatingPaste((prev) => (prev ? { ...prev, x: nextPos.x, y: nextPos.y } : null));
            setCursorCoord(`貼付位置 X: ${nextPos.x}, Y: ${nextPos.y}`);
          }
        }
      }
      pasteDragRef.current = null;
    }
    paintingRef.current = false;
    selectAnchorRef.current = null;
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

  const buildOverridesJson = () => {
    const payload: Record<string, string> = {};
    const keys = Object.keys(overrides)
      .map(Number)
      .filter((id) => Number.isInteger(id))
      .sort((a, b) => a - b);
    for (const tileId of keys) {
      payload[String(tileId)] = encodeTileToDataUrl(atlasCanvas, tileId) || overrides[tileId];
    }
    return JSON.stringify(payload, null, 2);
  };

  const handleExportOverridesJson = () => {
    if (overrideCount === 0) return;
    const json = buildOverridesJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'star-valkyrie-sprites.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyOverridesJson = async () => {
    if (overrideCount === 0) return;
    const json = buildOverridesJson();
    try {
      await navigator.clipboard.writeText(json);
      setJsonCopied(true);
      window.setTimeout(() => setJsonCopied(false), 2000);
    } catch {
      handleExportOverridesJson();
    }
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
        {/* Animation Pattern Pager */}
        <div className="w-full space-y-2">
          <div className="w-full flex items-center justify-between gap-2 bg-[#090D16] border border-slate-800 rounded-lg p-1.5">
            <button
              type="button"
              onClick={() => handleStepFrame(-1)}
              disabled={selectedEntry.frames.length <= 1}
              aria-label="前のパターン"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-slate-700/80 bg-[#0F1420] text-slate-200 hover:border-sky-400 hover:text-white transition-colors disabled:opacity-40 cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 min-w-0">
              <TilePreviewThumb
                atlasCanvas={atlasCanvas}
                atlasVersion={atlasVersion}
                tileId={activeFrame.tileId}
              />
              <div className="min-w-0 text-left">
                <p className="text-xs font-medium text-white truncate">{activeFrame.name}</p>
                <p className="text-[10px] font-mono-arcade text-sky-400">
                  PATTERN {activeFrameIndex + 1} / {selectedEntry.frames.length}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleStepFrame(1)}
              disabled={selectedEntry.frames.length <= 1}
              aria-label="次のパターン"
              className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-slate-700/80 bg-[#0F1420] text-slate-200 hover:border-sky-400 hover:text-white transition-colors disabled:opacity-40 cursor-pointer shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {selectedEntry.frames.length > 1 && (
            <div className="flex items-center justify-center gap-1 flex-wrap">
              {selectedEntry.frames.map((frame, idx) => {
                const active = idx === activeFrameIndex;
                const edited = Boolean(overrides[frame.tileId]);
                return (
                  <button
                    key={frame.tileId}
                    type="button"
                    onClick={() => handleSelectTile(frame.tileId)}
                    title={frame.name}
                    className={`min-w-7 h-7 px-2 rounded-md border text-[11px] font-mono-arcade transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-500 border-sky-400 text-slate-950 font-bold'
                        : edited
                          ? 'bg-amber-500/10 border-amber-500/40 text-amber-200 hover:border-amber-400'
                          : 'bg-[#090D16] border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          )}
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

        <div className="w-full max-w-[360px] flex items-center justify-between gap-2 flex-wrap text-xs bg-[#090D16] border border-slate-800 rounded-lg px-2.5 py-1.5">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <span className="text-[11px] text-slate-400">透明色</span>
            <input
              type="color"
              aria-label="透明色を選択"
              value={transparentBgColor}
              onChange={(e) => setTransparentBgColor(e.target.value.toUpperCase())}
              className="w-6 h-6 rounded border border-slate-600 bg-transparent cursor-pointer"
            />
            <span className="text-[11px] font-mono-arcade text-slate-300">
              {transparentBgColor.toUpperCase()}
            </span>
          </label>
          <div className="flex items-center gap-1.5">
            <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer mr-1">
              <input
                type="checkbox"
                checked={transparentChecker}
                onChange={(e) => setTransparentChecker(e.target.checked)}
                className="accent-sky-400 cursor-pointer"
              />
              <span>市松</span>
            </label>
            {(['#0C1220', '#000000', '#64748B', '#FFFFFF', '#00B140', '#FF00FF'] as const).map(
              (preset) => (
                <button
                  key={preset}
                  type="button"
                  title={`透明色を ${preset} に変更`}
                  onClick={() => setTransparentBgColor(preset)}
                  className={`w-4 h-4 rounded-sm border cursor-pointer ${
                    transparentBgColor.toUpperCase() === preset
                      ? 'border-sky-400 ring-1 ring-sky-400'
                      : 'border-slate-600'
                  }`}
                  style={{ backgroundColor: preset }}
                />
              )
            )}
          </div>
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
          className={`w-full max-w-[360px] aspect-square rounded-lg border border-slate-700 pixelated-canvas touch-none ${
            floatingPaste ? 'cursor-move' : 'cursor-crosshair'
          }`}
          style={{ touchAction: 'none' }}
        />

        {floatingPaste ? (
          <div className="w-full max-w-[360px] rounded-lg border border-emerald-500/50 bg-emerald-950/30 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-emerald-200 font-medium">
                ドラッグまたは矢印で位置を合わせて確定
              </span>
              <span className="font-mono-arcade text-emerald-300">
                X:{floatingPaste.x} Y:{floatingPaste.y}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  aria-label="左へ1ピクセル移動"
                  onClick={() => nudgeFloatingPaste(-1, 0)}
                  className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-700 bg-[#090D16] text-slate-200 hover:border-emerald-400 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="上へ1ピクセル移動"
                  onClick={() => nudgeFloatingPaste(0, -1)}
                  className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-700 bg-[#090D16] text-slate-200 hover:border-emerald-400 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="下へ1ピクセル移動"
                  onClick={() => nudgeFloatingPaste(0, 1)}
                  className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-700 bg-[#090D16] text-slate-200 hover:border-emerald-400 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="右へ1ピクセル移動"
                  onClick={() => nudgeFloatingPaste(1, 0)}
                  className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-700 bg-[#090D16] text-slate-200 hover:border-emerald-400 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => cancelFloatingPaste('pen')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs text-slate-300 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>中止</span>
                </button>
                <button
                  type="button"
                  onClick={() => commitFloatingPaste('pen')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>貼付を確定</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-slate-400">
            左ドラッグで描画/範囲選択 · 右クリックで消去 · 変更は即座にWebGLへ反映
          </p>
        )}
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
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'pen', label: 'ペン', Icon: Pencil, disabled: false },
              { id: 'erase', label: '消去', Icon: Eraser, disabled: false },
              { id: 'fill', label: '塗潰', Icon: PaintBucket, disabled: false },
              { id: 'eyedropper', label: 'スポイト', Icon: Pipette, disabled: false },
              { id: 'select', label: '矩形選択', Icon: SquareDashed, disabled: false },
              { id: 'paste', label: '貼付配置', Icon: ClipboardPaste, disabled: !clipboard },
            ] as const
          ).map(({ id, label, Icon, disabled }) => (
            <button
              key={id}
              type="button"
              disabled={disabled}
              onClick={() => handleSelectTool(id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-lg border text-xs transition-colors ${
                disabled
                  ? 'bg-[#090D16] border-slate-800/70 text-slate-600 cursor-not-allowed'
                  : tool === id
                    ? id === 'paste'
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 cursor-pointer'
                      : 'bg-sky-500/20 border-sky-400 text-sky-200 cursor-pointer'
                    : 'bg-[#090D16] border-slate-800 text-slate-300 hover:border-slate-600 cursor-pointer'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Rectangular Copy & Cross-Pattern Paste */}
        <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-300">矩形コピー / ペースト</span>
            <span className="text-[11px] font-mono-arcade text-slate-400">
              {selection
                ? `選択 ${selection.w}×${selection.h} (${selection.x},${selection.y})`
                : '範囲未選択'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleCopySelection()}
              disabled={!selection}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-sky-500/50 bg-sky-500/15 hover:bg-sky-500/25 text-xs text-sky-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>選択コピー</span>
            </button>

            <button
              type="button"
              onClick={handleSelectAll}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-700 bg-[#0F1420] hover:border-slate-500 text-xs text-slate-200 cursor-pointer"
            >
              <SquareDashed className="w-3.5 h-3.5" />
              <span>全選択</span>
            </button>

            {selection && (
              <button
                type="button"
                onClick={() => setSelection(null)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-700 bg-[#0F1420] hover:border-slate-500 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>解除</span>
              </button>
            )}
          </div>

          {clipboard ? (
            <div className="border-t border-slate-800/80 pt-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-emerald-300 truncate">
                  コピー済: {clipboard.w}×{clipboard.h} ({clipboard.sourceLabel})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handlePasteSameOrigin}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs text-emerald-200 cursor-pointer"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>
                    同座標へ貼付 ({clipboard.originX},{clipboard.originY})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    floatingPaste ? commitFloatingPaste('pen') : startFloatingPaste()
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
                    floatingPaste
                      ? 'border-emerald-400 bg-emerald-500 text-slate-950 font-bold'
                      : 'border-slate-700 bg-[#0F1420] hover:border-emerald-400/70 text-slate-200'
                  }`}
                >
                  {floatingPaste ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>貼付を確定</span>
                    </>
                  ) : (
                    <>
                      <ClipboardPaste className="w-3.5 h-3.5 text-emerald-400" />
                      <span>位置を動かして貼付</span>
                    </>
                  )}
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipTransparentPaste}
                  onChange={(e) => setSkipTransparentPaste(e.target.checked)}
                  className="accent-emerald-400 cursor-pointer"
                />
                <span>透過ピクセルは上書きしない（重ね貼り）</span>
              </label>
            </div>
          ) : (
            <p className="text-[11px] text-slate-500 leading-relaxed">
              「矩形選択」で範囲をドラッグしてコピー後、別パターンや別スプライトへ切り替えて貼付できます。
            </p>
          )}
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

        {/* Built-in Preset Export */}
        <div className="border-t border-slate-800 pt-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-300">組み込み用データ書き出し</span>
            <span className="font-mono-arcade text-slate-400">編集済 {overrideCount}件</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportOverridesJson}
              disabled={overrideCount === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-sky-500/50 bg-sky-500/15 hover:bg-sky-500/25 text-xs text-sky-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>全スプライトJSON保存</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyOverridesJson()}
              disabled={overrideCount === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-xs text-emerald-200 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              {jsonCopied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>コピーしました!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>JSONをコピー</span>
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            {overrideCount > 0
              ? '保存またはコピーしたJSONをチャットへ送ると、初期データとしてプログラムへ組み込めます。'
              : 'クラウド同期または編集したスプライトがある場合に書き出せます。'}
          </p>
        </div>
      </div>
    </div>
  );
};
