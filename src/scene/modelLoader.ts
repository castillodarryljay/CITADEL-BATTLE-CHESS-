import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import {
  ANIMATION_CANDIDATES,
  MODEL_CONFIG,
  getUniqueModelUrls,
  type AnimationRole,
  type AttackStyle,
} from '../game/modelConfig';
import type { PieceColor, PieceType } from '../game/types';
import {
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
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Partial<Record<AnimationRole, THREE.AnimationAction>>;
  currentAction: THREE.AnimationAction | null;
  iconSprite: THREE.Sprite;
  contactShadow: THREE.Mesh;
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

  setContactShadowTexture(tex: THREE.Texture) {
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
  }

  async preloadAll(onProgress?: (info: LoadProgressInfo) => void): Promise<void> {
    THREE.Cache.enabled = true;
    const urls = getUniqueModelUrls();
    const total = urls.length;
    const progressByUrl = new Map<string, number>();
    let completed = 0;

    const report = (currentUrl: string) => {
      let sum = 0;
      urls.forEach((u) => {
        sum += progressByUrl.get(u) ?? 0;
      });
      const label = currentUrl.split('/').pop()?.replace('.glb', '') ?? 'Model';
      onProgress?.({
        loaded: completed,
        total,
        percent: Math.round((sum / total) * 100),
        currentLabel: label,
      });
    };

    const loadOne = (url: string): Promise<void> => {
      if (this.cache.has(url)) {
        progressByUrl.set(url, 1);
        completed++;
        report(url);
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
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
            reject(new Error(`Failed to load 3D model "${name}" (${url}): ${err instanceof Error ? err.message : 'Network error'}`));
          },
        );
      });
    };

    // Load with concurrency of 3 so mobile browsers never choke
    const queue = [...urls];
    const workers = Array.from({ length: 3 }, async () => {
      while (queue.length > 0) {
        const next = queue.shift();
        if (next) await loadOne(next);
      }
    });
    await Promise.all(workers);
  }

  private findClipForRole(entry: CachedModelEntry, role: AnimationRole): THREE.AnimationClip | null {
    const candidates = ANIMATION_CANDIDATES[role];
    for (const name of candidates) {
      const exact = entry.clipByName.get(name);
      if (exact) return exact;
    }
    // Case-insensitive fallback match at runtime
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

  createPiece(
    color: PieceColor,
    type: PieceType,
    square: string,
    showIcon: boolean,
  ): PieceInstance {
    const spec = MODEL_CONFIG[color][type];
    const entry = this.cache.get(spec.url);
    if (!entry) {
      throw new Error(`Model not loaded for ${color}_${type}: ${spec.url}`);
    }

    const root = new THREE.Group();
    root.name = `Piece_${color}_${type}_${this.instanceCounter}`;

    // Soft grounded contact shadow disc
    const contactShadow = new THREE.Mesh(
      this.contactShadowGeo,
      this.contactShadowMat ??
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.014;
    root.add(contactShadow);

    // Team-colored base ring plinth
    const baseRing = buildTeamBaseRing(color, type);
    root.add(baseRing);

    // Clone rigged skeleton character using SkeletonUtils.clone
    const cloned = cloneSkeleton(entry.gltf.scene);
    cloned.scale.setScalar(spec.scale);
    cloned.position.y = 0.05;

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

    // Measure exact visual height of the cloned piece so crowns & floating icons never clip helmets/hats
    root.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(cloned);
    const topLocalY = Number.isFinite(bounds.max.y) ? bounds.max.y : spec.scale * 2.8;

    // Attach ornate gold crown for King and Queen perched cleanly above helmet/hat
    if (spec.hasCrown) {
      const crown = buildGoldCrown(type === 'k');
      crown.position.set(0, topLocalY - 0.04, 0);
      crown.scale.setScalar(type === 'k' ? 0.62 : 0.56);
      root.add(crown);
    }

    // Floating piece medallion sprite
    const iconSprite = buildFloatingIconSprite(color, type, spec.iconGlyph);
    iconSprite.position.y = topLocalY + (spec.hasCrown ? 0.48 : 0.32);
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

    const piece: PieceInstance = {
      id: `p_${this.instanceCounter++}`,
      color,
      type,
      square,
      attackStyle: spec.attackStyle,
      root,
      modelRoot: cloned,
      mixer,
      actions,
      currentAction: idleAction ?? null,
      iconSprite,
      contactShadow,
      materials,
      baseEmissive,
      dispose: () => {
        mixer.stopAllAction();
        mixer.uncacheRoot(cloned);
        materials.forEach((m) => m.dispose());
        (iconSprite.material as THREE.Material).dispose();
      },
    };
    return piece;
  }

  playRole(piece: PieceInstance, role: AnimationRole, fadeDuration = 0.16, speed = 1): THREE.AnimationAction | null {
    const next = piece.actions[role] ?? piece.actions.idle ?? null;
    if (!next) return null;
    if (piece.currentAction === next && (role === 'idle' || role === 'walk')) {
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

  dispose() {
    this.contactShadowGeo.dispose();
    this.contactShadowMat?.dispose();
    this.cache.clear();
  }
}
