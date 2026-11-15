import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Gamepad2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  LOGICAL_HEIGHT,
  LOGICAL_WIDTH,
  WebGLSpriteEngine,
} from './engine/WebGLSpriteEngine';
import { StarValkyrieGame } from './game/StarValkyrieGame';
import { soundEngine } from './game/sound';
import {
  applySpriteOverridesToAtlas,
  createSpriteAtlasCanvas,
  loadSpriteOverrides,
  saveSpriteOverrides,
  SPRITES,
} from './game/spriteAtlas';
import { loadCustomStage, saveCustomStage } from './game/stagePresets';
import { CustomStageData, HudSnapshot, InputState, SpriteOverridesMap } from './game/types';
import { VirtualArcadeControls } from './components/VirtualArcadeControls';
import { EditorStudio } from './components/EditorStudio';

const INITIAL_HUD: HudSnapshot = {
  mode: 'TITLE',
  score: 0,
  highScore: 10000,
  lives: 3,
  areaIndex: 0,
  areaSymbol: 'α',
  poweredUp: false,
  areaProgress: 0,
  bossActive: false,
  bossHpRatio: 0,
  enemiesDestroyed: 0,
  bonusChain: 0,
  usingCustomStage: false,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gameRef = useRef<StarValkyrieGame | null>(null);
  const engineRef = useRef<WebGLSpriteEngine | null>(null);

  const atlasCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const defaultAtlasCanvasRef = useRef<HTMLCanvasElement | null>(null);
  if (!atlasCanvasRef.current) {
    atlasCanvasRef.current = createSpriteAtlasCanvas();
  }
  if (!defaultAtlasCanvasRef.current) {
    defaultAtlasCanvasRef.current = createSpriteAtlasCanvas();
  }

  const inputRef = useRef<InputState>({
    left: false,
    right: false,
    up: false,
    down: false,
    fire: false,
    autoFire: true,
    touchDeltaX: 0,
    touchDeltaY: 0,
    touchActive: false,
  });

  const dragPointerRef = useRef<{
    id: number | null;
    lastX: number;
    lastY: number;
  }>({ id: null, lastX: 0, lastY: 0 });

  const [workspaceMode, setWorkspaceMode] = useState<'play' | 'editor'>('play');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [autoFire, setAutoFire] = useState(true);
  const [showTouchPadOnDesktop, setShowTouchPadOnDesktop] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [customStage, setCustomStage] = useState<CustomStageData>(() => loadCustomStage());
  const [spriteOverrides, setSpriteOverrides] = useState<SpriteOverridesMap>(() =>
    loadSpriteOverrides()
  );
  const [atlasVersion, setAtlasVersion] = useState(0);

  const handleToggleAutoFire = useCallback(() => {
    setAutoFire((prev) => {
      const next = !prev;
      inputRef.current.autoFire = next;
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    soundEngine.unlock();
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleStartGame = useCallback(() => {
    soundEngine.unlock();
    gameRef.current?.startNewGame();
  }, []);

  const handleTogglePause = useCallback(() => {
    soundEngine.unlock();
    gameRef.current?.togglePause();
  }, []);

  const handleResetHighScore = useCallback(() => {
    gameRef.current?.resetHighScore();
  }, []);

  const handleChangeStage = useCallback((nextStage: CustomStageData) => {
    setCustomStage(nextStage);
    saveCustomStage(nextStage);
    gameRef.current?.setCustomStage(nextStage);
  }, []);

  const handleUpdateSprite = useCallback((tileId: number, dataUrl: string) => {
    setSpriteOverrides((prev) => {
      const next = { ...prev, [tileId]: dataUrl };
      saveSpriteOverrides(next);
      return next;
    });
    if (atlasCanvasRef.current && engineRef.current) {
      engineRef.current.updateAtlasTexture(atlasCanvasRef.current);
    }
    setAtlasVersion((v) => v + 1);
  }, []);

  const handleResetSprite = useCallback((tileId: number) => {
    setSpriteOverrides((prev) => {
      const next = { ...prev };
      delete next[tileId];
      saveSpriteOverrides(next);
      return next;
    });
    if (atlasCanvasRef.current && engineRef.current) {
      engineRef.current.updateAtlasTexture(atlasCanvasRef.current);
    }
    setAtlasVersion((v) => v + 1);
  }, []);

  const handleResetAllSprites = useCallback(() => {
    const fresh = createSpriteAtlasCanvas();
    const ctx = atlasCanvasRef.current?.getContext('2d');
    if (ctx && atlasCanvasRef.current) {
      ctx.clearRect(0, 0, atlasCanvasRef.current.width, atlasCanvasRef.current.height);
      ctx.drawImage(fresh, 0, 0);
      engineRef.current?.updateAtlasTexture(atlasCanvasRef.current);
    }
    setSpriteOverrides({});
    saveSpriteOverrides({});
    setAtlasVersion((v) => v + 1);
  }, []);

  const handleSwitchWorkspace = useCallback((target: 'play' | 'editor') => {
    if (target === 'editor') {
      if (gameRef.current?.getMode() === 'PLAYING') {
        gameRef.current.togglePause();
      }
      setWorkspaceMode('editor');
    } else {
      setWorkspaceMode('play');
    }
  }, []);

  const handleTestPlayCustomStage = useCallback(() => {
    soundEngine.unlock();
    const enabledStage = { ...customStage, enabled: true };
    setCustomStage(enabledStage);
    saveCustomStage(enabledStage);
    gameRef.current?.setCustomStage(enabledStage);
    setWorkspaceMode('play');
    gameRef.current?.startNewGame();
  }, [customStage]);

  // Initialize WebGL Engine, apply saved sprite overrides, and start 60fps loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const atlasCanvas = atlasCanvasRef.current;
    if (!canvas || !atlasCanvas) return;

    let engine: WebGLSpriteEngine;
    try {
      engine = new WebGLSpriteEngine(canvas, atlasCanvas, SPRITES.SOLID_WHITE);
      engineRef.current = engine;
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL initialization failed.');
      return;
    }

    const game = new StarValkyrieGame(engine, (snapshot) => {
      setHud(snapshot);
    });
    game.setCustomStage(customStage);
    gameRef.current = game;

    let cancelled = false;
    const savedOverrides = loadSpriteOverrides();
    if (Object.keys(savedOverrides).length > 0) {
      applySpriteOverridesToAtlas(atlasCanvas, savedOverrides).then(() => {
        if (cancelled) return;
        engine.updateAtlasTexture(atlasCanvas);
        setAtlasVersion((v) => v + 1);
      });
    }

    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const FIXED_STEP = 1 / 60;

    const frame = (now: number) => {
      const elapsed = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      accumulator += elapsed;

      while (accumulator >= FIXED_STEP) {
        game.step(FIXED_STEP, inputRef.current);
        accumulator -= FIXED_STEP;
      }

      game.render();
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      engine.destroy();
      engineRef.current = null;
      gameRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // PC Keyboard Listeners (active in Play mode)
  useEffect(() => {
    if (workspaceMode !== 'play') return;

    const onKeyDown = (e: KeyboardEvent) => {
      const code = e.code;
      if (
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'Space'
      ) {
        e.preventDefault();
      }

      soundEngine.unlock();

      if (code === 'ArrowLeft' || code === 'KeyA') inputRef.current.left = true;
      if (code === 'ArrowRight' || code === 'KeyD') inputRef.current.right = true;
      if (code === 'ArrowUp' || code === 'KeyW') inputRef.current.up = true;
      if (code === 'ArrowDown' || code === 'KeyS') inputRef.current.down = true;
      if (code === 'KeyZ' || code === 'Space' || code === 'KeyJ') {
        inputRef.current.fire = true;
      }

      if (code === 'KeyX' && !e.repeat) {
        handleToggleAutoFire();
      }

      if ((code === 'KeyP' || code === 'Escape') && !e.repeat) {
        gameRef.current?.togglePause();
      }

      if (code === 'Enter' && !e.repeat) {
        const mode = gameRef.current?.getMode();
        if (mode === 'TITLE' || mode === 'GAME_OVER') {
          gameRef.current?.startNewGame();
        } else if (mode === 'PAUSED') {
          gameRef.current?.togglePause();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      if (code === 'ArrowLeft' || code === 'KeyA') inputRef.current.left = false;
      if (code === 'ArrowRight' || code === 'KeyD') inputRef.current.right = false;
      if (code === 'ArrowUp' || code === 'KeyW') inputRef.current.up = false;
      if (code === 'ArrowDown' || code === 'KeyS') inputRef.current.down = false;
      if (code === 'KeyZ' || code === 'Space' || code === 'KeyJ') {
        inputRef.current.fire = false;
      }
    };

    const onBlur = () => {
      inputRef.current.left = false;
      inputRef.current.right = false;
      inputRef.current.up = false;
      inputRef.current.down = false;
      inputRef.current.fire = false;
      inputRef.current.touchActive = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleToggleAutoFire, workspaceMode]);

  // Direct Canvas Touch / Pointer Drag (Relative 1:1 Logical Scaling)
  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (hud.mode !== 'PLAYING') return;
    e.preventDefault();
    soundEngine.unlock();
    dragPointerRef.current = {
      id: e.pointerId,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    inputRef.current.touchActive = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragPointerRef.current.id !== e.pointerId) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dxScreen = e.clientX - dragPointerRef.current.lastX;
    const dyScreen = e.clientY - dragPointerRef.current.lastY;
    dragPointerRef.current.lastX = e.clientX;
    dragPointerRef.current.lastY = e.clientY;

    const scaleX = LOGICAL_WIDTH / rect.width;
    const scaleY = LOGICAL_HEIGHT / rect.height;
    inputRef.current.touchDeltaX += dxScreen * scaleX;
    inputRef.current.touchDeltaY += dyScreen * scaleY;
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragPointerRef.current.id !== e.pointerId) return;
    e.preventDefault();
    dragPointerRef.current.id = null;
    inputRef.current.touchActive = false;
  };

  return (
    <div className="min-h-[100dvh] bg-[#070910] text-slate-100 flex flex-col">
      {/* Compact Top Navigation Bar */}
      <header className="w-full border-b border-slate-800/80 bg-[#0B0F1A]/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-baseline gap-3 min-w-0">
          <h1 className="font-display text-lg font-bold tracking-wider text-white whitespace-nowrap shrink-0">
            STAR VALKYRIE
          </h1>
          <span className="hidden md:inline text-xs text-slate-400 font-mono-arcade whitespace-nowrap">
            240×320 · 24×24 WebGL
          </span>
        </div>

        {/* Workspace Mode Switcher: Play vs Stage/Sprite Studio */}
        <div className="flex items-center gap-1 p-1 bg-[#070910] border border-slate-800 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => handleSwitchWorkspace('play')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceMode === 'play'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Play className="w-3.5 h-3.5" />
            <span>ゲーム</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchWorkspace('editor')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceMode === 'editor'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>編集ツール</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {workspaceMode === 'play' && (
            <>
              <button
                type="button"
                onClick={() => setShowTouchPadOnDesktop((v) => !v)}
                className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showTouchPadOnDesktop
                    ? 'bg-sky-500/15 border-sky-400/60 text-sky-300'
                    : 'bg-[#0F1420] border-slate-700/80 text-slate-300 hover:text-white'
                }`}
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>仮想パッド</span>
              </button>

              <button
                type="button"
                onClick={handleToggleAutoFire}
                className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  autoFire
                    ? 'bg-amber-500/15 border-amber-400/60 text-amber-300'
                    : 'bg-[#0F1420] border-slate-700/80 text-slate-300 hover:text-white'
                }`}
              >
                <Zap className="w-3.5 h-3.5" />
                <span>連射 {autoFire ? 'ON' : 'OFF'}</span>
              </button>

              {(hud.mode === 'PLAYING' || hud.mode === 'PAUSED') && (
                <button
                  type="button"
                  onClick={handleTogglePause}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700/80 bg-[#0F1420] text-xs font-medium text-slate-200 hover:border-slate-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {hud.mode === 'PAUSED' ? (
                    <>
                      <Play className="w-3.5 h-3.5 text-sky-400" />
                      <span>再開</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-3.5 h-3.5 text-slate-300" />
                      <span>一時停止</span>
                    </>
                  )}
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted ? 'サウンドをオンにする' : 'サウンドをミュート'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-700/80 bg-[#0F1420] text-slate-300 hover:text-white hover:border-slate-500 transition-colors shrink-0 cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-sky-400" />}
          </button>
        </div>
      </header>

      {/* Main Play Workspace (kept mounted so WebGL context persists across Editor switches) */}
      <main
        className={`flex-1 flex flex-col lg:flex-row items-center justify-center gap-6 px-3 py-2 lg:py-4 overflow-hidden ${
          workspaceMode === 'play' ? 'flex' : 'hidden'
        }`}
      >
        {/* Compact Mobile Top Score Strip */}
        <div className="w-full max-w-[420px] lg:hidden flex items-center justify-between text-xs font-mono-arcade text-slate-300 px-1">
          <div>
            <span className="text-slate-500 mr-1.5">SCORE</span>
            <span className="text-white font-bold">{String(hud.score).padStart(7, '0')}</span>
          </div>
          <div>
            <span className="text-slate-500 mr-1.5">AREA</span>
            <span className="text-sky-400 font-bold">{hud.areaSymbol}</span>
            <span className="text-slate-600 mx-1.5">·</span>
            <span className="text-slate-500 mr-1">SHIP</span>
            <span className="text-amber-300 font-bold">{hud.lives}</span>
          </div>
        </div>

        {/* Arcade Screen Viewport (Strict 240x320 -> 3:4 Aspect) */}
        <section className="relative flex-1 lg:flex-none flex items-center justify-center w-full max-h-[60dvh] sm:max-h-[68dvh] lg:max-h-[82dvh]">
          <div className="relative h-full max-h-[60dvh] sm:max-h-[68dvh] lg:h-[78dvh] lg:max-h-[760px] aspect-[3/4] rounded-xl border border-slate-700/80 bg-[#05070D] overflow-hidden shadow-2xl">
            {webglError ? (
              <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center gap-2">
                <p className="text-sm font-semibold text-rose-400">WebGL初期化エラー</p>
                <p className="text-xs text-slate-400">{webglError}</p>
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                width={LOGICAL_WIDTH}
                height={LOGICAL_HEIGHT}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                className="w-full h-full block pixelated-canvas cursor-crosshair touch-none"
                style={{ touchAction: 'none' }}
              />
            )}

            {/* TITLE OVERLAY */}
            {hud.mode === 'TITLE' && !webglError && (
              <div className="absolute inset-0 bg-[#070910]/70 flex flex-col items-center justify-between p-5 sm:p-7 text-center">
                <div className="w-full flex items-center justify-between text-[11px] font-mono-arcade text-slate-300">
                  <span>HIGH {String(hud.highScore).padStart(7, '0')}</span>
                  <span>{customStage.enabled ? 'CUSTOM STAGE' : '240×320'}</span>
                </div>

                <div className="my-auto flex flex-col items-center gap-4 max-w-[280px]">
                  <div className="space-y-1.5">
                    <p className="text-xs tracking-[0.22em] text-sky-400 font-semibold">
                      VERTICAL ARCADE SHOOTER
                    </p>
                    <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-wider text-white">
                      STAR VALKYRIE
                    </h2>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    浮遊大陸の防衛網を突破し、各エリアの要塞コアを破壊せよ。光るパーサーと合体でツイン連装強化。
                  </p>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 mt-1">
                    <button
                      type="button"
                      onClick={handleStartGame}
                      className="px-6 py-3 rounded-lg bg-sky-500 hover:bg-sky-400 active:bg-sky-600 text-slate-950 font-display font-bold text-sm tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      GAME START
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchWorkspace('editor')}
                      className="px-4 py-3 rounded-lg border border-slate-600 bg-[#0F1420]/90 hover:border-slate-400 text-slate-200 font-display font-bold text-xs tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      STAGE / SPRITE EDIT
                    </button>
                  </div>
                </div>

                <div className="w-full border-t border-slate-800/80 pt-3 text-[11px] text-slate-400 leading-relaxed">
                  <span>PC: WASD / 矢印移動 · Z / Space ショット</span>
                  <span className="block sm:inline sm:before:content-['·'] sm:before:mx-1.5">
                    スマホ: 画面ドラッグ移動 / 下部パッド
                  </span>
                </div>
              </div>
            )}

            {/* PAUSED OVERLAY */}
            {hud.mode === 'PAUSED' && (
              <div className="absolute inset-0 bg-[#070910]/80 flex flex-col items-center justify-center p-6 text-center gap-4">
                <h2 className="font-display text-2xl font-bold tracking-widest text-white">
                  PAUSED
                </h2>
                <div className="flex flex-col sm:flex-row items-center gap-3">
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className="px-6 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-display font-bold text-sm tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    RESUME
                  </button>
                  <button
                    type="button"
                    onClick={handleStartGame}
                    className="px-5 py-2.5 rounded-lg border border-slate-600 bg-[#0F1420] hover:border-slate-400 text-slate-200 font-display font-bold text-sm tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    RESTART
                  </button>
                </div>
              </div>
            )}

            {/* GAME OVER OVERLAY */}
            {hud.mode === 'GAME_OVER' && (
              <div className="absolute inset-0 bg-[#070910]/85 flex flex-col items-center justify-center p-6 text-center gap-5">
                <div className="space-y-1">
                  <p className="text-xs font-mono-arcade text-rose-400 tracking-widest">
                    MISSION TERMINATED
                  </p>
                  <h2 className="font-display text-3xl font-bold tracking-wider text-white">
                    GAME OVER
                  </h2>
                </div>

                <div className="w-full max-w-[230px] border-y border-slate-800 py-3 space-y-2 text-xs font-mono-arcade">
                  <div className="flex justify-between">
                    <span className="text-slate-400">FINAL SCORE</span>
                    <span className="text-white font-bold">{String(hud.score).padStart(7, '0')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">HIGH SCORE</span>
                    <span className="text-amber-300 font-bold">{String(hud.highScore).padStart(7, '0')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">REACHED</span>
                    <span className="text-sky-400 font-bold">AREA {hud.areaSymbol}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">DESTROYED</span>
                    <span className="text-slate-200 font-bold">{hud.enemiesDestroyed}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleStartGame}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-display font-bold text-sm tracking-wider transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>PLAY AGAIN</span>
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Desktop Side Panel */}
        <aside className="hidden lg:flex flex-col w-72 shrink-0 gap-5 bg-[#0F1420] border border-slate-800 rounded-xl p-5">
          <div className="space-y-3 border-b border-slate-800 pb-4">
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-400">HIGH SCORE</span>
              <span className="font-mono-arcade text-base font-bold text-amber-300">
                {String(hud.highScore).padStart(7, '0')}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-400">SCORE</span>
              <span className="font-mono-arcade text-xl font-bold text-white">
                {String(hud.score).padStart(7, '0')}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-400">SECTOR</span>
              <span className="font-mono-arcade text-sm font-bold text-sky-400">
                AREA {hud.areaSymbol}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-slate-400">SHIPS / POWER</span>
              <span className="font-mono-arcade text-sm text-slate-200">
                {hud.lives}機 · {hud.poweredUp ? 'TWIN-WING' : 'NORMAL'}
              </span>
            </div>
          </div>

          {/* Stage Mode Switch */}
          <div className="space-y-2 border-b border-slate-800 pb-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">マップソース</span>
              <span className="font-mono-arcade text-slate-200">
                {customStage.enabled ? 'カスタム編集' : '自動生成'}
              </span>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={customStage.enabled}
                onChange={(e) =>
                  handleChangeStage({ ...customStage, enabled: e.target.checked })
                }
                className="accent-sky-400 cursor-pointer"
              />
              <span>編集ステージで遊ぶ</span>
            </label>
          </div>

          {/* Area Progress */}
          <div className="space-y-2 border-b border-slate-800 pb-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">
                {hud.bossActive ? 'LARIOS CORE' : `AREA ${hud.areaSymbol} 進行度`}
              </span>
              <span className="font-mono-arcade text-slate-300">
                {hud.bossActive
                  ? `${Math.ceil(hud.bossHpRatio * 100)}%`
                  : `${Math.round(hud.areaProgress * 100)}%`}
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  hud.bossActive ? 'bg-rose-500' : 'bg-sky-400'
                }`}
                style={{
                  width: `${
                    hud.bossActive
                      ? Math.round(hud.bossHpRatio * 100)
                      : Math.round(hud.areaProgress * 100)
                  }%`,
                }}
              />
            </div>
          </div>

          {/* Controls Summary */}
          <div className="space-y-2.5 text-xs text-slate-300">
            <h3 className="font-semibold text-slate-100">操作方法 (PC / タッチ)</h3>
            <div className="space-y-1.5 text-slate-400 leading-relaxed">
              <p>
                <span className="text-slate-200 font-medium">移動:</span> WASD / 矢印キー / 画面ドラッグ
              </p>
              <p>
                <span className="text-slate-200 font-medium">ショット:</span> Z / Space / X(連射切替)
              </p>
              <p>
                <span className="text-slate-200 font-medium">ポーズ:</span> P / Esc
              </p>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="pt-1 flex flex-col gap-2">
            <button
              type="button"
              onClick={handleStartGame}
              className="w-full py-2.5 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-display font-bold text-sm tracking-wider transition-colors whitespace-nowrap cursor-pointer"
            >
              {hud.mode === 'PLAYING' || hud.mode === 'PAUSED' ? 'RESTART GAME' : 'START GAME'}
            </button>
            <button
              type="button"
              onClick={() => handleSwitchWorkspace('editor')}
              className="w-full py-2 px-4 rounded-lg border border-slate-700 bg-[#090D16] hover:border-slate-500 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              地形・敵・スプライト編集へ
            </button>
            <button
              type="button"
              onClick={handleResetHighScore}
              className="w-full py-2 px-4 rounded-lg border border-slate-700/80 hover:border-slate-500 text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
            >
              ハイスコアをリセット
            </button>
          </div>
        </aside>
      </main>

      {/* Editor Studio Workspace */}
      {workspaceMode === 'editor' && atlasCanvasRef.current && defaultAtlasCanvasRef.current && (
        <EditorStudio
          stage={customStage}
          atlasCanvas={atlasCanvasRef.current}
          defaultAtlasCanvas={defaultAtlasCanvasRef.current}
          atlasVersion={atlasVersion}
          spriteOverrides={spriteOverrides}
          onChangeStage={handleChangeStage}
          onUpdateSprite={handleUpdateSprite}
          onResetSprite={handleResetSprite}
          onResetAllSprites={handleResetAllSprites}
          onTestPlayStage={handleTestPlayCustomStage}
          onReturnToPlay={() => handleSwitchWorkspace('play')}
        />
      )}

      {/* Mobile / Touch Virtual Arcade Controls */}
      {workspaceMode === 'play' && (
        <footer className={`shrink-0 ${showTouchPadOnDesktop ? 'block' : 'lg:hidden'}`}>
          <VirtualArcadeControls
            inputRef={inputRef}
            autoFire={autoFire}
            onToggleAutoFire={handleToggleAutoFire}
            onUnlockAudio={() => soundEngine.unlock()}
          />
        </footer>
      )}
    </div>
  );
}
