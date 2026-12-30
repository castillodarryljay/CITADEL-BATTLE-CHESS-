import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { PIECE_TEAM_COLORS } from '../game/modelConfig';
import type {
  GameSettings,
  MoveEventPayload,
  PieceColor,
  PieceOnSquare,
  PieceType,
} from '../game/types';
import { soundEngine } from './audio';
import { BOARD_TOP_Y, createCourtyard, squareToWorld, type CourtyardResult } from './courtyard';
import { ModelLibrary, type LoadProgressInfo, type PieceInstance } from './modelLoader';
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
  private keyLight: THREE.DirectionalLight;
  private textures: ProceduralTextureSet;
  private courtyard: CourtyardResult;
  private vfx: BattleVFX;
  private modelLib = new ModelLibrary();
  private pieces = new Map<string, PieceInstance>(); // keyed by square
  private allPieces: PieceInstance[] = [];
  private isSoftwareGl: boolean;
  private settings: GameSettings;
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
  private pendingBoardSync: PieceOnSquare[] | null = null;
  private selectedSquare: string | null = null;
  private legalTargets = new Map<string, { isCapture: boolean }>();
  private lastMoveSquares: [string, string] | null = null;
  private checkSquare: string | null = null;
  private spellOrb: THREE.Mesh;
  private spellOrbLight: THREE.PointLight;
  private pointerDownPos = { x: 0, y: 0 };
  private pointerMoved = false;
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
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 21.5;
    this.controls.minPolarAngle = 0.22;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.enablePan = false;
    this.controls.addEventListener('start', () => {
      if (!this.activeSeq && !this.titleMode) {
        this.cameraGoal.active = false;
      }
    });

    // Balanced cinematic dusk lighting rig (1 shadow-casting directional key)
    const hemi = new THREE.HemisphereLight(0xdc9d78, 0x221d36, 0.54);
    this.scene.add(hemi);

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
    const rim = new THREE.DirectionalLight(0x6c9ae8, 0.42);
    rim.position.set(11, 8, 12);
    this.scene.add(rim);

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
        p.iconSprite.visible = next.showFloatingIcons;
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

  private computeFraming(aspect: number, height: number): { fov: number; dist: number; polarRad: number } {
    const safeAspect = Math.max(0.32, Math.min(3.2, aspect));
    const isPortrait = safeAspect < 0.85;
    const isShortLandscape = !isPortrait && height < 500;

    // Gentle FOV adjustment so narrow split-screen/phones stay inside courtyard walls
    const fov = safeAspect < 0.5 ? 64 : safeAspect < 0.72 ? 58 : isPortrait ? 52 : isShortLandscape ? 46 : 42;
    const vHalfRad = THREE.MathUtils.degToRad(fov / 2);
    const tanV = Math.tan(vHalfRad);
    const tanH = tanV * safeAspect;

    // Board half-width incl. engraved rim & piece overhang; depth accounts for HUD bars top/bottom
    const boardHalfW = 5.45;
    const boardHalfD = 5.6;
    const polarRad = isPortrait ? 0.76 : isShortLandscape ? 0.68 : 0.72; // radians from vertical (y-up)
    const sinP = Math.sin(polarRad);
    const cosP = Math.cos(polarRad);

    // Distance required so full front rank fits horizontally and full board + HUD fits vertically
    const horizDist = (boardHalfW / Math.max(0.18, tanH)) + boardHalfD * 0.48 * sinP;
    const vertMargin = isShortLandscape ? 1.66 : isPortrait ? 1.4 : 1.32;
    const vertProjectedHalf = (boardHalfD * cosP + 1.35 * sinP) * vertMargin;
    const vertDist = vertProjectedHalf / tanV + boardHalfD * 0.25 * sinP;

    // Clamp cleanly inside the 22-unit curtain wall
    const dist = Math.min(19.6, Math.max(11.4, horizDist, vertDist));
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

  syncBoardInstant(boardPieces: PieceOnSquare[]) {
    if (!this.modelsReady) {
      this.pendingBoardSync = boardPieces;
      return;
    }
    this.activeSeq = null;
    this.spellOrb.visible = false;
    this.timeScale = 1;
    this.callbacks.onAnimatingChange(false, false);
    this.rebuildBoardPieces(boardPieces);
  }

  private rebuildBoardPieces(boardPieces: PieceOnSquare[]) {
    for (const p of this.allPieces) {
      this.scene.remove(p.root);
      p.dispose();
    }
    this.allPieces = [];
    this.pieces.clear();

    for (const bp of boardPieces) {
      const piece = this.modelLib.createPiece(
        bp.color,
        bp.type,
        bp.square,
        this.settings.showFloatingIcons,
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
  ) {
    this.selectedSquare = selectedSquare;
    this.legalTargets.clear();
    for (const t of legalTargets) {
      this.legalTargets.set(t.square, { isCapture: t.isCapture });
    }
    this.lastMoveSquares = lastMove;
    this.checkSquare = checkSquare;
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

    const runBattle = Boolean(defender && this.settings.battlesEnabled);
    const dir = _tmpVec.subVectors(defenderStart, attackerStart);
    dir.y = 0;
    if (dir.lengthSq() < 0.001) dir.set(0, 0, -1);
    dir.normalize();
    const sideDir = new THREE.Vector3(-dir.z, 0, dir.x).normalize();

    const finishMove = () => {
      this.timeScale = 1;
      this.spellOrb.visible = false;
      this.activeSeq = null;
      this.rebuildBoardPieces(boardAfter);
      this.refreshHighlightMeshes();
      if (flipToNextColor && this.settings.autoFlipCamera) {
        this.focusCameraForColor(flipToNextColor, false);
      } else {
        this.focusCameraForColor(this.currentFacingColor, false);
      }
      this.callbacks.onAnimatingChange(false, false);
      onDone();
    };

    if (runBattle && defender) {
      // Position dramatic low side-angle camera framing both combatants across portrait & landscape
      const midpoint = attackerStart.clone().lerp(defenderStart, 0.5);
      const curAspect = (this.container.clientWidth || 1280) / Math.max(1, this.container.clientHeight || 720);
      const battleSideDist = curAspect < 0.85 ? 5.2 : 3.7;
      const battleHeight = curAspect < 0.85 ? 2.3 : 1.85;
      const battleCamOffset = sideDir.clone().multiplyScalar(battleSideDist).add(new THREE.Vector3(0, battleHeight, 0));
      // Pick side closer to board center so camera doesn't clip a wall or tower
      const camPos = midpoint.clone().add(battleCamOffset);
      this.cameraGoal.position.copy(camPos);
      this.cameraGoal.target.set(midpoint.x, BOARD_TOP_Y + 0.65, midpoint.z);
      this.cameraGoal.active = true;

      // Turn fighters to face each other
      const dx = defenderStart.x - attackerStart.x;
      const dz = defenderStart.z - attackerStart.z;
      attacker.root.rotation.y = Math.atan2(dx, dz);
      defender.root.rotation.y = Math.atan2(-dx, -dz);

      // Stand slightly closer for crisp melee exchange
      const dist = attackerStart.distanceTo(defenderStart);
      const fightStand = attacker.attackStyle === 'spell'
        ? attackerStart.clone()
        : defenderStart.clone().addScaledVector(dir, -Math.min(dist, 1.12));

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
        battleSideDir: sideDir,
        onComplete: finishMove,
      };
      this.callbacks.onAnimatingChange(true, true);
    } else {
      // Crisp walk animation (also handles castling rook + instant capture)
      const dx = attackerEnd.x - attackerStart.x;
      const dz = attackerEnd.z - attackerStart.z;
      attacker.root.rotation.y = Math.atan2(dx, dz);
      this.modelLib.playRole(attacker, 'walk', 0.1, 1.45);
      if (castleRook) {
        const rdx = rookEnd.x - rookStart.x;
        const rdz = rookEnd.z - rookStart.z;
        castleRook.root.rotation.y = Math.atan2(rdx, rdz);
        this.modelLib.playRole(castleRook, 'walk', 0.1, 1.45);
      }
      if (defender) {
        soundEngine.playFinalBlow();
        this.vfx.spawnDust(defenderStart, 12);
        this.vfx.spawnSparks(defenderStart, 10, PIECE_TEAM_COLORS[move.color].accentHex);
        this.scene.remove(defender.root);
      }
      soundEngine.playFootstep();

      this.activeSeq = {
        kind: 'move',
        move,
        elapsed: 0,
        duration: 0.52,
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
      // Slight heroic hop for knights
      if (move.piece === 'n') {
        attacker.root.position.y = BOARD_TOP_Y + Math.sin(p * Math.PI) * 1.1;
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
    const teamSpellHex = PIECE_TEAM_COLORS[move.color].spellHex;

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
  }

  private onPointerDown = (e: PointerEvent) => {
    soundEngine.unlock();
    this.pointerDownPos.x = e.clientX;
    this.pointerDownPos.y = e.clientY;
    this.pointerMoved = false;
  };

  private onPointerMove = (e: PointerEvent) => {
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    if (dx * dx + dy * dy > 36) {
      this.pointerMoved = true;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.titleMode || this.activeSeq || this.pointerMoved) return;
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
      // Update mixers for all active pieces
      for (const p of this.allPieces) {
        p.mixer.update(simDt);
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

    // Subtle pulsing on check square overlay
    if (this.checkSquare) {
      const checkOv = this.courtyard.highlightOverlays.get(this.checkSquare);
      if (checkOv && checkOv.visible) {
        (checkOv.material as THREE.MeshBasicMaterial).opacity =
          0.42 + Math.sin(this.totalElapsed * 5.2) * 0.16;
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
      const k = 1 - Math.exp(-5.0 * rawDt);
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
