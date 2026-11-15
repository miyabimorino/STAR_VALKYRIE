import React, { useState } from 'react';
import { Grid3X3, Palette } from 'lucide-react';
import { CustomStageData, SpriteOverridesMap } from '../game/types';
import { SpritePixelEditor } from './SpritePixelEditor';
import { StageMapEditor } from './StageMapEditor';

interface EditorStudioProps {
  stage: CustomStageData;
  atlasCanvas: HTMLCanvasElement;
  defaultAtlasCanvas: HTMLCanvasElement;
  atlasVersion: number;
  spriteOverrides: SpriteOverridesMap;
  onChangeStage: (next: CustomStageData) => void;
  onUpdateSprite: (tileId: number, dataUrl: string) => void;
  onResetSprite: (tileId: number) => void;
  onResetAllSprites: () => void;
  onTestPlayStage: () => void;
  onReturnToPlay: () => void;
}

export const EditorStudio: React.FC<EditorStudioProps> = ({
  stage,
  atlasCanvas,
  defaultAtlasCanvas,
  atlasVersion,
  spriteOverrides,
  onChangeStage,
  onUpdateSprite,
  onResetSprite,
  onResetAllSprites,
  onTestPlayStage,
  onReturnToPlay,
}) => {
  const [activeTab, setActiveTab] = useState<'stage' | 'sprite'>('stage');

  return (
    <div className="flex-1 w-full overflow-y-auto px-3 sm:px-6 py-4 space-y-4">
      <div className="w-full max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#0F1420] border border-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('stage')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'stage'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Grid3X3 className="w-4 h-4" />
            <span>地形・敵配置エディター</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('sprite')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'sprite'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            <Palette className="w-4 h-4" />
            <span>スプライト画像エディター</span>
          </button>
        </div>

        <p className="text-xs text-slate-400">
          {activeTab === 'stage'
            ? '24×24pxタイル単位で浮遊大陸・地上施設・敵編隊の出現行を編集できます'
            : '24×24pxの各キャラクター・アニメーションコマをドット単位で編集できます'}
        </p>
      </div>

      {activeTab === 'stage' ? (
        <StageMapEditor
          stage={stage}
          atlasCanvas={atlasCanvas}
          atlasVersion={atlasVersion}
          onChangeStage={onChangeStage}
          onTestPlay={onTestPlayStage}
        />
      ) : (
        <SpritePixelEditor
          atlasCanvas={atlasCanvas}
          defaultAtlasCanvas={defaultAtlasCanvas}
          atlasVersion={atlasVersion}
          overrides={spriteOverrides}
          onUpdateSprite={onUpdateSprite}
          onResetSprite={onResetSprite}
          onResetAllSprites={onResetAllSprites}
          onPlayGame={onReturnToPlay}
        />
      )}
    </div>
  );
};
