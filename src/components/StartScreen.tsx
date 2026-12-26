import React from 'react';
import { Film, Play, ShoppingBag, Trophy, Volume2, VolumeX } from 'lucide-react';
import { SKIN_CATALOG } from '../game/skins';
import type { HudSnapshot } from '../game/types';

interface StartScreenProps {
  hud: HudSnapshot;
  onPlay: () => void;
  onOpenShop: () => void;
  onToggleMute: () => void;
  onReplayIntro: () => void;
}

/**
 * Clean, zero-card Title overlay positioned over the live 3D Three.js alley
 * where the real Blender-sculpted 3D `CURSE PATH` title floats with camera parallax.
 */
export const StartScreen: React.FC<StartScreenProps> = ({
  hud,
  onPlay,
  onOpenShop,
  onToggleMute,
  onReplayIntro,
}) => {
  const canAffordNewSkin = SKIN_CATALOG.some(
    (s) => !hud.unlockedSkins.includes(s.id) && hud.totalEnergy >= s.price
  );

  return (
    <div className="overlay-layer overlay-interactive start-screen-3d">
      {/* Top bar: Vault Stats + Replay Intro & Audio Toggle */}
      <div className="start-top-bar">
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <div className="stat-chip" aria-label={`Best score ${hud.highScore}`}>
            <Trophy size={15} color="#d494ff" aria-hidden="true" />
            <span className="stat-chip-label">Best</span>
            <span>{hud.highScore.toLocaleString()}</span>
          </div>
          <div className="stat-chip" aria-label={`Total curse energy ${hud.totalEnergy}`}>
            <img src="/assets/energy-orb.png" alt="" aria-hidden="true" className="icon-img" />
            <span>{hud.totalEnergy.toLocaleString()}</span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className="icon-btn"
            onClick={onReplayIntro}
            aria-label="Replay cinematic intro"
            title="Replay Intro"
          >
            <Film size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleMute}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
          >
            {hud.muted ? (
              <VolumeX size={20} aria-hidden="true" />
            ) : (
              <Volume2 size={20} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Screen-reader accessible title (visually rendered as grounded 3D Blender geometry in Three.js!) */}
      <h1 className="sr-only">CURSE PATH by APPOLO STUDIOS</h1>

      {/* Bottom Dock: Studio attribution, PLAY + SHOP CTAs & Controls Legend */}
      <div className="start-bottom-dock">
        <p className="studio-credit">APPOLO STUDIOS PRESENTS</p>

        <div className="home-cta-row">
          <button type="button" className="btn-primary home-play-btn" onClick={onPlay}>
            <Play size={20} fill="currentColor" aria-hidden="true" />
            <span>Play</span>
          </button>

          <button
            type="button"
            className={`btn-shop ${canAffordNewSkin ? 'can-afford' : ''}`}
            onClick={onOpenShop}
            aria-label={`Open Skin Shop. Balance: ${hud.totalEnergy.toLocaleString()} Curse Energy`}
          >
            <div className="btn-shop-top">
              <ShoppingBag size={18} aria-hidden="true" />
              <span>Shop</span>
            </div>
            <div className="btn-shop-balance">
              <img
                src="/assets/energy-orb.png"
                alt=""
                aria-hidden="true"
                className="icon-img"
                style={{ width: 15, height: 15 }}
              />
              <span>{hud.totalEnergy.toLocaleString()}</span>
            </div>
            {canAffordNewSkin && <span className="shop-unlock-dot" aria-hidden="true" />}
          </button>
        </div>

        <div className="controls-hint">
          <span>
            <strong>Swipe</strong> or <strong>WASD / Arrows</strong> to Dodge, Jump &amp; Slide
          </span>
          <span>
            <strong>Double-Tap</strong> or <strong>Shift</strong> for Curse Surge
          </span>
        </div>
      </div>
    </div>
  );
};
