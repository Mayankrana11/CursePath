import React, { useEffect, useState } from 'react';
import { Pause, Volume2, VolumeX, Zap } from 'lucide-react';
import type { HudSnapshot } from '../game/types';

interface HUDProps {
  hud: HudSnapshot;
  onPause: () => void;
  onToggleMute: () => void;
  onTriggerSurge: () => void;
}

export const HUD: React.FC<HUDProps> = ({ hud, onPause, onToggleMute, onTriggerSurge }) => {
  const [dismissedId, setDismissedId] = useState<number | null>(null);
  const currentEventId = hud.lastEvent?.id ?? null;

  useEffect(() => {
    if (currentEventId === null) return;
    const timer = window.setTimeout(() => {
      setDismissedId(currentEventId);
    }, 1850);
    return () => window.clearTimeout(timer);
  }, [currentEventId]);

  const visibleBanner =
    hud.lastEvent && hud.lastEvent.id !== dismissedId ? hud.lastEvent : null;

  const surgeReady = !hud.surgeActive && hud.surgeCharge >= 100;
  const surgePercent = hud.surgeActive
    ? Math.round(hud.surgeTimeLeft * 100)
    : hud.surgeCharge;

  const dangerOpacity =
    hud.threatProximity > 0.35
      ? Math.min(0.85, (hud.threatProximity - 0.35) * 1.35)
      : 0;

  return (
    <>
      {/* Dynamic edge vignettes */}
      {dangerOpacity > 0.02 && (
        <div
          className="screen-vignette vignette-danger"
          style={{ opacity: dangerOpacity }}
          aria-hidden="true"
        />
      )}
      {hud.surgeActive && (
        <div className="screen-vignette vignette-surge" aria-hidden="true" />
      )}

      <div className="overlay-layer hud-layer">
        {/* Top Row: Score/Energy + Controls */}
        <div>
          <div className="hud-top">
            <div className="hud-score-block">
              <div className="score-card">
                <span className="score-value">{hud.score.toLocaleString()}</span>
                {hud.multiplier > 1 && (
                  <span className="multiplier-pill">x{hud.multiplier}</span>
                )}
              </div>
              <div className="hud-sub-row">
                <div className="energy-pill" aria-label={`Curse energy ${hud.energy}`}>
                  <img
                    src="/assets/energy-orb.png"
                    alt=""
                    aria-hidden="true"
                    className="icon-img"
                    style={{ width: 18, height: 18 }}
                  />
                  <span>{hud.energy}</span>
                </div>
                <span className="dist-pill">{hud.distance}m</span>
              </div>
            </div>

            <div className="hud-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={onToggleMute}
                aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
              >
                {hud.muted ? (
                  <VolumeX size={19} aria-hidden="true" />
                ) : (
                  <Volume2 size={19} aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={onPause}
                aria-label="Pause game"
              >
                <Pause size={19} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Active Power-Up Timers */}
          {(hud.powerUps.shield > 0 ||
            hud.powerUps.magnet > 0 ||
            hud.powerUps.doubleEnergy > 0) && (
            <div className="powerup-strip">
              {hud.powerUps.shield > 0 && (
                <div className="powerup-chip cyan">
                  <img
                    src="/assets/shield-icon.png"
                    alt=""
                    aria-hidden="true"
                    className="icon-img"
                  />
                  <span>{hud.powerUps.shield.toFixed(1)}s</span>
                </div>
              )}
              {hud.powerUps.magnet > 0 && (
                <div className="powerup-chip crimson">
                  <img
                    src="/assets/magnet-icon.png"
                    alt=""
                    aria-hidden="true"
                    className="icon-img"
                  />
                  <span>{hud.powerUps.magnet.toFixed(1)}s</span>
                </div>
              )}
              {hud.powerUps.doubleEnergy > 0 && (
                <div className="powerup-chip violet">
                  <img
                    src="/assets/energy-orb.png"
                    alt=""
                    aria-hidden="true"
                    className="icon-img"
                  />
                  <span>2x · {hud.powerUps.doubleEnergy.toFixed(1)}s</span>
                </div>
              )}
            </div>
          )}

          {/* Transient Event Banner */}
          {visibleBanner && (
            <div
              key={visibleBanner.id}
              className={`event-banner ${visibleBanner.tone}`}
              role="status"
            >
              {visibleBanner.text}
            </div>
          )}
        </div>

        {/* Bottom Curse Surge Meter / Trigger Button */}
        <div className="hud-bottom">
          <button
            type="button"
            className={`surge-button ${surgeReady ? 'ready' : ''} ${hud.surgeActive ? 'active' : ''}`}
            onClick={() => {
              if (surgeReady) onTriggerSurge();
            }}
            aria-label={
              hud.surgeActive
                ? 'Curse Surge active'
                : surgeReady
                  ? 'Activate Curse Surge'
                  : `Curse Surge ${hud.surgeCharge}% charged`
            }
          >
            <div className="surge-header">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Zap
                  size={14}
                  color={hud.surgeActive ? '#38f2ff' : '#d494ff'}
                  fill={surgeReady || hud.surgeActive ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
                {hud.surgeActive
                  ? 'Curse Surge Active'
                  : surgeReady
                    ? 'Tap / Double-Tap to Unleash!'
                    : 'Curse Surge'}
              </span>
              <span style={{ color: hud.surgeActive ? '#38f2ff' : '#d494ff' }}>
                {surgePercent}%
              </span>
            </div>
            <div className="surge-track">
              <div
                className={`surge-fill ${hud.surgeActive ? 'active' : ''}`}
                style={{ width: `${Math.max(0, Math.min(100, surgePercent))}%` }}
              />
            </div>
          </button>
        </div>
      </div>
    </>
  );
};
