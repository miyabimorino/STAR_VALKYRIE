import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  Cloud,
  CloudOff,
  LogOut,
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
  TILE_SIZE,
  WebGLSpriteEngine,
} from './engine/WebGLSpriteEngine';
import { StarValkyrieGame } from './game/StarValkyrieGame';
import { soundEngine } from './game/sound';
import { auth, googleProvider } from './firebase';
import {
  deleteAllCloudSprites,
  deleteCloudSprite,
  ensureUserAccount,
  loadCloudSprites,
  loadCloudStage,
  saveCloudSprite,
  saveCloudStage,
} from './game/cloudStorage';
import {
  applySpriteOverridesToAtlas,
  createSpriteAtlasCanvas,
  loadSpriteOverrides,
  saveSpriteOverrides,
  SPRITES,
} from './game/spriteAtlas';
import { loadCustomStage, saveCustomStage } from './game/stagePresets';
import { CustomStageData, HudSnapshot, InputState, SpriteOverridesMap } from './game/types';
import { EditorStudio } from './components/EditorStudio';

const INITIAL_HUD: HudSnapshot = {
  mode: 'TITLE',
  score: 0,
  highScore: 10000,
  lives: 3,
  areaIndex: 0,
  areaSymbol: 'α',
  poweredUp: false,
  twinCount: 0,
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
    pointerDown: false,
  });

  const mouseLastPosRef = useRef<{ x: number; y: number } | null>(null);
  const dragPointerRef = useRef<{
    id: number | null;
    lastX: number;
    lastY: number;
  }>({ id: null, lastX: 0, lastY: 0 });

  const [workspaceMode, setWorkspaceMode] = useState<'play' | 'editor'>('play');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [autoFire, setAutoFire] = useState(true);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [customStage, setCustomStage] = useState<CustomStageData>(() => loadCustomStage());
  const [spriteOverrides, setSpriteOverrides] = useState<SpriteOverridesMap>(() =>
    loadSpriteOverrides()
  );
  const [atlasVersion, setAtlasVersion] = useState(0);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [cloudStatus, setCloudStatus] = useState<'local' | 'syncing' | 'synced' | 'error'>('local');
  const [cloudError, setCloudError] = useState<string | null>(null);

  const userRef = useRef<User | null>(null);
  const atlasBuildSeqRef = useRef(0);
  const spriteSaveTimersRef = useRef<Map<number, number>>(new Map());
  const pendingSpritesRef = useRef<Map<number, string>>(new Map());
  const stageSaveTimerRef = useRef<number | null>(null);
  const pendingStageRef = useRef<CustomStageData | null>(null);

  const formatCloudError = useCallback((err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Quota exceeded')) {
      return '本日の Firestore 無料枠上限に達しました（明日リセットされます）。現在はローカル保存で動作中です。';
    }
    if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
      return 'クラウドデータの読み書き権限エラーが発生しました。再ログインをお試しください。';
    }
    if (msg.includes('offline') || msg.includes('unavailable')) {
      return 'オフラインのためクラウドと同期できません（ローカル保存は維持されています）。';
    }
    return 'クラウドとの同期に失敗しました（ローカル保存は維持されています）。';
  }, []);

  const rebuildAtlasWithOverrides = useCallback(async (overrides: SpriteOverridesMap) => {
    const atlasCanvas = atlasCanvasRef.current;
    if (!atlasCanvas) return;

    const seq = ++atlasBuildSeqRef.current;
    const tempCanvas = createSpriteAtlasCanvas();
    if (Object.keys(overrides).length > 0) {
      await applySpriteOverridesToAtlas(tempCanvas, overrides);
    }
    if (seq !== atlasBuildSeqRef.current) return;

    const ctx = atlasCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);
      ctx.drawImage(tempCanvas, 0, 0);
    }
    if (engineRef.current) {
      engineRef.current.updateAtlasTexture(atlasCanvas);
    }
    setAtlasVersion((v) => v + 1);
  }, []);

  const flushPendingCloudSaves = useCallback(async () => {
    const currentUser = userRef.current;
    if (!currentUser) return;

    const tasks: Promise<void>[] = [];
    spriteSaveTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    spriteSaveTimersRef.current.clear();

    if (pendingSpritesRef.current.size > 0) {
      const entries = Array.from(pendingSpritesRef.current.entries());
      pendingSpritesRef.current.clear();
      for (const [tileId, dataUrl] of entries) {
        tasks.push(saveCloudSprite(currentUser.uid, tileId, dataUrl));
      }
    }

    if (stageSaveTimerRef.current !== null) {
      window.clearTimeout(stageSaveTimerRef.current);
      stageSaveTimerRef.current = null;
    }
    if (pendingStageRef.current) {
      const stageToSave = pendingStageRef.current;
      pendingStageRef.current = null;
      tasks.push(saveCloudStage(currentUser.uid, stageToSave));
    }

    if (tasks.length === 0) return;
    setCloudStatus('syncing');
    try {
      await Promise.all(tasks);
      setCloudStatus('synced');
      setCloudError(null);
    } catch (err) {
      setCloudStatus('error');
      setCloudError(formatCloudError(err));
    }
  }, [formatCloudError]);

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

  const clearTransientPointerInput = useCallback(() => {
    inputRef.current.pointerDown = false;
    inputRef.current.touchActive = false;
    inputRef.current.touchDeltaX = 0;
    inputRef.current.touchDeltaY = 0;
    mouseLastPosRef.current = null;
    dragPointerRef.current.id = null;
  }, []);

  const handleStartGame = useCallback(() => {
    soundEngine.unlock();
    clearTransientPointerInput();
    gameRef.current?.startNewGame();
  }, [clearTransientPointerInput]);

  const handleTogglePause = useCallback(() => {
    soundEngine.unlock();
    clearTransientPointerInput();
    gameRef.current?.togglePause();
  }, [clearTransientPointerInput]);

  const handleResetHighScore = useCallback(() => {
    gameRef.current?.resetHighScore();
  }, []);

  const handleChangeStage = useCallback(
    (nextStage: CustomStageData) => {
      setCustomStage(nextStage);
      saveCustomStage(nextStage);
      gameRef.current?.setCustomStage(nextStage);

      const currentUser = userRef.current;
      if (!currentUser) return;

      pendingStageRef.current = nextStage;
      if (stageSaveTimerRef.current !== null) {
        window.clearTimeout(stageSaveTimerRef.current);
      }
      setCloudStatus('syncing');
      stageSaveTimerRef.current = window.setTimeout(async () => {
        stageSaveTimerRef.current = null;
        const stageToSave = pendingStageRef.current;
        pendingStageRef.current = null;
        if (!stageToSave || !userRef.current) return;
        try {
          await saveCloudStage(userRef.current.uid, stageToSave);
          setCloudStatus('synced');
          setCloudError(null);
        } catch (err) {
          setCloudStatus('error');
          setCloudError(formatCloudError(err));
        }
      }, 600);
    },
    [formatCloudError]
  );

  const handleUpdateSprite = useCallback(
    (tileId: number, dataUrl: string) => {
      setSpriteOverrides((prev) => {
        const next = { ...prev, [tileId]: dataUrl };
        saveSpriteOverrides(next);
        return next;
      });
      if (atlasCanvasRef.current && engineRef.current) {
        engineRef.current.updateAtlasTexture(atlasCanvasRef.current);
      }
      setAtlasVersion((v) => v + 1);

      const currentUser = userRef.current;
      if (!currentUser) return;

      pendingSpritesRef.current.set(tileId, dataUrl);
      const existingTimer = spriteSaveTimersRef.current.get(tileId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      setCloudStatus('syncing');
      const timerId = window.setTimeout(async () => {
        spriteSaveTimersRef.current.delete(tileId);
        const latestDataUrl = pendingSpritesRef.current.get(tileId);
        pendingSpritesRef.current.delete(tileId);
        if (!latestDataUrl || !userRef.current) return;
        try {
          await saveCloudSprite(userRef.current.uid, tileId, latestDataUrl);
          setCloudStatus('synced');
          setCloudError(null);
        } catch (err) {
          setCloudStatus('error');
          setCloudError(formatCloudError(err));
        }
      }, 450);
      spriteSaveTimersRef.current.set(tileId, timerId);
    },
    [formatCloudError]
  );

  const handleResetSprite = useCallback(
    (tileId: number) => {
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

      const currentUser = userRef.current;
      if (!currentUser) return;

      const existingTimer = spriteSaveTimersRef.current.get(tileId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        spriteSaveTimersRef.current.delete(tileId);
      }
      pendingSpritesRef.current.delete(tileId);

      setCloudStatus('syncing');
      deleteCloudSprite(currentUser.uid, tileId)
        .then(() => {
          setCloudStatus('synced');
          setCloudError(null);
        })
        .catch((err) => {
          setCloudStatus('error');
          setCloudError(formatCloudError(err));
        });
    },
    [formatCloudError]
  );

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

    const currentUser = userRef.current;
    if (!currentUser) return;

    spriteSaveTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
    spriteSaveTimersRef.current.clear();
    pendingSpritesRef.current.clear();

    setCloudStatus('syncing');
    deleteAllCloudSprites(currentUser.uid)
      .then(() => {
        setCloudStatus('synced');
        setCloudError(null);
      })
      .catch((err) => {
        setCloudStatus('error');
        setCloudError(formatCloudError(err));
      });
  }, [formatCloudError]);

  const handleSwitchWorkspace = useCallback(
    (target: 'play' | 'editor') => {
      clearTransientPointerInput();
      if (target === 'editor') {
        if (gameRef.current?.getMode() === 'PLAYING') {
          gameRef.current.togglePause();
        }
        setWorkspaceMode('editor');
      } else {
        void flushPendingCloudSaves();
        setWorkspaceMode('play');
      }
    },
    [clearTransientPointerInput, flushPendingCloudSaves]
  );

  const handleTestPlayCustomStage = useCallback(() => {
    soundEngine.unlock();
    const enabledStage = { ...customStage, enabled: true };
    handleChangeStage(enabledStage);
    void flushPendingCloudSaves();
    setWorkspaceMode('play');
    gameRef.current?.startNewGame();
  }, [customStage, flushPendingCloudSaves, handleChangeStage]);

  const syncFromCloudForUser = useCallback(
    async (targetUser: User, isCancelled?: () => boolean) => {
      setCloudStatus('syncing');
      setCloudError(null);
      try {
        await ensureUserAccount(targetUser);
        if (isCancelled?.()) return;

        const [spritesResult, stageResult] = await Promise.allSettled([
          loadCloudSprites(targetUser.uid),
          loadCloudStage(targetUser.uid),
        ]);
        if (isCancelled?.()) return;

        let firstError: unknown = null;

        if (spritesResult.status === 'fulfilled') {
          const cloudSprites = spritesResult.value;
          const cloudSpriteKeys = Object.keys(cloudSprites);
          if (cloudSpriteKeys.length > 0) {
            setSpriteOverrides(cloudSprites);
            saveSpriteOverrides(cloudSprites);
            await rebuildAtlasWithOverrides(cloudSprites);
          } else {
            const localSprites = loadSpriteOverrides();
            const localEntries = Object.entries(localSprites);
            if (localEntries.length > 0) {
              await Promise.all(
                localEntries.map(([id, url]) => saveCloudSprite(targetUser.uid, Number(id), url))
              );
            }
          }
        } else {
          firstError = spritesResult.reason;
        }

        if (isCancelled?.()) return;

        if (stageResult.status === 'fulfilled') {
          const cloudStage = stageResult.value;
          if (cloudStage) {
            setCustomStage(cloudStage);
            saveCustomStage(cloudStage);
            gameRef.current?.setCustomStage(cloudStage);
          } else {
            const localStage = loadCustomStage();
            if (
              localStage.enabled ||
              localStage.enemySpawns.length > 0 ||
              localStage.groundTargets.length > 0
            ) {
              await saveCloudStage(targetUser.uid, localStage);
            }
          }
        } else if (!firstError) {
          firstError = stageResult.reason;
        }

        if (isCancelled?.()) return;

        if (firstError) {
          console.error('Cloud sync partial error:', firstError);
          setCloudStatus('error');
          setCloudError(formatCloudError(firstError));
        } else {
          setCloudStatus('synced');
        }
      } catch (err) {
        if (!isCancelled?.()) {
          console.error('Cloud sync error:', err);
          setCloudStatus('error');
          setCloudError(formatCloudError(err));
        }
      }
    },
    [formatCloudError, rebuildAtlasWithOverrides]
  );

  const handleManualCloudSync = useCallback(async () => {
    const currentUser = userRef.current;
    if (!currentUser) return;
    await flushPendingCloudSaves();
    await syncFromCloudForUser(currentUser);
  }, [flushPendingCloudSaves, syncFromCloudForUser]);

  const handleCloudSignIn = useCallback(async () => {
    setCloudError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      const isTopLevelWindow = window.self === window.top;
      if (
        isTopLevelWindow &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          console.error('Redirect sign-in error:', redirectErr);
        }
      }
      console.error('Google sign-in error:', err);
      setCloudStatus('error');
      setCloudError(
        code === 'auth/popup-blocked'
          ? 'ブラウザでポップアップがブロックされました。ポップアップを許可して再試行してください。'
          : code === 'auth/unauthorized-domain'
            ? 'この公開ドメインが Firebase Authentication の「承認済みドメイン」に未登録です（ローカル保存はそのまま使えます）。'
            : 'Googleログインに失敗しました。ブラウザ設定をご確認のうえ再試行してください。'
      );
    }
  }, []);

  const handleCloudSignOut = useCallback(async () => {
    await flushPendingCloudSaves();
    await signOut(auth);
    setCloudStatus('local');
    setCloudError(null);
  }, [flushPendingCloudSaves]);

  // Firebase Auth listener & redirect result check
  useEffect(() => {
    getRedirectResult(auth).catch((err) => {
      console.error('Redirect result error:', err);
      setCloudStatus('error');
      setCloudError('Googleログインのリダイレクト処理に失敗しました。もう一度お試しください。');
    });

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      userRef.current = nextUser;
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setCloudStatus('local');
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    void syncFromCloudForUser(user, () => cancelled);
    return () => {
      cancelled = true;
    };
  }, [authReady, syncFromCloudForUser, user]);

  // Flush pending cloud writes when backgrounding/closing the browser on mobile or PC
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingCloudSaves();
      }
    };
    const onPageHide = () => {
      void flushPendingCloudSaves();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flushPendingCloudSaves]);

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

    const savedOverrides = loadSpriteOverrides();
    if (Object.keys(savedOverrides).length > 0) {
      void rebuildAtlasWithOverrides(savedOverrides);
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
      atlasBuildSeqRef.current++;
      cancelAnimationFrame(rafId);
      engine.destroy();
      engineRef.current = null;
      gameRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset transient pointer state on window blur
  useEffect(() => {
    const onBlur = () => {
      inputRef.current.pointerDown = false;
      inputRef.current.touchActive = false;
      mouseLastPosRef.current = null;
      dragPointerRef.current.id = null;
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, []);

  // PC Mouse Relative Movement + Click Fire / Smartphone Relative Swipe
  const handleCanvasPointerEnter = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && hud.mode === 'PLAYING') {
      mouseLastPosRef.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (hud.mode !== 'PLAYING') return;
    e.preventDefault();
    soundEngine.unlock();

    if (e.pointerType === 'mouse') {
      inputRef.current.pointerDown = true;
      mouseLastPosRef.current = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Touch / Pen: relative swipe control
    mouseLastPosRef.current = null;
    dragPointerRef.current = {
      id: e.pointerId,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    inputRef.current.touchActive = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (hud.mode !== 'PLAYING') {
      mouseLastPosRef.current = null;
      return;
    }

    if (e.pointerType === 'mouse') {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      if (!mouseLastPosRef.current) {
        mouseLastPosRef.current = { x: e.clientX, y: e.clientY };
        return;
      }

      const dxScreen = e.clientX - mouseLastPosRef.current.x;
      const dyScreen = e.clientY - mouseLastPosRef.current.y;
      mouseLastPosRef.current = { x: e.clientX, y: e.clientY };

      const scaleX = LOGICAL_WIDTH / rect.width;
      const scaleY = LOGICAL_HEIGHT / rect.height;
      inputRef.current.touchDeltaX += dxScreen * scaleX;
      inputRef.current.touchDeltaY += dyScreen * scaleY;
      return;
    }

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

    const swipeSensitivity = 1.2;
    const scaleX = (LOGICAL_WIDTH / rect.width) * swipeSensitivity;
    const scaleY = (LOGICAL_HEIGHT / rect.height) * swipeSensitivity;
    inputRef.current.touchDeltaX += dxScreen * scaleX;
    inputRef.current.touchDeltaY += dyScreen * scaleY;
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse') {
      inputRef.current.pointerDown = false;
      return;
    }
    if (dragPointerRef.current.id !== e.pointerId) return;
    e.preventDefault();
    dragPointerRef.current.id = null;
    inputRef.current.touchActive = false;
  };

  const handleCanvasPointerLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && !inputRef.current.pointerDown) {
      mouseLastPosRef.current = null;
    }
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
                onClick={handleToggleAutoFire}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

          {user ? (
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleManualCloudSync()}
                title={user.email ?? user.displayName ?? 'クリックでクラウドから再読込・同期'}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  cloudStatus === 'error'
                    ? 'border-rose-500/50 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300'
                    : cloudStatus === 'syncing'
                      ? 'border-amber-400/50 bg-amber-500/10 text-amber-300'
                      : 'border-emerald-500/50 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300'
                }`}
              >
                {cloudStatus === 'error' ? (
                  <CloudOff className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {cloudStatus === 'syncing'
                    ? '同期中...'
                    : cloudStatus === 'error'
                      ? '再同期'
                      : `同期済${Object.keys(spriteOverrides).length > 0 ? ` (${Object.keys(spriteOverrides).length})` : ''}`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleCloudSignOut()}
                aria-label="ログアウト"
                title="Googleログアウト"
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-700/80 bg-[#0F1420] text-slate-400 hover:text-white hover:border-slate-500 transition-colors shrink-0 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleCloudSignIn()}
              disabled={!authReady}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-500/50 bg-sky-500/10 hover:bg-sky-500/20 text-xs font-medium text-sky-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Cloud className="w-3.5 h-3.5 shrink-0" />
              <span>クラウド読込/保存</span>
            </button>
          )}
        </div>
      </header>

      {cloudError && (
        <div className="w-full bg-rose-950/80 border-b border-rose-500/40 px-4 py-1.5 flex items-center justify-between gap-3 text-xs text-rose-200">
          <span>{cloudError}</span>
          <button
            type="button"
            onClick={() => setCloudError(null)}
            className="text-rose-300 hover:text-white underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            閉じる
          </button>
        </div>
      )}

      {/* Main Play Workspace (kept mounted so WebGL context persists across Editor switches) */}
      <main
        className={`${
          workspaceMode === 'play' ? 'flex' : 'hidden'
        } flex-1 w-full max-w-5xl mx-auto flex-col lg:flex-row items-center justify-center gap-4 xl:gap-6 px-3 py-2 lg:py-3 overflow-hidden`}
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
        <section className="relative flex-1 lg:flex-none flex items-center justify-center w-full lg:w-auto min-w-0">
          <div className="relative aspect-[3/4] h-auto w-[min(60dvh,calc(100vw-1.5rem))] sm:w-[min(62dvh,calc(100vw-1.5rem))] lg:w-[min(56.25dvh,calc(100vw-19.5rem),525px)] rounded-xl border border-slate-700/80 bg-[#05070D] overflow-hidden shadow-2xl">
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
                onPointerEnter={handleCanvasPointerEnter}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                onPointerLeave={handleCanvasPointerLeave}
                className="w-full h-full block pixelated-canvas cursor-crosshair touch-none select-none"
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

                  {authReady && !user && (
                    <button
                      type="button"
                      onClick={() => void handleCloudSignIn()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-[11px] font-medium text-sky-300 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5 shrink-0" />
                      <span>Googleログインでクラウドデータ読込</span>
                    </button>
                  )}

                  {user && cloudStatus === 'syncing' && (
                    <p className="text-[11px] text-amber-300 font-mono-arcade">
                      クラウドデータを読み込み中...
                    </p>
                  )}
                </div>

                <div className="w-full border-t border-slate-800/80 pt-3 text-[11px] text-slate-400 leading-relaxed">
                  <span>PC: マウス移動で自機操作 · 左クリックでショット</span>
                  <span className="block sm:inline sm:before:content-['·'] sm:before:mx-1.5">
                    スマホ: 画面スワイプで移動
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
        <aside className="hidden lg:flex flex-col w-64 xl:w-72 shrink-0 gap-3.5 bg-[#0F1420] border border-slate-800 rounded-xl p-4 max-h-[82dvh] overflow-y-auto">
          <div className="space-y-2.5 border-b border-slate-800 pb-3.5">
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
                {hud.lives}機 · {hud.twinCount >= 2 ? 'TWIN ×2' : hud.twinCount === 1 ? 'TWIN ×1' : 'NORMAL'}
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
            <h3 className="font-semibold text-slate-100">操作方法 (マウス / スワイプ)</h3>
            <div className="space-y-1.5 text-slate-400 leading-relaxed">
              <p>
                <span className="text-slate-200 font-medium">PC:</span> マウスの相対移動で操作 / 左クリックでショット
              </p>
              <p>
                <span className="text-slate-200 font-medium">スマホ:</span> 画面スワイプで移動 / タッチ中オートショット
              </p>
              <p>
                <span className="text-slate-200 font-medium">補助:</span> 上部ボタンで連射ON/OFF・一時停止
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
    </div>
  );
}
