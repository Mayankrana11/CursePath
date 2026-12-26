import type { SkinId } from './skins';

export type GameStatus = 'loading' | 'title' | 'shop' | 'playing' | 'paused' | 'gameover';

export type LaneIndex = -1 | 0 | 1;

export type ObstacleKind =
  | 'low_barrier'
  | 'overhead_pipe'
  | 'dumpster'
  | 'cursed_pillar'
  | 'gap_hazard';

export type PowerUpKind = 'magnet' | 'shield' | 'double_energy';

export type PlayerAction = 'run' | 'jump' | 'slide' | 'stumble' | 'dead';

export type ControlAction = 'left' | 'right' | 'jump' | 'slide' | 'surge' | 'pause';

export interface ActivePowerUps {
  magnet: number;
  shield: number;
  doubleEnergy: number;
}

export interface HudEventBanner {
  id: number;
  text: string;
  tone: 'violet' | 'cyan' | 'crimson';
}

export interface HudSnapshot {
  status: GameStatus;
  score: number;
  distance: number;
  energy: number;
  highScore: number;
  totalEnergy: number;
  multiplier: number;
  speed: number;
  speedRatio: number;
  surgeCharge: number; // 0 - 100
  surgeActive: boolean;
  surgeTimeLeft: number; // 0 - 1 normalized
  threatProximity: number; // 0 (far) - 1 (right behind player)
  powerUps: ActivePowerUps;
  streak: number;
  muted: boolean;
  newBest: boolean;
  loadProgress: number; // 0 - 100
  lastEvent: HudEventBanner | null;
  unlockedSkins: SkinId[];
  equippedSkin: SkinId;
  previewSkin: SkinId;
  purchaseFlashId: number;
}

export interface PersistedProgress {
  highScore: number;
  totalEnergy: number;
  runsPlayed: number;
  muted: boolean;
  unlockedSkins: SkinId[];
  equippedSkin: SkinId;
}
