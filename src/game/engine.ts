import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AudioEngine } from './audio';
import { InputController } from './controls';
import { getSkinById, isValidSkinId, type SkinId } from './skins';
import type {
  ActivePowerUps,
  ControlAction,
  GameStatus,
  HudEventBanner,
  HudSnapshot,
  LaneIndex,
  ObstacleKind,
  PersistedProgress,
  PowerUpKind,
} from './types';

const STORAGE_KEY = 'curse_path_progress_v1';

const LANE_X: Record<LaneIndex, number> = {
  [-1]: -2.15,
  [0]: 0,
  [1]: 2.15,
};

const SEGMENT_LENGTH = 16;
const SEGMENT_COUNT = 10;
const BASE_SPEED = 16.5;
const MAX_SPEED = 36;
const SURGE_SPEED_BONUS = 10.5;
const GRAVITY = 42;
const JUMP_VELOCITY = 14.6;
const SLIDE_DURATION = 0.68;
const SURGE_DURATION = 6.5;
const POWERUP_DURATION = 9.0;

interface ObstacleEntity {
  id: number;
  kind: ObstacleKind;
  lane: LaneIndex;
  mesh: THREE.Group;
  z: number;
  halfW: number;
  halfD: number;
  minY: number;
  maxY: number;
  smashed: boolean;
  smashVel: THREE.Vector3;
  smashSpin: THREE.Vector3;
}

interface OrbEntity {
  mesh: THREE.Object3D;
  lane: LaneIndex;
  baseY: number;
  x: number;
  y: number;
  z: number;
  collected: boolean;
  phase: number;
}

interface ModelTemplates {
  orb: THREE.Group | null;
  barrier: THREE.Group | null;
  overhead: THREE.Group | null;
  blocker: THREE.Group | null;
  shield: THREE.Group | null;
  magnet: THREE.Group | null;
  wallProp: THREE.Group | null;
  runner: THREE.Group | null;
  title3d: THREE.Group | null;
  skins: Record<SkinId, THREE.Group | null>;
  shopPedestal: THREE.Group | null;
  shopLock: THREE.Group | null;
}

interface PowerUpEntity {
  kind: PowerUpKind;
  mesh: THREE.Group;
  lane: LaneIndex;
  x: number;
  y: number;
  z: number;
  collected: boolean;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface AlleySegment {
  group: THREE.Group;
  z: number;
  lampGlows: THREE.Mesh[];
  sigilMesh: THREE.Mesh | null;
}

interface RunnerRig {
  root: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  cloakTail: THREE.Object3D;
  shieldAura: THREE.Mesh;
  magnetRing: THREE.Mesh;
  surgeAura: THREE.Mesh;
  shadowBlob: THREE.Mesh;
  light: THREE.PointLight;
}

interface ShadowEntityRig {
  root: THREE.Group;
  core: THREE.Mesh;
  tendrils: THREE.Mesh[];
  eyeLeft: THREE.Mesh;
  eyeRight: THREE.Mesh;
  light: THREE.PointLight;
}

export class CursePathEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;
  private readonly audio: AudioEngine;
  private readonly controls: InputController;

  // Three.js core
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private fog: THREE.FogExp2;
  private resizeObserver: ResizeObserver | null = null;

  // Shared materials & textures
  private groundTex: THREE.Texture | null = null;
  private wallTex: THREE.Texture | null = null;
  private skyTex: THREE.Texture | null = null;
  private sigilTex: THREE.CanvasTexture;
  private models: ModelTemplates = {
    orb: null,
    barrier: null,
    overhead: null,
    blocker: null,
    shield: null,
    magnet: null,
    wallProp: null,
    runner: null,
    title3d: null,
    skins: {
      default: null,
      wraith: null,
      'crimson-ronin': null,
      'eclipse-sovereign': null,
    },
    shopPedestal: null,
    shopLock: null,
  };
  private titleGroup: THREE.Group | null = null;
  private titleLight: THREE.PointLight | null = null;
  private skyPlane: THREE.Mesh | null = null;

  // Interactive 3D Shop Stage (reuses the single WebGL context for 60 FPS mobile!)
  private shopStageGroup: THREE.Group | null = null;
  private shopTurnTable: THREE.Group | null = null;
  private shopPreviewContainer: THREE.Group | null = null;
  private shopLockMesh: THREE.Group | null = null;
  private shopKeyLight: THREE.PointLight | null = null;
  private shopRimLight: THREE.PointLight | null = null;
  private shopFlashLight: THREE.PointLight | null = null;
  private shopPreviewSkin: SkinId = 'default';
  private shopYaw = 0;
  private shopAutoRotate = true;
  private shopFlashIntensity = 0;
  private purchaseFlashId = 0;

  private parallaxX = 0;
  private parallaxY = 0;
  private lampLightA!: THREE.PointLight;
  private lampLightB!: THREE.PointLight;

  // Shared geometries & materials for pooled/fast spawning
  private sharedGeo!: {
    orb: THREE.OctahedronGeometry;
    barrierMain: THREE.BoxGeometry;
    barrierLeg: THREE.BoxGeometry;
    barrierStrip: THREE.BoxGeometry;
    pipeCross: THREE.CylinderGeometry;
    pipePost: THREE.CylinderGeometry;
    banner: THREE.PlaneGeometry;
    dumpsterBody: THREE.BoxGeometry;
    dumpsterLid: THREE.BoxGeometry;
    pillarMain: THREE.BoxGeometry;
    pillarRing: THREE.TorusGeometry;
    gapPlane: THREE.PlaneGeometry;
    gapRim: THREE.BoxGeometry;
    particle: THREE.BoxGeometry;
  };

  private sharedMat!: {
    orbCore: THREE.MeshStandardMaterial;
    darkMetal: THREE.MeshStandardMaterial;
    dumpster: THREE.MeshStandardMaterial;
    cursedStone: THREE.MeshStandardMaterial;
    warningCrimson: THREE.MeshStandardMaterial;
    violetGlow: THREE.MeshStandardMaterial;
    cyanGlow: THREE.MeshStandardMaterial;
    bannerMat: THREE.MeshStandardMaterial;
    gapVoid: THREE.MeshBasicMaterial;
  };

  // World collections
  private segments: AlleySegment[] = [];
  private obstacles: ObstacleEntity[] = [];
  private orbs: OrbEntity[] = [];
  private powerUps: PowerUpEntity[] = [];
  private particles: BurstParticle[] = [];
  private rainLines!: THREE.LineSegments;
  private rainPositions!: Float32Array;
  private runner!: RunnerRig;
  private shadowEntity!: ShadowEntityRig;

  // Simulation state
  private status: GameStatus = 'loading';
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private elapsed = 0;
  private nextEntityId = 1;
  private loadProgress = 0;

  // Player kinematics
  private lane: LaneIndex = 0;
  private targetX = 0;
  private playerX = 0;
  private playerY = 0;
  private playerVy = 0;
  private isJumping = false;
  private slideTimer = 0;
  private invulnerableTimer = 0;
  private stridePhase = 0;
  private lastStepSide = 0;
  private cameraTilt = 0;
  private cameraShake = 0;
  private queuedAction: { action: ControlAction; expiresAt: number } | null = null;

  // Gameplay progression
  private speed = BASE_SPEED;
  private distance = 0;
  private score = 0;
  private energy = 0;
  private streak = 0;
  private streakTimer = 0;
  private surgeCharge = 0;
  private surgeActive = false;
  private surgeTimer = 0;
  private threatProximity = 0.08; // 0 = far, 1 = lethal catch
  private powerUpsActive: ActivePowerUps = { magnet: 0, shield: 0, doubleEnergy: 0 };
  private spawnCursorZ = -26;
  private nextPowerUpDist = 110;
  private lastEvent: HudEventBanner | null = null;
  private eventSeq = 1;
  private newBest = false;

  // Persistence & HUD throttling
  private progress: PersistedProgress;
  private lastHudEmitMs = 0;
  private disposed = false;

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.progress = this.loadProgressFromStorage();
    this.audio = new AudioEngine(this.progress.muted);

    // Renderer configured for crisp 60 FPS mobile WebGL
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    // Scene & Camera
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070511);
    this.fog = new THREE.FogExp2(0x090716, 0.0235);
    this.scene.fog = this.fog;

    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(64, aspect, 0.1, 140);
    this.camera.position.set(0, 3.45, 6.2);
    this.camera.lookAt(0, 1.45, -16);

    this.sigilTex = this.createCurseSigilTexture();
    this.initSharedAssets();
    this.initLighting();

    this.controls = new InputController({
      target: container,
      onAction: (action) => this.handleInput(action),
      onFirstInteraction: () => this.audio.unlock(),
    });
    this.controls.attach();

    this.bindResize();
    this.emitHud(true);
    void this.loadWorldAssets();
  }

  // ---------------------------------------------------------------------------
  // Public Lifecycle & Actions (called by React UI)
  // ---------------------------------------------------------------------------

  public unlockAudio(): void {
    this.audio.unlock();
  }

  public startNewRun(): void {
    this.audio.unlock();
    this.audio.playUiTap();
    this.setShopStageVisible(false);
    this.resetRunState();
    this.status = 'playing';
    if (this.titleGroup) this.titleGroup.visible = false;
    if (this.titleLight) this.titleLight.intensity = 0;
    this.emitHud(true);
  }

  public openShop(): void {
    if (this.status !== 'title' && this.status !== 'gameover') return;
    this.audio.unlock();
    this.audio.playUiTap();
    this.clearDynamicEntities();
    this.energy = 0;
    this.status = 'shop';
    this.shopPreviewSkin = this.progress.equippedSkin;
    this.shopYaw = 0;
    this.shopAutoRotate = true;
    this.setShopStageVisible(true);
    this.refreshShopPreviewMesh();
    this.emitHud(true);
  }

  public closeShop(): void {
    if (this.status !== 'shop') return;
    this.audio.playUiTap();
    this.setShopStageVisible(false);
    this.resetPlayerPose();
    this.status = 'title';
    if (this.titleGroup) this.titleGroup.visible = true;
    this.emitHud(true);
  }

  public selectPreviewSkin(skinId: SkinId): void {
    if (this.shopPreviewSkin === skinId) return;
    this.audio.unlock();
    this.audio.playUiTap();
    this.shopPreviewSkin = skinId;
    this.shopYaw = 0;
    this.shopAutoRotate = true;
    this.refreshShopPreviewMesh();
    this.emitHud(true);
  }

  public rotateShopPreview(deltaRadians: number): void {
    if (this.status !== 'shop') return;
    this.shopAutoRotate = false;
    this.shopYaw += deltaRadians;
  }

  public resumeShopAutoRotate(): void {
    this.shopAutoRotate = true;
  }

  public purchaseSkin(skinId: SkinId): boolean {
    this.audio.unlock();
    const def = getSkinById(skinId);

    // Guard against double-spending or negative balances
    if (this.progress.unlockedSkins.includes(skinId)) {
      return this.equipSkin(skinId);
    }
    if (def.price < 0 || this.progress.totalEnergy < def.price) {
      this.audio.playInsufficientFunds();
      return false;
    }

    this.progress.totalEnergy = Math.max(0, this.progress.totalEnergy - def.price);
    this.progress.unlockedSkins = [...this.progress.unlockedSkins, skinId];
    this.progress.equippedSkin = skinId;
    this.saveProgressToStorage();

    this.applyRunnerSkin(skinId);
    this.shopPreviewSkin = skinId;
    this.purchaseFlashId += 1;
    this.shopFlashIntensity = 24;
    this.refreshShopPreviewMesh();
    this.spawnBurst(0, 1.45, 0, def.auraHex, 28);
    this.audio.playPurchaseSuccess();
    this.emitHud(true);
    return true;
  }

  public equipSkin(skinId: SkinId): boolean {
    this.audio.unlock();
    if (!this.progress.unlockedSkins.includes(skinId)) {
      this.audio.playInsufficientFunds();
      return false;
    }
    this.progress.equippedSkin = skinId;
    this.saveProgressToStorage();
    this.applyRunnerSkin(skinId);
    this.shopPreviewSkin = skinId;
    this.refreshShopPreviewMesh();
    this.audio.playEquipSkin();
    this.emitHud(true);
    return true;
  }

  public pauseGame(): void {
    if (this.status !== 'playing') return;
    this.audio.playUiTap();
    this.status = 'paused';
    this.audio.setPlaybackState({
      playing: false,
      intensity: 0.1,
      surgeActive: false,
      threatProximity: 0,
    });
    this.emitHud(true);
  }

  public resumeGame(): void {
    if (this.status !== 'paused') return;
    this.audio.unlock();
    this.audio.playUiTap();
    this.status = 'playing';
    this.lastFrameMs = performance.now();
    this.emitHud(true);
  }

  public returnToTitle(): void {
    this.audio.playUiTap();
    this.setShopStageVisible(false);
    this.clearDynamicEntities();
    this.resetPlayerPose();
    this.energy = 0;
    this.status = 'title';
    if (this.titleGroup) this.titleGroup.visible = true;
    this.audio.setPlaybackState({
      playing: false,
      intensity: 0,
      surgeActive: false,
      threatProximity: 0,
    });
    this.emitHud(true);
  }

  public triggerCurseSurge(): void {
    if (this.status !== 'playing') return;
    if (this.surgeActive || this.surgeCharge < 100) return;

    this.surgeActive = true;
    this.surgeTimer = SURGE_DURATION;
    this.surgeCharge = 100;
    this.threatProximity = Math.max(0.05, this.threatProximity - 0.55);
    this.cameraShake = 0.45;
    this.audio.playSurgeActivate();
    this.spawnBurst(this.playerX, this.playerY + 1.1, 0, 0xb44cff, 18);
    this.pushBanner('CURSE SURGE UNLEASHED!', 'violet');
    this.emitHud(true);
  }

  public toggleMute(): void {
    this.audio.unlock();
    const muted = this.audio.toggleMute();
    this.progress.muted = muted;
    this.saveProgressToStorage();
    if (!muted) {
      this.audio.playUiTap();
    }
    this.emitHud(true);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.controls.detach();
    this.audio.dispose();
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  // ---------------------------------------------------------------------------
  // Asset Loading & World Construction
  // ---------------------------------------------------------------------------

  private async loadWorldAssets(): Promise<void> {
    const texLoader = new THREE.TextureLoader();
    const gltfLoader = new GLTFLoader();

    const loadTex = (url: string, progressWeight: number): Promise<THREE.Texture | null> =>
      new Promise((resolve) => {
        texLoader.load(
          url,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            this.loadProgress = Math.min(96, this.loadProgress + progressWeight);
            this.emitHud(true);
            resolve(tex);
          },
          undefined,
          () => {
            this.loadProgress = Math.min(96, this.loadProgress + progressWeight);
            this.emitHud(true);
            resolve(null);
          }
        );
      });

    const loadGlb = (url: string, progressWeight: number): Promise<THREE.Group | null> =>
      new Promise((resolve) => {
        gltfLoader.load(
          url,
          (gltf) => {
            this.loadProgress = Math.min(96, this.loadProgress + progressWeight);
            this.emitHud(true);
            resolve(gltf.scene);
          },
          undefined,
          () => {
            this.loadProgress = Math.min(96, this.loadProgress + progressWeight);
            this.emitHud(true);
            resolve(null);
          }
        );
      });

    const [
      ground,
      wall,
      sky,
      orbModel,
      barrierModel,
      overheadModel,
      blockerModel,
      shieldModel,
      magnetModel,
      wallPropModel,
      runnerModel,
      title3dModel,
      wraithModel,
      roninModel,
      sovereignModel,
      pedestalModel,
      lockModel,
    ] = await Promise.all([
      loadTex('/assets/alley-ground.png', 7),
      loadTex('/assets/alley-wall.png', 7),
      loadTex('/assets/alley-sky.png', 7),
      loadGlb('/assets/models/curse-orb.glb', 5),
      loadGlb('/assets/models/alley-barrier.glb', 5),
      loadGlb('/assets/models/alley-overhead.glb', 5),
      loadGlb('/assets/models/alley-blocker.glb', 5),
      loadGlb('/assets/models/powerup-shield.glb', 5),
      loadGlb('/assets/models/powerup-magnet.glb', 5),
      loadGlb('/assets/models/alley-wall-prop.glb', 6),
      loadGlb('/assets/models/runner.glb', 6),
      loadGlb('/assets/models/curse-path-title.glb', 6),
      loadGlb('/assets/models/skin-1-wraith.glb', 6),
      loadGlb('/assets/models/skin-2-crimson-ronin.glb', 6),
      loadGlb('/assets/models/skin-3-eclipse-sovereign.glb', 7),
      loadGlb('/assets/models/shop-pedestal.glb', 5),
      loadGlb('/assets/models/shop-lock-emblem.glb', 4),
    ]);

    if (this.disposed) return;

    this.models = {
      orb: orbModel,
      barrier: barrierModel,
      overhead: overheadModel,
      blocker: blockerModel,
      shield: shieldModel,
      magnet: magnetModel,
      wallProp: wallPropModel,
      runner: runnerModel,
      title3d: title3dModel,
      skins: {
        default: runnerModel,
        wraith: wraithModel,
        'crimson-ronin': roninModel,
        'eclipse-sovereign': sovereignModel,
      },
      shopPedestal: pedestalModel,
      shopLock: lockModel,
    };

    if (ground) {
      ground.wrapS = THREE.RepeatWrapping;
      ground.wrapT = THREE.RepeatWrapping;
      ground.repeat.set(2.2, 4.2);
      ground.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.groundTex = ground;
    }

    if (wall) {
      wall.wrapS = THREE.RepeatWrapping;
      wall.wrapT = THREE.RepeatWrapping;
      wall.repeat.set(2.4, 2.2);
      wall.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.wallTex = wall;
    }

    if (sky) {
      this.skyTex = sky;
    }

    this.buildSkyBackdrop();
    this.buildAlleySegments();
    this.buildRainSystem();
    this.runner = this.buildHoodedRunner();
    this.scene.add(this.runner.root);

    this.shadowEntity = this.buildShadowEntity();
    this.scene.add(this.shadowEntity.root);

    this.build3DTitleMark();
    this.buildShopStage();
    this.shopPreviewSkin = this.progress.equippedSkin;

    this.loadProgress = 100;
    this.status = 'title';
    this.emitHud(true);

    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private initSharedAssets(): void {
    this.sharedGeo = {
      orb: new THREE.OctahedronGeometry(0.32, 1),
      barrierMain: new THREE.BoxGeometry(1.75, 0.72, 0.32),
      barrierLeg: new THREE.BoxGeometry(0.16, 0.85, 0.34),
      barrierStrip: new THREE.BoxGeometry(1.78, 0.14, 0.35),
      pipeCross: new THREE.CylinderGeometry(0.22, 0.22, 2.05, 10),
      pipePost: new THREE.CylinderGeometry(0.11, 0.13, 3.6, 8),
      banner: new THREE.PlaneGeometry(1.85, 0.95),
      dumpsterBody: new THREE.BoxGeometry(1.72, 1.55, 2.55),
      dumpsterLid: new THREE.BoxGeometry(1.8, 0.18, 2.62),
      pillarMain: new THREE.BoxGeometry(1.25, 3.6, 1.25),
      pillarRing: new THREE.TorusGeometry(0.86, 0.08, 8, 20),
      gapPlane: new THREE.PlaneGeometry(1.85, 2.6),
      gapRim: new THREE.BoxGeometry(1.95, 0.14, 0.18),
      particle: new THREE.BoxGeometry(0.12, 0.12, 0.12),
    };

    this.sharedMat = {
      orbCore: new THREE.MeshStandardMaterial({
        color: 0xd8a8ff,
        emissive: 0x9b30ff,
        emissiveIntensity: 2.1,
        roughness: 0.15,
        metalness: 0.25,
      }),
      darkMetal: new THREE.MeshStandardMaterial({
        color: 0x262936,
        roughness: 0.42,
        metalness: 0.72,
      }),
      dumpster: new THREE.MeshStandardMaterial({
        color: 0x1e2b2f,
        roughness: 0.52,
        metalness: 0.45,
      }),
      cursedStone: new THREE.MeshStandardMaterial({
        color: 0x1c1728,
        roughness: 0.65,
        metalness: 0.2,
      }),
      warningCrimson: new THREE.MeshStandardMaterial({
        color: 0xff2c55,
        emissive: 0xd9103c,
        emissiveIntensity: 1.8,
        roughness: 0.25,
      }),
      violetGlow: new THREE.MeshStandardMaterial({
        color: 0xc06cff,
        emissive: 0x8f24ff,
        emissiveIntensity: 2.0,
        roughness: 0.2,
      }),
      cyanGlow: new THREE.MeshStandardMaterial({
        color: 0x52f7ff,
        emissive: 0x00d9ff,
        emissiveIntensity: 1.9,
        roughness: 0.2,
      }),
      bannerMat: new THREE.MeshStandardMaterial({
        color: 0x260c1f,
        emissive: 0x590b28,
        emissiveIntensity: 0.9,
        roughness: 0.8,
        side: THREE.DoubleSide,
      }),
      gapVoid: new THREE.MeshBasicMaterial({
        color: 0x06010d,
      }),
    };
  }

  private initLighting(): void {
    const hemi = new THREE.HemisphereLight(0x5d72b8, 0x120d1d, 0.92);
    this.scene.add(hemi);

    const moon = new THREE.DirectionalLight(0x95adff, 0.85);
    moon.position.set(8, 22, 12);
    this.scene.add(moon);

    // Two dynamic recycled streetlamp lights that leapfrog down the alley
    this.lampLightA = new THREE.PointLight(0xb25cff, 14, 24, 1.6);
    this.lampLightA.position.set(-3.4, 5.2, -12);
    this.scene.add(this.lampLightA);

    this.lampLightB = new THREE.PointLight(0xff9b4a, 11, 22, 1.7);
    this.lampLightB.position.set(3.4, 5.2, -32);
    this.scene.add(this.lampLightB);
  }

  private build3DTitleMark(): void {
    if (!this.models.title3d) return;
    const holder = new THREE.Group();
    const mesh = this.models.title3d.clone(true);
    // Scale & position the grounded 3D Blender CURSE PATH sculpture right in the alley!
    mesh.scale.setScalar(0.56);
    holder.add(mesh);
    holder.position.set(0, 2.25, -2.6);

    const light = new THREE.PointLight(0xb24dff, 10, 14, 1.4);
    light.position.set(0, 0.9, 1.8);
    holder.add(light);

    this.scene.add(holder);
    this.titleGroup = holder;
    this.titleLight = light;
  }

  private buildShopStage(): void {
    const stage = new THREE.Group();
    stage.visible = false;

    const turnTable = new THREE.Group();
    stage.add(turnTable);

    // Rain-wet stone & glowing rune display pedestal (base Y=0, standing top Y=0.38)
    if (this.models.shopPedestal) {
      turnTable.add(this.models.shopPedestal.clone(true));
    } else {
      const fallbackPed = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.35, 0.38, 24),
        this.sharedMat.cursedStone
      );
      fallbackPed.position.y = 0.19;
      turnTable.add(fallbackPed);
    }

    // Container for the currently previewed character skin standing flush on the pedestal dais
    const previewContainer = new THREE.Group();
    previewContainer.position.set(0, 0.38, 0);
    // Skins face -Z by default; rotate PI so they face +Z toward the Shop camera!
    previewContainer.rotation.y = Math.PI;
    turnTable.add(previewContainer);

    // Floating 3D dark-metal arcane lock emblem (shown when previewing locked skins)
    const lockHolder = new THREE.Group();
    if (this.models.shopLock) {
      const lm = this.models.shopLock.clone(true);
      lm.scale.setScalar(0.72);
      lockHolder.add(lm);
    }
    lockHolder.position.set(0, 1.55, 1.12);
    lockHolder.visible = false;
    stage.add(lockHolder);

    // Subtle reflective obsidian studio floor beneath the pedestal
    const studioFloor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 32),
      new THREE.MeshStandardMaterial({
        map: this.groundTex ?? undefined,
        color: 0x35314d,
        roughness: 0.22,
        metalness: 0.28,
      })
    );
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.position.y = -0.01;
    stage.add(studioFloor);

    // Dedicated dramatic 3-point studio lighting for high-poly skin inspection
    const keyLight = new THREE.PointLight(0xd8e2ff, 18, 16, 1.3);
    keyLight.position.set(2.2, 3.6, 3.4);
    stage.add(keyLight);

    const rimLight = new THREE.PointLight(0xa44dff, 22, 16, 1.3);
    rimLight.position.set(-2.4, 3.0, -2.6);
    stage.add(rimLight);

    const flashLight = new THREE.PointLight(0xffd25e, 0, 14, 1.2);
    flashLight.position.set(0, 2.0, 2.2);
    stage.add(flashLight);

    this.scene.add(stage);
    this.shopStageGroup = stage;
    this.shopTurnTable = turnTable;
    this.shopPreviewContainer = previewContainer;
    this.shopLockMesh = lockHolder;
    this.shopKeyLight = keyLight;
    this.shopRimLight = rimLight;
    this.shopFlashLight = flashLight;
  }

  private setShopStageVisible(visible: boolean): void {
    if (this.shopStageGroup) this.shopStageGroup.visible = visible;
    for (const seg of this.segments) {
      seg.group.visible = !visible;
    }
    if (this.runner) this.runner.root.visible = !visible;
    if (this.shadowEntity) this.shadowEntity.root.visible = !visible;
    if (this.titleGroup) this.titleGroup.visible = !visible && this.status === 'title';
    if (this.skyPlane) this.skyPlane.visible = !visible;
  }

  private refreshShopPreviewMesh(): void {
    if (!this.shopPreviewContainer) return;
    while (this.shopPreviewContainer.children.length > 0) {
      this.shopPreviewContainer.remove(this.shopPreviewContainer.children[0]);
    }

    const template = this.models.skins[this.shopPreviewSkin] ?? this.models.runner;
    if (template) {
      this.shopPreviewContainer.add(template.clone(true));
    }

    const def = getSkinById(this.shopPreviewSkin);
    if (this.shopRimLight) {
      this.shopRimLight.color.setHex(def.auraHex);
    }
    if (this.shopKeyLight) {
      this.shopKeyLight.intensity = 18;
    }
    if (this.shopLockMesh) {
      const locked = !this.progress.unlockedSkins.includes(this.shopPreviewSkin);
      this.shopLockMesh.visible = locked;
    }
  }

  private buildSkyBackdrop(): void {
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTex ?? undefined,
      color: this.skyTex ? 0xbcb0e8 : 0x130e24,
      fog: false,
      depthWrite: false,
    });
    const skyPlane = new THREE.Mesh(new THREE.PlaneGeometry(118, 66), skyMat);
    skyPlane.position.set(0, 21, -118);
    this.scene.add(skyPlane);
    this.skyPlane = skyPlane;
  }

  private buildAlleySegments(): void {
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.groundTex ?? undefined,
      color: this.groundTex ? 0x9aa3ba : 0x1b1e29,
      roughness: 0.24,
      metalness: 0.22,
    });

    const wallMat = new THREE.MeshStandardMaterial({
      map: this.wallTex ?? undefined,
      color: this.wallTex ? 0x7b8094 : 0x1a1824,
      roughness: 0.74,
      metalness: 0.1,
    });

    const curbMat = new THREE.MeshStandardMaterial({
      color: 0x252836,
      roughness: 0.42,
      metalness: 0.2,
    });

    const windowGlowMat = new THREE.MeshBasicMaterial({
      color: 0x3b2a58,
    });

    const amberWindowMat = new THREE.MeshBasicMaterial({
      color: 0x6b4528,
    });

    const cableMat = new THREE.MeshBasicMaterial({
      color: 0x09080f,
    });

    const sigilMat = new THREE.MeshBasicMaterial({
      map: this.sigilTex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const roadGeo = new THREE.PlaneGeometry(7.8, SEGMENT_LENGTH);
    const curbGeo = new THREE.BoxGeometry(0.6, 0.36, SEGMENT_LENGTH);
    const wallGeo = new THREE.BoxGeometry(1.4, 15.5, SEGMENT_LENGTH);
    const corniceGeo = new THREE.BoxGeometry(1.75, 0.45, SEGMENT_LENGTH);
    const laneLineGeo = new THREE.PlaneGeometry(0.06, SEGMENT_LENGTH);
    const laneLineMat = new THREE.MeshBasicMaterial({
      color: 0x45356e,
      transparent: true,
      opacity: 0.28,
    });

    for (let i = 0; i < SEGMENT_COUNT; i += 1) {
      const group = new THREE.Group();
      const z = -i * SEGMENT_LENGTH;
      group.position.z = z;

      // Wet cobblestone road
      const road = new THREE.Mesh(roadGeo, roadMat);
      road.rotation.x = -Math.PI / 2;
      group.add(road);

      // Subtle glowing wet lane seam guides so mobile players read the 3 lanes effortlessly
      for (const seamX of [-1.08, 1.08]) {
        const seam = new THREE.Mesh(laneLineGeo, laneLineMat);
        seam.rotation.x = -Math.PI / 2;
        seam.position.set(seamX, 0.015, 0);
        group.add(seam);
      }

      // Left & right raised curbs
      for (const side of [-1, 1]) {
        const curb = new THREE.Mesh(curbGeo, curbMat);
        curb.position.set(side * 3.9, 0.18, 0);
        group.add(curb);

        // Towering brick building walls
        const wallHeightOffset = (i % 3) * 1.1;
        const wall = new THREE.Mesh(wallGeo, wallMat);
        wall.position.set(side * 4.85, 7.6 + wallHeightOffset * 0.3, 0);
        group.add(wall);

        const cornice = new THREE.Mesh(corniceGeo, curbMat);
        cornice.position.set(side * 4.72, 11.2 + (i % 2) * 1.6, 0);
        group.add(cornice);

        // Recessed dim urban windows
        for (let w = 0; w < 2; w += 1) {
          const win = new THREE.Mesh(
            new THREE.PlaneGeometry(1.1, 1.75),
            (i + w + (side > 0 ? 1 : 0)) % 3 === 0 ? amberWindowMat : windowGlowMat
          );
          win.position.set(side * 4.13, 5.8 + w * 3.2, -3.5 + w * 6.5);
          win.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
          group.add(win);
        }
      }

      // Flickering alley streetlamps / iron lanterns + Blender modular brick wall prop
      const lampGlows: THREE.Mesh[] = [];
      const lampSide = i % 2 === 0 ? -1 : 1;

      if (this.models.wallProp) {
        // Place modular Blender brick facade with vintage streetlamp, barred window, drainpipe & sigil!
        const leftProp = this.models.wallProp.clone(true);
        leftProp.position.set(-4.12, 0, i % 2 === 0 ? -2.0 : 2.0);
        group.add(leftProp);

        const rightProp = this.models.wallProp.clone(true);
        rightProp.position.set(4.12, 0, i % 2 === 0 ? 2.0 : -2.0);
        rightProp.rotation.y = Math.PI;
        group.add(rightProp);
      } else {
        const bracket = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.1), this.sharedMat.darkMetal);
        bracket.position.set(lampSide * 3.65, 5.2, 0);
        group.add(bracket);

        const lanternColor = i % 3 === 0 ? 0xffb36b : 0xb366ff;
        const lanternMat = new THREE.MeshBasicMaterial({ color: lanternColor });
        const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.48, 0.32), lanternMat);
        lantern.position.set(lampSide * 3.15, 4.92, 0);
        group.add(lantern);
        lampGlows.push(lantern);
      }

      // Hanging overhead power cable sagging across alley
      const cableCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-4.2, 7.8, -2.5),
        new THREE.Vector3(0, 6.75 - (i % 2) * 0.4, -2.0),
        new THREE.Vector3(4.2, 8.1, -1.5),
      ]);
      const cable = new THREE.Mesh(new THREE.TubeGeometry(cableCurve, 10, 0.035, 4, false), cableMat);
      group.add(cable);

      // Glowing Cursed Sigil etched onto brick walls on alternating segments
      let sigilMesh: THREE.Mesh | null = null;
      if (i % 2 === 1) {
        const sigilSide = i % 4 === 1 ? -1 : 1;
        sigilMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), sigilMat.clone());
        sigilMesh.position.set(sigilSide * 4.12, 2.35, 2.2);
        sigilMesh.rotation.y = sigilSide > 0 ? -Math.PI / 2 : Math.PI / 2;
        group.add(sigilMesh);
      }

      this.scene.add(group);
      this.segments.push({ group, z, lampGlows, sigilMesh });
    }
  }

  private buildRainSystem(): void {
    const dropCount = 300;
    this.rainPositions = new Float32Array(dropCount * 6);
    for (let i = 0; i < dropCount; i += 1) {
      const x = (Math.random() - 0.5) * 11;
      const y = Math.random() * 11;
      const z = -Math.random() * 48 + 6;
      const base = i * 6;
      this.rainPositions[base] = x;
      this.rainPositions[base + 1] = y;
      this.rainPositions[base + 2] = z;
      this.rainPositions[base + 3] = x - 0.06;
      this.rainPositions[base + 4] = y - 0.55;
      this.rainPositions[base + 5] = z + 0.12;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x8fa8e8,
      transparent: true,
      opacity: 0.28,
    });
    this.rainLines = new THREE.LineSegments(geo, mat);
    this.scene.add(this.rainLines);
  }

  private buildHoodedRunner(): RunnerRig {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    // Shadow Shield energy sphere
    const shieldAura = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.18, 1),
      new THREE.MeshBasicMaterial({
        color: 0x3ef5ff,
        wireframe: true,
        transparent: true,
        opacity: 0.45,
      })
    );
    shieldAura.position.y = 1.05;
    shieldAura.visible = false;
    root.add(shieldAura);

    // Magnet Orbit Ring
    const magnetRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.92, 0.055, 8, 24),
      new THREE.MeshBasicMaterial({
        color: 0xff2b6a,
        transparent: true,
        opacity: 0.75,
      })
    );
    magnetRing.rotation.x = Math.PI / 2;
    magnetRing.position.y = 0.95;
    magnetRing.visible = false;
    root.add(magnetRing);

    // Curse Surge Aura
    const surgeAura = new THREE.Mesh(
      new THREE.ConeGeometry(1.05, 2.3, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xb64eff,
        transparent: true,
        opacity: 0.32,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    surgeAura.position.y = 1.15;
    surgeAura.visible = false;
    root.add(surgeAura);

    // Grounded soft blob shadow
    const shadowBlob = new THREE.Mesh(
      new THREE.CircleGeometry(0.58, 16),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.55,
      })
    );
    shadowBlob.rotation.x = -Math.PI / 2;
    shadowBlob.position.y = 0.025;
    root.add(shadowBlob);

    // Runner aura light illuminating wet cobblestones
    const light = new THREE.PointLight(0x9b4dff, 4.5, 9, 1.5);
    light.position.set(0, 1.4, -0.4);
    root.add(light);

    const placeholder = new THREE.Object3D();
    const rig: RunnerRig = {
      root,
      body,
      leftArm: placeholder,
      rightArm: placeholder,
      leftLeg: placeholder,
      rightLeg: placeholder,
      cloakTail: placeholder,
      shieldAura,
      magnetRing,
      surgeAura,
      shadowBlob,
      light,
    };

    this.runner = rig;
    this.applyRunnerSkin(this.progress.equippedSkin);
    return rig;
  }

  private applyRunnerSkin(skinId: SkinId): void {
    if (!this.runner) return;
    const { body } = this.runner;

    // Clear previous skin meshes cleanly
    while (body.children.length > 0) {
      body.remove(body.children[0]);
    }

    const template = this.models.skins[skinId] ?? this.models.runner;
    const glbRunner = template ? template.clone(true) : null;
    const glbLeftArm = glbRunner?.getObjectByName('Runner_LeftArm') ?? null;
    const glbRightArm = glbRunner?.getObjectByName('Runner_RightArm') ?? null;
    const glbLeftLeg = glbRunner?.getObjectByName('Runner_LeftLeg') ?? null;
    const glbRightLeg = glbRunner?.getObjectByName('Runner_RightLeg') ?? null;
    const glbCloakTail = glbRunner?.getObjectByName('Runner_CloakTail') ?? null;

    if (glbRunner && glbLeftArm && glbRightArm && glbLeftLeg && glbRightLeg && glbCloakTail) {
      body.add(glbRunner);
      this.runner.leftArm = glbLeftArm;
      this.runner.rightArm = glbRightArm;
      this.runner.leftLeg = glbLeftLeg;
      this.runner.rightLeg = glbRightLeg;
      this.runner.cloakTail = glbCloakTail;
      return;
    }

    // Fallback procedural hooded runner if GLBs are unavailable
    const cloakMat = new THREE.MeshStandardMaterial({
      color: 0x151424,
      roughness: 0.72,
      metalness: 0.18,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: getSkinById(skinId).auraHex,
      emissive: getSkinById(skinId).auraHex,
      emissiveIntensity: 1.4,
      roughness: 0.3,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: 0x0d0e17,
      roughness: 0.8,
    });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.92, 8), cloakMat);
    torso.position.y = 1.15;
    body.add(torso);
    const spineTrim = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 0.08), trimMat);
    spineTrim.position.set(0, 1.15, 0.31);
    body.add(spineTrim);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.52, 8), cloakMat);
    hood.position.set(0, 1.82, -0.02);
    hood.rotation.x = -0.18;
    body.add(hood);

    const cloakTail = new THREE.Group();
    cloakTail.position.set(0, 1.38, 0.24);
    const capeMesh = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.95, 0.07), cloakMat);
    capeMesh.position.set(0, -0.45, 0.08);
    capeMesh.rotation.x = 0.25;
    cloakTail.add(capeMesh);
    body.add(cloakTail);

    const makeLimb = (w: number, h: number, mat: THREE.Material, x: number, y: number): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), mat);
      mesh.position.y = -h / 2;
      pivot.add(mesh);
      return pivot;
    };

    const leftArm = makeLimb(0.15, 0.65, cloakMat, -0.36, 1.46);
    const rightArm = makeLimb(0.15, 0.65, cloakMat, 0.36, 1.46);
    const leftLeg = makeLimb(0.18, 0.76, pantsMat, -0.16, 0.76);
    const rightLeg = makeLimb(0.18, 0.76, pantsMat, 0.16, 0.76);
    body.add(leftArm, rightArm, leftLeg, rightLeg);

    this.runner.leftArm = leftArm;
    this.runner.rightArm = rightArm;
    this.runner.leftLeg = leftLeg;
    this.runner.rightLeg = rightLeg;
    this.runner.cloakTail = cloakTail;
  }

  private buildShadowEntity(): ShadowEntityRig {
    const root = new THREE.Group();
    root.position.set(0, 1.7, 7.2);

    const shadowMat = new THREE.MeshStandardMaterial({
      color: 0x05020a,
      emissive: 0x290418,
      emissiveIntensity: 0.9,
      roughness: 0.9,
    });

    const core = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 1), shadowMat);
    root.add(core);

    const tendrils: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i += 1) {
      const t = new THREE.Mesh(new THREE.ConeGeometry(0.32, 2.2, 6), shadowMat);
      const angle = (i / 6) * Math.PI * 2;
      t.position.set(Math.cos(angle) * 0.85, Math.sin(angle) * 0.45, -0.35);
      t.rotation.x = -Math.PI / 2.4;
      root.add(t);
      tendrils.push(t);
    }

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff1e4d });
    const eyeLeft = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), eyeMat);
    eyeLeft.position.set(-0.32, 0.28, -0.95);
    const eyeRight = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), eyeMat);
    eyeRight.position.set(0.32, 0.28, -0.95);
    root.add(eyeLeft, eyeRight);

    const light = new THREE.PointLight(0xff1e4d, 7, 10, 1.6);
    light.position.set(0, 0.5, -1.0);
    root.add(light);

    return { root, core, tendrils, eyeLeft, eyeRight, light };
  }

  private createCurseSigilTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    const cx = 128;
    const cy = 128;

    // Outer arcane glow ring
    const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, 118);
    grad.addColorStop(0, 'rgba(180, 68, 255, 0.55)');
    grad.addColorStop(0.55, 'rgba(255, 34, 92, 0.28)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = '#c86bff';
    ctx.lineWidth = 4;
    ctx.shadowColor = '#b44cff';
    ctx.shadowBlur = 14;

    ctx.beginPath();
    ctx.arc(cx, cy, 86, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 62, 0, Math.PI * 2);
    ctx.stroke();

    // Inner rune triangle & diamond
    ctx.strokeStyle = '#ff3870';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (let i = 0; i <= 3; i += 1) {
      const a = (i * Math.PI * 2) / 3 - Math.PI / 2;
      const x = cx + Math.cos(a) * 82;
      const y = cy + Math.sin(a) * 82;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.strokeStyle = '#4ff4ff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 42);
    ctx.lineTo(cx + 32, cy);
    ctx.lineTo(cx, cy + 42);
    ctx.lineTo(cx - 32, cy);
    ctx.closePath();
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // ---------------------------------------------------------------------------
  // Procedural Chunk & Entity Spawning
  // ---------------------------------------------------------------------------

  private spawnWave(zStart: number): number {
    // Choose a pattern template that ALWAYS guarantees at least one clean navigable route
    const difficulty = Math.min(1, this.distance / 1400);
    const roll = Math.random();
    const lanes: LaneIndex[] = [-1, 0, 1];

    // Helper to pick distinct random lanes
    const shuffled = [...lanes].sort(() => Math.random() - 0.5);

    if (roll < 0.22) {
      // Pattern 1: Single full blocker + guiding orb line in adjacent lane
      const blocked = shuffled[0];
      const safe = shuffled[1];
      this.createObstacle(Math.random() < 0.55 ? 'dumpster' : 'cursed_pillar', blocked, zStart);
      this.spawnOrbLine(safe, zStart + 4, 5, 2.3, 1.0);
      return 15.5;
    }

    if (roll < 0.44) {
      // Pattern 2: Double full blocker funneling into single clear lane with rich orb streak
      const openLane = shuffled[0];
      for (const ln of lanes) {
        if (ln !== openLane) {
          this.createObstacle(Math.random() < 0.5 ? 'dumpster' : 'cursed_pillar', ln, zStart);
        }
      }
      this.spawnOrbLine(openLane, zStart + 3.5, 5, 2.2, 1.0);
      return 16.5;
    }

    if (roll < 0.64) {
      // Pattern 3: Low barrier(s) with Curse Energy jump arc right over!
      const count = difficulty > 0.35 && Math.random() < 0.5 ? 3 : Math.random() < 0.5 ? 2 : 1;
      const arcLane = shuffled[0];
      for (let i = 0; i < count; i += 1) {
        this.createObstacle('low_barrier', shuffled[i], zStart);
      }
      this.spawnOrbJumpArc(arcLane, zStart);
      return 15;
    }

    if (roll < 0.82) {
      // Pattern 4: Overhead pipe / cursed scaffolding banner (Slide under!) with low orb guide
      const count = difficulty > 0.3 && Math.random() < 0.55 ? 3 : 2;
      const slideLane = shuffled[0];
      for (let i = 0; i < count; i += 1) {
        this.createObstacle('overhead_pipe', shuffled[i], zStart);
      }
      this.spawnOrbLine(slideLane, zStart + 2.6, 4, 1.8, 0.55);
      return 15.5;
    }

    if (roll < 0.92) {
      // Pattern 5: Crumbling cursed alley fissure (jump over) + side blocker
      const gapLane = shuffled[0];
      this.createObstacle('gap_hazard', gapLane, zStart);
      this.createObstacle('cursed_pillar', shuffled[1], zStart - 1.5);
      this.spawnOrbJumpArc(gapLane, zStart);
      return 16;
    }

    // Pattern 6: Slalom weave — staggered blockers encouraging fast left-right dodging
    const l1 = shuffled[0];
    const l2 = shuffled[1];
    this.createObstacle('cursed_pillar', l1, zStart);
    this.createObstacle('dumpster', l2, zStart - 8.5);
    this.spawnOrbLine(shuffled[2], zStart + 1.5, 3, 2.2, 1.0);
    this.spawnOrbLine(l1, zStart - 6.5, 3, 2.2, 1.0);
    return 22;
  }

  private createObstacle(kind: ObstacleKind, lane: LaneIndex, z: number): void {
    const group = new THREE.Group();
    const x = LANE_X[lane];
    group.position.set(x, 0, z);

    let halfW = 0.78;
    let halfD = 0.65;
    let minY = 0;
    let maxY = 1.6;

    if (kind === 'low_barrier') {
      if (this.models.barrier) {
        group.add(this.models.barrier.clone(true));
      } else {
        const board = new THREE.Mesh(this.sharedGeo.barrierMain, this.sharedMat.darkMetal);
        board.position.y = 0.62;
        const strip = new THREE.Mesh(this.sharedGeo.barrierStrip, this.sharedMat.warningCrimson);
        strip.position.y = 0.78;
        const legL = new THREE.Mesh(this.sharedGeo.barrierLeg, this.sharedMat.darkMetal);
        legL.position.set(-0.72, 0.42, 0);
        const legR = new THREE.Mesh(this.sharedGeo.barrierLeg, this.sharedMat.darkMetal);
        legR.position.set(0.72, 0.42, 0);
        group.add(board, strip, legL, legR);
      }
      halfW = 0.82;
      halfD = 0.36;
      minY = 0;
      maxY = 0.92;
    } else if (kind === 'overhead_pipe') {
      if (this.models.overhead) {
        group.add(this.models.overhead.clone(true));
      } else {
        const postL = new THREE.Mesh(this.sharedGeo.pipePost, this.sharedMat.darkMetal);
        postL.position.set(-0.96, 1.8, 0);
        const postR = new THREE.Mesh(this.sharedGeo.pipePost, this.sharedMat.darkMetal);
        postR.position.set(0.96, 1.8, 0);

        const pipe = new THREE.Mesh(this.sharedGeo.pipeCross, this.sharedMat.darkMetal);
        pipe.rotation.z = Math.PI / 2;
        pipe.position.y = 2.15;

        const banner = new THREE.Mesh(this.sharedGeo.banner, this.sharedMat.bannerMat);
        banner.position.set(0, 1.66, 0.06);

        const glowStrip = new THREE.Mesh(
          new THREE.BoxGeometry(1.9, 0.1, 0.14),
          this.sharedMat.warningCrimson
        );
        glowStrip.position.set(0, 1.18, 0.08);

        group.add(postL, postR, pipe, banner, glowStrip);
      }
      halfW = 0.86;
      halfD = 0.42;
      minY = 1.12; // Player sliding height (~0.75) clears cleanly underneath!
      maxY = 3.1;
    } else if (kind === 'dumpster') {
      if (this.models.blocker) {
        group.add(this.models.blocker.clone(true));
      } else {
        const body = new THREE.Mesh(this.sharedGeo.dumpsterBody, this.sharedMat.dumpster);
        body.position.y = 0.78;
        const lid = new THREE.Mesh(this.sharedGeo.dumpsterLid, this.sharedMat.darkMetal);
        lid.position.y = 1.62;
        lid.rotation.x = 0.07;
        const accent = new THREE.Mesh(
          new THREE.BoxGeometry(1.76, 0.12, 0.12),
          this.sharedMat.warningCrimson
        );
        accent.position.set(0, 1.25, 1.28);
        group.add(body, lid, accent);
      }
      halfW = 0.82;
      halfD = 1.22;
      minY = 0;
      maxY = 2.0;
    } else if (kind === 'cursed_pillar') {
      const col = new THREE.Mesh(this.sharedGeo.pillarMain, this.sharedMat.cursedStone);
      col.position.y = 1.8;
      const ring1 = new THREE.Mesh(this.sharedGeo.pillarRing, this.sharedMat.violetGlow);
      ring1.rotation.x = Math.PI / 2;
      ring1.position.y = 1.1;
      const ring2 = new THREE.Mesh(this.sharedGeo.pillarRing, this.sharedMat.warningCrimson);
      ring2.rotation.x = Math.PI / 2;
      ring2.position.y = 2.25;
      group.add(col, ring1, ring2);
      halfW = 0.66;
      halfD = 0.66;
      minY = 0;
      maxY = 3.6;
    } else if (kind === 'gap_hazard') {
      const voidMesh = new THREE.Mesh(this.sharedGeo.gapPlane, this.sharedMat.gapVoid);
      voidMesh.rotation.x = -Math.PI / 2;
      voidMesh.position.y = 0.03;

      const rimFront = new THREE.Mesh(this.sharedGeo.gapRim, this.sharedMat.violetGlow);
      rimFront.position.set(0, 0.07, 1.3);
      const rimBack = new THREE.Mesh(this.sharedGeo.gapRim, this.sharedMat.violetGlow);
      rimBack.position.set(0, 0.07, -1.3);

      group.add(voidMesh, rimFront, rimBack);
      halfW = 0.85;
      halfD = 1.15;
      minY = -0.2;
      maxY = 0.42; // Any jump clears it!
    }

    this.scene.add(group);
    this.obstacles.push({
      id: this.nextEntityId++,
      kind,
      lane,
      mesh: group,
      z,
      halfW,
      halfD,
      minY,
      maxY,
      smashed: false,
      smashVel: new THREE.Vector3(),
      smashSpin: new THREE.Vector3(),
    });
  }

  private spawnOrbLine(lane: LaneIndex, zStart: number, count: number, spacing: number, y: number): void {
    const x = LANE_X[lane];
    for (let i = 0; i < count; i += 1) {
      const z = zStart - i * spacing;
      this.createOrb(lane, x, y, z, i * 0.45);
    }
  }

  private spawnOrbJumpArc(lane: LaneIndex, zCenter: number): void {
    const x = LANE_X[lane];
    const offsets = [-3.6, -1.8, 0, 1.8, 3.6];
    const heights = [1.05, 2.2, 2.8, 2.2, 1.05];
    offsets.forEach((dz, idx) => {
      this.createOrb(lane, x, heights[idx], zCenter + dz, idx * 0.4);
    });
  }

  private createOrb(lane: LaneIndex, x: number, y: number, z: number, phase: number): void {
    const mesh: THREE.Object3D = this.models.orb
      ? this.models.orb.clone(true)
      : new THREE.Mesh(this.sharedGeo.orb, this.sharedMat.orbCore);
    if (this.models.orb) {
      mesh.scale.setScalar(0.92);
    }
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.orbs.push({
      mesh,
      lane,
      baseY: y,
      x,
      y,
      z,
      collected: false,
      phase,
    });
  }

  private spawnPowerUp(lane: LaneIndex, z: number): void {
    const kinds: PowerUpKind[] = ['magnet', 'shield', 'double_energy'];
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const x = LANE_X[lane];
    const y = 1.35;

    const group = new THREE.Group();
    group.position.set(x, y, z);

    const color = kind === 'shield' ? 0x3ef5ff : kind === 'magnet' ? 0xff2b6a : 0xc26eff;

    if (kind === 'shield' && this.models.shield) {
      const m = this.models.shield.clone(true);
      m.scale.setScalar(1.05);
      group.add(m);
    } else if (kind === 'magnet' && this.models.magnet) {
      const m = this.models.magnet.clone(true);
      m.scale.setScalar(1.08);
      group.add(m);
    } else if (kind === 'double_energy' && this.models.orb) {
      const m = this.models.orb.clone(true);
      m.scale.setScalar(1.38);
      group.add(m);
    } else {
      const mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 2.0,
        roughness: 0.2,
      });

      const core = new THREE.Mesh(
        kind === 'shield'
          ? new THREE.IcosahedronGeometry(0.42, 0)
          : kind === 'magnet'
            ? new THREE.TorusGeometry(0.36, 0.12, 8, 16, Math.PI * 1.45)
            : new THREE.OctahedronGeometry(0.42, 0),
        mat
      );
      group.add(core);
    }

    // Subtle vertical beacon beam so player spots power-ups far down the foggy alley
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.28, 3.6, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    beam.position.y = 0.6;
    group.add(beam);

    this.scene.add(group);
    this.powerUps.push({
      kind,
      mesh: group,
      lane,
      x,
      y,
      z,
      collected: false,
    });
  }

  private spawnBurst(x: number, y: number, z: number, color: number, count: number): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
    for (let i = 0; i < count; i += 1) {
      const mesh = new THREE.Mesh(this.sharedGeo.particle, mat);
      mesh.position.set(x, y, z);
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.4 + Math.random() * 5.2;
      const vel = new THREE.Vector3(
        Math.cos(angle) * speed,
        1.5 + Math.random() * 4.5,
        Math.sin(angle) * speed + 2
      );
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.28,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Input Handling
  // ---------------------------------------------------------------------------

  private handleInput(action: ControlAction): void {
    if (action === 'pause') {
      if (this.status === 'playing') this.pauseGame();
      else if (this.status === 'paused') this.resumeGame();
      else if (this.status === 'shop') this.closeShop();
      return;
    }

    if (this.status !== 'playing') return;

    if (action === 'surge') {
      this.triggerCurseSurge();
      return;
    }

    // Immediate execution or brief 140ms buffer if mid-air jump requested
    if (action === 'jump' && this.isJumping && this.playerY > 0.45) {
      this.queuedAction = { action: 'jump', expiresAt: performance.now() + 160 };
      return;
    }

    this.executeMovementAction(action);
  }

  private executeMovementAction(action: ControlAction): void {
    if (action === 'left') {
      if (this.lane > -1) {
        this.lane = (this.lane - 1) as LaneIndex;
        this.targetX = LANE_X[this.lane];
        this.cameraTilt = 0.085;
        this.audio.playLaneSwitch(-1);
      } else {
        // Scraping the wet brick alley wall causes a light stumble!
        this.triggerStumble('WALL SCRAPE!');
      }
    } else if (action === 'right') {
      if (this.lane < 1) {
        this.lane = (this.lane + 1) as LaneIndex;
        this.targetX = LANE_X[this.lane];
        this.cameraTilt = -0.085;
        this.audio.playLaneSwitch(1);
      } else {
        this.triggerStumble('WALL SCRAPE!');
      }
    } else if (action === 'jump') {
      if (!this.isJumping) {
        this.isJumping = true;
        this.slideTimer = 0;
        this.playerVy = JUMP_VELOCITY;
        this.audio.playJump();
      }
    } else if (action === 'slide') {
      if (this.isJumping) {
        // Fast-fall slam straight into slide (classic Temple Run feel!)
        this.playerVy = Math.min(this.playerVy, -22);
      }
      this.slideTimer = SLIDE_DURATION;
      this.audio.playSlide();
    }
  }

  // ---------------------------------------------------------------------------
  // Core Loop & Physics Update
  // ---------------------------------------------------------------------------

  private readonly loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    // Clamped delta time prevents physics tunneling on tab switch or frame spikes
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    this.elapsed += dt;

    if (this.status === 'title' || this.status === 'gameover') {
      this.updateTitleBackdrop(dt);
    } else if (this.status === 'shop') {
      this.updateShopShowcase(dt);
    } else if (this.status === 'playing') {
      this.updateGameplay(dt, nowMs);
    }

    this.renderer.render(this.scene, this.camera);
  };

  private updateShopShowcase(dt: number): void {
    this.updateRain(dt, 2.4);
    this.updateParticles(dt);

    const aspect = this.camera.aspect || 1;
    const isPortrait = aspect < 0.85;
    // Frame the pedestal & skin slightly above vertical center on mobile so bottom drawer cards never overlap!
    const targetCamZ = isPortrait ? 5.25 : 4.25;
    const targetCamY = isPortrait ? 1.88 : 1.72;
    const targetLookY = isPortrait ? 0.72 : 1.12;

    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, isPortrait ? 48 : 44, dt * 6);
    this.camera.updateProjectionMatrix();
    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, 0, dt * 7);
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, targetCamY, dt * 7);
    this.camera.position.z = THREE.MathUtils.lerp(this.camera.position.z, targetCamZ, dt * 7);
    this.camera.lookAt(0, targetLookY, 0);

    if (this.shopAutoRotate) {
      this.shopYaw += dt * 0.58;
    }

    if (this.shopTurnTable) {
      this.shopTurnTable.rotation.y = THREE.MathUtils.lerp(
        this.shopTurnTable.rotation.y,
        this.shopYaw,
        Math.min(1, dt * 12)
      );
    }

    // Subtle heroic idle breathing & cloak sway on the previewed skin
    if (this.shopPreviewContainer) {
      this.shopPreviewContainer.position.y = 0.38 + Math.sin(this.elapsed * 2.4) * 0.015;
      const cape = this.shopPreviewContainer.getObjectByName('Runner_CloakTail');
      if (cape) {
        cape.rotation.x = 0.08 + Math.sin(this.elapsed * 2.8) * 0.07;
      }
    }

    // Hovering arcane 3D lock crest when previewing locked skins
    if (this.shopLockMesh && this.shopLockMesh.visible) {
      this.shopLockMesh.position.y = 1.52 + Math.sin(this.elapsed * 3.2) * 0.07;
      this.shopLockMesh.rotation.y = Math.sin(this.elapsed * 1.4) * 0.28;
    }

    // Emissive celebration flash decay on purchase
    if (this.shopFlashLight) {
      this.shopFlashIntensity = Math.max(0, this.shopFlashIntensity - dt * 36);
      this.shopFlashLight.intensity = this.shopFlashIntensity;
    }

    // Deep midnight shop atmosphere
    this.fog.color.lerp(new THREE.Color(0x070512), dt * 4);
  }

  private updateTitleBackdrop(dt: number): void {
    const idleSpeed = this.status === 'title' ? 7.5 : 1.4;
    this.scrollAlley(idleSpeed * dt);
    this.updateRain(dt, idleSpeed);
    this.animateFlickeringLamps();
    this.updateParticles(dt);

    // Subtle atmospheric camera parallax & centered grounded 3D CURSE PATH title on Title screen
    if (this.status === 'title') {
      const aspect = this.camera.aspect || 1;
      const isPortrait = aspect < 0.85;
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, isPortrait ? 66 : 60, dt * 3);
      this.camera.updateProjectionMatrix();

      // Keep horizontal camera sway tight on narrow portrait phones so 3D CURSE PATH stays dead-center!
      const swayAmp = isPortrait ? 0.14 : 0.42;
      const parallaxAmp = isPortrait ? 0.12 : 0.50;
      const camX = Math.sin(this.elapsed * 0.45) * swayAmp + this.parallaxX * parallaxAmp;
      const camY = 3.15 + this.parallaxY * (isPortrait ? 0.10 : 0.22);
      this.camera.position.set(camX, camY, 6.2);
      this.camera.lookAt(camX * 0.35, 2.25, -16);

      if (this.titleGroup) {
        this.titleGroup.visible = true;
        // Scale cleanly so CURSE PATH sits dead-center with comfortable margins on mobile & desktop
        const targetScale = isPortrait ? 0.62 : 0.96;
        const s = THREE.MathUtils.lerp(this.titleGroup.scale.x, targetScale, dt * 4);
        this.titleGroup.scale.setScalar(s);
        this.titleGroup.position.set(
          camX * 0.18,
          (isPortrait ? 2.45 : 2.38) + Math.sin(this.elapsed * 1.8) * 0.06,
          -2.4
        );
        this.titleGroup.rotation.y = THREE.MathUtils.lerp(
          this.titleGroup.rotation.y,
          (isPortrait ? 0.04 : 0.14) * this.parallaxX + Math.sin(this.elapsed * 0.55) * 0.04,
          dt * 4
        );
        this.titleGroup.rotation.x = THREE.MathUtils.lerp(
          this.titleGroup.rotation.x,
          -this.parallaxY * (isPortrait ? 0.03 : 0.06),
          dt * 4
        );
      }
      if (this.titleLight) {
        this.titleLight.intensity = 9.5 + Math.sin(this.elapsed * 3.4) * 2.2;
      }

      this.animateRunner(dt, 9.5);
      this.animateShadowEntity(dt, 6.6);
    } else if (this.titleGroup) {
      this.titleGroup.visible = false;
    }
  }

  private updateGameplay(dt: number, nowMs: number): void {
    // 1. Escalating run speed + Curse Surge boost
    const targetBaseSpeed = Math.min(MAX_SPEED, BASE_SPEED + this.distance * 0.0115);
    const activeTargetSpeed = targetBaseSpeed + (this.surgeActive ? SURGE_SPEED_BONUS : 0);
    this.speed = THREE.MathUtils.lerp(this.speed, activeTargetSpeed, dt * 2.8);
    const speedRatio = Math.max(0, Math.min(1, (this.speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED)));

    // 2. Power-up & Surge timers
    if (this.surgeActive) {
      this.surgeTimer -= dt;
      this.surgeCharge = Math.max(0, (this.surgeTimer / SURGE_DURATION) * 100);
      if (this.surgeTimer <= 0) {
        this.surgeActive = false;
        this.surgeTimer = 0;
        this.surgeCharge = 0;
        this.invulnerableTimer = Math.max(this.invulnerableTimer, 0.85);
      }
    }

    if (this.powerUpsActive.magnet > 0) this.powerUpsActive.magnet = Math.max(0, this.powerUpsActive.magnet - dt);
    if (this.powerUpsActive.shield > 0) this.powerUpsActive.shield = Math.max(0, this.powerUpsActive.shield - dt);
    if (this.powerUpsActive.doubleEnergy > 0) {
      this.powerUpsActive.doubleEnergy = Math.max(0, this.powerUpsActive.doubleEnergy - dt);
    }
    if (this.invulnerableTimer > 0) this.invulnerableTimer = Math.max(0, this.invulnerableTimer - dt);

    if (this.streakTimer > 0) {
      this.streakTimer -= dt;
      if (this.streakTimer <= 0) this.streak = 0;
    }

    // Shadow Entity gradually recedes if player runs cleanly
    this.threatProximity = Math.max(0.06, this.threatProximity - dt * 0.075);

    // 3. Player Kinematics
    this.playerX = THREE.MathUtils.lerp(this.playerX, this.targetX, Math.min(1, dt * 15));

    if (this.isJumping) {
      this.playerVy -= GRAVITY * dt;
      this.playerY += this.playerVy * dt;
      if (this.playerY <= 0) {
        this.playerY = 0;
        this.playerVy = 0;
        this.isJumping = false;
        // Consume buffered jump if player swiped just before touching down
        if (this.queuedAction && this.queuedAction.action === 'jump' && nowMs <= this.queuedAction.expiresAt) {
          this.queuedAction = null;
          this.executeMovementAction('jump');
        }
      }
    }

    if (this.slideTimer > 0) {
      this.slideTimer = Math.max(0, this.slideTimer - dt);
    }

    // 4. Advance World, Distance & Score
    const dz = this.speed * dt;
    this.distance += dz;
    const multiplier = this.getCurrentMultiplier();
    this.score += dz * 2.2 * multiplier;

    if (this.score > this.progress.highScore) {
      this.newBest = true;
    }

    this.scrollAlley(dz);
    this.updateRain(dt, this.speed);
    this.animateFlickeringLamps();

    // 5. Procedural Spawning Ahead
    this.spawnCursorZ += dz;
    while (this.spawnCursorZ > -108) {
      const waveLen = this.spawnWave(this.spawnCursorZ - 14);
      this.spawnCursorZ -= waveLen;

      if (this.distance >= this.nextPowerUpDist) {
        const lanes: LaneIndex[] = [-1, 0, 1];
        const lane = lanes[Math.floor(Math.random() * lanes.length)];
        this.spawnPowerUp(lane, this.spawnCursorZ - 4);
        this.nextPowerUpDist = this.distance + 135 + Math.random() * 85;
      }
    }

    // 6. Update Entities & Check Collisions
    this.updateObstacles(dt, dz);
    this.updateOrbs(dt, dz);
    this.updatePowerUps(dt, dz);
    this.updateParticles(dt);

    // 7. Animate Runner, Shadow Entity & Dynamic Camera
    this.animateRunner(dt, this.speed);
    const entityZ = THREE.MathUtils.lerp(7.6, 2.25, this.threatProximity);
    this.animateShadowEntity(dt, entityZ);
    this.updateCamera(dt, speedRatio);

    // 8. Feed Live Telemetry into Adaptive Audio Symphony
    this.audio.setPlaybackState({
      playing: true,
      intensity: speedRatio,
      surgeActive: this.surgeActive,
      threatProximity: this.threatProximity,
    });

    // 9. Throttled HUD Snapshot (~18Hz for ultra-low React overhead)
    if (nowMs - this.lastHudEmitMs > 55) {
      this.lastHudEmitMs = nowMs;
      this.emitHud(false);
    }
  }

  private updateObstacles(dt: number, dz: number): void {
    const playerMinY = this.playerY;
    const playerMaxY = this.playerY + (this.slideTimer > 0 ? 0.78 : 1.72);
    const playerHalfW = 0.34;
    const playerHalfD = 0.32;

    for (let i = this.obstacles.length - 1; i >= 0; i -= 1) {
      const obs = this.obstacles[i];
      obs.z += dz;

      if (obs.smashed) {
        obs.mesh.position.addScaledVector(obs.smashVel, dt);
        obs.mesh.rotation.x += obs.smashSpin.x * dt;
        obs.mesh.rotation.y += obs.smashSpin.y * dt;
        obs.mesh.rotation.z += obs.smashSpin.z * dt;
        obs.smashVel.y -= 28 * dt;
      } else {
        obs.mesh.position.z = obs.z;

        // AABB collision check against player at z = 0
        const obsX = LANE_X[obs.lane];
        const overlapZ = Math.abs(obs.z) < obs.halfD + playerHalfD;
        const overlapX = Math.abs(this.playerX - obsX) < obs.halfW + playerHalfW;
        const overlapY = playerMaxY > obs.minY && playerMinY < obs.maxY;

        if (overlapZ && overlapX && overlapY) {
          this.resolveObstacleHit(obs);
        }
      }

      if (obs.z > 14 || obs.mesh.position.y < -12) {
        this.scene.remove(obs.mesh);
        this.obstacles.splice(i, 1);
      }
    }
  }

  private resolveObstacleHit(obs: ObstacleEntity): void {
    // Curse Surge smashes obstacles right off the alley!
    if (this.surgeActive) {
      this.smashObstacle(obs, 0xb44cff);
      this.score += 150 * this.getCurrentMultiplier();
      this.cameraShake = 0.25;
      this.audio.playStumble();
      return;
    }

    if (this.invulnerableTimer > 0) return;

    // Shadow Shield absorbs impact cleanly
    if (this.powerUpsActive.shield > 0) {
      this.powerUpsActive.shield = 0;
      this.invulnerableTimer = 1.25;
      this.cameraShake = 0.4;
      this.smashObstacle(obs, 0x3ef5ff);
      this.audio.playStumble();
      this.pushBanner('SHADOW SHIELD ABSORBED HIT!', 'cyan');
      this.emitHud(true);
      return;
    }

    // Grazing a low barrier when the Shadow Entity is still far back causes a thrilling stumble!
    if (obs.kind === 'low_barrier' && this.threatProximity < 0.42) {
      this.smashObstacle(obs, 0xff2c55);
      this.triggerStumble('STUMBLED — IT DRAWS CLOSER!');
      return;
    }

    // Fatal collision -> Game Over!
    this.triggerGameOver();
  }

  private smashObstacle(obs: ObstacleEntity, burstColor: number): void {
    obs.smashed = true;
    const dirX = obs.mesh.position.x >= this.playerX ? 1 : -1;
    obs.smashVel.set(dirX * (8 + Math.random() * 5), 11 + Math.random() * 4, -6);
    obs.smashSpin.set(6, 8 * dirX, 5);
    this.spawnBurst(obs.mesh.position.x, 1.0, obs.z, burstColor, 14);
  }

  private triggerStumble(label: string): void {
    if (this.invulnerableTimer > 0) return;
    this.invulnerableTimer = 0.85;
    this.cameraShake = 0.35;
    this.speed = Math.max(BASE_SPEED * 0.85, this.speed * 0.78);
    this.threatProximity = Math.min(1, this.threatProximity + 0.56);
    this.audio.playStumble();

    if (this.threatProximity >= 0.96) {
      this.triggerGameOver();
      return;
    }

    this.pushBanner(label, 'crimson');
    this.emitHud(true);
  }

  private triggerGameOver(): void {
    this.status = 'gameover';
    this.cameraShake = 0.65;
    this.threatProximity = 1;
    this.audio.playCollision();
    this.audio.setPlaybackState({
      playing: false,
      intensity: 0,
      surgeActive: false,
      threatProximity: 0,
    });
    this.spawnBurst(this.playerX, this.playerY + 1.0, 0, 0xff2255, 24);

    // Persist High Score & Total Curse Energy to localStorage
    const finalScore = Math.floor(this.score);
    if (finalScore > this.progress.highScore) {
      this.progress.highScore = finalScore;
      this.newBest = true;
    }
    this.progress.totalEnergy += this.energy;
    this.progress.runsPlayed += 1;
    this.saveProgressToStorage();

    this.emitHud(true);
  }

  private updateOrbs(dt: number, dz: number): void {
    const magnetOn = this.powerUpsActive.magnet > 0 || this.surgeActive;
    const magnetRange = this.surgeActive ? 14.5 : 10.5;
    const airborne = this.isJumping || this.playerY > 0.05;
    // When airborne, count orbs passed through OR jumped over in the same lane (hurdle arcs & ground coins).
    const collectMinY = airborne ? -0.2 : Math.max(-0.2, this.playerY - 0.35);
    const collectMaxY = this.playerY + (this.slideTimer > 0 ? 1.25 : 2.25);

    for (let i = this.orbs.length - 1; i >= 0; i -= 1) {
      const orb = this.orbs[i];
      const prevZ = orb.z;
      orb.z += dz;

      if (magnetOn && orb.z > -magnetRange && orb.z < 2.2) {
        orb.x = THREE.MathUtils.lerp(orb.x, this.playerX, Math.min(1, dt * 13));
        orb.y = THREE.MathUtils.lerp(orb.y, this.playerY + 1.05, Math.min(1, dt * 13));
        orb.z = THREE.MathUtils.lerp(orb.z, 0, Math.min(1, dt * 9));
      } else {
        orb.y = orb.baseY + Math.sin(this.elapsed * 4.5 + orb.phase) * 0.14;
      }

      orb.mesh.position.set(orb.x, orb.y, orb.z);
      orb.mesh.rotation.y += dt * 3.4;
      orb.mesh.rotation.x += dt * 1.4;

      // Swept-Z & vertical-column pickup check (prevents high-speed tunneling and collects jumped-over orbs!)
      const crossedPlayerZ = prevZ <= 0.75 && orb.z >= -0.75;
      const closestZ = crossedPlayerZ ? 0 : Math.min(Math.abs(prevZ), Math.abs(orb.z));
      const inLaneX = Math.abs(orb.x - this.playerX) < 0.96;
      const inHeightY = orb.y >= collectMinY && orb.y <= collectMaxY;

      if (inLaneX && inHeightY && closestZ < 0.95) {
        const gain = this.powerUpsActive.doubleEnergy > 0 ? 2 : 1;
        this.energy += gain;
        this.score += 25 * gain * this.getCurrentMultiplier();
        this.streak += 1;
        this.streakTimer = 1.6;

        if (!this.surgeActive) {
          const prevCharge = this.surgeCharge;
          this.surgeCharge = Math.min(100, this.surgeCharge + 3.6 * gain);
          if (prevCharge < 100 && this.surgeCharge >= 100) {
            this.pushBanner('CURSE SURGE READY — DOUBLE TAP!', 'violet');
          }
        }

        this.audio.playEnergyPickup(this.streak - 1);
        this.spawnBurst(orb.x, orb.y, orb.z, 0xb85cff, 6);
        this.scene.remove(orb.mesh);
        this.orbs.splice(i, 1);
        continue;
      }

      if (orb.z > 10) {
        this.scene.remove(orb.mesh);
        this.orbs.splice(i, 1);
      }
    }
  }

  private updatePowerUps(dt: number, dz: number): void {
    const airborne = this.isJumping || this.playerY > 0.05;
    const collectMinY = airborne ? -0.2 : Math.max(-0.2, this.playerY - 0.35);
    const collectMaxY = this.playerY + (this.slideTimer > 0 ? 1.35 : 2.35);

    for (let i = this.powerUps.length - 1; i >= 0; i -= 1) {
      const pu = this.powerUps[i];
      const prevZ = pu.z;
      pu.z += dz;
      pu.mesh.position.set(pu.x, pu.y + Math.sin(this.elapsed * 3.8) * 0.18, pu.z);
      pu.mesh.rotation.y += dt * 2.5;

      const crossedPlayerZ = prevZ <= 0.85 && pu.z >= -0.85;
      const closestZ = crossedPlayerZ ? 0 : Math.min(Math.abs(prevZ), Math.abs(pu.z));
      const inLaneX = Math.abs(pu.x - this.playerX) < 1.05;
      const inHeightY = pu.y >= collectMinY && pu.y <= collectMaxY;

      if (inLaneX && inHeightY && closestZ < 1.05) {
        this.activatePowerUp(pu.kind);
        this.spawnBurst(
          pu.x,
          pu.y,
          pu.z,
          pu.kind === 'shield' ? 0x3ef5ff : pu.kind === 'magnet' ? 0xff2b6a : 0xc06cff,
          14
        );
        this.scene.remove(pu.mesh);
        this.powerUps.splice(i, 1);
        continue;
      }

      if (pu.z > 10) {
        this.scene.remove(pu.mesh);
        this.powerUps.splice(i, 1);
      }
    }
  }

  private activatePowerUp(kind: PowerUpKind): void {
    this.audio.playPowerUp(kind);
    if (kind === 'magnet') {
      this.powerUpsActive.magnet = POWERUP_DURATION;
      this.pushBanner('ENERGY MAGNET ACTIVE', 'crimson');
    } else if (kind === 'shield') {
      this.powerUpsActive.shield = POWERUP_DURATION + 3;
      this.pushBanner('SHADOW SHIELD ACTIVE', 'cyan');
    } else {
      this.powerUpsActive.doubleEnergy = POWERUP_DURATION;
      this.pushBanner('2X CURSE ENERGY', 'violet');
    }
    this.emitHud(true);
  }

  // ---------------------------------------------------------------------------
  // Animations & Atmosphere
  // ---------------------------------------------------------------------------

  private scrollAlley(dz: number): void {
    for (const seg of this.segments) {
      seg.z += dz;
      if (seg.z > SEGMENT_LENGTH) {
        seg.z -= SEGMENT_COUNT * SEGMENT_LENGTH;
      }
      seg.group.position.z = seg.z;
    }

    // Leapfrog the two point lights along the alley for rich wet reflections
    const lampOffset = ((this.distance * 0.85) % (SEGMENT_LENGTH * 2));
    this.lampLightA.position.z = -SEGMENT_LENGTH + lampOffset;
    this.lampLightB.position.z = -SEGMENT_LENGTH * 2 + lampOffset;
  }

  private animateFlickeringLamps(): void {
    const flickerA = 12 + Math.sin(this.elapsed * 19) * 1.5 + Math.sin(this.elapsed * 43) * 0.9;
    const flickerB = 10 + Math.cos(this.elapsed * 13) * 1.4;
    this.lampLightA.intensity = this.surgeActive ? flickerA * 1.45 : flickerA;
    this.lampLightB.intensity = flickerB;

    // Pulse wall cursed sigils
    const sigilPulse = 0.58 + Math.sin(this.elapsed * 3.1) * 0.25 + (this.surgeActive ? 0.2 : 0);
    for (const seg of this.segments) {
      if (seg.sigilMesh) {
        const mat = seg.sigilMesh.material as THREE.MeshBasicMaterial;
        mat.opacity = sigilPulse;
      }
    }
  }

  private updateRain(dt: number, worldSpeed: number): void {
    const pos = this.rainPositions;
    const count = pos.length / 6;
    const fallY = 17.5 * dt;
    const moveZ = (worldSpeed * 0.85 + 6) * dt;

    for (let i = 0; i < count; i += 1) {
      const idx = i * 6;
      pos[idx + 1] -= fallY;
      pos[idx + 2] += moveZ;

      if (pos[idx + 1] < 0 || pos[idx + 2] > 8) {
        pos[idx] = (Math.random() - 0.5) * 10.5;
        pos[idx + 1] = 8.5 + Math.random() * 4;
        pos[idx + 2] = -Math.random() * 48 + 4;
      }

      pos[idx + 3] = pos[idx] - 0.06;
      pos[idx + 4] = pos[idx + 1] - 0.58;
      pos[idx + 5] = pos[idx + 2] + 0.14;
    }

    const attr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  private animateRunner(dt: number, runSpeed: number): void {
    this.runner.root.position.set(this.playerX, this.playerY, 0);

    // Shadow blob stays pinned to ground and shrinks softly when jumping high
    this.runner.shadowBlob.position.y = -this.playerY + 0.025;
    const shadowScale = Math.max(0.35, 1 - this.playerY * 0.22);
    this.runner.shadowBlob.scale.setScalar(shadowScale);

    // Power-up visual auras
    this.runner.shieldAura.visible = this.powerUpsActive.shield > 0;
    if (this.runner.shieldAura.visible) {
      this.runner.shieldAura.rotation.y += dt * 1.8;
      this.runner.shieldAura.rotation.x += dt * 0.9;
    }

    this.runner.magnetRing.visible = this.powerUpsActive.magnet > 0;
    if (this.runner.magnetRing.visible) {
      this.runner.magnetRing.rotation.z += dt * 4.5;
      const pulse = 1 + Math.sin(this.elapsed * 8) * 0.12;
      this.runner.magnetRing.scale.setScalar(pulse);
    }

    this.runner.surgeAura.visible = this.surgeActive;
    if (this.runner.surgeAura.visible) {
      this.runner.surgeAura.rotation.y -= dt * 7;
      this.runner.light.color.setHex(0xc855ff);
      this.runner.light.intensity = 10.5;
    } else if (this.powerUpsActive.shield > 0) {
      this.runner.light.color.setHex(0x3ef5ff);
      this.runner.light.intensity = 6.5;
    } else {
      const equippedAura = getSkinById(this.progress.equippedSkin).auraHex;
      this.runner.light.color.setHex(equippedAura);
      this.runner.light.intensity = 4.6;
    }

    // Invulnerability flicker after shield break / stumble
    this.runner.body.visible =
      this.invulnerableTimer <= 0 || Math.floor(this.elapsed * 20) % 2 === 0;

    // Lean smoothly into lane transitions
    const lateralVel = this.targetX - this.playerX;
    this.runner.body.rotation.z = THREE.MathUtils.clamp(-lateralVel * 0.22, -0.35, 0.35);

    if (this.slideTimer > 0) {
      // Slick low power-slide pose
      this.runner.body.position.y = THREE.MathUtils.lerp(this.runner.body.position.y, -0.52, dt * 18);
      this.runner.body.rotation.x = THREE.MathUtils.lerp(this.runner.body.rotation.x, -0.82, dt * 18);
      this.runner.leftLeg.rotation.x = 0.55;
      this.runner.rightLeg.rotation.x = 0.25;
      this.runner.leftArm.rotation.x = -0.6;
      this.runner.rightArm.rotation.x = -0.3;
      this.runner.cloakTail.rotation.x = 0.7;
      return;
    }

    this.runner.body.position.y = THREE.MathUtils.lerp(this.runner.body.position.y, 0, dt * 14);
    this.runner.body.rotation.x = THREE.MathUtils.lerp(this.runner.body.rotation.x, 0.14, dt * 12);

    if (this.isJumping) {
      this.runner.leftLeg.rotation.x = -0.75;
      this.runner.rightLeg.rotation.x = 0.45;
      this.runner.leftArm.rotation.x = -1.1;
      this.runner.rightArm.rotation.x = -0.85;
      this.runner.cloakTail.rotation.x = 0.65;
      return;
    }

    // Sprinting stride cycle + synchronized cobblestone footstep SFX
    const strideFreq = 7.5 + runSpeed * 0.32;
    this.stridePhase += dt * strideFreq;
    const swing = Math.sin(this.stridePhase);

    this.runner.leftLeg.rotation.x = swing * 0.92;
    this.runner.rightLeg.rotation.x = -swing * 0.92;
    this.runner.leftArm.rotation.x = -swing * 0.85;
    this.runner.rightArm.rotation.x = swing * 0.85;
    this.runner.body.position.y = Math.abs(Math.cos(this.stridePhase)) * 0.09;
    this.runner.cloakTail.rotation.x = 0.25 + runSpeed * 0.015 + Math.sin(this.stridePhase * 2) * 0.12;

    if (this.status === 'playing') {
      const side = swing >= 0 ? 1 : -1;
      if (side !== this.lastStepSide) {
        this.lastStepSide = side;
        const speedRatio = Math.max(0, Math.min(1, (this.speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED)));
        this.audio.playFootstep(speedRatio);
      }
    }
  }

  private animateShadowEntity(dt: number, targetZ: number): void {
    const entity = this.shadowEntity;
    entity.root.position.x = THREE.MathUtils.lerp(entity.root.position.x, this.playerX * 0.82, dt * 4.5);
    entity.root.position.z = THREE.MathUtils.lerp(entity.root.position.z, targetZ, dt * 3.8);
    entity.root.position.y = 1.65 + Math.sin(this.elapsed * 3.5) * 0.28;

    entity.core.rotation.y += dt * 1.4;
    entity.core.rotation.x += dt * 0.7;

    entity.tendrils.forEach((t, idx) => {
      t.rotation.z = Math.sin(this.elapsed * 5 + idx * 1.1) * 0.38;
      t.scale.y = 0.85 + Math.sin(this.elapsed * 6.5 + idx) * 0.22;
    });

    const menace = 0.7 + this.threatProximity * 1.4;
    entity.light.intensity = 5 + this.threatProximity * 14;
    entity.eyeLeft.scale.setScalar(menace);
    entity.eyeRight.scale.setScalar(menace);
  }

  private updateCamera(dt: number, speedRatio: number): void {
    // Smooth FOV ramp with speed & Curse Surge
    const targetFov = 63 + speedRatio * 10 + (this.surgeActive ? 10 : 0);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, dt * 4.5);
    this.camera.updateProjectionMatrix();

    // Fog color intensifies to deep electric violet during Curse Surge
    const targetFogColor = this.surgeActive ? 0x1a0932 : 0x090716;
    this.fog.color.lerp(new THREE.Color(targetFogColor), dt * 3.5);

    this.cameraTilt = THREE.MathUtils.lerp(this.cameraTilt, 0, dt * 7);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.6);

    const shakeX = (Math.random() - 0.5) * this.cameraShake * 0.45;
    const shakeY = (Math.random() - 0.5) * this.cameraShake * 0.35;
    const slideDip = this.slideTimer > 0 ? -0.45 : 0;

    const targetCamX = this.playerX * 0.62 + shakeX;
    const targetCamY = 3.4 + this.playerY * 0.36 + slideDip + shakeY;

    this.camera.position.x = THREE.MathUtils.lerp(this.camera.position.x, targetCamX, dt * 10);
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, targetCamY, dt * 10);
    this.camera.position.z = 6.2;

    this.camera.lookAt(this.playerX * 0.44, 1.48 + this.playerY * 0.22 + slideDip * 0.5, -16);
    this.camera.rotation.z += this.cameraTilt;
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life += dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.y -= 14 * dt;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      p.mesh.scale.setScalar(alpha);
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // State Reset, Helpers & Persistence
  // ---------------------------------------------------------------------------

  private resetRunState(): void {
    this.clearDynamicEntities();
    this.resetPlayerPose();

    this.speed = BASE_SPEED;
    this.distance = 0;
    this.score = 0;
    this.energy = 0;
    this.streak = 0;
    this.streakTimer = 0;
    this.surgeCharge = 0;
    this.surgeActive = false;
    this.surgeTimer = 0;
    this.threatProximity = 0.22; // Entity looms visibly at start then fades back as you sprint!
    this.powerUpsActive = { magnet: 0, shield: 0, doubleEnergy: 0 };
    this.spawnCursorZ = -24;
    this.nextPowerUpDist = 115;
    this.lastEvent = null;
    this.newBest = false;

    // Seed initial alley waves immediately so road ahead looks alive from frame 1
    while (this.spawnCursorZ > -104) {
      const len = this.spawnWave(this.spawnCursorZ - 14);
      this.spawnCursorZ -= len;
    }

    this.lastFrameMs = performance.now();
  }

  private resetPlayerPose(): void {
    this.lane = 0;
    this.targetX = 0;
    this.playerX = 0;
    this.playerY = 0;
    this.playerVy = 0;
    this.isJumping = false;
    this.slideTimer = 0;
    this.invulnerableTimer = 0;
    this.cameraTilt = 0;
    this.cameraShake = 0;
    this.queuedAction = null;
  }

  private clearDynamicEntities(): void {
    for (const o of this.obstacles) this.scene.remove(o.mesh);
    for (const orb of this.orbs) this.scene.remove(orb.mesh);
    for (const pu of this.powerUps) this.scene.remove(pu.mesh);
    this.obstacles = [];
    this.orbs = [];
    this.powerUps = [];
  }

  private getCurrentMultiplier(): number {
    const streakTier = Math.min(4, Math.floor(this.streak / 10));
    const base = 1 + streakTier;
    const surgeBonus = this.surgeActive ? 2 : 0;
    return base + surgeBonus;
  }

  private pushBanner(text: string, tone: 'violet' | 'cyan' | 'crimson'): void {
    this.lastEvent = { id: this.eventSeq++, text, tone };
  }

  private emitHud(force: boolean): void {
    if (force) {
      this.lastHudEmitMs = performance.now();
    }
    const speedRatio = Math.max(0, Math.min(1, (this.speed - BASE_SPEED) / (MAX_SPEED - BASE_SPEED)));
    const liveRunEnergy = this.status === 'playing' || this.status === 'paused' ? this.energy : 0;
    this.onHudUpdate({
      status: this.status,
      score: Math.floor(this.score),
      distance: Math.floor(this.distance),
      energy: this.energy,
      highScore: Math.max(this.progress.highScore, Math.floor(this.score)),
      totalEnergy: this.progress.totalEnergy + liveRunEnergy,
      multiplier: this.getCurrentMultiplier(),
      speed: Math.round(this.speed * 10) / 10,
      speedRatio,
      surgeCharge: Math.round(this.surgeCharge),
      surgeActive: this.surgeActive,
      surgeTimeLeft: this.surgeActive ? Math.max(0, this.surgeTimer / SURGE_DURATION) : 0,
      threatProximity: this.threatProximity,
      powerUps: { ...this.powerUpsActive },
      streak: this.streak,
      muted: this.audio.isMuted(),
      newBest: this.newBest,
      loadProgress: this.loadProgress,
      lastEvent: this.lastEvent,
      unlockedSkins: [...this.progress.unlockedSkins],
      equippedSkin: this.progress.equippedSkin,
      previewSkin: this.shopPreviewSkin,
      purchaseFlashId: this.purchaseFlashId,
    });
  }

  private loadProgressFromStorage(): PersistedProgress {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedProgress>;
        const rawUnlocked = Array.isArray(parsed.unlockedSkins)
          ? parsed.unlockedSkins.filter(isValidSkinId)
          : [];
        const unlockedSet = new Set<SkinId>(['default', ...rawUnlocked]);
        const unlockedSkins = Array.from(unlockedSet);
        const equippedSkin =
          isValidSkinId(parsed.equippedSkin) && unlockedSet.has(parsed.equippedSkin)
            ? parsed.equippedSkin
            : 'default';

        return {
          highScore: typeof parsed.highScore === 'number' && parsed.highScore >= 0 ? parsed.highScore : 0,
          totalEnergy:
            typeof parsed.totalEnergy === 'number' && parsed.totalEnergy >= 0 ? parsed.totalEnergy : 0,
          runsPlayed:
            typeof parsed.runsPlayed === 'number' && parsed.runsPlayed >= 0 ? parsed.runsPlayed : 0,
          muted: Boolean(parsed.muted),
          unlockedSkins,
          equippedSkin,
        };
      }
    } catch {
      // Ignore storage quota or private-mode access errors
    }
    return {
      highScore: 0,
      totalEnergy: 0,
      runsPlayed: 0,
      muted: false,
      unlockedSkins: ['default'],
      equippedSkin: 'default',
    };
  }

  private saveProgressToStorage(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
    } catch {
      // Ignore storage errors gracefully
    }
  }

  private bindResize(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
  }

  private readonly handlePointerMove = (e: PointerEvent): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.parallaxX = (e.clientX / w - 0.5) * 2;
    this.parallaxY = (e.clientY / h - 0.5) * 2;
  };

  private readonly handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
  };

  private readonly handleWindowBlur = (): void => {
    if (this.status === 'playing') {
      this.pauseGame();
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden && this.status === 'playing') {
      this.pauseGame();
    }
  };
}
