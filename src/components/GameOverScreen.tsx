import React from 'react';
import { Crown, Home, RotateCcw, Trophy } from 'lucide-react';
import type { HudSnapshot } from '../game/types';

interface GameOverScreenProps {
  hud: HudSnapshot;
  onRetry: () => void;
  onHome: () => void;
}

export const GameOverScreen: React.FC<GameOverScreenProps> = ({ hud, onRetry, onHome }) => {
  return (
    <div
      className="overlay-layer overlay-interactive modal-screen"
      role="dialog"
      aria-modal="true"
      aria-label="Game Over"
    >
      <div className="modal-card">
        {hud.newBest && (
          <div className="new-best-badge">
            <Crown size={14} aria-hidden="true" />
            <span>New High Score!</span>
          </div>
        )}

        <h2 className="modal-title crimson">Claimed By The Curse</h2>

        <div className="stats-grid">
          <div className="stat-box span-2">
            <span className="stat-box-label">Final Score · {hud.distance}m</span>
            <span className="stat-box-val" style={{ fontSize: '1.85rem', color: '#f4dcff' }}>
              {hud.score.toLocaleString()}
            </span>
          </div>

          <div className="stat-box">
            <span className="stat-box-label">Best Score</span>
            <span className="stat-box-val">
              <Trophy size={16} color="#d494ff" aria-hidden="true" />
              {hud.highScore.toLocaleString()}
            </span>
          </div>

          <div className="stat-box">
            <span className="stat-box-label">Energy Gained</span>
            <span className="stat-box-val">
              <img src="/assets/energy-orb.png" alt="" aria-hidden="true" className="icon-img" />
              +{hud.energy}
            </span>
          </div>
        </div>

        <p className="tagline" style={{ fontSize: '0.75rem', letterSpacing: '0.1em' }}>
          Total Vault Energy: {hud.totalEnergy.toLocaleString()}
        </p>

        <div className="modal-actions">
          <button type="button" className="btn-primary" onClick={onRetry}>
            <RotateCcw size={18} aria-hidden="true" />
            <span>Run Again</span>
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
