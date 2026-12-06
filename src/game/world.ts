/**
 * The visible abyss. Platforms are instanced opaque slabs whose bodies stay almost black; their
 * box edges are a single additive line mesh, lit by the same four pulse uniforms. Checkpoints are
 * jellyfish with a ring and a beam; echoes are warm little octahedra; the goal is a lighthouse.
 */
import * as THREE from 'three'
import { mulberry32 } from './rules'
import { PULSE_LIFE, PULSE_SLOTS, PulseField } from './pulses'
import {
  createBeaconMaterial, createEchoMaterial, createJellyMaterial, createPlatformMaterial,
  createSnowMaterial, createTerrainMaterial,
} from './shaders'
import type { EchoSpec, LevelSpec, PlatformSpec } from './level'

type Jelly = {
  group: THREE.Group
  bell: THREE.Mesh
  tentacles: { line: THREE.Line; phase: number; base: THREE.Vector3[] }[]
  phase: number
}

export type CheckpointVisual = {
  index: number
  platform: PlatformSpec
  group: THREE.Group
  ring: THREE.Mesh
  ringMaterial: THREE.ShaderMaterial
  beam: THREE.Mesh
  beamMaterial: THREE.ShaderMaterial
  light: THREE.PointLight
  jelly: Jelly
  flash: number
}

export type EchoVisual = {
  id: number
  group: THREE.Group
  mesh: THREE.Mesh
  material: THREE.ShaderMaterial
  light: THREE.PointLight
  baseY: number
  collected: boolean
}

type Burst = { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; age: number; active: boolean }

let haloTexture: THREE.Texture | null = null
function echoHaloTexture(): THREE.Texture {
  if (haloTexture) return haloTexture
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, 'rgba(255, 228, 190, 0.9)')
    gradient.addColorStop(0.32, 'rgba(255, 194, 130, 0.28)')
    gradient.addColorStop(1, 'rgba(255, 170, 90, 0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, size, size)
  }
  haloTexture = new THREE.CanvasTexture(canvas)
  return haloTexture
}

export class World {
  readonly scene: THREE.Scene
  readonly level: LevelSpec
  readonly pulse: PulseField
  readonly platforms: THREE.InstancedMesh
  readonly edges: THREE.LineSegments
  readonly platformMaterial: THREE.ShaderMaterial
  readonly edgeMaterial: THREE.ShaderMaterial
  readonly playerPos = new THREE.Vector3()
  readonly checkpoints: CheckpointVisual[] = []
  readonly echoes: EchoVisual[] = []
  readonly goal: CheckpointVisual
  private snow: THREE.Points
  private snowMaterial: THREE.ShaderMaterial
  private shells: THREE.Mesh[] = []
  private background: Jelly[] = []
  private bursts: Burst[] = []

  constructor(scene: THREE.Scene, level: LevelSpec, pulse: PulseField) {
    this.scene = scene
    this.level = level
    this.pulse = pulse
    this.scene.background = new THREE.Color(0x000205)
    this.scene.fog = new THREE.FogExp2(0x000205, 0.017)

    this.platformMaterial = createPlatformMaterial(pulse.uniforms, this.playerPos)
    this.platforms = this.createPlatforms(level)
    this.scene.add(this.platforms)

    this.edgeMaterial = this.createEdgeMaterial(pulse.uniforms, this.playerPos)
    this.edges = this.createEdges(level)
    this.scene.add(this.edges)

    this.createTerrain()
    this.snowMaterial = createSnowMaterial(pulse.uniforms)
    this.snow = this.createSnow(this.snowMaterial)
    this.scene.add(this.snow)
    this.createBackground()

    for (const platform of level.platforms) {
      if (platform.checkpoint === null) continue
      const visual = this.createCheckpoint(platform, platform.checkpoint)
      this.checkpoints.push(visual)
    }
    const goalPlatform = level.platforms[level.goalId]
    this.goal = this.createGoal(goalPlatform)
    for (const echo of level.echoes) this.echoes.push(this.createEcho(echo))

    this.createBurstPool()
    this.shells = this.createPulseShells()
    this.setActiveCheckpoint(0, true)
  }

  private createPlatforms(level: LevelSpec): THREE.InstancedMesh {
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const material = this.platformMaterial
    const mesh = new THREE.InstancedMesh(geometry, material, level.platforms.length)
    mesh.name = 'platforms'
    mesh.frustumCulled = false
    const sizes = new Float32Array(level.platforms.length * 3)
    const tones = new Float32Array(level.platforms.length)
    const kinds = new Float32Array(level.platforms.length)
    const matrix = new THREE.Matrix4()
    const quat = new THREE.Quaternion()
    const pos = new THREE.Vector3()
    const scale = new THREE.Vector3()
    const rng = mulberry32(level.platforms.length * 19 + 3)
    level.platforms.forEach((p, i) => {
      pos.set(p.x, p.y - p.h / 2, p.z)
      scale.set(p.w, p.h, p.d)
      matrix.compose(pos, quat, scale)
      mesh.setMatrixAt(i, matrix)
      sizes[i * 3] = p.w
      sizes[i * 3 + 1] = p.h
      sizes[i * 3 + 2] = p.d
      tones[i] = 0.35 + rng() * 0.65
      kinds[i] = p.kind === 'stone' ? 0 : 1
    })
    mesh.instanceMatrix.needsUpdate = true
    geometry.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 3))
    geometry.setAttribute('aTone', new THREE.InstancedBufferAttribute(tones, 1))
    geometry.setAttribute('aKind', new THREE.InstancedBufferAttribute(kinds, 1))
    return mesh
  }

  private createEdgeMaterial(pulse: PulseField['uniforms'], playerPos: THREE.Vector3): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { ...pulse, uPlayerPos: { value: playerPos } },
      vertexShader: /* glsl */ `
        attribute float aKind;
        varying vec3 vWorld;
        varying float vKind;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vKind = aKind;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec4 uPulseA[4];
        uniform vec4 uPulseB[4];
        uniform float uTime;
        uniform float uPulseSpeed;
        uniform vec3 uPlayerPos;
        varying vec3 vWorld;
        varying float vKind;
        float band(vec3 p, vec4 a, vec4 b) {
          if (a.w < 0.0 || b.w <= 0.0) return 0.0;
          float age = uTime - a.w;
          if (age < 0.0 || age > 3.2) return 0.0;
          float d = distance(p, a.xyz);
          float q = (d - age * uPulseSpeed) * 0.34;
          return exp(-q * q) * pow(1.0 - clamp(age / 3.2, 0.0, 1.0), 1.35) * b.x;
        }
        float trail(vec3 p, vec4 a, vec4 b) {
          if (a.w < 0.0 || b.w <= 0.0) return 0.0;
          float age = uTime - a.w;
          if (age < 0.0 || age > 3.2) return 0.0;
          float d = distance(p, a.xyz);
          float r = age * uPulseSpeed;
          if (d > r) return 0.0;
          float since = (r - d) / max(uPulseSpeed, 0.001);
          return exp(-since * 0.8) * pow(1.0 - clamp(age / 3.2, 0.0, 1.0), 1.15) * b.x;
        }
        void main() {
          float p = 0.0;
          float t = 0.0;
          for (int i = 0; i < 4; i++) {
            p += band(vWorld, uPulseA[i], uPulseB[i]);
            t += trail(vWorld, uPulseA[i], uPulseB[i]);
          }
          float near = exp(-distance(vWorld, uPlayerPos) * 0.22);
          float lamp = step(0.5, vKind);
          float glow = 0.014 + lamp * 0.05 + near * 0.11 + p * 2.7 + t * 1.8;
          vec3 col = mix(vec3(0.32, 0.84, 0.95), vec3(0.9, 1.0, 1.0), clamp(p + t * 0.32, 0.0, 0.75));
          gl_FragColor = vec4(col * glow, clamp(glow, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  }

  private createEdges(level: LevelSpec): THREE.LineSegments {
    const verts: number[] = []
    const kinds: number[] = []
    for (const p of level.platforms) {
      const x0 = p.x - p.w / 2, x1 = p.x + p.w / 2
      const y0 = p.y - p.h, y1 = p.y
      const z0 = p.z - p.d / 2, z1 = p.z + p.d / 2
      const corners: [number, number, number][] = [
        [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
        [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
      ]
      const pairs = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]
      for (const [a, b] of pairs) {
        verts.push(...corners[a], ...corners[b])
        kinds.push(p.kind === 'stone' ? 0 : 1, p.kind === 'stone' ? 0 : 1)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
    geometry.setAttribute('aKind', new THREE.Float32BufferAttribute(kinds, 1))
    const lines = new THREE.LineSegments(geometry, this.edgeMaterial)
    lines.name = 'platform-edges'
    lines.frustumCulled = false
    return lines
  }

  private createTerrain(): void {
    const material = createTerrainMaterial(this.pulse.uniforms)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(420, 420, 1, 1), material)
    floor.rotation.x = -Math.PI / 2
    floor.position.y = -44
    this.scene.add(floor)
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(190, 190, 160, 32, 1, true), material)
    wall.position.y = -10
    wall.material.side = THREE.BackSide
    this.scene.add(wall)
  }

  private createSnow(material: THREE.ShaderMaterial): THREE.Points {
    const count = 1700
    const positions = new Float32Array(count * 3)
    const seeds = new Float32Array(count)
    const sizes = new Float32Array(count)
    const rng = mulberry32(811)
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (rng() - 0.5) * 110
      positions[i * 3 + 1] = (rng() - 0.5) * 70
      positions[i * 3 + 2] = (rng() - 0.5) * 130
      seeds[i] = rng()
      sizes[i] = 0.5 + rng() * 1.7
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
    const points = new THREE.Points(geometry, material)
    points.frustumCulled = false
    points.name = 'marine-snow'
    return points
  }

  private createJelly(color: THREE.Color, scale = 1): Jelly {
    const group = new THREE.Group()
    const material = createJellyMaterial(this.pulse.uniforms, color)
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.72, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), material)
    bell.scale.set(1, 0.7, 1)
    group.add(bell)
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.32 }))
    core.position.y = -0.05
    group.add(core)
    const tentacles: Jelly['tentacles'] = []
    for (let i = 0; i < 6; i += 1) {
      const base: THREE.Vector3[] = []
      const angle = (i / 6) * Math.PI * 2
      const r = 0.38
      for (let j = 0; j < 9; j += 1) {
        const t = j / 8
        base.push(new THREE.Vector3(Math.cos(angle) * r * (1 - t * 0.35), -t * 2.2, Math.sin(angle) * r * (1 - t * 0.35)))
      }
      const geometry = new THREE.BufferGeometry().setFromPoints(base)
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.24 }))
      group.add(line)
      tentacles.push({ line, phase: i * 1.37, base })
    }
    group.scale.setScalar(scale)
    return { group, bell, tentacles, phase: color.getHex() % 100 }
  }

  private createCheckpoint(platform: PlatformSpec, index: number): CheckpointVisual {
    const group = new THREE.Group()
    // Put the jellyfish at the far corner of its shelf: it is a landmark, not a blindfold.
    group.position.set(platform.x + platform.w * 0.36, platform.y, platform.z + platform.d * 0.24)
    const jelly = this.createJelly(new THREE.Color(index === 0 ? 0x7fe8ff : 0xb5f4ff), 0.72)
    jelly.group.position.y = 2.35
    group.add(jelly.group)
    const light = new THREE.PointLight(0x9cefff, index === 0 ? 0.75 : 0.45, 12, 1.8)
    light.position.y = 2.1
    group.add(light)
    const ringMaterial = createBeaconMaterial(this.pulse.uniforms, new THREE.Color(0x73e8ff), index === 0 ? 1 : 0.35)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.035, 8, 64), ringMaterial)
    ring.rotation.x = Math.PI / 2
    ring.position.y = 0.12
    group.add(ring)
    const beamMaterial = createBeaconMaterial(this.pulse.uniforms, new THREE.Color(0x62d8ff), index === 0 ? 0.18 : 0.06)
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 10, 10, 1, true), beamMaterial)
    beam.position.y = 5
    group.add(beam)
    this.scene.add(group)
    return { index, platform, group, ring, ringMaterial, beam, beamMaterial, light, jelly, flash: 0 }
  }

  private createGoal(platform: PlatformSpec): CheckpointVisual {
    const group = new THREE.Group()
    group.position.set(platform.x, platform.y, platform.z)
    const jelly = this.createJelly(new THREE.Color(0xffffff), 1.15)
    jelly.group.position.y = 3.0
    group.add(jelly.group)
    const light = new THREE.PointLight(0xffffff, 2.5, 24, 1.5)
    light.position.y = 3
    group.add(light)
    const ringMaterial = createBeaconMaterial(this.pulse.uniforms, new THREE.Color(0xdffbff), 1)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.05, 8, 72), ringMaterial)
    ring.rotation.x = Math.PI / 2
    ring.position.y = 0.12
    group.add(ring)
    const beamMaterial = createBeaconMaterial(this.pulse.uniforms, new THREE.Color(0xeaffff), 0.35)
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.5, 24, 12, 1, true), beamMaterial)
    beam.position.y = 12
    group.add(beam)
    this.scene.add(group)
    return { index: 5, platform, group, ring, ringMaterial, beam, beamMaterial, light, jelly, flash: 0 }
  }

  private createEcho(spec: EchoSpec): EchoVisual {
    const group = new THREE.Group()
    group.position.set(spec.x, spec.y, spec.z)
    const material = createEchoMaterial(this.pulse.uniforms)
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), material)
    group.add(mesh)
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: echoHaloTexture(),
      color: 0xffd2a0,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }))
    halo.scale.setScalar(1.35)
    group.add(halo)
    const light = new THREE.PointLight(0xffc07a, 1.1, 6, 2)
    group.add(light)
    this.scene.add(group)
    return { id: spec.id, group, mesh, material, light, baseY: spec.y, collected: false }
  }

  private createBackground(): void {
    const rng = mulberry32(4711)
    for (let i = 0; i < 10; i += 1) {
      const jelly = this.createJelly(new THREE.Color(i % 3 === 0 ? 0x9ae9ff : 0x73a9c7), 0.6 + rng() * 1.4)
      jelly.group.position.set((rng() - 0.5) * 120, -8 + rng() * 42, -20 - rng() * 150)
      this.scene.add(jelly.group)
      this.background.push(jelly)
    }
    const rockMaterial = new THREE.MeshBasicMaterial({ color: 0x010508, fog: true })
    for (let i = 0; i < 18; i += 1) {
      const height = 20 + rng() * 60
      const rock = new THREE.Mesh(new THREE.ConeGeometry(4 + rng() * 9, height, 5 + Math.floor(rng() * 3)), rockMaterial)
      const angle = rng() * Math.PI * 2
      const radius = 70 + rng() * 70
      rock.position.set(Math.cos(angle) * radius, -34 + height / 2, Math.sin(angle) * radius - 40)
      rock.rotation.y = rng() * Math.PI
      this.scene.add(rock)
    }
  }

  private createBurstPool(): void {
    for (let i = 0; i < 4; i += 1) {
      const material = new THREE.MeshBasicMaterial({ color: 0x9df3ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 64), material)
      mesh.rotation.x = -Math.PI / 2
      mesh.visible = false
      this.scene.add(mesh)
      this.bursts.push({ mesh, material, age: 0, active: false })
    }
  }

  setActiveCheckpoint(index: number, flash = false): void {
    for (const checkpoint of this.checkpoints) {
      const active = checkpoint.index <= index
      const current = checkpoint.index === index
      checkpoint.ringMaterial.uniforms.uActive.value = active ? 1 : 0.28
      checkpoint.beamMaterial.uniforms.uActive.value = active ? 0.75 : 0.1
      checkpoint.light.intensity = active ? (current ? 2.8 : 1.4) : 0.35
      if (current && flash) checkpoint.flash = 1
    }
  }

  setEchoCollected(id: number, collected = true): void {
    const echo = this.echoes.find(e => e.id === id)
    if (!echo) return
    echo.collected = collected
    echo.group.visible = !collected
  }

  flashGoal(): void { this.goal.flash = 1 }

  spawnBurst(origin: THREE.Vector3): void {
    const burst = this.bursts.find(b => !b.active) ?? this.bursts[0]
    burst.active = true
    burst.age = 0
    burst.mesh.position.set(origin.x, origin.y + 0.05, origin.z)
    burst.mesh.scale.setScalar(0.5)
    burst.mesh.visible = true
  }

  /**
   * A ping is not just an edge highlight: a thin sphere of light leaves the diver and crosses
   * the trench. Seeing the wavefront travel is what teaches the player that sound is the map.
   */
  private createPulseShells(): THREE.Mesh[] {
    const geometry = new THREE.SphereGeometry(1, 40, 28)
    const shells: THREE.Mesh[] = []
    for (let i = 0; i < PULSE_SLOTS; i += 1) {
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        // Front faces only: once the wavefront passes the camera we are inside the sphere and
        // must not see a glowing dome over the whole screen. The edge reveal carries the read.
        side: THREE.FrontSide,
        uniforms: {
          uFade: { value: 0 },
          uColor: { value: new THREE.Color(0x9ff2ff) },
        },
        vertexShader: /* glsl */ `
          varying vec3 vNormal;
          varying vec3 vView;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vView = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uFade;
          uniform vec3 uColor;
          varying vec3 vNormal;
          varying vec3 vView;
          void main() {
            float fresnel = pow(1.0 - abs(dot(vNormal, vView)), 3.1);
            float alpha = fresnel * uFade;
            if (alpha < 0.002) discard;
            gl_FragColor = vec4(uColor, alpha);
          }
        `,
      })
      const shell = new THREE.Mesh(geometry, material)
      shell.visible = false
      shell.frustumCulled = false
      this.scene.add(shell)
      shells.push(shell)
    }
    return shells
  }

  reset(): void {
    for (const checkpoint of this.checkpoints) checkpoint.flash = 0
    this.goal.flash = 0
    this.setActiveCheckpoint(0, false)
    for (const echo of this.echoes) {
      echo.collected = false
      echo.group.visible = true
      echo.material.uniforms.uCollected.value = 0
    }
    for (const burst of this.bursts) {
      burst.active = false
      burst.mesh.visible = false
    }
  }

  update(dt: number, time: number, playerPosition: THREE.Vector3): void {
    this.playerPos.copy(playerPosition)
    this.snowMaterial.uniforms.uCamPos.value.copy(playerPosition)
    const waves = this.pulse.activeSlots(time)
    for (let i = 0; i < this.shells.length; i += 1) {
      const shell = this.shells[i]
      const wave = waves[i]
      if (!wave) {
        shell.visible = false
        continue
      }
      const t = wave.age / PULSE_LIFE
      const fade = Math.pow(1 - t, 1.55) * Math.min(1, t * 14) * 0.22 * wave.strength
      shell.visible = fade > 0.002
      shell.position.copy(wave.origin)
      shell.scale.setScalar(Math.max(0.05, wave.radius * 0.94))
      ;(shell.material as THREE.ShaderMaterial).uniforms.uFade.value = fade
    }
    for (const checkpoint of this.checkpoints) {
      checkpoint.flash = Math.max(0, checkpoint.flash - dt * 1.6)
      checkpoint.ringMaterial.uniforms.uFlash.value = checkpoint.flash
      checkpoint.beamMaterial.uniforms.uFlash.value = checkpoint.flash
      checkpoint.jelly.group.position.y = 2.6 + Math.sin(time * 1.2 + checkpoint.index) * 0.18
      checkpoint.jelly.group.rotation.y = time * 0.16 + checkpoint.index
      checkpoint.jelly.bell.scale.y = 0.7 + Math.sin(time * 1.6 + checkpoint.index) * 0.06
      for (const t of checkpoint.jelly.tentacles) {
        const positions = t.line.geometry.attributes.position as THREE.BufferAttribute
        t.base.forEach((base, i) => {
          const sway = Math.sin(time * 0.9 + t.phase + i * 0.6) * 0.13 * (i / 8)
          positions.setXYZ(i, base.x + sway, base.y, base.z + Math.cos(time * 0.7 + t.phase + i) * 0.08 * (i / 8))
        })
        positions.needsUpdate = true
      }
      checkpoint.ring.rotation.z = time * 0.18
    }
    this.goal.flash = Math.max(0, this.goal.flash - dt * 1.1)
    this.goal.ringMaterial.uniforms.uFlash.value = this.goal.flash
    this.goal.beamMaterial.uniforms.uFlash.value = this.goal.flash
    this.goal.jelly.group.position.y = 3 + Math.sin(time * 1.1) * 0.25
    this.goal.jelly.group.rotation.y = time * 0.12
    this.goal.ring.rotation.z = -time * 0.14
    for (const echo of this.echoes) {
      if (echo.collected) continue
      echo.mesh.rotation.y = time * 1.3
      echo.mesh.rotation.x = time * 0.7
      echo.group.position.y = echo.baseY + Math.sin(time * 1.7 + echo.id) * 0.12
      echo.material.uniforms.uCollected.value = 0
      echo.light.intensity = 0.8 + Math.sin(time * 2.2 + echo.id) * 0.2
    }
    for (const jelly of this.background) {
      jelly.group.position.y += Math.sin(time * 0.3 + jelly.phase) * dt * 0.06
      jelly.group.rotation.y = time * 0.05 + jelly.phase
      jelly.bell.scale.y = 0.7 + Math.sin(time * 0.8 + jelly.phase) * 0.05
    }
    for (const burst of this.bursts) {
      if (!burst.active) continue
      burst.age += dt
      const t = burst.age / 0.9
      if (t >= 1) {
        burst.active = false
        burst.mesh.visible = false
        continue
      }
      burst.mesh.scale.setScalar(0.5 + t * 5)
      burst.material.opacity = (1 - t) * 0.22
    }
  }
}
