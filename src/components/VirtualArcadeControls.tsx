import React, { useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Crosshair, Zap } from 'lucide-react';
import { InputState } from '../game/types';

interface VirtualArcadeControlsProps {
  inputRef: React.MutableRefObject<InputState>;
  autoFire: boolean;
  onToggleAutoFire: () => void;
  onUnlockAudio: () => void;
}

export const VirtualArcadeControls: React.FC<VirtualArcadeControlsProps> = ({
  inputRef,
  autoFire,
  onToggleAutoFire,
  onUnlockAudio,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const padPointerIdRef = useRef<number | null>(null);
  const firePointerIdRef = useRef<number | null>(null);

  const [dirVisual, setDirVisual] = useState({
    left: false,
    right: false,
    up: false,
    down: false,
  });
  const [fireActive, setFireActive] = useState(false);

  const updatePadFromPoint = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const deadzone = rect.width * 0.14;

    const left = dx < -deadzone;
    const right = dx > deadzone;
    const up = dy < -deadzone;
    const down = dy > deadzone;

    inputRef.current.left = left;
    inputRef.current.right = right;
    inputRef.current.up = up;
    inputRef.current.down = down;
    setDirVisual({ left, right, up, down });
  };

  const resetPad = () => {
    padPointerIdRef.current = null;
    inputRef.current.left = false;
    inputRef.current.right = false;
    inputRef.current.up = false;
    inputRef.current.down = false;
    setDirVisual({ left: false, right: false, up: false, down: false });
  };

  const handlePadPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onUnlockAudio();
    padPointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updatePadFromPoint(e.clientX, e.clientY);
  };

  const handlePadPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (padPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    updatePadFromPoint(e.clientX, e.clientY);
  };

  const handlePadPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (padPointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    resetPad();
  };

  const handleFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    onUnlockAudio();
    firePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    inputRef.current.fire = true;
    setFireActive(true);
  };

  const handleFireUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (firePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();
    firePointerIdRef.current = null;
    inputRef.current.fire = false;
    setFireActive(false);
  };

  return (
    <div
      className="w-full max-w-[440px] mx-auto px-4 pt-2 pb-3 flex items-center justify-between gap-4 select-none touch-none"
      style={{ touchAction: 'none' }}
    >
      {/* 8-Way Thumb D-Pad */}
      <div
        ref={padRef}
        role="group"
        aria-label="方向キーパッド"
        onPointerDown={handlePadPointerDown}
        onPointerMove={handlePadPointerMove}
        onPointerUp={handlePadPointerUp}
        onPointerCancel={handlePadPointerUp}
        className="relative w-32 h-32 rounded-2xl bg-[#0F1420] border border-slate-700/80 grid grid-cols-3 grid-rows-3 p-1.5 shadow-inner cursor-pointer touch-none"
      >
        <div />
        <div
          className={`flex items-center justify-center rounded-lg transition-colors duration-75 ${
            dirVisual.up ? 'bg-sky-500/30 text-sky-300' : 'text-slate-400'
          }`}
        >
          <ArrowUp className="w-5 h-5" />
        </div>
        <div />

        <div
          className={`flex items-center justify-center rounded-lg transition-colors duration-75 ${
            dirVisual.left ? 'bg-sky-500/30 text-sky-300' : 'text-slate-400'
          }`}
        >
          <ArrowLeft className="w-5 h-5" />
        </div>
        <div className="flex items-center justify-center">
          <div className="w-3.5 h-3.5 rounded-sm bg-slate-700/80 border border-slate-600/70" />
        </div>
        <div
          className={`flex items-center justify-center rounded-lg transition-colors duration-75 ${
            dirVisual.right ? 'bg-sky-500/30 text-sky-300' : 'text-slate-400'
          }`}
        >
          <ArrowRight className="w-5 h-5" />
        </div>

        <div />
        <div
          className={`flex items-center justify-center rounded-lg transition-colors duration-75 ${
            dirVisual.down ? 'bg-sky-500/30 text-sky-300' : 'text-slate-400'
          }`}
        >
          <ArrowDown className="w-5 h-5" />
        </div>
        <div />
      </div>

      {/* Center hint */}
      <div className="text-center text-[11px] text-slate-400 leading-tight hidden sm:block">
        画面直接ドラッグでも
        <br />
        操作可能
      </div>

      {/* Right Fire + Auto Fire Cluster */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            onUnlockAudio();
            onToggleAutoFire();
          }}
          className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-semibold tracking-wide transition-colors whitespace-nowrap shrink-0 flex flex-col items-center justify-center gap-0.5 ${
            autoFire
              ? 'bg-amber-500/20 border-amber-400/70 text-amber-300'
              : 'bg-[#0F1420] border-slate-700 text-slate-300'
          }`}
        >
          <Zap className="w-4 h-4" />
          <span>AUTO {autoFire ? 'ON' : 'OFF'}</span>
        </button>

        <button
          type="button"
          aria-label="ショット"
          onPointerDown={handleFireDown}
          onPointerUp={handleFireUp}
          onPointerCancel={handleFireUp}
          className={`w-20 h-20 rounded-2xl border-2 font-display font-bold text-sm tracking-wider flex flex-col items-center justify-center gap-1 transition-transform duration-75 touch-none ${
            fireActive
              ? 'bg-sky-500 border-sky-300 text-slate-950 scale-95'
              : 'bg-[#152238] border-sky-500/70 text-sky-300 active:scale-95'
          }`}
        >
          <Crosshair className="w-6 h-6" />
          <span>SHOT</span>
        </button>
      </div>
    </div>
  );
};
