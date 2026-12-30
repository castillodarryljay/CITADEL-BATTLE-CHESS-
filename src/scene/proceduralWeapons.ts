import * as THREE from 'three';
import type { PieceType } from '../game/types';
import { PIECE_TEAM_COLORS, type ProceduralWeaponType } from '../game/modelConfig';

export interface CustomTeamColors {
  ringHex: number;
  ringEmissive: number;
  accentHex: number;
  spellHex: number;
  plinthHex?: number;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
}

function makeBladeMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xb7c2cc,
    metalness: 0.9,
    roughness: 0.22,
  });
}

function makeDarkIronMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x2c2f36,
    metalness: 0.85,
    roughness: 0.34,
  });
}

function makeHandleMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x4b3525,
    metalness: 0.08,
    roughness: 0.78,
  });
}

function makeGoldMat(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xdca93c,
    metalness: 0.85,
    roughness: 0.28,
    emissive: 0x3b2604,
    emissiveIntensity: 0.1,
  });
}

/**
 * Composite multi-part ornate gold crown for Kings, Queens, and Flying Dama pieces.
 */
export function buildGoldCrown(isKing: boolean): THREE.Group {
  const crown = new THREE.Group();
  crown.name = 'GoldCrown';
  const goldMat = makeGoldMat();

  const bandGeo = new THREE.CylinderGeometry(0.28, 0.24, 0.14, 16, 1, true);
  const bandMat = goldMat.clone();
  bandMat.side = THREE.DoubleSide;
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.position.y = 0.07;
  band.castShadow = true;
  crown.add(band);

  const rimGeo = new THREE.TorusGeometry(0.25, 0.032, 8, 18);
  const rim = new THREE.Mesh(rimGeo, goldMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.02;
  crown.add(rim);

  const spikeCount = isKing ? 6 : 5;
  const spikeGeo = new THREE.ConeGeometry(0.06, isKing ? 0.22 : 0.18, 5);
  const gemGeo = new THREE.OctahedronGeometry(0.045, 0);
  const gemMat = new THREE.MeshStandardMaterial({
    color: isKing ? 0xef4444 : 0x3b82f6,
    metalness: 0.3,
    roughness: 0.12,
    emissive: isKing ? 0x991b1b : 0x1d4ed8,
    emissiveIntensity: 0.22,
  });

  for (let i = 0; i < spikeCount; i++) {
    const angle = (i / spikeCount) * Math.PI * 2;
    const spike = new THREE.Mesh(spikeGeo, goldMat);
    spike.position.set(Math.cos(angle) * 0.26, 0.22, Math.sin(angle) * 0.26);
    spike.rotation.z = -Math.cos(angle) * 0.15;
    spike.rotation.x = Math.sin(angle) * 0.15;
    crown.add(spike);

    const gem = new THREE.Mesh(gemGeo, gemMat);
    gem.position.set(Math.cos(angle) * 0.27, 0.08, Math.sin(angle) * 0.27);
    crown.add(gem);
  }

  if (isKing) {
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.05), goldMat);
    crossV.position.y = 0.32;
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.045), goldMat);
    crossH.position.y = 0.34;
    crown.add(crossV, crossH);
  }

  return crown;
}

/**
 * Multi-part procedural weapons attached to Skeleton army hand slots
 * (KayKit Skeleton GLBs ship without embedded weapons).
 */
export function buildProceduralWeapon(type: ProceduralWeaponType): THREE.Group {
  const g = new THREE.Group();
  g.name = `ProceduralWeapon_${type}`;
  const blade = makeBladeMat();
  const darkIron = makeDarkIronMat();
  const handle = makeHandleMat();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xdca93c,
    metalness: 0.82,
    roughness: 0.26,
    emissive: 0x452a05,
    emissiveIntensity: 0.14,
  });

  if (type === 'bone_dagger' || type === 'twin_blades') {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.34, 8), handle);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.09), darkIron);
    guard.position.y = 0.17;
    const steel = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.85, 4), blade);
    steel.scale.set(1, 1, 0.38);
    steel.position.y = 0.62;
    g.add(grip, guard, steel);
    g.rotation.x = Math.PI / 2;
    g.position.set(0, 0.04, 0.1);
    return g;
  }

  if (type === 'obsidian_axe') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.85, 8), handle);
    shaft.position.y = 0.52;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.26, 8), darkIron);
    collar.position.y = 1.24;
    const headShape = new THREE.Shape();
    headShape.moveTo(0, -0.24);
    headShape.lineTo(0.58, -0.44);
    headShape.quadraticCurveTo(0.72, 0, 0.58, 0.44);
    headShape.lineTo(0, 0.24);
    headShape.closePath();
    const axeGeo = new THREE.ExtrudeGeometry(headShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelSize: 0.02,
      bevelThickness: 0.02,
      bevelSegments: 2,
    });
    axeGeo.center();
    const headL = new THREE.Mesh(axeGeo, darkIron);
    headL.position.set(0.34, 1.24, 0);
    const headR = headL.clone();
    headR.rotation.y = Math.PI;
    headR.position.set(-0.34, 1.24, 0);
    const edgeMat = new THREE.MeshStandardMaterial({
      color: 0xf87171,
      emissive: 0x991b1b,
      emissiveIntensity: 0.26,
      metalness: 0.72,
      roughness: 0.26,
    });
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.36, 4), edgeMat);
    tip.position.y = 1.56;
    g.add(shaft, collar, headL, headR, tip);
    g.rotation.x = Math.PI / 2;
    g.position.set(0, 0.04, 0.06);
    return g;
  }

  if (type === 'necrotic_staff') {
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.062, 2.15, 8), handle);
    shaft.position.y = 0.65;
    const clawGeo = new THREE.TorusGeometry(0.24, 0.045, 6, 12, Math.PI * 1.45);
    const claw = new THREE.Mesh(clawGeo, mat);
    claw.position.y = 1.72;
    claw.rotation.z = -Math.PI * 0.22;
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.2, 1),
      new THREE.MeshStandardMaterial({
        color: 0xd946ef,
        emissive: 0x9333ea,
        emissiveIntensity: 0.72,
        metalness: 0.18,
        roughness: 0.2,
      }),
    );
    orb.position.y = 1.74;
    g.add(shaft, claw, orb);
    g.rotation.x = Math.PI / 2;
    g.position.set(0, 0.04, 0.06);
    return g;
  }

  // dark_greatsword
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.068, 0.48, 8), handle);
  const pommel = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), mat);
  pommel.position.y = -0.26;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.09, 0.12), mat);
  guard.position.y = 0.24;
  const sword = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.45, 0.055), blade);
  sword.position.y = 1.0;
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.36, 4), blade);
  tip.scale.set(1, 1, 0.35);
  tip.position.y = 1.88;
  g.add(grip, pommel, guard, sword, tip);
  g.rotation.x = Math.PI / 2;
  g.position.set(0, 0.04, 0.08);
  return g;
}

export function buildProceduralShield(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ProceduralShield';
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.78, 0.09),
    new THREE.MeshStandardMaterial({ color: 0x262930, metalness: 0.85, roughness: 0.3 }),
  );
  const rim = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.84, 0.06),
    new THREE.MeshStandardMaterial({ color: 0xb91c1c, metalness: 0.55, roughness: 0.32 }),
  );
  rim.position.z = -0.02;
  const boss = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), makeGoldMat());
  boss.scale.set(1, 1, 0.55);
  boss.position.z = 0.05;
  g.add(rim, body, boss);
  return g;
}

export function buildTeamBaseRing(
  color: 'w' | 'b',
  pieceType: PieceType,
  overrideColors?: CustomTeamColors,
): THREE.Group {
  const group = new THREE.Group();
  const team = overrideColors ?? PIECE_TEAM_COLORS[color];
  const radiusScale =
    pieceType === 'k'
      ? 0.44
      : pieceType === 'q'
        ? 0.42
        : pieceType === 'n'
          ? 0.46
          : pieceType === 'p'
            ? 0.32
            : 0.37;

  const plinthHex = overrideColors?.plinthHex ?? (color === 'w' ? 0x24344c : 0x2d1619);

  // Beveled stone plinth disc under the character
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(radiusScale, radiusScale * 1.08, 0.055, 24),
    new THREE.MeshStandardMaterial({
      color: plinthHex,
      metalness: 0.38,
      roughness: 0.52,
    }),
  );
  plinth.position.y = 0.0275;
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  group.add(plinth);

  // Team-colored rim ring (kept restrained so zero bloom washout)
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radiusScale * 1.01, 0.028, 8, 28),
    new THREE.MeshStandardMaterial({
      color: team.ringHex,
      emissive: team.ringEmissive,
      emissiveIntensity: 0.32,
      metalness: 0.55,
      roughness: 0.34,
    }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.054;
  group.add(ring);

  // Extra gold inner trim for King & Queen
  if (pieceType === 'k' || pieceType === 'q') {
    const royalRing = new THREE.Mesh(
      new THREE.TorusGeometry(radiusScale * 0.86, 0.022, 8, 28),
      makeGoldMat(),
    );
    royalRing.rotation.x = Math.PI / 2;
    royalRing.position.y = 0.062;
    group.add(royalRing);
  }

  return group;
}

/**
 * Builds a carved 3D Filipino Dama checker piece (stacked double disc + gold crown when promoted).
 */
export function buildDamaPieceMesh(
  color: 'w' | 'b',
  isKing: boolean,
  overrideColors?: CustomTeamColors,
): { group: THREE.Group; materials: THREE.MeshStandardMaterial[] } {
  const group = new THREE.Group();
  const team = overrideColors ?? PIECE_TEAM_COLORS[color];
  const materials: THREE.MeshStandardMaterial[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({
    color: color === 'w' ? 0xd8cab2 : 0x2c221e,
    roughness: 0.42,
    metalness: 0.1,
    envMapIntensity: 0.25,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: team.ringHex,
    emissive: team.ringEmissive,
    emissiveIntensity: 0.26,
    roughness: 0.32,
    metalness: 0.52,
  });
  const goldMat = makeGoldMat();
  materials.push(bodyMat, rimMat, goldMat);

  const buildDisc = (y: number, scale: number) => {
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42 * scale, 0.45 * scale, 0.18, 28),
      bodyMat,
    );
    disc.position.y = y;
    disc.castShadow = true;
    disc.receiveShadow = true;
    group.add(disc);

    const ridge = new THREE.Mesh(
      new THREE.TorusGeometry(0.36 * scale, 0.026, 8, 28),
      rimMat,
    );
    ridge.rotation.x = Math.PI / 2;
    ridge.position.y = y + 0.088;
    group.add(ridge);

    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(0.435 * scale, 0.02, 8, 28),
      goldMat,
    );
    outer.rotation.x = Math.PI / 2;
    outer.position.y = y - 0.06;
    group.add(outer);
  };

  buildDisc(0.09, 1.0);
  if (isKing) {
    buildDisc(0.28, 0.94);
    const crown = buildGoldCrown(true);
    crown.position.set(0, 0.38, 0);
    crown.scale.setScalar(0.54);
    group.add(crown);
  } else {
    // Carved medallion crest on top
    const crest = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.03, 12), goldMat);
    crest.position.y = 0.185;
    group.add(crest);
  }

  return { group, materials };
}

const iconCache = new Map<string, THREE.CanvasTexture>();

function drawVectorChessSymbol(ctx: CanvasRenderingContext2D, type: PieceType, cx: number, cy: number, fill: string) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = fill;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.beginPath();

  if (type === 'p') {
    ctx.arc(0, -16, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-10, -4);
    ctx.lineTo(10, -4);
    ctx.lineTo(17, 22);
    ctx.lineTo(-17, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (type === 'r') {
    ctx.moveTo(-20, 22);
    ctx.lineTo(-15, -6);
    ctx.lineTo(-20, -10);
    ctx.lineTo(-20, -24);
    ctx.lineTo(-11, -24);
    ctx.lineTo(-11, -16);
    ctx.lineTo(-4, -16);
    ctx.lineTo(-4, -24);
    ctx.lineTo(4, -24);
    ctx.lineTo(4, -16);
    ctx.lineTo(11, -16);
    ctx.lineTo(11, -24);
    ctx.lineTo(20, -24);
    ctx.lineTo(20, -10);
    ctx.lineTo(15, -6);
    ctx.lineTo(20, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (type === 'n') {
    ctx.moveTo(-18, 22);
    ctx.lineTo(-14, 0);
    ctx.lineTo(-19, -8);
    ctx.lineTo(-6, -24);
    ctx.lineTo(2, -18);
    ctx.lineTo(10, -24);
    ctx.lineTo(12, -10);
    ctx.lineTo(22, -2);
    ctx.lineTo(14, 8);
    ctx.lineTo(6, 5);
    ctx.lineTo(15, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (type === 'b') {
    ctx.arc(0, -24, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-17, 22);
    ctx.lineTo(-10, 6);
    ctx.quadraticCurveTo(-18, -6, 0, -19);
    ctx.quadraticCurveTo(18, -6, 10, 6);
    ctx.lineTo(17, 22);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (type === 'q') {
    ctx.moveTo(-22, 18);
    ctx.lineTo(-26, -12);
    ctx.lineTo(-12, 0);
    ctx.lineTo(0, -22);
    ctx.lineTo(12, 0);
    ctx.lineTo(26, -12);
    ctx.lineTo(22, 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-20, 18, 40, 7);
  } else {
    ctx.fillRect(-4.5, -28, 9, 20);
    ctx.fillRect(-11, -22, 22, 7.5);
    ctx.beginPath();
    ctx.moveTo(-19, 18);
    ctx.lineTo(-23, -4);
    ctx.lineTo(-9, 2);
    ctx.lineTo(0, -10);
    ctx.lineTo(9, 2);
    ctx.lineTo(23, -4);
    ctx.lineTo(19, 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-19, 18, 38, 7);
  }
  ctx.restore();
}

export function buildFloatingIconSprite(
  color: 'w' | 'b',
  pieceType: PieceType,
  _glyph: string,
  overrideColors?: CustomTeamColors,
): THREE.Sprite {
  const team = overrideColors ?? PIECE_TEAM_COLORS[color];
  const key = `${color}_${pieceType}_${team.badgeBg}_${team.badgeBorder}`;
  let tex = iconCache.get(key);
  if (!tex) {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const isRoyal = pieceType === 'k' || pieceType === 'q';

    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 52, 0, Math.PI * 2);
    ctx.fillStyle = team.badgeBg;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = isRoyal ? '#f6c453' : team.badgeBorder;
    ctx.stroke();

    drawVectorChessSymbol(ctx, pieceType, size / 2, size / 2 + 2, isRoyal ? '#fef3c7' : team.badgeText);

    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    iconCache.set(key, tex);
  }
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(0.36, 0.36, 1);
  return sprite;
}
