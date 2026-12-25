import React from 'react';
import { Home, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { HudSnapshot } from '../game/types';

interface PauseMenuProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onHome: () => void;
}

export const PauseMenu: React.FC<PauseMenuProps> = ({
  hud,
  onResume,
  onRestart,
  onToggleMute,
  onHome,
}) => {
  return (
    <div className="overlay-layer overlay-interactive modal-screen" role="dialog" aria-modal="true" aria-label="Game Paused">
      <div className="modal-card">
        <h2 className="modal-title">Paused</h2>

        <div className="stats-grid">
          <div className="stat-box">
            <span className="stat-box-label">Score</span>
            <span className="stat-box-val">{hud.score.toLocaleString()}</span>
          </div>
          <div className="stat-box">
            <span className="stat-box-label">Energy</span>
            <span className="stat-box-val">
              <img src="/assets/energy-orb.png" alt="" aria-hidden="true" className="icon-img" />
              {hud.energy}
            </span>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn-primary" onClick={onResume}>
            <Play size={18} fill="currentColor" aria-hidden="true" />
            <span>Resume</span>
          </button>

          <button type="button" className="btn-secondary" onClick={onRestart}>
            <RotateCcw size={17} aria-hidden="true" />
            <span>Restart Run</span>
          </button>

          <button type="button" className="btn-secondary" onClick={onToggleMute}>
            {hud.muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
            <span>{hud.muted ? 'Audio: Muted' : 'Audio: On'}</span>
          </button>

          <button type="button" className="btn-secondary" onClick={onHome}>
            <Home size={17} aria-hidden="true" />
            <span>Title Screen</span>
          </button>
        </div>
      </div>
    </div>
  );
};
