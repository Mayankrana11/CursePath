import React, { useEffect, useRef, useState } from 'react';
import { FastForward, Volume2, VolumeX } from 'lucide-react';

interface IntroSequenceProps {
  loadProgress: number;
  assetsReady: boolean;
  muted: boolean;
  onUnlockAudio: () => void;
  onToggleMute: () => void;
  onBeginReveal: () => void;
  onComplete: () => void;
}

/**
 * Single continuous merged Blender-animated opening sequence:
 * - Automatically selects the native 9:16 portrait master on phones/vertical viewports
 *   and the native 16:9 landscape master on desktop/tablets (zero black bars, full-bleed cover).
 * - Seamless Blender VSE cross-dissolve from `APPOLO STUDIOS` into the rain-slicked
 *   `CURSE PATH` alley tracking shot with ZERO stage remounting or start-screen frame leaks.
 */
export const IntroSequence: React.FC<IntroSequenceProps> = ({
  loadProgress,
  assetsReady,
  muted,
  onUnlockAudio,
  onToggleMute,
  onBeginReveal,
  onComplete,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const completedRef = useRef(false);

  // Pick native portrait (720x1280) vs landscape (1280x720) master once on mount
  const [isPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight >= window.innerWidth : true
  );
  const [videoEnded, setVideoEnded] = useState(false);
  const [videoFallback, setVideoFallback] = useState(false);
  const [pastStudioBeat, setPastStudioBeat] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);

  const videoSrc = isPortrait
    ? '/assets/intro/curse-path-opening-portrait.mp4'
    : '/assets/intro/curse-path-opening-landscape.mp4';
  const posterSrc = isPortrait
    ? '/assets/intro/curse-path-opening-portrait-poster.jpg'
    : '/assets/intro/curse-path-opening-landscape-poster.jpg';

  const triggerExit = React.useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onBeginReveal();
    setFadingOut(true);
    window.setTimeout(() => {
      onComplete();
    }, 420);
  }, [onBeginReveal, onComplete]);

  // Kick off autoplay cleanly for iOS Safari & Android Chrome
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;

    vid.currentTime = 0;
    const playPromise = vid.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setVideoFallback(true);
      });
    }

    // Fallback safety timeout (merged intro is ~5.2s-5.4s)
    const safetyTimer = window.setTimeout(() => {
      setVideoEnded(true);
    }, 6400);

    return () => window.clearTimeout(safetyTimer);
  }, []);

  // Only dissolve out ONCE at the very end when BOTH the merged intro finishes AND 3D assets are ready
  useEffect(() => {
    if (!videoEnded || !assetsReady) return;
    const t = window.setTimeout(() => {
      triggerExit();
    }, 30);
    return () => window.clearTimeout(t);
  }, [videoEnded, assetsReady, triggerExit]);

  const handleTimeUpdate = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (!pastStudioBeat && vid.currentTime >= 2.25) {
      setPastStudioBeat(true);
    }
  };

  const handleSurfaceTap = () => {
    onUnlockAudio();
    if (!assetsReady) return;
    // Allow quick tap-through once the studio splash beat has registered or anytime if already past 1.4s
    const currentTime = videoRef.current?.currentTime ?? 0;
    if (currentTime >= 1.35 || videoFallback) {
      triggerExit();
    }
  };

  return (
    <div
      className={`overlay-layer overlay-interactive intro-overlay ${fadingOut ? 'intro-fade-out' : ''}`}
      onClick={handleSurfaceTap}
      role="region"
      aria-label="APPOLO STUDIOS — CURSE PATH Opening Sequence"
    >
      {/* Full-bleed native-aspect merged MP4 (object-fit: cover -> zero black bars!) */}
      {!videoFallback ? (
        <video
          ref={videoRef}
          className="intro-video intro-video-cover"
          src={videoSrc}
          autoPlay
          muted
          playsInline
          preload="auto"
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => setVideoEnded(true)}
          onError={() => setVideoFallback(true)}
        />
      ) : (
        <img
          src={posterSrc}
          alt="APPOLO STUDIOS — CURSE PATH"
          className="intro-video intro-video-cover intro-poster-kenburns"
        />
      )}

      {/* Top-right Sound Unlock / Skip controls */}
      <div
        className="intro-top-controls"
        onClick={(e) => e.stopPropagation()}
        data-ui-interactive="true"
      >
        <button
          type="button"
          className="intro-pill-btn"
          onClick={() => {
            onUnlockAudio();
            onToggleMute();
          }}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
        >
          {muted ? (
            <VolumeX size={16} aria-hidden="true" />
          ) : (
            <Volume2 size={16} aria-hidden="true" />
          )}
          <span>{muted ? 'Muted' : 'Sound'}</span>
        </button>

        {assetsReady && (
          <button
            type="button"
            className="intro-pill-btn"
            onClick={() => {
              onUnlockAudio();
              triggerExit();
            }}
            aria-label="Skip intro"
          >
            <span>Skip</span>
            <FastForward size={15} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Subtle bottom loading progress during APPOLO STUDIOS beat, smoothly fading into tap hint */}
      <div className="intro-bottom-bar">
        {!pastStudioBeat || !assetsReady ? (
          <div className="intro-progress-wrap" role="status" aria-live="polite">
            <div className="intro-progress-meta">
              <span className="intro-brand-tag">APPOLO STUDIOS</span>
              <span>{assetsReady ? 'READY' : `${Math.max(10, loadProgress)}%`}</span>
            </div>
            <div className="intro-progress-track">
              <div
                className="intro-progress-fill"
                style={{ width: `${assetsReady ? 100 : Math.max(12, loadProgress)}%` }}
              />
            </div>
          </div>
        ) : (
          <span className="intro-tap-hint">Tap to skip</span>
        )}
      </div>
    </div>
  );
};
