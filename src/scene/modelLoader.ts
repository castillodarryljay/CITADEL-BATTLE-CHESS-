import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import {
  ANIMATION_CANDIDATES,
  getUniqueModelUrls,
  type AnimationRole,
  type AttackStyle,
} from '../game/modelConfig';
import {
  DEFAULT_CUSTOMIZATION,
  getRingPalette,
  resolvePieceSpec,
} from '../game/themes';
import type { CustomizationSettings, PieceColor, PieceType } from '../game/types';
import { buildKnightMount, type KnightMountRig } from './proceduralMount';
import {
  buildDamaPieceMesh,
  buildFloatingIconSprite,
  buildGoldCrown,
  buildProceduralShield,
  buildProceduralWeapon,
  buildTeamBaseRing,
} from './proceduralWeapons';

export interface CachedModelEntry {
  gltf: GLTF;
  clipByName: Map<string, THREE.AnimationClip>;
  availableClipNames: string[];
}

export interface PieceInstance {
  id: string;
  color: PieceColor;
  type: PieceType;
  square: string;
  attackStyle: AttackStyle;
  isDamaPiece: boolean;
  isDamaKing: boolean;
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  mount: KnightMountRig | null;
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<AnimationRole, THREE.AnimationAction>>;
  currentAction: THREE.AnimationAction | null;
  iconSprite: THREE.Sprite;
  contactShadow: THREE.Mesh;
  crownMesh: THREE.Object3D | null;
  baseY: number;
  materials: THREE.MeshStandardMaterial[];
  baseEmissive: Map<THREE.MeshStandardMaterial, { hex: number; intensity: number }>;
  dispose: () => void;
}

export interface LoadProgressInfo {
  loaded: number;
  total: number;
  percent: number;
  currentLabel: string;
}

export class ModelLibrary {
  private cache = new Map<string, CachedModelEntry>();
  private loader = new GLTFLoader();
  private contactShadowGeo = new THREE.CircleGeometry(0.46, 20);
  private contactShadowMat: THREE.MeshBasicMaterial | null = null;
  private instanceCounter = 1;
  private preloadPromise: Promise<void> | null = null;
  private progressListeners = new Set<(info: LoadProgressInfo) => void>();
  private lastProgress: LoadProgressInfo = {
    loaded: 0,
    total: 0,
    percent: 0,
    currentLabel: 'Model',
  };

  private getOrCreateContactShadowMat(): THREE.MeshBasicMaterial {
    if (!this.contactShadowMat) {
      this.contactShadowMat = new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      });
    }
    return this.contactShadowMat;
  }

  setContactShadowTexture(tex: THREE.Texture) {
    this.contactShadowMat?.dispose();
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
  }

  async preloadAll(onProgress?: (info: LoadProgressInfo) => void): Promise<void> {
    // ModelLibrary.cache already retains parsed GLTF scenes; keeping global THREE.Cache disabled
    // prevents ImageBitmapLoader from caching revoked blob: texture URLs or raw ArrayBuffers.
    THREE.Cache.enabled = false;
    const urls = getUniqueModelUrls();
    const total = urls.length;

    if (urls.every((u) => this.cache.has(u))) {
      const doneInfo: LoadProgressInfo = {
        loaded: total,
        total,
        percent: 100,
        currentLabel: urls[urls.length - 1]?.split('/').pop()?.replace('.glb', '') ?? 'Model',
      };
      this.lastProgress = doneInfo;
      onProgress?.(doneInfo);
      return;
    }

    if (onProgress) {
      this.progressListeners.add(onProgress);
      if (this.preloadPromise && this.lastProgress.total > 0) {
        onProgress(this.lastProgress);
      }
    }

    if (this.preloadPromise) {
      try {
        await this.preloadPromise;
      } finally {
        if (onProgress) this.progressListeners.delete(onProgress);
      }
      return;
    }

    const progressByUrl = new Map<string, number>();
    let completed = 0;

    const report = (currentUrl: string) => {
      let sum = 0;
      urls.forEach((u) => {
        sum += progressByUrl.get(u) ?? 0;
      });
      const label = currentUrl.split('/').pop()?.replace('.glb', '') ?? 'Model';
      const info: LoadProgressInfo = {
        loaded: completed,
        total,
        percent: Math.round((sum / total) * 100),
        currentLabel: label,
      };
      this.lastProgress = info;
      this.progressListeners.forEach((cb) => cb(info));
    };

    const loadAttempt = (url: string): Promise<void> =>
      new Promise<void>((resolve, reject) => {
        this.loader.load(
          url,
          (gltf) => {
            const clipByName = new Map<string, THREE.AnimationClip>();
            const availableClipNames: string[] = [];
            for (const clip of gltf.animations) {
              clipByName.set(clip.name, clip);
              availableClipNames.push(clip.name);
            }
            this.cache.set(url, { gltf, clipByName, availableClipNames });
            progressByUrl.set(url, 1);
            completed++;
            report(url);
            resolve();
          },
          (event) => {
            if (event.total > 0) {
              progressByUrl.set(url, Math.min(0.99, event.loaded / event.total));
              report(url);
            }
          },
          (err) => {
            const name = url.split('/').pop() ?? url;
            if (typeof navigator !== 'undefined' && !navigator.onLine) {
              reject(
                new Error(
                  `Offline and "${name}" is not cached yet. Connect to the internet once so all 9 3D army models save for offline play.`,
                ),
              );
              return;
            }
            reject(
              new Error(
                `Failed to load 3D model "${name}" (${url}): ${err instanceof Error ? err.message : 'Network error'}`,
              ),
            );
          },
        );
      });

    const loadOne = async (url: string): Promise<void> => {
      if (this.cache.has(url)) {
        progressByUrl.set(url, 1);
        completed++;
        report(url);
        return;
      }
      try {
        await loadAttempt(url);
      } catch (firstErr) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          throw firstErr;
        }
        progressByUrl.set(url, 0);
        await new Promise((r) => setTimeout(r, 250));
        await loadAttempt(url);
      }
    };

    const queue = [...urls];
    const workers = Array.from({ length: 2 }, async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        if (next) await loadOne(next);
      }
    });

    this.preloadPromise = Promise.all(workers).then(() => undefined);
    try {
      await this.preloadPromise;
    } finally {
      this.preloadPromise = null;
      if (onProgress) this.progressListeners.delete(onProgress);
    }
  }

  private findClipForRole(entry: CachedModelEntry, role: AnimationRole): THREE.AnimationClip | null {
    const candidates = ANIMATION_CANDIDATES[role];
    for (const name of candidates) {
      const exact = entry.clipByName.get(name);
      if (exact) return exact;
    }
    const lowerCandidates = candidates.map((c) => c.toLowerCase());
    for (const name of entry.availableClipNames) {
      const ln = name.toLowerCase();
      if (lowerCandidates.some((c) => ln.includes(c))) {
        return entry.clipByName.get(name) ?? null;
      }
    }
    if (role === 'idle' && entry.gltf.animations.length > 0) {
      return entry.gltf.animations[0];
    }
    return null;
  }

  createDamaPiece(
    color: PieceColor,
    isKing: boolean,
    square: string,
    showIcon: boolean,
    customization: CustomizationSettings = DEFAULT_CUSTOMIZATION,
  ): PieceInstance {
    // 3D animated character fighters for Filipino Dama (default!)
    if (customization.damaPieceStyle === 'characters') {
      const charType: PieceType = isKing ? 'k' : 'p';
      const piece = this.createPiece(color, charType, square, showIcon && isKing, customization);
      piece.isDamaPiece = true;
      piece.isDamaKing = isKing;
      piece.root.name = `DamaChar_${color}_${isKing ? 'K' : 'P'}_${piece.id}`;
      // Slightly bolder presence for unpromoted Dama fighters; extra presence + crown for Flying Kings
      const scaleMul = isKing ? 1.04 : 1.08;
      piece.modelRoot.scale.multiplyScalar(scaleMul);
      if (piece.crownMesh) {
        const scaledY = piece.crownMesh.position.y * scaleMul;
        piece.crownMesh.position.y = scaledY;
        piece.crownMesh.userData.baseY = scaledY;
      }
      piece.iconSprite.position.y *= scaleMul;
      return piece;
    }

    const palette = getRingPalette(customization.ringPaletteId)[color];
    const root = new THREE.Group();
    root.name = `Dama_${color}_${isKing ? 'K' : 'P'}_${this.instanceCounter}`;

    const contactShadow = new THREE.Mesh(
      this.contactShadowGeo,
      this.getOrCreateContactShadowMat(),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.014;
    contactShadow.scale.setScalar(1.08);
    root.add(contactShadow);

    const { group, materials } = buildDamaPieceMesh(color, isKing, palette);
    root.add(group);

    const baseEmissive = new Map<THREE.MeshStandardMaterial, { hex: number; intensity: number }>();
    for (const m of materials) {
      baseEmissive.set(m, { hex: m.emissive.getHex(), intensity: m.emissiveIntensity });
    }

    const iconSprite = buildFloatingIconSprite(color, isKing ? 'k' : 'p', isKing ? '♔' : '●', palette);
    iconSprite.position.y = isKing ? 1.05 : 0.6;
    iconSprite.visible = showIcon && isKing;
    root.add(iconSprite);

    return {
      id: `d_${this.instanceCounter++}`,
      color,
      type: isKing ? 'k' : 'p',
      square,
      attackStyle: 'melee',
      isDamaPiece: true,
      isDamaKing: isKing,
      root,
      modelRoot: group,
      mount: null,
      mixer: null,
      actions: {},
      currentAction: null,
      iconSprite,
      contactShadow,
      crownMesh: null,
      baseY: 0,
      materials,
      baseEmissive,
      dispose: () => {
        materials.forEach((m) => m.dispose());
        (iconSprite.material as THREE.Material).dispose();
      },
    };
  }

  createPiece(
    color: PieceColor,
    type: PieceType,
    square: string,
    showIcon: boolean,
    customization: CustomizationSettings = DEFAULT_CUSTOMIZATION,
  ): PieceInstance {
    const spec = resolvePieceSpec(color, type, customization.armyPresetId);
    const palette = getRingPalette(customization.ringPaletteId)[color];
    const entry = this.cache.get(spec.url);
    if (!entry) {
      throw new Error(`Model not loaded for ${color}_${type}: ${spec.url}`);
    }

    const root = new THREE.Group();
    root.name = `Piece_${color}_${type}_${this.instanceCounter}`;

    // Soft grounded contact shadow disc (slightly larger for mounted Knights)
    const contactShadow = new THREE.Mesh(
      this.contactShadowGeo,
      this.getOrCreateContactShadowMat(),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.014;
    if (type === 'n') contactShadow.scale.setScalar(1.22);
    root.add(contactShadow);

    // Team-colored base ring plinth
    const baseRing = buildTeamBaseRing(color, type, palette);
    root.add(baseRing);

    // Build Warhorse or Skeletal Steed mount for every Knight!
    let mount: KnightMountRig | null = null;
    if (type === 'n') {
      const mountVariant =
        customization.knightMountStyle === 'auto'
          ? spec.url.includes('Skeleton')
            ? 'skeletal'
            : 'warhorse'
          : customization.knightMountStyle;
      mount = buildKnightMount(mountVariant, palette.ringHex);
      mount.group.position.y = 0.04;
      mount.group.scale.setScalar(0.95);
      root.add(mount.group);
    }

    // Clone rigged skeleton character using SkeletonUtils.clone
    const cloned = cloneSkeleton(entry.gltf.scene);
    const riderScale = mount ? spec.scale * 0.8 : spec.scale;
    cloned.scale.setScalar(riderScale);
    cloned.position.y = mount ? mount.seatY * 0.95 + 0.01 : 0.05;
    if (mount) {
      cloned.position.z = -0.02;
    }

    // Filter weapon meshes on Adventurers & clone materials for independent fade/flash
    const showSet = new Set(spec.showWeaponMeshes);
    const materials: THREE.MeshStandardMaterial[] = [];
    const baseEmissive = new Map<THREE.MeshStandardMaterial, { hex: number; intensity: number }>();

    cloned.traverse((obj) => {
      if (spec.weaponFilterKeywords.length > 0 && obj.name) {
        const lower = obj.name.toLowerCase();
        const isWeaponNode = spec.weaponFilterKeywords.some((kw) => lower.includes(kw));
        if (isWeaponNode) {
          obj.visible = showSet.has(obj.name);
        }
      }

      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (mesh.material) {
          const cloneMat = (m: THREE.Material) => {
            const c = m.clone() as THREE.MeshStandardMaterial;
            if (c.isMeshStandardMaterial) {
              c.envMapIntensity = 0.22;
              materials.push(c);
              baseEmissive.set(c, {
                hex: c.emissive.getHex(),
                intensity: c.emissiveIntensity,
              });
            }
            return c;
          };
          mesh.material = Array.isArray(mesh.material)
            ? mesh.material.map(cloneMat)
            : cloneMat(mesh.material);
        }
      }
    });

    // Attach procedural weapons to Skeleton models (which don't bundle weapon meshes)
    if (spec.proceduralWeapon) {
      const rightSlot = cloned.getObjectByName('handslot.r') || cloned.getObjectByName('hand.r');
      const leftSlot = cloned.getObjectByName('handslot.l') || cloned.getObjectByName('hand.l');
      if (rightSlot) {
        const weapon = buildProceduralWeapon(spec.proceduralWeapon);
        weapon.scale.setScalar(1.0);
        rightSlot.add(weapon);
      }
      if (spec.proceduralWeapon === 'twin_blades' && leftSlot) {
        const offhand = buildProceduralWeapon('bone_dagger');
        leftSlot.add(offhand);
      }
      if (spec.proceduralShield && leftSlot) {
        const shield = buildProceduralShield();
        shield.position.set(0, 0.1, 0.1);
        shield.rotation.y = Math.PI / 2;
        leftSlot.add(shield);
      }
    }

    root.add(cloned);

    // Measure exact visual height of the entire piece (including horse mount for Knights!)
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(cloned);
    const topLocalY = Number.isFinite(bounds.max.y)
      ? bounds.max.y
      : (mount ? 1.55 : spec.scale * 2.8);

    // Attach ornate gold crown for King and Queen perched cleanly above helmet/hat
    let crownMesh: THREE.Object3D | null = null;
    if (spec.hasCrown) {
      const crown = buildGoldCrown(type === 'k');
      crown.position.set(0, topLocalY - 0.04, 0);
      crown.scale.setScalar(type === 'k' ? 0.62 : 0.56);
      crown.userData.baseY = crown.position.y;
      root.add(crown);
      crownMesh = crown;
    }

    // Floating piece medallion sprite
    const iconSprite = buildFloatingIconSprite(color, type, spec.iconGlyph, palette);
    iconSprite.position.y = topLocalY + (spec.hasCrown ? 0.48 : 0.34);
    iconSprite.visible = showIcon;
    root.add(iconSprite);

    // Independent AnimationMixer per piece instance
    const mixer = new THREE.AnimationMixer(cloned);
    const actions: Partial<Record<AnimationRole, THREE.AnimationAction>> = {};
    (Object.keys(ANIMATION_CANDIDATES) as AnimationRole[]).forEach((role) => {
      const clip = this.findClipForRole(entry, role);
      if (clip) {
        const action = mixer.clipAction(clip);
        if (role === 'idle' || role === 'walk') {
          action.loop = THREE.LoopRepeat;
        } else {
          action.loop = THREE.LoopOnce;
          action.clampWhenFinished = role === 'death';
        }
        actions[role] = action;
      }
    });

    // Orient facing opponent army
    root.rotation.y = color === 'w' ? Math.PI : 0;

    // Start in idle with slight phase offset so armies breathe organically
    const idleAction = actions.idle;
    if (idleAction) {
      idleAction.play();
      idleAction.time = Math.random() * idleAction.getClip().duration;
    }

    return {
      id: `p_${this.instanceCounter++}`,
      color,
      type,
      square,
      attackStyle: spec.attackStyle,
      isDamaPiece: false,
      isDamaKing: false,
      root,
      modelRoot: cloned,
      mount,
      mixer,
      actions,
      currentAction: idleAction ?? null,
      iconSprite,
      contactShadow,
      crownMesh,
      baseY: 0,
      materials,
      baseEmissive,
      dispose: () => {
        mixer.stopAllAction();
        mixer.uncacheRoot(cloned);
        mount?.dispose();
        materials.forEach((m) => m.dispose());
        (iconSprite.material as THREE.Material).dispose();
      },
    };
  }

  playRole(
    piece: PieceInstance,
    role: AnimationRole,
    fadeDuration = 0.16,
    speed = 1,
    loopRepeat = false,
  ): THREE.AnimationAction | null {
    if (!piece.mixer) return null;
    const next = piece.actions[role] ?? piece.actions.idle ?? null;
    if (!next) return null;
    if (loopRepeat) {
      next.loop = THREE.LoopRepeat;
      next.clampWhenFinished = false;
    } else if (role !== 'idle' && role !== 'walk') {
      next.loop = THREE.LoopOnce;
      next.clampWhenFinished = role === 'death';
    }
    if (piece.currentAction === next && (role === 'idle' || role === 'walk' || loopRepeat)) {
      next.timeScale = speed;
      return next;
    }
    if (piece.currentAction && piece.currentAction !== next) {
      piece.currentAction.fadeOut(fadeDuration);
    }
    next.reset().fadeIn(fadeDuration).play();
    next.timeScale = speed;
    piece.currentAction = next;
    return next;
  }

  getAvailableClips(url: string): string[] {
    return this.cache.get(url)?.availableClipNames ?? [];
  }

  getRoleClipName(url: string, role: AnimationRole): string | null {
    const entry = this.cache.get(url);
    if (!entry) return null;
    return this.findClipForRole(entry, role)?.name ?? null;
  }

  playRawClip(
    piece: PieceInstance,
    url: string,
    clipName: string,
    fadeDuration = 0.16,
    speed = 1,
    loopRepeat = true,
  ): THREE.AnimationAction | null {
    if (!piece.mixer) return null;
    const entry = this.cache.get(url);
    const clip = entry?.clipByName.get(clipName);
    if (!clip) return null;
    const next = piece.mixer.clipAction(clip);
    next.loop = loopRepeat ? THREE.LoopRepeat : THREE.LoopOnce;
    next.clampWhenFinished = !loopRepeat;
    if (piece.currentAction && piece.currentAction !== next) {
      piece.currentAction.fadeOut(fadeDuration);
    }
    next.reset().fadeIn(fadeDuration).play();
    next.timeScale = speed;
    piece.currentAction = next;
    return next;
  }

  dispose() {
    // Keep preloaded GLB cache intact so reopening scenes or 360° viewer stays instant & offline-ready
    this.contactShadowMat?.dispose();
    this.contactShadowMat = null;
  }
}

export const sharedModelLibrary = new ModelLibrary();

