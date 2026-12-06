import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CONFIG } from './config'
import { DivePath } from './path'
import { PulseField } from './pulses'
import { buildLayout, damp, smoothstep, type GateSpec, type JellySpec, type LevelLayout } from './rules'
import {
  createGateMaterial,
  createJellyBellMaterial,
  createKelpMaterial,
  createRimMaterial,
  createSnowMaterial,
  createTendrilMaterial,
  createTerrainMaterial,
} from './shaders'

const PALETTE = [0x7ef9ff, 0x8de8c8, 0xb9a7ff, 0x6fd3ff, 0xffd08a, 0xa8ffe0]

export type GateView = {
  spec: GateSpec
  mesh: THREE.Mesh
  material: THREE.ShaderMaterial
  flare: number
  passed: boolean
  position: THREE.Vector3
}

export type JellyView = {
  spec: JellySpec
  group: THREE.Group
  bell: THREE.ShaderMaterial
  tendrils: THREE.ShaderMaterial
  glow: number
  woken: boolean
  phase: number
  baseY: number
  color: THREE.Color
  position: THREE.Vector3
}

export type WhaleView = {
  group: THREE.Group
  material: THREE.ShaderMaterial
  eyeMaterial: THREE.MeshBasicMaterial
  angle: number
  radius: number
  speed: number
  y: number
  phase: number
  glow: number
  phrase: number
}

/**
 * The whole dive: a black trench that only exists where a sonar wavefront touches it, a whale
 * skeleton to swim through, thirty jellyfish, twenty-four sheet-music gates, the kelp wall and
 * the finale basin with five whales. Everything is procedural geometry and custom shaders.
 */
export class World {
  readonly scene = new THREE.Scene()
  readonly path = new DivePath()
  readonly layout: LevelLayout
  readonly pulses = new PulseField()
  readonly gates: GateView[] = []
  readonly jelly: JellyView[] = []
  readonly whales: WhaleView[] = []
  private readonly kelpMaterial: THREE.ShaderMaterial
  private readonly kelpText: THREE.Sprite
  private readonly basinCenter: THREE.Vector3
  private kelpPart = 0
  private kelpTarget = 0
  private whaleActive = false
  private snow: THREE.Points

  constructor() {
    this.layout = buildLayout(this.path.length)
    this.scene.background = new THREE.Color(0x000000)
    this.scene.fog = new THREE.FogExp2(0x000000, 0.005)
    this.basinCenter = this.path.pointAt(this.layout.finaleS)
    this.buildTerrain()
    this.snow = this.buildSnow()
    this.buildSkeleton()
    this.buildRocks()
    this.buildGates()
    this.buildJellyfish()
    const kelp = this.buildKelp()
    this.kelpMaterial = kelp.material
    this.kelpText = kelp.text
    this.buildWhales()
  }

  private buildTerrain(): void {
    const rows = Math.max(120, Math.ceil(this.path.length / 3.4))
    const profile: Array<[number, number]> = [
      [-78, 72], [-56, 30], [-43, 8], [-32, -10], [-21, -21], [-10, -25], [0, -26],
      [10, -25], [21, -21], [32, -10], [43, 8], [56, 30], [78, 72],
    ]
    const cols = profile.length
    const positions = new Float32Array(rows * cols * 3)
    const point = new THREE.Vector3()
    const right = new THREE.Vector3()
    for (let i = 0; i < rows; i += 1) {
      const s = (i / (rows - 1)) * this.path.length
      this.path.pointAt(s, point)
      this.path.rightAt(s, right)
      const widen = 1 + 3.6 * smoothstep(this.layout.basinS - 80, this.layout.finaleS + 80, s)
      for (let j = 0; j < cols; j += 1) {
        const [px, py] = profile[j]
        const noise = Math.sin(s * 0.11 + j * 2.3) * 1.25 + Math.sin(s * 0.037 + j * 5.1) * 0.75
        const x = px * widen + (j === 0 || j === cols - 1 ? 0 : noise)
        const y = py * (py < 0 ? widen * 1.05 : widen) + (j === 0 || j === cols - 1 ? 0 : noise * 0.6)
        const o = (i * cols + j) * 3
        positions[o] = point.x + right.x * x
        positions[o + 1] = point.y + y
        positions[o + 2] = point.z + right.z * x
      }
    }
    const indices: number[] = []
    for (let i = 0; i < rows - 1; i += 1) {
      for (let j = 0; j < cols - 1; j += 1) {
        const a = i * cols + j
        const b = a + 1
        const c = a + cols
        const d = c + 1
        indices.push(a, c, b, b, c, d)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, createTerrainMaterial(this.pulses.uniforms))
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }

  private buildSnow(): THREE.Points {
    const count = 2600
    const positions = new Float32Array(count * 3)
    const seeds = new Float32Array(count)
    const sizes = new Float32Array(count)
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 150
      positions[i * 3 + 1] = (Math.random() - 0.5) * 90
      positions[i * 3 + 2] = (Math.random() - 0.5) * 170
      seeds[i] = Math.random()
      sizes[i] = 0.6 + Math.random() * 1.8
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
    const points = new THREE.Points(geometry, createSnowMaterial(this.pulses.uniforms))
    points.frustumCulled = false
    this.scene.add(points)
    return points
  }

  private buildSkeleton(): void {
    const bone = new THREE.Color(0xcdeee7)
    const material = createRimMaterial(this.pulses.uniforms, bone, 0.55)
    const ribs: THREE.BufferGeometry[] = []
    const ribStations = [245, 268, 291, 314, 337]
    const arch: Array<[number, number]> = [
      [-25, -9], [-19, -2], [-11, 7], [-4, 11], [0, 11.5], [4, 11], [11, 7], [19, -2], [25, -9],
    ]
    for (const station of ribStations) {
      const s = (station / CONFIG.route.designLength) * this.path.length
      const point = this.path.pointAt(s)
      const right = this.path.rightAt(s)
      const curve = new THREE.CatmullRomCurve3(
        arch.map(([x, y]) => new THREE.Vector3(point.x + right.x * x, point.y + y, point.z + right.z * x)),
      )
      ribs.push(new THREE.TubeGeometry(curve, 40, 0.42, 6, false))
    }
    const spinePoints: THREE.Vector3[] = []
    for (let i = 0; i <= 16; i += 1) {
      const s = this.layout.skeleton.start + ((this.layout.skeleton.end - this.layout.skeleton.start) * i) / 16
      const p = this.path.pointAt(s)
      spinePoints.push(new THREE.Vector3(p.x, p.y + 11.5, p.z))
    }
    ribs.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spinePoints), 60, 0.5, 6, false))
    const merged = mergeGeometries(ribs, false)
    if (merged) {
      const mesh = new THREE.Mesh(merged, material)
      mesh.frustumCulled = false
      this.scene.add(mesh)
    }

    const skullS = this.layout.skeleton.end + 18
    const skullPoint = this.path.pointAt(skullS)
    const tangent = this.path.tangentAt(skullS)
    const skull = new THREE.Mesh(new THREE.SphereGeometry(4.2, 18, 12), material)
    skull.position.copy(skullPoint).add(new THREE.Vector3(0, 8.5, 0))
    skull.scale.set(1.9, 0.9, 1.05)
    skull.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), tangent)
    this.scene.add(skull)
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(9, 0.8, 2.4), material)
    jaw.position.copy(skull.position).add(new THREE.Vector3(0, -3.4, 0))
    jaw.quaternion.copy(skull.quaternion)
    this.scene.add(jaw)
  }

  private buildRocks(): void {
    const material = createRimMaterial(this.pulses.uniforms, new THREE.Color(0x335e5e), 0.45)
    const rocks: THREE.BufferGeometry[] = []
    for (let i = 0; i < 46; i += 1) {
      const s = (0.04 + ((i * 0.618) % 0.9)) * this.path.length
      const point = this.path.pointAt(s)
      const right = this.path.rightAt(s)
      const side = i % 2 === 0 ? -1 : 1
      const lateral = side * (24 + ((i * 17) % 18))
      const y = -18 + ((i * 29) % 24)
      const geometry = new THREE.IcosahedronGeometry(2 + ((i * 13) % 5), 1)
      const matrix = new THREE.Matrix4()
        .makeRotationFromEuler(new THREE.Euler(i * 0.7, i * 1.3, i * 0.4))
        .scale(new THREE.Vector3(1.6, 0.8 + (i % 3) * 0.5, 1.2))
        .setPosition(point.x + right.x * lateral, point.y + y, point.z + right.z * lateral)
      geometry.applyMatrix4(matrix)
      rocks.push(geometry)
    }
    const merged = mergeGeometries(rocks, false)
    if (merged) {
      const mesh = new THREE.Mesh(merged, material)
      mesh.frustumCulled = false
      this.scene.add(mesh)
    }
  }

  private buildGates(): void {
    const geometry = new THREE.TorusGeometry(CONFIG.gates.radius, 0.07, 8, 72)
    for (const spec of this.layout.gates) {
      const position = this.path.pointAt(spec.s).add(new THREE.Vector3(0, spec.y, 0))
      const tangent = this.path.tangentAt(spec.s)
      const material = createGateMaterial(this.pulses.uniforms, new THREE.Color(0x7ef9ff))
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.copy(position)
      mesh.lookAt(position.clone().add(tangent))
      this.scene.add(mesh)
      this.gates.push({ spec, mesh, material, flare: 0, passed: false, position })
    }
  }

  private buildJellyfish(): void {
    for (const spec of this.layout.jelly) {
      const color = new THREE.Color(PALETTE[spec.index % PALETTE.length])
      const bellMaterial = createJellyBellMaterial(this.pulses.uniforms, color)
      const tendrilMaterial = createTendrilMaterial(this.pulses.uniforms, color)
      const group = new THREE.Group()
      const bell = new THREE.Mesh(new THREE.SphereGeometry(1.5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), bellMaterial)
      bell.scale.y = 0.85
      group.add(bell)

      const positions: number[] = []
      const fades: number[] = []
      const phases: number[] = []
      for (let line = 0; line < 7; line += 1) {
        const angle = (line / 7) * Math.PI * 2
        const phase = line * 1.7
        let prev = new THREE.Vector3(Math.cos(angle) * 1.28, -0.15, Math.sin(angle) * 1.28)
        for (let k = 1; k <= 10; k += 1) {
          const r = 1.28 + Math.sin(k * 0.6 + line) * 0.28 + k * 0.03
          const a = angle + Math.sin(k * 0.4 + line) * 0.22
          const next = new THREE.Vector3(Math.cos(a) * r, -0.15 - k * 0.62, Math.sin(a) * r)
          positions.push(prev.x, prev.y, prev.z, next.x, next.y, next.z)
          const f0 = 1 - (k - 1) / 10
          const f1 = 1 - k / 10
          fades.push(f0, f1)
          phases.push(phase, phase)
          prev = next
        }
      }
      const tendrilGeometry = new THREE.BufferGeometry()
      tendrilGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
      tendrilGeometry.setAttribute('aFade', new THREE.Float32BufferAttribute(fades, 1))
      tendrilGeometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1))
      group.add(new THREE.LineSegments(tendrilGeometry, tendrilMaterial))

      const point = this.path.pointAt(spec.s)
      const right = this.path.rightAt(spec.s)
      group.position.set(point.x + right.x * spec.lateral, point.y + spec.y, point.z + right.z * spec.lateral)
      group.rotation.y = (spec.index * 1.37) % (Math.PI * 2)
      this.scene.add(group)
      this.jelly.push({
        spec,
        group,
        bell: bellMaterial,
        tendrils: tendrilMaterial,
        glow: 0.02,
        woken: false,
        phase: spec.index * 1.91,
        baseY: group.position.y,
        color,
        position: group.position.clone(),
      })
    }
  }

  private buildKelp(): { material: THREE.ShaderMaterial; text: THREE.Sprite } {
    const material = createKelpMaterial(this.pulses.uniforms)
    const count = 110
    const geometry = new THREE.PlaneGeometry(0.8, 38, 1, 12)
    const mesh = new THREE.InstancedMesh(geometry, material, count)
    const sides = new Float32Array(count)
    const phases = new Float32Array(count)
    const dummy = new THREE.Object3D()
    const center = this.path.pointAt(this.layout.kelpS)
    const right = this.path.rightAt(this.layout.kelpS)
    const tangent = this.path.tangentAt(this.layout.kelpS)
    for (let i = 0; i < count; i += 1) {
      const lateral = -40 + (i / (count - 1)) * 80 + (Math.random() - 0.5) * 1.6
      const along = (Math.random() - 0.5) * 9
      dummy.position.set(
        center.x + right.x * lateral + tangent.x * along,
        center.y - 8 + (Math.random() - 0.5) * 2,
        center.z + right.z * lateral + tangent.z * along,
      )
      dummy.lookAt(dummy.position.clone().add(tangent))
      dummy.rotateY((Math.random() - 0.5) * 0.8)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      sides[i] = lateral >= 0 ? 1 : -1
      phases[i] = Math.random() * Math.PI * 2
    }
    geometry.setAttribute('aSide', new THREE.InstancedBufferAttribute(sides, 1))
    geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1))
    mesh.instanceMatrix.needsUpdate = true
    mesh.frustumCulled = false
    this.scene.add(mesh)

    const canvas = document.createElement('canvas')
    canvas.width = 1024
    canvas.height = 256
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.font = '600 58px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowColor = 'rgba(126, 249, 255, 0.95)'
    ctx.shadowBlur = 18
    ctx.fillStyle = '#d8fbf6'
    ctx.fillText("say it loud: I'm on my way.", 512, 128)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    const text = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, opacity: 0.55 }))
    text.position.copy(center).add(new THREE.Vector3(0, 22, 0))
    text.scale.set(30, 7.5, 1)
    this.scene.add(text)
    return { material, text }
  }

  private buildWhales(): void {
    for (let i = 0; i < CONFIG.finale.whales; i += 1) {
      const length = 15 + i * 2.3
      const girth = 2.0 + i * 0.14
      const material = createRimMaterial(this.pulses.uniforms, new THREE.Color(0x5d7f88), 0)
      const eyeMaterial = new THREE.MeshBasicMaterial({ color: 0xffc46b, transparent: true, opacity: 0 })
      const group = new THREE.Group()

      const body = new THREE.Mesh(new THREE.CapsuleGeometry(girth, length * 0.55, 6, 16), material)
      body.rotation.z = Math.PI / 2
      body.scale.set(1.18, 0.82, 0.78)
      group.add(body)

      const head = new THREE.Mesh(new THREE.SphereGeometry(girth * 1.06, 18, 12), material)
      head.position.x = length * 0.42
      head.scale.set(1.35, 0.9, 0.88)
      group.add(head)

      const jaw = new THREE.Mesh(new THREE.BoxGeometry(length * 0.3, girth * 0.2, girth * 1.2), material)
      jaw.position.set(length * 0.47, -girth * 0.45, 0)
      group.add(jaw)

      for (const side of [-1, 1]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.28, 1.5), material)
        fin.position.set(length * 0.05, -0.9, side * girth * 0.9)
        fin.rotation.z = side * 0.25
        group.add(fin)
        const fluke = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.22, 4.4), material)
        fluke.position.set(-length * 0.5, 0, side * 2.1)
        fluke.rotation.x = side * 0.18
        group.add(fluke)
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), eyeMaterial)
        eye.position.set(length * 0.38, girth * 0.28, side * girth * 0.55)
        group.add(eye)
      }

      const dorsal = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.7, 0.28), material)
      dorsal.position.set(-length * 0.02, girth * 0.82, 0)
      dorsal.rotation.z = -0.25
      group.add(dorsal)

      group.visible = false
      this.scene.add(group)
      this.whales.push({
        group,
        material,
        eyeMaterial,
        angle: (i / CONFIG.finale.whales) * Math.PI * 2,
        radius: 30 + i * 6,
        speed: 0.06 + i * 0.011,
        y: -5 + i * 2.6,
        phase: i * 1.7,
        glow: 0,
        phrase: i,
      })
    }
  }

  update(time: number, dt: number, cameraPos: THREE.Vector3): void {
    this.pulses.uniforms.uPulseSpeed.value = CONFIG.voice.pulseSpeed
    this.pulses.update(time)
    const snowMaterial = this.snow.material as THREE.ShaderMaterial
    ;(snowMaterial.uniforms.uCamPos.value as THREE.Vector3).copy(cameraPos)

    for (const jelly of this.jelly) {
      jelly.glow = damp(jelly.glow, jelly.woken ? 1 : 0.02, 2.2, dt)
      jelly.bell.uniforms.uGlow.value = jelly.glow
      jelly.tendrils.uniforms.uGlow.value = jelly.glow
      jelly.group.position.y = jelly.baseY + Math.sin(time * 0.5 + jelly.phase) * 0.8
      const pulse = 1 + Math.sin(time * 1.15 + jelly.phase) * 0.055
      jelly.group.scale.set(pulse, 1 / pulse, pulse)
    }

    for (const gate of this.gates) {
      gate.flare = Math.max(0, gate.flare - dt * 1.7)
      gate.material.uniforms.uFlash.value = gate.flare
    }

    this.kelpPart = damp(this.kelpPart, this.kelpTarget, 1.4, dt)
    this.kelpMaterial.uniforms.uPart.value = this.kelpPart
    this.kelpText.material.opacity = 0.55 * (1 - smoothstep(0.15, 0.9, this.kelpPart))

    for (const whale of this.whales) {
      whale.glow = damp(whale.glow, this.whaleActive ? 1 : 0, this.whaleActive ? 1.2 : 3, dt)
      whale.material.uniforms.uGlow.value = whale.glow
      whale.eyeMaterial.opacity = whale.glow * 0.9
      if (!whale.group.visible) continue
      const angle = whale.angle + time * whale.speed
      const radius = whale.radius
      const pos = new THREE.Vector3(
        this.basinCenter.x + Math.cos(angle) * radius,
        this.basinCenter.y + whale.y + Math.sin(time * 0.3 + whale.phase) * 2.2,
        this.basinCenter.z + Math.sin(angle) * radius,
      )
      whale.group.position.copy(pos)
      const dir = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)).normalize()
      whale.group.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir)
      whale.group.rotateX(Math.sin(time * 0.4 + whale.phase) * 0.06)
    }
  }

  wakeJelly(index: number): void {
    const jelly = this.jelly[index]
    if (jelly && !jelly.woken) jelly.woken = true
  }

  flareGate(index: number): void {
    const gate = this.gates[index]
    if (gate) gate.flare = 1
  }

  resetRun(): void {
    for (const gate of this.gates) {
      gate.passed = false
      gate.flare = 0
    }
    for (const jelly of this.jelly) {
      jelly.woken = false
      jelly.glow = 0.02
    }
    this.kelpPart = 0
    this.kelpTarget = 0
    this.whaleActive = false
    for (const whale of this.whales) {
      whale.group.visible = false
      whale.glow = 0
    }
  }

  partKelp(): void {
    this.kelpTarget = 1
  }

  setWhalesActive(active: boolean): void {
    this.whaleActive = active
    for (const whale of this.whales) whale.group.visible = active
  }

  whalePosition(index: number): THREE.Vector3 {
    return this.whales[index].group.position.clone()
  }

  jellyPosition(index: number): THREE.Vector3 {
    return this.jelly[index].position.clone()
  }

  gatePosition(index: number): THREE.Vector3 {
    return this.gates[index].position.clone()
  }

  get kelpOpen(): boolean {
    return this.kelpPart > 0.75
  }

  get basin(): THREE.Vector3 {
    return this.basinCenter.clone()
  }
}
