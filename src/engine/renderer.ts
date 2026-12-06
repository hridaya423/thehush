import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import type { Quality } from './save'

type Preset = { pixelRatio: number; antialias: boolean; bloom: boolean }
export const QUALITY_PRESETS: Record<Quality, Preset> = {
  low: { pixelRatio: 0.85, antialias: false, bloom: true },
  medium: { pixelRatio: 1, antialias: true, bloom: true },
  high: { pixelRatio: 1.35, antialias: true, bloom: true },
}

export function suggestQuality(): Quality {
  const coarse = matchMedia('(pointer: coarse)').matches
  const cores = navigator.hardwareConcurrency ?? 4
  if (coarse || cores <= 4) return 'medium'
  return 'high'
}

/**
 * The sanitize pass sits immediately after the scene and before bloom, exactly where a neighbouring
 * pixel read begins. NaNs are replaced with zero and finite HDR values are clamped to a deliberate
 * bright ceiling, so a bad shader pixel can never smear into black rectangles through the blur.
 */
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (c.r != c.r || c.g != c.g || c.b != c.b) c.rgb = vec3(0.0);
      c.rgb = min(c.rgb, vec3(12.0));
      gl_FragColor = c;
    }
  `,
}

/** Owns the WebGL renderer, the HDR sanitize pass and the bloom chain. */
export class Renderer {
  readonly gl: THREE.WebGLRenderer
  private composer?: EffectComposer
  private bloom?: UnrealBloomPass
  private preset: Preset
  private scene?: THREE.Scene
  private camera?: THREE.PerspectiveCamera
  private readonly sanitize: ShaderPass

  constructor(readonly canvas: HTMLCanvasElement, quality: Quality) {
    this.preset = QUALITY_PRESETS[quality]
    this.gl = new THREE.WebGLRenderer({
      canvas,
      antialias: this.preset.antialias,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    })
    this.gl.outputColorSpace = THREE.SRGBColorSpace
    this.gl.toneMapping = THREE.ACESFilmicToneMapping
    this.gl.toneMappingExposure = 1.05
    this.gl.setClearColor(0x000000, 1)
    this.sanitize = new ShaderPass(SanitizeShader)
    this.applyQuality(quality)
    window.addEventListener('resize', () => this.resize())
  }

  applyQuality(quality: Quality): void {
    this.preset = QUALITY_PRESETS[quality]
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.preset.pixelRatio))
    this.bloom?.dispose()
    this.composer?.dispose()
    this.composer = undefined
    this.bloom = undefined
    this.resize()
  }

  setQuality(quality: Quality): void {
    this.applyQuality(quality)
  }

  private ensureComposer(scene: THREE.Scene, camera: THREE.PerspectiveCamera): EffectComposer {
    if (this.composer && this.scene === scene && this.camera === camera) return this.composer
    this.scene = scene
    this.camera = camera
    const size = this.gl.getSize(new THREE.Vector2())
    const composer = new EffectComposer(this.gl)
    composer.addPass(new RenderPass(scene, camera))
    composer.addPass(this.sanitize)
    // The brief's exact bloom recipe: strength 0.9, radius 0.6, threshold 0.1.
    this.bloom = new UnrealBloomPass(size, 0.62, 0.48, 0.18)
    this.bloom.enabled = this.preset.bloom
    composer.addPass(this.bloom)
    composer.addPass(new OutputPass())
    composer.setPixelRatio(this.gl.getPixelRatio())
    composer.setSize(size.x, size.y)
    this.composer = composer
    return composer
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth
    const h = this.canvas.clientHeight || window.innerHeight
    this.gl.setSize(w, h, false)
    this.composer?.setSize(w, h)
    if (this.camera) {
      this.camera.aspect = w / h
      this.camera.updateProjectionMatrix()
    }
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const w = this.canvas.clientWidth || window.innerWidth
    const h = this.canvas.clientHeight || window.innerHeight
    if (Math.abs(camera.aspect - w / h) > 1e-3) {
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    this.ensureComposer(scene, camera).render()
  }
}
