import { useCallback, useEffect, useRef, useState } from 'react';
import { GameOverScreen } from './components/GameOverScreen';
import { HUD } from './components/HUD';
import { IntroSequence } from './components/IntroSequence';
import { PauseMenu } from './components/PauseMenu';
import { ShopModal } from './components/ShopModal';
import { StartScreen } from './components/StartScreen';
import { CursePathEngine } from './game/engine';
import type { HudSnapshot } from './game/types';

type IntroPhase = 'playing' | 'revealing' | 'done';

const INITIAL_HUD: HudSnapshot = {
  status: 'loading',
  score: 0,
  distance: 0,
  energy: 0,
  highScore: 0,
  totalEnergy: 0,
  multiplier: 1,
  speed: 16.5,
  speedRatio: 0,
  surgeCharge: 0,
  surgeActive: false,
  surgeTimeLeft: 0,
  threatProximity: 0,
  powerUps: { magnet: 0, shield: 0, doubleEnergy: 0 },
  streak: 0,
  muted: false,
  newBest: false,
  loadProgress: 5,
  lastEvent: null,
  unlockedSkins: ['default'],
  equippedSkin: 'default',
  previewSkin: 'default',
  purchaseFlashId: 0,
};

export function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CursePathEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [introPhase, setIntroPhase] = useState<IntroPhase>('playing');
  const [introRunId, setIntroRunId] = useState(0);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const engine = new CursePathEngine(el, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const assetsReady = hud.status !== 'loading';

  const handleBeginReveal = useCallback(() => {
    setIntroPhase('revealing');
  }, []);

  const handleIntroComplete = useCallback(() => {
    setIntroPhase('done');
  }, []);

  const handleReplayIntro = useCallback(() => {
    engineRef.current?.unlockAudio();
    setIntroRunId((n) => n + 1);
    setIntroPhase('playing');
  }, []);

  return (
    <main className="game-shell">
      <div ref={containerRef} className="canvas-mount" aria-label="Curse Path 3D Game Canvas" />

      {/* StartScreen ONLY mounts during final cross-fade reveal or after intro finishes — never flashes mid-intro! */}
      {introPhase !== 'playing' && hud.status === 'title' && (
        <StartScreen
          hud={hud}
          onPlay={() => engineRef.current?.startNewRun()}
          onOpenShop={() => engineRef.current?.openShop()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onReplayIntro={handleReplayIntro}
        />
      )}

      {introPhase === 'done' && hud.status === 'shop' && (
        <ShopModal
          hud={hud}
          onClose={() => engineRef.current?.closeShop()}
          onSelectSkin={(id) => engineRef.current?.selectPreviewSkin(id)}
          onBuySkin={(id) => engineRef.current?.purchaseSkin(id)}
          onEquipSkin={(id) => engineRef.current?.equipSkin(id)}
          onRotate={(deltaRad) => engineRef.current?.rotateShopPreview(deltaRad)}
          onEndRotate={() => engineRef.current?.resumeShopAutoRotate()}
        />
      )}

      {introPhase !== 'done' && (
        <IntroSequence
          key={introRunId}
          loadProgress={hud.loadProgress}
          assetsReady={assetsReady}
          muted={hud.muted}
          onUnlockAudio={() => engineRef.current?.unlockAudio()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onBeginReveal={handleBeginReveal}
          onComplete={handleIntroComplete}
        />
      )}

      {hud.status === 'playing' && (
        <HUD
          hud={hud}
          onPause={() => engineRef.current?.pauseGame()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onTriggerSurge={() => engineRef.current?.triggerCurseSurge()}
        />
      )}

      {hud.status === 'paused' && (
        <PauseMenu
          hud={hud}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => engineRef.current?.startNewRun()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onHome={() => engineRef.current?.returnToTitle()}
        />
      )}

      {hud.status === 'gameover' && (
        <GameOverScreen
          hud={hud}
          onRetry={() => engineRef.current?.startNewRun()}
          onHome={() => engineRef.current?.returnToTitle()}
        />
      )}
    </main>
  );
}

export default App;
