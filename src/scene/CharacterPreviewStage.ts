import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { AnimationRole } from '../game/modelConfig';
import {
  getArenaTheme,
  getBoardTheme,
  getRingPalette,
  resolvePieceSpec,
} from '../game/themes';
import type { CustomizationSettings, PieceColor, PieceType } from '../game/types';
import { sharedModelLibrary, type PieceInstance } from './modelLoader';
import { updateMountAnimation } from './proceduralMount';
import { BattleVFX } from './vfx';

export type PreviewUnitKind =
  | { kind: 'chess'; type: PieceType }
  | { kind: 'dama'; isKing: boolean };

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

export class CharacterPreviewStage {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private pedestalGroup: THREE.Group;
  private pedestalMat: THREE.MeshStandardMaterial;
  private pedestalRingMat: THREE.MeshStandardMaterial;
  private floorMat: THREE.MeshStandardMaterial;
  private floorMesh: THREE.Mesh;
  private disposables: Array<{ dispose: () => void }> = [];
  private vfx: BattleVFX;
  private currentPiece: PieceInstance | null = null;
  private currentModelUrl = '';
  private currentRingPaletteId: CustomizationSettings['ringPaletteId'];
  private currentRole: AnimationRole | 'raw' = 'idle';
  private animPlaying = true;
  private animSpeed = 1;
  private autoRotate = true;
  private isSoftwareGl: boolean;
  private disposed = false;
  private frameId = 0;
  private lastTime = performance.now();
  private totalElapsed = 0;
  private resizeObserver: ResizeObserver;
  private onOrientationChange = () => {
    window.setTimeout(() => this.handleResize(), 60);
  };
  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  constructor(container: HTMLElement, customization: CustomizationSettings) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareGl();

    const width = Math.max(1, container.clientWidth || 640);
    const height = Math.max(1, container.clientHeight || 420);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    const arena = getArenaTheme(customization.arenaThemeId);
    const board = getBoardTheme(customization.boardThemeId);
    const ring = getRingPalette(customization.ringPaletteId);
    this.currentRingPaletteId = customization.ringPaletteId;

    this.scene.background = new THREE.Color(arena.background);
    this.scene.fog = new THREE.FogExp2(arena.background, 0.145);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.34;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 45);
    this.camera.position.set(1.75, 1.45, 2.75);

    // Full 360-degree OrbitControls (azimuth unrestricted, zoomable, smooth damping on GPU)
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0.72, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = true;
    this.controls.minDistance = 1.65;
    this.controls.maxDistance = 8.5;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minAzimuthAngle = -Infinity;
    this.controls.maxAzimuthAngle = Infinity;
    this.controls.autoRotate = !this.isSoftwareGl && this.autoRotate;
    this.controls.autoRotateSpeed = 1.65;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    // Balanced three-point studio lighting
    this.hemiLight = new THREE.HemisphereLight(arena.hemiSky, arena.hemiGround, 0.68);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(arena.keyColor, 1.55);
    this.keyLight.position.set(-3.2, 4.8, 3.4);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.setScalar(1024);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 16;
    const d = 2.6;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(arena.rimColor, 0.62);
    this.rimLight.position.set(3.2, 2.8, -3.5);
    this.scene.add(this.rimLight);

    // Ground disc + carved stone turntable dais
    this.floorMat = new THREE.MeshStandardMaterial({
      color: board.groundTint,
      roughness: 0.92,
      metalness: 0.04,
      envMapIntensity: 0.16,
    });
    const floorGeo = new THREE.PlaneGeometry(40, 40);
    this.floorMesh = new THREE.Mesh(floorGeo, this.floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.position.y = -0.14;
    this.floorMesh.receiveShadow = true;
    this.scene.add(this.floorMesh);

    this.pedestalGroup = new THREE.Group();
    this.pedestalMat = new THREE.MeshStandardMaterial({
      color: board.borderColor,
      roughness: 0.78,
      metalness: 0.12,
      envMapIntensity: 0.2,
    });
    this.pedestalRingMat = new THREE.MeshStandardMaterial({
      color: ring.w.ringHex,
      emissive: ring.w.ringEmissive,
      emissiveIntensity: 0.25,
      roughness: 0.36,
      metalness: 0.65,
    });
    const goldTrimMat = new THREE.MeshStandardMaterial({
      color: board.trimGoldColor,
      roughness: 0.38,
      metalness: 0.82,
    });

    const baseStepGeo = new THREE.CylinderGeometry(0.95, 1.06, 0.1, 36);
    const baseStep = new THREE.Mesh(baseStepGeo, this.pedestalMat);
    baseStep.position.y = -0.09;
    baseStep.receiveShadow = true;
    baseStep.castShadow = true;

    const upperDeckGeo = new THREE.CylinderGeometry(0.76, 0.84, 0.08, 36);
    const upperDeck = new THREE.Mesh(upperDeckGeo, this.pedestalMat);
    upperDeck.position.y = -0.02;
    upperDeck.receiveShadow = true;
    upperDeck.castShadow = true;

    const outerGoldGeo = new THREE.TorusGeometry(0.84, 0.018, 8, 40);
    const outerGold = new THREE.Mesh(outerGoldGeo, goldTrimMat);
    outerGold.rotation.x = Math.PI / 2;
    outerGold.position.y = -0.04;

    const teamInlayGeo = new THREE.TorusGeometry(0.72, 0.022, 8, 40);
    const teamInlay = new THREE.Mesh(teamInlayGeo, this.pedestalRingMat);
    teamInlay.rotation.x = Math.PI / 2;
    teamInlay.position.y = 0.018;

    this.pedestalGroup.add(baseStep, upperDeck, outerGold, teamInlay);
    this.scene.add(this.pedestalGroup);

    this.disposables.push(
      floorGeo,
      this.floorMat,
      this.pedestalMat,
      this.pedestalRingMat,
      goldTrimMat,
      baseStepGeo,
      upperDeckGeo,
      outerGoldGeo,
      teamInlayGeo,
    );

    this.vfx = new BattleVFX(this.isSoftwareGl ? 60 : 120);
    this.scene.add(this.vfx.group);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
    window.addEventListener('orientationchange', this.onOrientationChange);

    this.lastTime = performance.now();
    this.tick();
  }

  setCharacter(
    color: PieceColor,
    unit: PreviewUnitKind,
    customization: CustomizationSettings,
  ): { availableClips: string[]; activeClipName: string; modelUrl: string; label: string } {
    if (this.currentPiece) {
      this.scene.remove(this.currentPiece.root);
      this.currentPiece.dispose();
      this.currentPiece = null;
    }

    this.currentRingPaletteId = customization.ringPaletteId;
    const ring = getRingPalette(customization.ringPaletteId)[color];
    this.pedestalRingMat.color.setHex(ring.ringHex);
    this.pedestalRingMat.emissive.setHex(ring.ringEmissive);

    const specType: PieceType = unit.kind === 'dama' ? (unit.isKing ? 'k' : 'p') : unit.type;
    const spec = resolvePieceSpec(color, specType, customization.armyPresetId);
    this.currentModelUrl = spec.url;

    const piece =
      unit.kind === 'dama'
        ? sharedModelLibrary.createDamaPiece(color, unit.isKing, 'e4', false, customization)
        : sharedModelLibrary.createPiece(color, unit.type, 'e4', false, customization);

    piece.root.rotation.y = 0; // Face +Z toward viewer camera initially
    piece.root.position.set(0, 0.02, 0);
    this.scene.add(piece.root);
    this.currentPiece = piece;
    this.currentRole = 'idle';
    let activeClipName = '';
    if (piece.mixer) {
      const idleAction = sharedModelLibrary.playRole(piece, 'idle', 0, this.animSpeed, true);
      activeClipName = idleAction?.getClip().name ?? '';
      piece.mixer.update(0.05);
    }

    // Frame vertically centered based on unit height (mounted Knight / Kings slightly taller)
    const isMounted = Boolean(piece.mount);
    const isTall = specType === 'k' || specType === 'q';
    this.controls.target.set(0, isMounted ? 0.85 : isTall ? 0.78 : 0.65, 0);
    this.fitCameraForAspect(isMounted);
    this.controls.update();

    const availableClips = piece.mixer ? sharedModelLibrary.getAvailableClips(spec.url) : [];
    const label =
      unit.kind === 'dama'
        ? unit.isKing
          ? 'Dama Flying King'
          : 'Dama Fighter'
        : spec.label;

    return { availableClips, activeClipName, modelUrl: spec.url, label };
  }

  playRole(role: AnimationRole): string | null {
    if (!this.currentPiece || !this.currentPiece.mixer) return null;
    this.currentRole = role;
    const action = sharedModelLibrary.playRole(
      this.currentPiece,
      role,
      0.16,
      this.animSpeed,
      true,
    );
    this.animPlaying = true;
    this.spawnRoleVfx(role);
    return action?.getClip().name ?? null;
  }

  playClipByName(clipName: string): boolean {
    if (!this.currentPiece || !this.currentPiece.mixer || !this.currentModelUrl) return false;
    const lower = clipName.toLowerCase();
    this.currentRole = lower.includes('walk') || lower.includes('run')
      ? 'walk'
      : lower.includes('spell')
        ? 'spell'
        : lower.includes('attack') || lower.includes('cheer') || lower.includes('spin')
          ? 'melee'
          : 'idle';
    const action = sharedModelLibrary.playRawClip(
      this.currentPiece,
      this.currentModelUrl,
      clipName,
      0.16,
      this.animSpeed,
      true,
    );
    this.animPlaying = true;
    if (lower.includes('spell')) this.spawnRoleVfx('spell');
    else if (lower.includes('attack') || lower.includes('hit')) this.spawnRoleVfx('melee');
    return Boolean(action);
  }

  private spawnRoleVfx(role: AnimationRole) {
    if (!this.currentPiece || this.isSoftwareGl) return;
    const color = getRingPalette(this.currentRingPaletteId)[this.currentPiece.color].spellHex;
    if (role === 'spell') {
      this.vfx.spawnSpellBurst(new THREE.Vector3(0, 0.3, 0), color, 18);
    } else if (role === 'melee' || role === 'spin' || role === 'dual') {
      this.vfx.spawnSparks(new THREE.Vector3(0, 0.45, 0.2), 14, 0xffd27a);
    } else if (role === 'cheer') {
      this.vfx.spawnSparks(new THREE.Vector3(0, 0.85, 0), 12, color);
    }
  }

  private fitCameraForAspect(isMounted: boolean) {
    const aspect = this.camera.aspect || 1;
    // Scale camera distance smoothly using inverse aspect on narrow portrait viewports
    // so full pedestal ring and outstretched weapon arms remain comfortably inside frame.
    const aspectScale = aspect < 1.15 ? Math.min(2.05, 1.18 / Math.max(0.5, aspect)) : 1.04;
    const baseDist = isMounted ? 1.18 : 1;
    const factor = aspectScale * baseDist;
    this.camera.position.set(1.75 * factor, 1.45 * factor, 2.75 * factor);
  }

  setAnimPlaying(playing: boolean) {
    this.animPlaying = playing;
  }

  setAnimSpeed(speed: number) {
    this.animSpeed = speed;
    if (this.currentPiece?.currentAction) {
      this.currentPiece.currentAction.timeScale = speed;
    }
  }

  setAutoRotate(enabled: boolean) {
    this.autoRotate = enabled;
    this.controls.autoRotate = !this.isSoftwareGl && enabled;
  }

  resetCamera() {
    const isMounted = Boolean(this.currentPiece?.mount);
    this.fitCameraForAspect(isMounted);
    this.controls.target.set(0, isMounted ? 0.85 : 0.72, 0);
    this.controls.update();
  }

  private handleResize() {
    if (this.disposed) return;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width <= 1 || height <= 1) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.currentPiece) {
      this.fitCameraForAspect(Boolean(this.currentPiece.mount));
      this.controls.update();
    }
    this.renderer.render(this.scene, this.camera);
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.totalElapsed += rawDt;

    if (this.currentPiece) {
      if (this.animPlaying) {
        this.currentPiece.mixer?.update(rawDt);
        if (this.currentPiece.mount) {
          const isWalk = this.currentRole === 'walk';
          const isBattle =
            this.currentRole === 'melee' ||
            this.currentRole === 'spin' ||
            this.currentRole === 'dual' ||
            this.currentRole === 'spell' ||
            this.currentRole === 'cheer';
          updateMountAnimation(this.currentPiece.mount, this.totalElapsed, isWalk, isBattle);
        }
      }
      if (this.currentPiece.crownMesh) {
        const cy =
          (this.currentPiece.crownMesh.userData.baseY as number | undefined) ??
          this.currentPiece.crownMesh.position.y;
        this.currentPiece.crownMesh.position.y = cy + Math.sin(this.totalElapsed * 2.4) * 0.02;
        this.currentPiece.crownMesh.rotation.y += rawDt * 0.55;
      }
    }

    // Gentle turntable rotation on software WebGL too when autoRotate is enabled
    if (this.isSoftwareGl && this.autoRotate && this.currentPiece) {
      this.currentPiece.root.rotation.y += rawDt * 0.65;
    }

    this.vfx.update(rawDt);
    this.controls.update();
    if (this.container.clientWidth > 1 && this.container.clientHeight > 1) {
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

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener('orientationchange', this.onOrientationChange);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.onContextLost, false);
    if (this.currentPiece) {
      this.currentPiece.dispose();
      this.currentPiece = null;
    }
    this.vfx.dispose();
    this.disposables.forEach((d) => d.dispose());
    this.controls.dispose();
    this.renderer.dispose();
    if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
  }
}
