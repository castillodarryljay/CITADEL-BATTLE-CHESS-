import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  DEFAULT_CUSTOMIZATION,
  getArenaTheme,
  getBoardTheme,
  getRingPalette,
} from '../game/themes';
import type {
  CustomizationSettings,
  GameSettings,
  GameVariant,
  MoveEventPayload,
  PieceColor,
  PieceOnSquare,
} from '../game/types';
import { soundEngine } from './audio';
import { BOARD_TOP_Y, createCourtyard, squareToWorld, type CourtyardResult } from './courtyard';
import { sharedModelLibrary, type LoadProgressInfo, type PieceInstance } from './modelLoader';
import { updateMountAnimation } from './proceduralMount';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import { BattleVFX } from './vfx';

interface CameraGoal {
  position: THREE.Vector3;
  target: THREE.Vector3;
  active: boolean;
}

interface ActiveSequence {
  kind: 'move' | 'battle';
  move: MoveEventPayload;
  elapsed: number;
  duration: number;
  skipped: boolean;
  attacker: PieceInstance | null;
  defender: PieceInstance | null;
  castleRook: PieceInstance | null;
  attackerStart: THREE.Vector3;
  attackerEnd: THREE.Vector3;
  defenderStart: THREE.Vector3;
  rookStart: THREE.Vector3;
  rookEnd: THREE.Vector3;
  stageFlags: {
    strike1: boolean;
    block1: boolean;
    strike2: boolean;
    hit: boolean;
    death: boolean;
    walkToTarget: boolean;
    cheer: boolean;
    spellFired: boolean;
  };
  battleSideDir: THREE.Vector3;
  onComplete: () => void;
}

export interface ControllerCallbacks {
  onSquareClick: (square: string) => void;
  onAnimatingChange: (animating: boolean, isBattle: boolean) => void;
  onLoadProgress: (info: LoadProgressInfo) => void;
  onLoadComplete: () => void;
  onLoadError: (message: string) => void;
}

const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class ChessSceneController {
  private container: HTMLElement;
  private callbacks: ControllerCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private textures: ProceduralTextureSet;
  private courtyard: CourtyardResult;
  private vfx: BattleVFX;
  private modelLib = sharedModelLibrary;
  private pieces = new Map<string, PieceInstance>(); // keyed by square
  private allPieces: PieceInstance[] = [];
  private lastBoardPieces: PieceOnSquare[] = [];
  private isSoftwareGl: boolean;
  private settings: GameSettings;
  private customization: CustomizationSettings = { ...DEFAULT_CUSTOMIZATION };
  private gameVariant: GameVariant = 'standard';
  private titleMode = true;
  private disposed = false;
  private modelsReady = false;
  private frameId = 0;
  private lastTime = performance.now();
  private totalElapsed = 0;
  private timeScale = 1;
  private hitstopTimer = 0;
  private shakeTrauma = 0;
  private emberTimer = 0;
  private cameraGoal: CameraGoal = {
    position: new THREE.Vector3(0, 9.2, 11.4),
    target: new THREE.Vector3(0, 0.4, 0),
    active: false,
  };
  private currentFacingColor: PieceColor = 'w';
  private activeSeq: ActiveSequence | null = null;
  private preBattleCamPos: THREE.Vector3 | null = null;
  private preBattleCamTarget: THREE.Vector3 | null = null;
  private pendingBoardSync: PieceOnSquare[] | null = null;
  private selectedSquare: string | null = null;
  private legalTargets = new Map<string, { isCapture: boolean }>();
  private lastMoveSquares: [string, string] | null = null;
  private checkSquare: string | null = null;
  private premoveSquares: [string, string] | null = null;
  private hintSquares: [string, string] | null = null;
  private markedSquares = new Set<string>();
  private spellOrb: THREE.Mesh;
  private spellOrbLight: THREE.PointLight;
  private pointerDownPos = { x: 0, y: 0 };
  private pointerMoved = false;
  private activePointers = new Set<number>();
  private landingBounceMap = new Map<string, number>();
  private lastAspect = 16 / 9;
  private resizeObserver: ResizeObserver;
  private onOrientationChange = () => {
    window.setTimeout(() => this.handleResize(true), 120);
  };
  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    callbacks: ControllerCallbacks,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.settings = { ...initialSettings };
    this.isSoftwareGl = detectSoftwareGl();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyQualityToRenderer();

    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2d1f26);
    this.scene.fog = new THREE.FogExp2(0x462c2d, 0.019);

    // Subtle RoomEnvironment reflection map (kept low so stone & armies never wash out)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.28;
    pmrem.dispose();

    this.lastAspect = width / Math.max(1, height);
    this.camera = new THREE.PerspectiveCamera(42, this.lastAspect, 0.1, 160);
    this.camera.position.set(0, 9.6, 12.2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.4, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 21.5;
    this.controls.minPolarAngle = 0.22;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = false;
    this.controls.panSpeed = 0.9;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls.addEventListener('start', () => {
      if (!this.activeSeq && !this.titleMode) {
        this.cameraGoal.active = false;
      }
    });

    // Balanced cinematic dusk lighting rig (1 shadow-casting directional key)
    this.hemiLight = new THREE.HemisphereLight(0xdc9d78, 0x221d36, 0.54);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffb884, 1.48);
    this.keyLight.position.set(-11, 13, -12);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.setScalar(
      this.settings.graphicsQuality === 'high' ? 2048 : this.settings.graphicsQuality === 'medium' ? 1024 : 512,
    );
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 44;
    const d = 9.5;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    // Subtle cool twilight rim backlight for crisp silhouette separation
    this.rimLight = new THREE.DirectionalLight(0x6c9ae8, 0.42);
    this.rimLight.position.set(11, 8, 12);
    this.scene.add(this.rimLight);

    // Textures, Courtyard & Pooled VFX
    this.textures = createProceduralTextures(this.renderer);
    this.modelLib.setContactShadowTexture(this.textures.contactShadowMap);
    this.courtyard = createCourtyard(this.textures, this.settings.graphicsQuality === 'low');
    this.scene.add(this.courtyard.group);

    this.vfx = new BattleVFX(this.isSoftwareGl ? 90 : this.settings.graphicsQuality === 'high' ? 280 : 180);
    this.scene.add(this.vfx.group);

    // Spell projectile orb reused during mage battles
    this.spellOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x93c5fd }),
    );
    this.spellOrb.visible = false;
    this.spellOrbLight = new THREE.PointLight(0x60a5fa, 0, 6.5, 2.0);
    this.spellOrb.add(this.spellOrbLight);
    this.scene.add(this.spellOrb);

    this.setupComposer(width, height);
    this.bindInputEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize(false));
    this.resizeObserver.observe(this.container);
    window.addEventListener('orientationchange', this.onOrientationChange);

    // Start render loop immediately so sunset courtyard shows while GLBs load
    this.lastTime = performance.now();
    this.tick();

    // Load all KayKit GLB models
    void this.loadModels();
  }

  private applyQualityToRenderer() {
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      return;
    }
    const q = this.settings.graphicsQuality;
    const cap = q === 'high' ? 2 : q === 'medium' ? 1.5 : 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
  }

  private setupComposer(width: number, height: number) {
    this.composer?.dispose();
    this.composer = null;
    this.bloomPass = null;
    if (this.isSoftwareGl || this.settings.graphicsQuality === 'low') {
      return;
    }
    const composer = new EffectComposer(this.renderer);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const bloomStrength = this.settings.graphicsQuality === 'high' ? 0.12 : 0.07;
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2))),
      bloomStrength,
      0.35,
      1.45,
    );
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    this.composer = composer;
    this.bloomPass = bloom;
  }

  async loadModels() {
    try {
      await this.modelLib.preloadAll((info) => {
        if (!this.disposed) this.callbacks.onLoadProgress(info);
      });
      if (this.disposed) return;
      this.modelsReady = true;
      if (this.pendingBoardSync) {
        this.rebuildBoardPieces(this.pendingBoardSync);
        this.pendingBoardSync = null;
      }
      if (!this.isSoftwareGl) {
        try {
          this.renderer.compile(this.scene, this.camera);
        } catch {
          // ignore prewarm edge cases
        }
      }
      this.callbacks.onLoadComplete();
    } catch (err) {
      if (this.disposed) return;
      this.callbacks.onLoadError(err instanceof Error ? err.message : 'Failed to load 3D character models.');
    }
  }

  setTitleMode(active: boolean) {
    this.titleMode = active;
    if (!active) {
      this.focusCameraForColor(this.currentFacingColor, false);
    }
  }

  updateSettings(next: GameSettings) {
    const qualityChanged = next.graphicsQuality !== this.settings.graphicsQuality;
    const iconChanged = next.showFloatingIcons !== this.settings.showFloatingIcons;
    this.settings = { ...next };
    soundEngine.setMuted(next.muted);

    if (iconChanged) {
      for (const p of this.allPieces) {
        p.iconSprite.visible = p.isDamaPiece ? next.showFloatingIcons && p.isDamaKing : next.showFloatingIcons;
      }
    }
    if (qualityChanged) {
      this.applyQualityToRenderer();
      if (!this.isSoftwareGl) {
        this.keyLight.shadow.mapSize.setScalar(
          next.graphicsQuality === 'high' ? 2048 : next.graphicsQuality === 'medium' ? 1024 : 512,
        );
        this.keyLight.shadow.map?.dispose();
        this.keyLight.shadow.map = null;
      }
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.setupComposer(w, h);
    }
  }

  updateCustomization(next: CustomizationSettings) {
    const pieceLookChanged =
      next.armyPresetId !== this.customization.armyPresetId ||
      next.ringPaletteId !== this.customization.ringPaletteId ||
      next.knightMountStyle !== this.customization.knightMountStyle ||
      next.damaPieceStyle !== this.customization.damaPieceStyle;
    this.customization = { ...next };

    const board = getBoardTheme(next.boardThemeId);
    const arena = getArenaTheme(next.arenaThemeId);
    const ring = getRingPalette(next.ringPaletteId);

    this.courtyard.applyTheme(board, arena, ring);
    this.scene.background = new THREE.Color(arena.background);
    this.scene.fog = new THREE.FogExp2(arena.fogColor, arena.fogDensity);
    this.hemiLight.color.setHex(arena.hemiSky);
    this.hemiLight.groundColor.setHex(arena.hemiGround);
    this.hemiLight.intensity = arena.hemiIntensity;
    this.keyLight.color.setHex(arena.keyColor);
    this.keyLight.intensity = arena.keyIntensity;
    this.rimLight.color.setHex(arena.rimColor);
    this.rimLight.intensity = arena.rimIntensity;

    if (pieceLookChanged && this.modelsReady && !this.activeSeq && this.lastBoardPieces.length > 0) {
      this.rebuildBoardPieces(this.lastBoardPieces);
    }
  }

  setGameVariant(variant: GameVariant) {
    this.gameVariant = variant;
    this.courtyard.setKothMarkersVisible(variant === 'koth');
  }

  private computeFraming(aspect: number, height: number): { fov: number; dist: number; polarRad: number } {
    const safeAspect = Math.max(0.32, Math.min(3.2, aspect));
    const isPortrait = safeAspect < 0.85;
    const isShortLandscape = !isPortrait && height < 500;

    // Gentle FOV adjustment so narrow split-screen/phones stay inside courtyard walls
    const fov = safeAspect < 0.52 ? 74 : safeAspect < 0.72 ? 64 : isPortrait ? 55 : isShortLandscape ? 46 : 42;
    const vHalfRad = THREE.MathUtils.degToRad(fov / 2);
    const tanV = Math.tan(vHalfRad);
    const tanH = tanV * safeAspect;

    // Board half-width incl. engraved rim & piece overhang; depth accounts for HUD bars top/bottom
    const boardHalfW = isPortrait ? 6.2 : 5.45;
    const boardHalfD = 5.6;
    const polarRad = isPortrait ? 0.68 : isShortLandscape ? 0.68 : 0.72; // radians from vertical (y-up)
    const sinP = Math.sin(polarRad);
    const cosP = Math.cos(polarRad);

    // Distance required so full front rank fits horizontally and full board + HUD fits vertically
    const horizDist = (boardHalfW / Math.max(0.18, tanH)) + boardHalfD * 0.48 * sinP;
    const vertMargin = isShortLandscape ? 1.66 : isPortrait ? 1.4 : 1.32;
    const vertProjectedHalf = (boardHalfD * cosP + 1.35 * sinP) * vertMargin;
    const vertDist = vertProjectedHalf / tanV + boardHalfD * 0.25 * sinP;

    // Clamp cleanly inside the 22-unit curtain wall
    const dist = Math.min(21.2, Math.max(11.4, horizDist, vertDist));
    return { fov, dist, polarRad };
  }

  private getCameraPresetForColor(color: PieceColor): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const aspect = w / h;
    const { fov, dist, polarRad } = this.computeFraming(aspect, h);
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const y = Math.cos(polarRad) * dist;
    const z = Math.sin(polarRad) * dist;
    const zSign = color === 'w' ? 1 : -1;
    // Slight vertical target shift keeps board centered between top plaque & bottom dock
    const targetY = h < 500 ? -0.35 : 0.2;
    return {
      pos: new THREE.Vector3(0, y, z * zSign),
      target: new THREE.Vector3(0, targetY, 0),
    };
  }

  focusCameraForColor(color: PieceColor, instant = false) {
    this.currentFacingColor = color;
    const preset = this.getCameraPresetForColor(color);
    this.cameraGoal.position.copy(preset.pos);
    this.cameraGoal.target.copy(preset.target);
    if (instant) {
      this.camera.position.copy(preset.pos);
      this.controls.target.copy(preset.target);
      this.cameraGoal.active = false;
      this.controls.update();
    } else {
      this.cameraGoal.active = true;
    }
  }

  resetCamera() {
    this.focusCameraForColor(this.currentFacingColor, false);
  }

  playGameOverCelebration(winner: PieceColor | 'draw') {
    if (winner === 'draw') return;
    const loser: PieceColor = winner === 'w' ? 'b' : 'w';
    for (const p of this.allPieces) {
      if (!p.mixer) continue;
      if (p.color === winner) {
        this.modelLib.playRole(p, 'cheer', 0.16, 1.05);
      } else if (p.color === loser && p.type === 'k') {
        this.modelLib.playRole(p, 'death', 0.18, 0.9);
      }
    }
  }

  syncBoardInstant(boardPieces: PieceOnSquare[]) {
    if (!this.modelsReady) {
      this.pendingBoardSync = boardPieces;
      return;
    }
    this.activeSeq = null;
    this.preBattleCamPos = null;
    this.preBattleCamTarget = null;
    this.spellOrb.visible = false;
    this.timeScale = 1;
    this.callbacks.onAnimatingChange(false, false);
    this.rebuildBoardPieces(boardPieces);
  }

  private rebuildBoardPieces(boardPieces: PieceOnSquare[]) {
    this.lastBoardPieces = boardPieces;
    for (const p of this.allPieces) {
      this.scene.remove(p.root);
      p.dispose();
    }
    this.allPieces = [];
    this.pieces.clear();

    for (const bp of boardPieces) {
      const piece = bp.isDamaPiece
        ? this.modelLib.createDamaPiece(
            bp.color,
            Boolean(bp.isDamaKing),
            bp.square,
            this.settings.showFloatingIcons,
            this.customization,
          )
        : this.modelLib.createPiece(
            bp.color,
            bp.type,
            bp.square,
            this.settings.showFloatingIcons,
            this.customization,
          );
      const pos = squareToWorld(bp.square);
      piece.root.position.set(pos.x, BOARD_TOP_Y, pos.z);
      this.scene.add(piece.root);
      this.pieces.set(bp.square, piece);
      this.allPieces.push(piece);
    }
  }

  setHighlights(
    selectedSquare: string | null,
    legalTargets: Array<{ square: string; isCapture: boolean }>,
    lastMove: [string, string] | null,
    checkSquare: string | null,
    premove: [string, string] | null = null,
    hint: [string, string] | null = null,
  ) {
    this.selectedSquare = selectedSquare;
    this.legalTargets.clear();
    for (const t of legalTargets) {
      this.legalTargets.set(t.square, { isCapture: t.isCapture });
    }
    this.lastMoveSquares = lastMove;
    this.checkSquare = checkSquare;
    this.premoveSquares = premove;
    this.hintSquares = hint;
    this.refreshHighlightMeshes();
  }

  clearTacticalMarks() {
    if (this.markedSquares.size === 0) return;
    this.markedSquares.clear();
    this.refreshHighlightMeshes();
  }

  private refreshHighlightMeshes() {
    this.courtyard.highlightOverlays.forEach((overlay, sq) => {
      const mat = overlay.material as THREE.MeshBasicMaterial;
      if (sq === this.checkSquare) {
        overlay.visible = true;
        mat.color.setHex(0xef4444);
        mat.opacity = 0.56;
        return;
      }
      if (this.premoveSquares && (sq === this.premoveSquares[0] || sq === this.premoveSquares[1])) {
        overlay.visible = true;
        mat.color.setHex(0x818cf8);
        mat.opacity = 0.5;
        return;
      }
      if (this.hintSquares && (sq === this.hintSquares[0] || sq === this.hintSquares[1])) {
        overlay.visible = true;
        mat.color.setHex(0x38bdf8);
        mat.opacity = 0.48;
        return;
      }
      if (this.markedSquares.has(sq)) {
        overlay.visible = true;
        mat.color.setHex(0xfb7185);
        mat.opacity = 0.42;
        return;
      }
      if (sq === this.selectedSquare) {
        overlay.visible = true;
        mat.color.setHex(0xf59e0b);
        mat.opacity = 0.52;
        return;
      }
      const target = this.legalTargets.get(sq);
      if (target) {
        overlay.visible = true;
        mat.color.setHex(target.isCapture ? 0xef4444 : 0x22c55e);
        mat.opacity = target.isCapture ? 0.48 : 0.38;
        return;
      }
      if (this.lastMoveSquares && (sq === this.lastMoveSquares[0] || sq === this.lastMoveSquares[1])) {
        overlay.visible = true;
        mat.color.setHex(0xeab308);
        mat.opacity = 0.24;
        return;
      }
      overlay.visible = false;
    });
  }

  animateMove(
    move: MoveEventPayload,
    boardAfter: PieceOnSquare[],
    onDone: () => void,
    flipToNextColor?: PieceColor,
  ) {
    if (!this.modelsReady) {
      this.pendingBoardSync = boardAfter;
      onDone();
      return;
    }

    const attacker = this.pieces.get(move.from) ?? null;
    const victimSq = move.capturedSquare ?? move.to;
    const defender = move.captured ? this.pieces.get(victimSq) ?? null : null;

    if (!attacker) {
      this.syncBoardInstant(boardAfter);
      onDone();
      return;
    }

    const attackerStart = squareToWorld(move.from);
    const attackerEnd = squareToWorld(move.to);
    const defenderStart = defender ? squareToWorld(victimSq) : attackerEnd.clone();

    let castleRook: PieceInstance | null = null;
    const rookStart = new THREE.Vector3();
    const rookEnd = new THREE.Vector3();
    if (move.isCastleKingSide) {
      const rank = move.color === 'w' ? '1' : '8';
      castleRook = this.pieces.get(`h${rank}`) ?? null;
      rookStart.copy(squareToWorld(`h${rank}`));
      rookEnd.copy(squareToWorld(`f${rank}`));
    } else if (move.isCastleQueenSide) {
      const rank = move.color === 'w' ? '1' : '8';
      castleRook = this.pieces.get(`a${rank}`) ?? null;
      rookStart.copy(squareToWorld(`a${rank}`));
      rookEnd.copy(squareToWorld(`d${rank}`));
    }

    const runBattle = Boolean(
      defender && this.settings.battlesEnabled && attacker.mixer && defender.mixer,
    );
    const dir = _tmpVec.subVectors(defenderStart, attackerStart);
    dir.y = 0;
    if (dir.lengthSq() < 0.001) dir.set(0, 0, -1);
    dir.normalize();
    const sideDir = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    const teamAccent = getRingPalette(this.customization.ringPaletteId)[move.color].accentHex;

    const finishMove = () => {
      const wasBattle = this.activeSeq?.kind === 'battle';
      const savedPos = this.preBattleCamPos;
      const savedTarget = this.preBattleCamTarget;
      this.preBattleCamPos = null;
      this.preBattleCamTarget = null;

      this.timeScale = 1;
      this.spellOrb.visible = false;
      this.activeSeq = null;
      this.rebuildBoardPieces(boardAfter);
      this.refreshHighlightMeshes();
      if (!wasBattle) {
        this.landingBounceMap.set(move.to, 0);
      }

      if (flipToNextColor && this.settings.autoFlipCamera && flipToNextColor !== this.currentFacingColor) {
        // Explicit 2P Local turn flip ONLY
        this.focusCameraForColor(flipToNextColor, false);
      } else if (wasBattle && savedPos && savedTarget) {
        // Smoothly return to the player's exact pre-battle camera angle (never force-rotate in AI/Online!)
        this.cameraGoal.position.copy(savedPos);
        this.cameraGoal.target.copy(savedTarget);
        this.cameraGoal.active = true;
      }
      this.callbacks.onAnimatingChange(false, false);
      onDone();
    };

    if (runBattle && defender) {
      // Save player's exact camera viewpoint before zooming into side duel
      this.preBattleCamPos = this.camera.position.clone();
      this.preBattleCamTarget = this.controls.target.clone();

      // Turn fighters to face each other
      const dx = defenderStart.x - attackerStart.x;
      const dz = defenderStart.z - attackerStart.z;
      attacker.root.rotation.y = Math.atan2(dx, dz);
      defender.root.rotation.y = Math.atan2(-dx, -dz);

      // Stand slightly closer for crisp melee exchange
      const dist = attackerStart.distanceTo(defenderStart);
      const fightStand = attacker.attackStyle === 'spell'
        ? attackerStart.clone()
        : defenderStart.clone().addScaledVector(dir, -Math.min(dist, 1.18));

      const battleGoal = this.computeBattleCameraGoal(fightStand, defenderStart, sideDir, Boolean(attacker.mount || defender.mount));
      this.cameraGoal.position.copy(battleGoal.position);
      this.cameraGoal.target.copy(battleGoal.target);
      this.cameraGoal.active = true;

      this.modelLib.playRole(attacker, 'walk', 0.12, 1.35);
      this.activeSeq = {
        kind: 'battle',
        move,
        elapsed: 0,
        duration: 3.55,
        skipped: false,
        attacker,
        defender,
        castleRook: null,
        attackerStart: attackerStart.clone(),
        attackerEnd: fightStand,
        defenderStart,
        rookStart,
        rookEnd,
        stageFlags: {
          strike1: false,
          block1: false,
          strike2: false,
          hit: false,
          death: false,
          walkToTarget: false,
          cheer: false,
          spellFired: false,
        },
        battleSideDir: battleGoal.chosenSideDir,
        onComplete: finishMove,
      };
      this.callbacks.onAnimatingChange(true, true);
    } else {
      // Crisp walk / Dama slide / knight hop animation (also handles castling rook + instant capture)
      const dx = attackerEnd.x - attackerStart.x;
      const dz = attackerEnd.z - attackerStart.z;
      if (attacker.mixer) {
        attacker.root.rotation.y = Math.atan2(dx, dz);
        this.modelLib.playRole(attacker, 'walk', 0.1, 1.45);
      }
      if (castleRook) {
        const rdx = rookEnd.x - rookStart.x;
        const rdz = rookEnd.z - rookStart.z;
        castleRook.root.rotation.y = Math.atan2(rdx, rdz);
        this.modelLib.playRole(castleRook, 'walk', 0.1, 1.45);
      }
      if (defender) {
        soundEngine.playFinalBlow();
        this.vfx.spawnDust(defenderStart, 14);
        this.vfx.spawnSparks(defenderStart, 12, teamAccent);
        this.scene.remove(defender.root);
      }
      soundEngine.playFootstep();

      this.activeSeq = {
        kind: 'move',
        move,
        elapsed: 0,
        duration: move.isDamaMove && defender ? 0.6 : 0.52,
        skipped: false,
        attacker,
        defender: null,
        castleRook,
        attackerStart,
        attackerEnd,
        defenderStart,
        rookStart,
        rookEnd,
        stageFlags: {
          strike1: false,
          block1: false,
          strike2: false,
          hit: false,
          death: false,
          walkToTarget: false,
          cheer: false,
          spellFired: false,
        },
        battleSideDir: sideDir,
        onComplete: finishMove,
      };
      this.callbacks.onAnimatingChange(true, false);
    }
  }

  /**
   * Computes a responsive side-view battle camera framing BOTH combatants (including mounted Knights)
   * on desktop, tablet, phone portrait, and phone landscape — always clear of HUD bars and castle walls.
   */
  private computeBattleCameraGoal(
    attackerPos: THREE.Vector3,
    defenderPos: THREE.Vector3,
    preferredSideDir: THREE.Vector3,
    hasMount: boolean,
  ): { position: THREE.Vector3; target: THREE.Vector3; chosenSideDir: THREE.Vector3 } {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    const aspect = Math.max(0.32, Math.min(3.2, w / h));
    const isPortrait = aspect < 0.85;
    const isShortLandscape = !isPortrait && h < 500;

    const midpoint = attackerPos.clone().lerp(defenderPos, 0.5);
    const sep = attackerPos.distanceTo(defenderPos);
    const fighterHalfSpan = Math.max(1.35, sep * 0.58 + 0.95);
    const fighterHalfHeight = hasMount ? 1.48 : 1.18;

    const vHalfRad = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const tanV = Math.tan(vHalfRad);
    const tanH = tanV * aspect;

    // Extra margin on short landscape (for top HUD & Skip button) and narrow portrait
    const hMargin = isPortrait ? 1.38 : 1.24;
    const vMargin = isShortLandscape ? 1.62 : isPortrait ? 1.42 : 1.34;
    const distForWidth = (fighterHalfSpan * hMargin) / Math.max(0.18, tanH);
    const distForHeight = (fighterHalfHeight * vMargin) / tanV;
    const sideDist = Math.min(11.5, Math.max(3.8, distForWidth, distForHeight));

    const camHeight = isPortrait ? 2.55 : isShortLandscape ? 2.05 : 2.1;

    // Pick whichever side stays further inside the 22-unit curtain wall
    const candA = midpoint.clone().addScaledVector(preferredSideDir, sideDist);
    const candB = midpoint.clone().addScaledVector(preferredSideDir, -sideDist);
    const chosenSideDir = candA.lengthSq() <= candB.lengthSq() ? preferredSideDir.clone() : preferredSideDir.clone().negate();
    const camPos = midpoint.clone().addScaledVector(chosenSideDir, sideDist);
    camPos.y = BOARD_TOP_Y + camHeight;

    // Clamp cleanly inside walls
    const flatLen = Math.hypot(camPos.x, camPos.z);
    if (flatLen > 19.2) {
      const s = 19.2 / flatLen;
      camPos.x *= s;
      camPos.z *= s;
    }

    const targetY = BOARD_TOP_Y + (hasMount ? 0.95 : 0.72) + (isShortLandscape ? 0.12 : 0);
    return {
      position: camPos,
      target: new THREE.Vector3(midpoint.x, targetY, midpoint.z),
      chosenSideDir,
    };
  }

  skipCurrentAnimation() {
    if (!this.activeSeq) return;
    this.activeSeq.skipped = true;
    this.activeSeq.onComplete();
  }

  private setPieceOpacity(piece: PieceInstance, opacity: number) {
    const transparent = opacity < 0.99;
    for (const m of piece.materials) {
      m.transparent = transparent;
      m.opacity = opacity;
    }
    (piece.iconSprite.material as THREE.SpriteMaterial).opacity = opacity;
    (piece.contactShadow.material as THREE.MeshBasicMaterial).opacity = opacity * 0.45;
  }

  private setPieceHitFlash(piece: PieceInstance, active: boolean) {
    for (const m of piece.materials) {
      if (active) {
        m.emissive.setHex(0xffd2a6);
        m.emissiveIntensity = 0.65;
      } else {
        const base = piece.baseEmissive.get(m);
        if (base) {
          m.emissive.setHex(base.hex);
          m.emissiveIntensity = base.intensity;
        }
      }
    }
  }

  private updateActiveSequence(rawDt: number) {
    const seq = this.activeSeq;
    if (!seq || seq.skipped) return;

    const dt = rawDt * this.timeScale;
    seq.elapsed += dt;
    const t = seq.elapsed;
    const { attacker, defender, move, stageFlags } = seq;

    if (seq.kind === 'move' && attacker) {
      const p = Math.min(1, t / seq.duration);
      const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      attacker.root.position.lerpVectors(seq.attackerStart, seq.attackerEnd, eased);
      // Heroic hop for knights and capturing Dama jumps
      if (move.piece === 'n') {
        attacker.root.position.y = BOARD_TOP_Y + Math.sin(p * Math.PI) * 1.1;
      } else if (move.isDamaMove && move.capturedSquare) {
        attacker.root.position.y = BOARD_TOP_Y + Math.sin(p * Math.PI) * 0.95;
      }
      if (seq.castleRook) {
        seq.castleRook.root.position.lerpVectors(seq.rookStart, seq.rookEnd, eased);
      }
      if (p >= 1) {
        soundEngine.playMoveLand();
        this.vfx.spawnDust(seq.attackerEnd, 8);
        seq.onComplete();
      }
      return;
    }

    // Cinematic Battle Sequence
    if (!attacker || !defender) {
      seq.onComplete();
      return;
    }

    const isSpell = attacker.attackStyle === 'spell';
    const teamSpellHex = getRingPalette(this.customization.ringPaletteId)[move.color].spellHex;

    // 0.0 -> 0.55s: approach opponent (or step to duel stance)
    if (t < 0.55) {
      const p = t / 0.55;
      attacker.root.position.lerpVectors(seq.attackerStart, seq.attackerEnd, p);
      if (move.piece === 'n') {
        attacker.root.position.y = BOARD_TOP_Y + Math.sin(p * Math.PI) * 0.85;
      }
    }

    // 0.55s: First strike!
    if (t >= 0.55 && !stageFlags.strike1) {
      stageFlags.strike1 = true;
      this.modelLib.playRole(attacker, attacker.attackStyle, 0.1, 1.25);
      if (isSpell) {
        soundEngine.playSpellCast();
        (this.spellOrb.material as THREE.MeshBasicMaterial).color.setHex(teamSpellHex);
        this.spellOrbLight.color.setHex(teamSpellHex);
        this.spellOrbLight.intensity = 2.6;
        this.spellOrb.visible = true;
        stageFlags.spellFired = true;
      } else {
        soundEngine.playSlash(
          attacker.attackStyle === 'dual'
            ? 'dual'
            : attacker.attackStyle === 'spin'
              ? 'spin'
              : 'melee',
        );
      }
    }

    // Move spell orb during first strike
    if (stageFlags.spellFired && t >= 0.55 && t < 0.92) {
      const sp = (t - 0.55) / 0.37;
      this.spellOrb.position.lerpVectors(seq.attackerEnd, seq.defenderStart, sp);
      this.spellOrb.position.y = BOARD_TOP_Y + 0.72 + Math.sin(sp * Math.PI) * 0.25;
    }

    // 0.88s: Defender blocks once!
    if (t >= 0.88 && !stageFlags.block1) {
      stageFlags.block1 = true;
      this.spellOrb.visible = false;
      this.spellOrbLight.intensity = 0;
      this.modelLib.playRole(defender, 'block', 0.08, 1.15);
      soundEngine.playBlock();
      this.vfx.spawnSparks(seq.defenderStart, 18, 0xffe49e);
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.28);
      this.hitstopTimer = 0.045;
    }

    // 1.48s: Final blow strike (triggers brief slow motion!)
    if (t >= 1.48 && !stageFlags.strike2) {
      stageFlags.strike2 = true;
      this.timeScale = 0.4;
      this.modelLib.playRole(attacker, attacker.attackStyle, 0.08, 1.1);
      if (isSpell) {
        soundEngine.playSpellCast();
        this.spellOrb.visible = true;
        this.spellOrbLight.intensity = 3.6;
      } else {
        soundEngine.playSlash(attacker.attackStyle === 'dual' ? 'dual' : 'spin');
      }
    }

    if (isSpell && stageFlags.strike2 && t < 1.78) {
      const sp = (t - 1.48) / 0.3;
      this.spellOrb.position.lerpVectors(seq.attackerEnd, seq.defenderStart, sp);
      this.spellOrb.position.y = BOARD_TOP_Y + 0.78;
    }

    // 1.78s: Impact! Hit flash + sparks + shockwave + screen shake!
    if (t >= 1.78 && !stageFlags.hit) {
      stageFlags.hit = true;
      this.spellOrb.visible = false;
      this.spellOrbLight.intensity = 0;
      this.timeScale = 0.36;
      soundEngine.playFinalBlow();
      this.modelLib.playRole(defender, 'hit', 0.06, 1.0);
      this.setPieceHitFlash(defender, true);
      if (isSpell) {
        this.vfx.spawnSpellBurst(seq.defenderStart, teamSpellHex, 30);
      } else {
        this.vfx.spawnSparks(seq.defenderStart, 28, 0xffc04d);
        this.vfx.spawnShockwave(seq.defenderStart, 0xffb347, 3.1, 0.55);
      }
      this.vfx.spawnDust(seq.defenderStart, 18);
      this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.65);
      this.hitstopTimer = 0.065;
    }

    // Clear white hit flash after brief pulse
    if (stageFlags.hit && t >= 1.9) {
      this.setPieceHitFlash(defender, false);
    }

    // 2.02s: Restore time scale & play Death animation
    if (t >= 2.02 && !stageFlags.death) {
      stageFlags.death = true;
      this.timeScale = 1.0;
      soundEngine.playDeathFade();
      this.modelLib.playRole(defender, 'death', 0.08, 1.15);
    }

    // Fade defender out cleanly during 2.25 -> 3.0s
    if (stageFlags.death && t >= 2.25) {
      const fadeP = Math.min(1, (t - 2.25) / 0.75);
      this.setPieceOpacity(defender, 1 - fadeP);
    }

    // 2.85s: Attacker claims the captured square
    if (t >= 2.85 && !stageFlags.walkToTarget) {
      stageFlags.walkToTarget = true;
      defender.root.visible = false;
      this.modelLib.playRole(attacker, 'walk', 0.1, 1.25);
    }
    if (stageFlags.walkToTarget && t < 3.25) {
      const p = (t - 2.85) / 0.4;
      const targetPos = squareToWorld(move.to);
      attacker.root.position.lerpVectors(seq.attackerEnd, targetPos, p);
    }

    // 3.25s: Brief victory flourish
    if (t >= 3.25 && !stageFlags.cheer) {
      stageFlags.cheer = true;
      this.modelLib.playRole(attacker, 'cheer', 0.12, 1.2);
    }

    if (t >= seq.duration) {
      seq.onComplete();
    }
  }

  private bindInputEvents() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerCancel);
    el.addEventListener('contextmenu', this.onContextMenu);
  }

  private onContextMenu = (e: MouseEvent) => {
    if (this.titleMode) return;
    e.preventDefault();
    if (this.activeSeq) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_pointer, this.camera);
    _raycaster.layers.set(1);
    const hits = _raycaster.intersectObjects(this.courtyard.squareMeshes, false);
    if (hits.length > 0) {
      const sq = hits[0].object.userData.square as string | undefined;
      if (sq) {
        if (this.markedSquares.has(sq)) this.markedSquares.delete(sq);
        else this.markedSquares.add(sq);
        soundEngine.playSelect();
        this.refreshHighlightMeshes();
      }
    }
  };

  private onPointerDown = (e: PointerEvent) => {
    soundEngine.unlock();
    this.activePointers.add(e.pointerId);
    if (this.activePointers.size > 1) {
      // Multi-touch gesture (pinch zoom / two-finger pan): never treat release as a tile tap
      this.pointerMoved = true;
      return;
    }
    this.pointerDownPos.x = e.clientX;
    this.pointerDownPos.y = e.clientY;
    this.pointerMoved = false;
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.activePointers.size > 1) {
      this.pointerMoved = true;
      return;
    }
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    if (dx * dx + dy * dy > 36) {
      this.pointerMoved = true;
    }
  };

  private onPointerCancel = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    this.pointerMoved = true;
  };

  private onPointerUp = (e: PointerEvent) => {
    const wasMultiTouch = this.activePointers.size > 1;
    this.activePointers.delete(e.pointerId);
    if (wasMultiTouch || this.activePointers.size > 0) {
      this.pointerMoved = true;
      return;
    }
    if (this.titleMode || this.activeSeq || this.pointerMoved || e.button === 2) return;
    if (this.markedSquares.size > 0) {
      this.markedSquares.clear();
      this.refreshHighlightMeshes();
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    _raycaster.setFromCamera(_pointer, this.camera);
    _raycaster.layers.set(1);
    const hits = _raycaster.intersectObjects(this.courtyard.squareMeshes, false);
    if (hits.length > 0) {
      const sq = hits[0].object.userData.square as string | undefined;
      if (sq) {
        this.callbacks.onSquareClick(sq);
      }
    }
  };

  private handleResize(forceSnap = false) {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;
    const flippedOrientation = (this.lastAspect < 1) !== (aspect < 1);
    const bigAspectShift = Math.abs(aspect - this.lastAspect) / Math.max(0.1, this.lastAspect) > 0.14;
    this.lastAspect = aspect;
    this.camera.aspect = aspect;

    if (this.titleMode) {
      const { fov } = this.computeFraming(aspect, height);
      this.camera.fov = fov;
    } else if (this.activeSeq?.kind === 'battle' && this.activeSeq.attacker && this.activeSeq.defender) {
      const battleGoal = this.computeBattleCameraGoal(
        this.activeSeq.attackerEnd,
        this.activeSeq.defenderStart,
        this.activeSeq.battleSideDir,
        Boolean(this.activeSeq.attacker.mount || this.activeSeq.defender.mount),
      );
      this.cameraGoal.position.copy(battleGoal.position);
      this.cameraGoal.target.copy(battleGoal.target);
      this.cameraGoal.active = true;
    } else if (!this.activeSeq) {
      const preset = this.getCameraPresetForColor(this.currentFacingColor);
      if (forceSnap || flippedOrientation || bigAspectShift) {
        this.camera.position.copy(preset.pos);
        this.controls.target.copy(preset.target);
        this.cameraGoal.active = false;
        this.controls.update();
      } else {
        this.cameraGoal.position.copy(preset.pos);
        this.cameraGoal.target.copy(preset.target);
        this.cameraGoal.active = true;
      }
    }
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(Math.max(1, Math.floor(width / 2)), Math.max(1, Math.floor(height / 2)));
    }
    // Draw immediately after resize clears the WebGL buffer to prevent blank flashes
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.totalElapsed += rawDt;

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
    } else {
      const simDt = rawDt * this.timeScale;
      // Update mixers, mounted Knight gallop/breathing, selection hover lift, crown bob & landing settle
      for (const p of this.allPieces) {
        p.mixer?.update(simDt);
        if (p.mount) {
          const isSeqAttacker = this.activeSeq?.attacker === p;
          const isSeqBattle = this.activeSeq?.kind === 'battle' && (isSeqAttacker || this.activeSeq?.defender === p);
          const isMovingNow = Boolean(isSeqAttacker && (this.activeSeq?.kind === 'move' || (this.activeSeq?.elapsed ?? 0) < 0.6));
          updateMountAnimation(p.mount, this.totalElapsed, isMovingNow, Boolean(isSeqBattle));
        }
        if (p.crownMesh) {
          const cy = (p.crownMesh.userData.baseY as number | undefined) ?? p.crownMesh.position.y;
          p.crownMesh.position.y = cy + Math.sin(this.totalElapsed * 2.4 + p.square.charCodeAt(0)) * 0.025;
          p.crownMesh.rotation.y += simDt * 0.55;
        }
        if (!this.activeSeq) {
          const isSel = p.square === this.selectedSquare;
          let targetY = BOARD_TOP_Y + p.baseY;
          if (isSel) {
            targetY += 0.14 + Math.sin(this.totalElapsed * 4.2) * 0.035;
          }
          const bounceT = this.landingBounceMap.get(p.square);
          if (bounceT !== undefined) {
            const nt = bounceT + rawDt;
            if (nt >= 0.34) {
              this.landingBounceMap.delete(p.square);
            } else {
              this.landingBounceMap.set(p.square, nt);
              const bp = nt / 0.34;
              targetY += Math.sin(bp * Math.PI) * 0.12 * (1 - bp);
            }
          }
          p.root.position.y += (targetY - p.root.position.y) * Math.min(1, rawDt * 14);
        }
      }
      this.updateActiveSequence(rawDt);
    }

    // Courtyard torches, banners, and subtle rising embers
    this.courtyard.update(this.totalElapsed, rawDt);
    this.emberTimer -= rawDt;
    if (this.emberTimer <= 0 && !this.isSoftwareGl) {
      this.emberTimer = 0.22;
      const t = this.courtyard.torches[Math.floor(Math.random() * this.courtyard.torches.length)];
      t.light.getWorldPosition(_tmpVec2);
      _tmpVec2.y -= 2.45;
      this.vfx.spawnAmbientEmber(_tmpVec2);
    }
    this.vfx.update(rawDt);

    // Subtle pulsing on check & selected square overlays
    if (this.checkSquare) {
      const checkOv = this.courtyard.highlightOverlays.get(this.checkSquare);
      if (checkOv && checkOv.visible) {
        (checkOv.material as THREE.MeshBasicMaterial).opacity =
          0.42 + Math.sin(this.totalElapsed * 5.2) * 0.16;
      }
    }
    if (this.selectedSquare && this.selectedSquare !== this.checkSquare) {
      const selOv = this.courtyard.highlightOverlays.get(this.selectedSquare);
      if (selOv && selOv.visible) {
        (selOv.material as THREE.MeshBasicMaterial).opacity =
          0.42 + Math.sin(this.totalElapsed * 3.8) * 0.1;
      }
    }

    // Camera choreography: responsive live sunset orbit on title screen, smooth damping in play
    if (this.titleMode) {
      const w = Math.max(1, this.container.clientWidth || window.innerWidth);
      const h = Math.max(1, this.container.clientHeight || window.innerHeight);
      const { fov, dist } = this.computeFraming(w / h, h);
      if (Math.abs(this.camera.fov - fov) > 0.01) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
      const orbitR = Math.min(18.8, Math.max(11.6, dist * 0.96));
      const orbitY = h < 500 ? orbitR * 0.56 : w / h < 0.85 ? orbitR * 0.68 : 6.4;
      const a = this.totalElapsed * 0.09 + 0.42;
      this.camera.position.set(
        Math.sin(a) * orbitR,
        orbitY + Math.sin(this.totalElapsed * 0.32) * 0.25,
        Math.cos(a) * orbitR,
      );
      this.camera.lookAt(0, w / h < 0.85 ? 0.5 : 1.0, 0);
    } else if (this.cameraGoal.active) {
      const k = 1 - Math.exp(-6.2 * rawDt);
      this.camera.position.lerp(this.cameraGoal.position, k);
      this.controls.target.lerp(this.cameraGoal.target, k);
      if (
        this.camera.position.distanceToSquared(this.cameraGoal.position) < 0.008 &&
        this.controls.target.distanceToSquared(this.cameraGoal.target) < 0.008
      ) {
        this.cameraGoal.active = false;
      }
      this.controls.update();
    } else {
      this.controls.update();
    }

    // Keep panned camera target smoothly bounded inside the courtyard arena
    if (!this.titleMode) {
      const targetXZ = Math.hypot(this.controls.target.x, this.controls.target.z);
      const maxPanR = 7.6;
      if (targetXZ > maxPanR) {
        const s = maxPanR / targetXZ;
        this.controls.target.x *= s;
        this.controls.target.z *= s;
      }
      this.controls.target.y = Math.max(-0.35, Math.min(2.4, this.controls.target.y));
    }

    // Decaying trauma screen shake
    if (this.shakeTrauma > 0) {
      const shake = this.shakeTrauma * this.shakeTrauma * 0.28;
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - rawDt * 2.2);
    }

    // Render
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  getPieceScreenPos(square: string): { x: number; y: number } | null {
    const pos = squareToWorld(square);
    pos.y += 1.0;
    pos.project(this.camera);
    if (pos.z < -1 || pos.z > 1) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: ((pos.x + 1) / 2) * rect.width,
      y: (-(pos.y - 1) / 2) * rect.height,
    };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('orientationchange', this.onOrientationChange);
    const el = this.renderer.domElement;
    el.removeEventListener('webglcontextlost', this.onContextLost, false);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointercancel', this.onPointerCancel);
    el.removeEventListener('contextmenu', this.onContextMenu);
    this.controls.dispose();
    for (const p of this.allPieces) p.dispose();
    this.modelLib.dispose();
    this.courtyard.dispose();
    this.vfx.dispose();
    this.textures.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (el.parentNode) el.parentNode.removeChild(el);
  }
}
