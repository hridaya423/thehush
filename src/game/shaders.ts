/**
 * Sonar GLSL. Platforms are black slabs with crisp edges; a wavefront paints those edges as it
 * passes. The player's lamp gives a small pool of nearby light, but never enough to reveal a
 * jump. Shared pulse uniforms keep every material in the same four-wave world.
 */
import * as THREE from 'three'
import { PULSE_LIFE, type PulseUniforms } from './pulses'

const PULSE_GLSL = /* glsl */ `
uniform vec4 uPulseA[4];
uniform vec4 uPulseB[4];
uniform float uTime;
uniform float uPulseSpeed;

float pulseBand(vec3 p, vec4 a, vec4 b) {
  if (a.w < 0.0 || b.w <= 0.0) return 0.0;
  float age = uTime - a.w;
  if (age < 0.0 || age > ${PULSE_LIFE.toFixed(1)}) return 0.0;
  float d = distance(p, a.xyz);
  float r = age * uPulseSpeed;
  float q = (d - r) * 0.42;
  float band = exp(-q * q);
  float fade = pow(1.0 - clamp(age / ${PULSE_LIFE.toFixed(1)}, 0.0, 1.0), 1.35);
  return band * fade * b.x;
}

// A wavefront alone is honest but unreadable: by the time it reaches the next shelf it is already
// leaving it. The trail keeps every edge the wave has touched lit for about a second, so a ping
// leaves a map you can actually aim with.
float pulseTrail(vec3 p, vec4 a, vec4 b) {
  if (a.w < 0.0 || b.w <= 0.0) return 0.0;
  float age = uTime - a.w;
  if (age < 0.0 || age > ${PULSE_LIFE.toFixed(1)}) return 0.0;
  float d = distance(p, a.xyz);
  float r = age * uPulseSpeed;
  if (d > r) return 0.0;
  float since = (r - d) / max(uPulseSpeed, 0.001);
  float after = exp(-since * 0.8);
  float fade = pow(1.0 - clamp(age / ${PULSE_LIFE.toFixed(1)}, 0.0, 1.0), 1.15);
  return after * fade * b.x;
}

float pulseTrailAmount(vec3 p) {
  float acc = 0.0;
  for (int i = 0; i < 4; i++) acc += pulseTrail(p, uPulseA[i], uPulseB[i]);
  return acc;
}

vec3 pulseLight(vec3 p) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float band = pulseBand(p, uPulseA[i], uPulseB[i]);
    vec3 ice = mix(vec3(0.22, 0.86, 1.0), vec3(0.86, 0.98, 1.0), uPulseB[i].y);
    acc += ice * band;
  }
  return acc;
}

float pulseAmount(vec3 p) {
  float acc = 0.0;
  for (int i = 0; i < 4; i++) acc += pulseBand(p, uPulseA[i], uPulseB[i]);
  return acc;
}
`

const WORLD_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vDist;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 mv = viewMatrix * world;
  vDist = max(-mv.z, 0.0);
  gl_Position = projectionMatrix * mv;
}
`

/**
 * Instanced platform material. `aSize` is the world size of each slab, `aTone` a small variation.
 * The platform is opaque so it occludes correctly, but its body is almost black; only the rim
 * and a faint top contour are lit.
 */
export function createPlatformMaterial(pulse: PulseUniforms, playerPos: THREE.Vector3): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse, uPlayerPos: { value: playerPos } },
    vertexShader: /* glsl */ `
      ${PULSE_GLSL}
      attribute vec3 aSize;
      attribute float aTone;
      attribute float aKind;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vLocal;
      varying vec3 vSize;
      varying float vTone;
      varying float vKind;
      void main() {
        vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vLocal = position * aSize;
        vSize = aSize;
        vTone = aTone;
        vKind = aKind;
        vNormalW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      uniform vec3 uPlayerPos;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vLocal;
      varying vec3 vSize;
      varying float vTone;
      varying float vKind;
      void main() {
        float pulse = pulseAmount(vWorld);
        float trail = pulseTrailAmount(vWorld);
        vec3 light = pulseLight(vWorld);
        // Distance to the nearest box edge in world metres. A face is not an edge:
        // the nearest edge is where two face distances are simultaneously small.
        float distX = 0.5 * vSize.x - abs(vLocal.x);
        float distY = 0.5 * vSize.y - abs(vLocal.y);
        float distZ = 0.5 * vSize.z - abs(vLocal.z);
        float rimDist = min(min(max(distX, distY), max(distY, distZ)), max(distZ, distX));
        float aa = max(fwidth(rimDist) * 1.4, 0.025);
        float rim = 1.0 - smoothstep(0.0, aa + 0.045, rimDist);
        float top = smoothstep(0.2, 0.8, vNormalW.y);
        float inset = min(0.5 * vSize.x - abs(vLocal.x), 0.5 * vSize.z - abs(vLocal.z));
        float contourAA = max(fwidth(inset) * 1.5, 0.02);
        float contour = 1.0 - smoothstep(0.0, contourAA, abs(fract(inset * 1.45) - 0.5));
        float near = exp(-distance(vWorld, uPlayerPos) * 0.20);
        // Lamp shelves carry a faint permanent edge so they read as landmarks. Stone shelves
        // stay black until a pulse finds them; that contrast is the level's navigation language.
        float lamp = step(0.5, vKind);
        float base = 0.0012 + lamp * 0.015 + near * (0.005 + lamp * 0.005);
        vec3 ice = vec3(0.55, 0.95, 1.0);
        vec3 col = vec3(0.004, 0.009, 0.012);
        col += ice * light * (rim * 1.05 + top * contour * 0.045) * (0.55 + vTone * 0.55);
        col += ice * trail * rim * 0.8 * (0.55 + vTone * 0.55);
        col += vec3(0.05, 0.18, 0.22) * top * (pulse * 0.10 + trail * 0.035);
        col += ice * rim * lamp * 0.014 * (0.6 + vTone * 0.4);
        col += vec3(0.16, 0.55, 0.64) * (rim * base * 1.5 + top * contour * base * 0.6);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.FrontSide,
  })
}

/** The trench floor and distant walls: black until a wavefront draws topographic contours. */
export function createTerrainMaterial(pulse: PulseUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse },
    vertexShader: WORLD_VERTEX,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vDist;
      void main() {
        float strata = vWorld.y * 0.34 + sin(vWorld.x * 0.045) * 0.6 + sin(vWorld.z * 0.038) * 0.6;
        float aa = max(fwidth(strata) * 1.3, 0.012);
        float line = 1.0 - smoothstep(0.0, aa, abs(fract(strata) - 0.5));
        float cross = vWorld.x * 0.09 + vWorld.z * 0.045;
        float aa2 = max(fwidth(cross) * 1.3, 0.014);
        float line2 = 1.0 - smoothstep(0.0, aa2, abs(fract(cross) - 0.5));
        float contour = clamp(line * 0.8 + line2 * 0.18, 0.0, 1.0);
        vec3 pulse = pulseLight(vWorld);
        pulse = pulse / (1.0 + pulse * 0.4);
        float atten = exp(-vDist * 0.008);
        float fres = pow(1.0 - abs(dot(normalize(vNormalW), normalize(cameraPosition - vWorld))), 2.0);
        vec3 col = pulse * (contour * 0.55 + 0.02 + fres * 0.10) * atten;
        col += vec3(0.002, 0.006, 0.008) * contour * atten;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  })
}

/** Marine snow that only sparkles when a sonar wavefront passes through it. */
export function createSnowMaterial(pulse: PulseUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...pulse,
      uCamPos: { value: new THREE.Vector3() },
      uBox: { value: new THREE.Vector3(110, 70, 130) },
    },
    vertexShader: /* glsl */ `
      ${PULSE_GLSL}
      attribute float aSeed;
      attribute float aSize;
      uniform vec3 uCamPos;
      uniform vec3 uBox;
      varying float vGlow;
      void main() {
        vec3 drift = vec3(
          sin(uTime * 0.09 + aSeed * 6.283) * 3.0,
          cos(uTime * 0.06 + aSeed * 11.0) * 1.6,
          sin(uTime * 0.04 + aSeed * 8.0) * 2.5
        );
        vec3 rel = mod(position + drift - uCamPos + uBox * 0.5, uBox) - uBox * 0.5;
        vec3 world = uCamPos + rel;
        float spark = clamp(pulseAmount(world) * 1.4, 0.0, 2.0);
        vGlow = spark;
        vec4 mv = viewMatrix * vec4(world, 1.0);
        float size = aSize * (0.7 + spark * 1.8) * (160.0 / max(-mv.z, 1.0));
        gl_PointSize = clamp(size, 0.4, 5.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vGlow;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float mask = smoothstep(0.5, 0.1, length(c));
        float g = min(vGlow, 1.0);
        vec3 col = mix(vec3(0.28, 0.55, 0.60), vec3(0.92, 1.0, 1.0), g);
        gl_FragColor = vec4(col * (0.015 + vGlow * 0.9), mask * (0.035 + g * 0.5));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
}

/** Checkpoint and goal beacons: a quiet standing glow that sonar makes sing. */
export function createBeaconMaterial(pulse: PulseUniforms, color: THREE.Color, active = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse, uColor: { value: color }, uActive: { value: active }, uFlash: { value: 0 } },
    vertexShader: WORLD_VERTEX,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      uniform vec3 uColor;
      uniform float uActive;
      uniform float uFlash;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vDist;
      void main() {
        float pulse = pulseAmount(vWorld);
        float fres = pow(1.0 - abs(dot(normalize(vNormalW), normalize(cameraPosition - vWorld))), 1.7);
        float glow = 0.025 + pulse * 0.55 + uFlash * 1.1 + fres * 0.10 * uActive;
        vec3 col = uColor * glow * uActive + vec3(0.9, 1.0, 1.0) * uFlash * 0.5;
        gl_FragColor = vec4(col, clamp(glow * 0.75, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
}

/** Echoes are small warm lights; deliberately the only warm colour in the level. */
export function createEchoMaterial(pulse: PulseUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse, uCollected: { value: 0 } },
    vertexShader: WORLD_VERTEX,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      uniform float uCollected;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vDist;
      void main() {
        float pulse = pulseAmount(vWorld);
        float fres = pow(1.0 - abs(dot(normalize(vNormalW), normalize(cameraPosition - vWorld))), 1.5);
        float glow = (0.35 + fres * 0.55 + pulse * 0.8) * (1.0 - uCollected);
        vec3 col = mix(vec3(1.0, 0.62, 0.30), vec3(1.0, 0.95, 0.78), fres) * glow;
        gl_FragColor = vec4(col, clamp(glow, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
}

/** A jellyfish bell for the checkpoint creatures. */
export function createJellyMaterial(pulse: PulseUniforms, color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse, uColor: { value: color }, uGlow: { value: 0.30 } },
    vertexShader: WORLD_VERTEX,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      uniform vec3 uColor;
      uniform float uGlow;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying float vDist;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormalW), normalize(cameraPosition - vWorld))), 1.8);
        float bands = 0.6 + 0.4 * sin(vWorld.y * 4.0 - uTime * 1.4);
        float pulse = pulseAmount(vWorld);
        vec3 col = uColor * (0.10 + fres * 0.5 + bands * 0.12) * uGlow + pulseLight(vWorld) * 0.08;
        float alpha = clamp((0.16 + fres * 0.56) * uGlow, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
}
