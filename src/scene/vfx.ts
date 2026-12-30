import * as THREE from 'three';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  gravity: number;
  r: number;
  g: number;
  b: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  active: boolean;
  life: number;
  maxLife: number;
  maxScale: number;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

/**
 * Zero-GC pooled particle VFX engine using a single InstancedMesh for sparks,
 * dust puffs, embers, and spell bursts, plus pooled expanding shockwave rings.
 */
export class BattleVFX {
  readonly group = new THREE.Group();
  private mesh: THREE.InstancedMesh;
  private pool: Particle[];
  private cursor = 0;
  private rings: ShockwaveRing[] = [];
  private maxParticles: number;

  constructor(maxParticles = 240) {
    this.maxParticles = maxParticles;
    const geo = new THREE.IcosahedronGeometry(0.06, 0);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxParticles);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    this.pool = Array.from({ length: maxParticles }, () => ({
      active: false,
      x: 0,
      y: -99,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 1,
      scale: 0,
      gravity: 0,
      r: 1,
      g: 1,
      b: 1,
    }));

    // Initialize matrices off-screen so nothing flashes at origin
    for (let i = 0; i < maxParticles; i++) {
      _dummy.position.set(0, -99, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      this.mesh.setColorAt(i, _color.setRGB(1, 1, 1));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.mesh);

    // Pooled shockwave rings
    const ringGeo = new THREE.RingGeometry(0.18, 0.3, 24);
    for (let i = 0; i < 6; i++) {
      const rMat = new THREE.MeshBasicMaterial({
        color: 0xffd27d,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(ringGeo, rMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.visible = false;
      this.group.add(ringMesh);
      this.rings.push({ mesh: ringMesh, active: false, life: 0, maxLife: 0.45, maxScale: 3.2 });
    }
  }

  private spawnOne(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    scale: number,
    gravity: number,
    colorHex: number,
  ) {
    const p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxParticles;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = life;
    p.maxLife = life;
    p.scale = scale;
    p.gravity = gravity;
    _color.setHex(colorHex);
    p.r = _color.r;
    p.g = _color.g;
    p.b = _color.b;
  }

  spawnSparks(pos: THREE.Vector3, count = 20, colorHex = 0xffcf6e) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 3.8;
      this.spawnOne(
        pos.x,
        pos.y + 0.55,
        pos.z,
        Math.cos(angle) * spd,
        1.5 + Math.random() * 3.2,
        Math.sin(angle) * spd,
        0.28 + Math.random() * 0.34,
        0.65 + Math.random() * 0.65,
        9.5,
        i % 3 === 0 ? 0xffffff : colorHex,
      );
    }
  }

  spawnDust(pos: THREE.Vector3, count = 14) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 1.4;
      this.spawnOne(
        pos.x + (Math.random() - 0.5) * 0.35,
        pos.y + 0.08,
        pos.z + (Math.random() - 0.5) * 0.35,
        Math.cos(angle) * spd,
        0.5 + Math.random() * 1.1,
        Math.sin(angle) * spd,
        0.45 + Math.random() * 0.4,
        1.4 + Math.random() * 1.4,
        -0.4,
        0xc2b098,
      );
    }
  }

  spawnSpellBurst(pos: THREE.Vector3, colorHex = 0x60a5fa, count = 26) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const elev = (Math.random() - 0.3) * 2.5;
      const spd = 1.2 + Math.random() * 2.8;
      this.spawnOne(
        pos.x,
        pos.y + 0.65,
        pos.z,
        Math.cos(angle) * spd,
        elev + 1.0,
        Math.sin(angle) * spd,
        0.4 + Math.random() * 0.45,
        1.0 + Math.random() * 1.0,
        -0.8,
        i % 2 === 0 ? colorHex : 0xffffff,
      );
    }
    this.spawnShockwave(pos, colorHex, 2.8, 0.5);
  }

  spawnAmbientEmber(pos: THREE.Vector3) {
    this.spawnOne(
      pos.x + (Math.random() - 0.5) * 0.32,
      pos.y + 2.4,
      pos.z + (Math.random() - 0.5) * 0.32,
      (Math.random() - 0.5) * 0.35,
      0.8 + Math.random() * 0.9,
      (Math.random() - 0.5) * 0.35,
      1.1 + Math.random() * 0.9,
      0.42 + Math.random() * 0.25,
      -0.25,
      Math.random() > 0.4 ? 0xff9d3b : 0xffe49e,
    );
  }

  spawnShockwave(pos: THREE.Vector3, colorHex = 0xffd27d, maxScale = 3.2, maxLife = 0.45) {
    const slot = this.rings.find((r) => !r.active) ?? this.rings[0];
    slot.active = true;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.maxScale = maxScale;
    slot.mesh.position.set(pos.x, pos.y + 0.06, pos.z);
    slot.mesh.scale.setScalar(0.3);
    slot.mesh.visible = true;
    const mat = slot.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.92;
  }

  update(dt: number) {
    let anyChanged = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        _dummy.position.set(0, -99, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.mesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.26 && p.vy < 0) {
        p.y = 0.26;
        p.vy *= -0.35;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
      const ratio = p.life / p.maxLife;
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.scale.setScalar(p.scale * ratio);
      _dummy.rotation.set(p.life * 6, p.life * 4, 0);
      _dummy.updateMatrix();
      this.mesh.setMatrixAt(i, _dummy.matrix);
      _color.setRGB(p.r * (0.4 + 0.6 * ratio), p.g * (0.4 + 0.6 * ratio), p.b * (0.4 + 0.6 * ratio));
      this.mesh.setColorAt(i, _color);
    }
    if (anyChanged) {
      this.mesh.instanceMatrix.needsUpdate = true;
      if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }

    for (const r of this.rings) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = 1 - r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(0.3 + eased * r.maxScale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.85;
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    for (const r of this.rings) {
      r.mesh.geometry.dispose();
      (r.mesh.material as THREE.Material).dispose();
    }
  }
}
