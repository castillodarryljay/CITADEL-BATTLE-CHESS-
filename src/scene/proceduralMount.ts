import * as THREE from 'three';

export interface KnightMountRig {
  group: THREE.Group;
  seatY: number;
  legs: THREE.Group[];
  headPivot: THREE.Group;
  tailPivot: THREE.Group;
  phase: number;
  dispose: () => void;
}

/**
 * Builds a stylized, balanced-albedo 3D mount for Knight pieces:
 * - 'warhorse': noble armored bay warhorse with leather saddle & team caparison
 * - 'skeletal': dark obsidian & bone nightmare steed with subtle glowing eyes
 */
export function buildKnightMount(
  variant: 'warhorse' | 'skeletal',
  teamColorHex: number,
  phase = Math.random() * Math.PI * 2,
): KnightMountRig {
  const group = new THREE.Group();
  group.name = variant === 'warhorse' ? 'WarhorseMount' : 'SkeletalSteedMount';
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends THREE.BufferGeometry | THREE.Material>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

  const isSkeleton = variant === 'skeletal';

  const coatMat = track(
    new THREE.MeshStandardMaterial({
      color: isSkeleton ? 0x26242a : 0x6b452c,
      roughness: isSkeleton ? 0.72 : 0.82,
      metalness: isSkeleton ? 0.14 : 0.04,
      envMapIntensity: 0.2,
    }),
  );

  const boneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc2b9a8,
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.18,
    }),
  );

  const maneMat = track(
    new THREE.MeshStandardMaterial({
      color: isSkeleton ? 0x16141a : 0x2b1b12,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );

  const hoofMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1c1917,
      roughness: 0.55,
      metalness: 0.2,
    }),
  );

  const leatherMat = track(
    new THREE.MeshStandardMaterial({
      color: isSkeleton ? 0x24191c : 0x3f2616,
      roughness: 0.72,
      metalness: 0.12,
    }),
  );

  const caparisonMat = track(
    new THREE.MeshStandardMaterial({
      color: teamColorHex,
      roughness: 0.78,
      metalness: 0.08,
      envMapIntensity: 0.18,
    }),
  );

  const metalMat = track(
    new THREE.MeshStandardMaterial({
      color: isSkeleton ? 0x52525b : 0xb89143,
      roughness: 0.36,
      metalness: 0.78,
      envMapIntensity: 0.3,
    }),
  );

  // Subtle steed eyes (low emissive so zero bloom halo!)
  const eyeMat = track(
    new THREE.MeshStandardMaterial({
      color: isSkeleton ? 0xf87171 : 0x1c1917,
      emissive: isSkeleton ? 0xb91c1c : 0x000000,
      emissiveIntensity: isSkeleton ? 0.85 : 0,
      roughness: 0.25,
    }),
  );

  // Body (barrel torso + chest + haunches facing +Z)
  const torsoY = 0.54;
  const barrel = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.185, 0.195, 0.62, 12)),
    coatMat,
  );
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, torsoY, 0);
  barrel.castShadow = true;
  barrel.receiveShadow = true;
  group.add(barrel);

  const chest = new THREE.Mesh(track(new THREE.SphereGeometry(0.205, 12, 10)), coatMat);
  chest.position.set(0, torsoY + 0.01, 0.27);
  chest.scale.set(0.96, 1.0, 1.05);
  chest.castShadow = true;
  group.add(chest);

  const haunch = new THREE.Mesh(track(new THREE.SphereGeometry(0.205, 12, 10)), coatMat);
  haunch.position.set(0, torsoY + 0.02, -0.27);
  haunch.scale.set(0.98, 1.02, 1.05);
  haunch.castShadow = true;
  group.add(haunch);

  // Subtle skeletal ribs accent for Skeletal Steed
  if (isSkeleton) {
    const ribGeo = track(new THREE.TorusGeometry(0.192, 0.018, 6, 14, Math.PI * 1.15));
    for (let i = 0; i < 3; i++) {
      const rib = new THREE.Mesh(ribGeo, boneMat);
      rib.position.set(0, torsoY - 0.01, -0.1 + i * 0.11);
      rib.rotation.z = -Math.PI * 0.08;
      rib.rotation.y = Math.PI;
      group.add(rib);
    }
  }

  // Team caparison cloth blanket draped across flanks
  const blanket = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.42, 0.24, 0.44)),
    caparisonMat,
  );
  blanket.position.set(0, torsoY + 0.06, -0.02);
  blanket.castShadow = true;
  group.add(blanket);

  const trimBand = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.435, 0.032, 0.46)),
    metalMat,
  );
  trimBand.position.set(0, torsoY - 0.055, -0.02);
  group.add(trimBand);

  // Front armored barding / chest plate
  const breastplate = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.29, 0.14, 0.06)),
    metalMat,
  );
  breastplate.position.set(0, torsoY - 0.02, 0.45);
  breastplate.rotation.x = -0.2;
  group.add(breastplate);

  // Leather saddle with cantle & pommel
  const saddle = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.26, 0.07, 0.3)),
    leatherMat,
  );
  saddle.position.set(0, torsoY + 0.185, -0.02);
  group.add(saddle);

  const pommel = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.24, 0.08, 0.05)),
    metalMat,
  );
  pommel.position.set(0, torsoY + 0.23, 0.11);
  group.add(pommel);

  const cantle = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.24, 0.09, 0.05)),
    leatherMat,
  );
  cantle.position.set(0, torsoY + 0.24, -0.15);
  cantle.rotation.x = -0.2;
  group.add(cantle);

  // Articulated Head & Neck Pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, torsoY + 0.08, 0.32);

  const neck = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.095, 0.145, 0.42, 10)),
    isSkeleton ? boneMat : coatMat,
  );
  neck.position.set(0, 0.16, 0.12);
  neck.rotation.x = 0.56;
  neck.castShadow = true;
  headPivot.add(neck);

  // Flowing mane ridge
  const mane = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.05, 0.36, 0.12)),
    maneMat,
  );
  mane.position.set(0, 0.2, 0.02);
  mane.rotation.x = 0.52;
  headPivot.add(mane);

  // Head / skull
  const head = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.165, 0.155, 0.28)),
    isSkeleton ? boneMat : coatMat,
  );
  head.position.set(0, 0.33, 0.28);
  head.rotation.x = 0.26;
  head.castShadow = true;
  headPivot.add(head);

  // Muzzle / snout
  const muzzle = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.125, 0.11, 0.18)),
    isSkeleton ? boneMat : leatherMat,
  );
  muzzle.position.set(0, 0.285, 0.45);
  muzzle.rotation.x = 0.35;
  muzzle.castShadow = true;
  headPivot.add(muzzle);

  // Eyes
  const eyeGeo = track(new THREE.SphereGeometry(0.022, 8, 8));
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(0.082, 0.35, 0.33);
  const eyeR = eyeL.clone();
  eyeR.position.x = -0.082;
  headPivot.add(eyeL, eyeR);

  // Ears
  const earGeo = track(new THREE.ConeGeometry(0.032, 0.11, 5));
  const earL = new THREE.Mesh(earGeo, isSkeleton ? boneMat : coatMat);
  earL.position.set(0.058, 0.44, 0.2);
  earL.rotation.x = -0.15;
  earL.rotation.z = -0.18;
  const earR = earL.clone();
  earR.position.x = -0.058;
  earR.rotation.z = 0.18;
  headPivot.add(earL, earR);

  // Chanfron forehead armor crest
  const chanfron = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.07, 0.03, 0.24)),
    metalMat,
  );
  chanfron.position.set(0, 0.405, 0.32);
  chanfron.rotation.x = 0.28;
  headPivot.add(chanfron);

  // Gold/iron bridle bit
  const bridle = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.075, 0.012, 6, 12)),
    metalMat,
  );
  bridle.position.set(0, 0.29, 0.44);
  bridle.rotation.y = Math.PI / 2;
  headPivot.add(bridle);

  group.add(headPivot);

  // Articulated Tail Pivot
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, torsoY + 0.06, -0.45);
  const tailMain = new THREE.Mesh(
    track(new THREE.ConeGeometry(0.065, 0.44, 7)),
    maneMat,
  );
  tailMain.position.set(0, -0.18, -0.1);
  tailMain.rotation.x = Math.PI - 0.38;
  tailMain.castShadow = true;
  tailPivot.add(tailMain);
  group.add(tailPivot);

  // 4 Articulated Legs with hooves
  const legs: THREE.Group[] = [];
  const legOffsets: Array<[number, number]> = [
    [0.12, 0.25],   // front left
    [-0.12, 0.25],  // front right
    [0.12, -0.26],  // rear left
    [-0.12, -0.26], // rear right
  ];

  const upperGeo = track(new THREE.CylinderGeometry(0.056, 0.044, 0.26, 8));
  const lowerGeo = track(new THREE.CylinderGeometry(0.038, 0.032, 0.24, 8));
  const hoofGeo = track(new THREE.CylinderGeometry(0.044, 0.052, 0.06, 8));
  const legMat = isSkeleton ? boneMat : coatMat;

  for (const [lx, lz] of legOffsets) {
    const legPivot = new THREE.Group();
    legPivot.position.set(lx, torsoY - 0.08, lz);

    const upper = new THREE.Mesh(upperGeo, legMat);
    upper.position.y = -0.11;
    upper.castShadow = true;

    const lower = new THREE.Mesh(lowerGeo, legMat);
    lower.position.y = -0.32;
    lower.castShadow = true;

    const hoof = new THREE.Mesh(hoofGeo, hoofMat);
    hoof.position.y = -0.44;
    hoof.castShadow = true;

    legPivot.add(upper, lower, hoof);
    group.add(legPivot);
    legs.push(legPivot);
  }

  return {
    group,
    seatY: torsoY + 0.16,
    legs,
    headPivot,
    tailPivot,
    phase,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/**
 * Updates subtle idle breathing or heroic gallop stride for mounted Knights.
 */
export function updateMountAnimation(
  mount: KnightMountRig,
  elapsed: number,
  isMoving: boolean,
  isBattle: boolean,
) {
  if (isMoving) {
    const stride = elapsed * 14.5 + mount.phase;
    const amp = isBattle ? 0.42 : 0.52;
    mount.legs[0].rotation.x = Math.sin(stride) * amp;
    mount.legs[1].rotation.x = Math.sin(stride + 0.9) * amp;
    mount.legs[2].rotation.x = Math.sin(stride + Math.PI + 0.5) * amp;
    mount.legs[3].rotation.x = Math.sin(stride + Math.PI) * amp;
    mount.headPivot.rotation.x = 0.08 + Math.sin(stride * 2) * 0.07;
    mount.tailPivot.rotation.x = 0.22 + Math.sin(stride) * 0.12;
  } else {
    const breath = elapsed * 2.1 + mount.phase;
    for (const l of mount.legs) {
      l.rotation.x *= 0.85;
    }
    mount.headPivot.rotation.x = Math.sin(breath) * 0.045;
    mount.tailPivot.rotation.z = Math.sin(breath * 1.4) * 0.08;
    mount.tailPivot.rotation.x = 0.04 + Math.cos(breath) * 0.04;
  }
}
