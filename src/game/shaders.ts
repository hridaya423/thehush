import * as THREE from 'three'
import type { PulseUniforms } from './pulses'

/**
 * Shared GLSL: twelve recyclable wavefronts. Every material calls this same loop, so one breath
 * lights the terrain, the snow, the gates, the bones, the kelp and the creatures in one pass.
 * The `ink = 1.0` factor is deliberate: marine snow only sparkles inside a passing wavefront.
 */
const PULSE_GLSL = /* glsl */ `
uniform vec4 uPulseA[12];
uniform vec4 uPulseB[12];
uniform float uTime;
uniform float uPulseSpeed;

vec3 pulseLight(vec3 p) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    vec4 a = uPulseA[i];
    vec4 b = uPulseB[i];
    if (a.w >= 0.0 && b.w > 0.0) {
      float age = uTime - a.w;
      if (age >= 0.0 && age <= 10.0) {
        float d = distance(p, a.xyz);
        float r = age * uPulseSpeed;
        // A narrow band keeps each breath a distinct ring instead of a continuous glow.
        float q = (d - r) * 0.34;
        float band = exp(-q * q);
        float fade = exp(-age * 0.42);
        vec3 col = mix(vec3(0.32, 0.92, 1.0), vec3(0.90, 1.0, 1.0), b.y);
        if (b.z > 0.5) col = vec3(1.0, 0.68, 0.30);
        acc += col * band * fade * b.x;
      }
    }
  }
  return acc;
}
`

const WORLD_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying float vDist;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vec4 mv = viewMatrix * world;
  vDist = max(-mv.z, 0.0);
  gl_Position = projectionMatrix * mv;
}
`

/** The trench walls and floor: black until a sonar wavefront draws them in topographic contours. */
export function createTerrainMaterial(pulse: PulseUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse },
    vertexShader: WORLD_VERTEX,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vDist;
      void main() {
        float strata = vWorld.y * 0.42 + sin(vWorld.x * 0.055) * 0.55 + sin(vWorld.z * 0.042) * 0.55;
        float aa = clamp(fwidth(strata) * 1.2, 0.01, 0.042);
        float line = 1.0 - smoothstep(0.0, aa, abs(fract(strata) - 0.5));
        float cross = vWorld.x * 0.12 + vWorld.z * 0.055;
        float aa2 = clamp(fwidth(cross) * 1.2, 0.015, 0.055);
        float line2 = 1.0 - smoothstep(0.0, aa2, abs(fract(cross) - 0.5));
        float contour = clamp(line * 0.85 + line2 * 0.22, 0.0, 1.0);
        vec3 pulse = pulseLight(vWorld);
        // Soft-compress the sum: a loud note should be bright, not a white-out.
        pulse = pulse / (1.0 + pulse * 0.35);
        float atten = exp(-vDist * 0.011);
        float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(cameraPosition - vWorld))), 2.0);
        vec3 col = pulse * (contour * 0.95 + 0.06 + rim * 0.12) * atten;
        col += vec3(0.004, 0.011, 0.014) * contour * atten;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.DoubleSide,
    depthWrite: true,
    depthTest: true,
  })
}

/** Marine snow wrapped around the camera; ink = 1.0 means it only sparkles in a wavefront. */
export function createSnowMaterial(pulse: PulseUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...pulse,
      uCamPos: { value: new THREE.Vector3() },
      uBox: { value: new THREE.Vector3(150, 90, 170) },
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
          sin(uTime * 0.11 + aSeed * 6.283) * 4.0,
          cos(uTime * 0.07 + aSeed * 12.0) * 2.0,
          sin(uTime * 0.05 + aSeed * 9.0) * 3.0
        );
        vec3 rel = mod(position + drift - uCamPos + uBox * 0.5, uBox) - uBox * 0.5;
        vec3 world = uCamPos + rel;
        float ink = 1.0;
        float spark = clamp(length(pulseLight(world)) * ink, 0.0, 2.0);
        vGlow = spark;
        vec4 mv = viewMatrix * vec4(world, 1.0);
        float size = aSize * (0.7 + spark * 2.0) * (220.0 / max(-mv.z, 1.0));
        gl_PointSize = clamp(size, 0.4, 6.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vGlow;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float mask = smoothstep(0.5, 0.12, length(c));
        float g = min(vGlow, 1.0);
        vec3 col = mix(vec3(0.30, 0.55, 0.60), vec3(0.95, 1.0, 1.0), g);
        gl_FragColor = vec4(col * (0.02 + vGlow * 1.0), mask * (0.05 + g * 0.55));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
}

/** A thin ring gate. Base is faint; wavefronts and pod calls make it sing. */
export function createGateMaterial(pulse: PulseUniforms, color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse, uColor: { value: color }, uBase: { value: 0.06 }, uFlash: { value: 0 } },
    vertexShader: WORLD_VERTEX,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      uniform vec3 uColor;
      uniform float uBase;
      uniform float uFlash;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vDist;
      void main() {
        vec3 pulse = pulseLight(vWorld);
        float p = clamp(length(pulse), 0.0, 3.0);
        float glow = uBase + p * 1.5 + uFlash * 2.4;
        vec3 col = uColor * glow + vec3(1.0, 0.95, 0.86) * uFlash * 0.7;
        gl_FragColor = vec4(col, clamp(glow, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
}

/** Fresnel-rim material for bones and whales: silhouettes that bloom as a wavefront crosses. */
export function createRimMaterial(pulse: PulseUniforms, color: THREE.Color, glow = 1): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse, uColor: { value: color }, uGlow: { value: glow } },
    vertexShader: WORLD_VERTEX,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      uniform vec3 uColor;
      uniform float uGlow;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vDist;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(cameraPosition - vWorld))), 2.5);
        vec3 pulse = pulseLight(vWorld);
        vec3 col = uColor * (0.022 + fres * 0.34) * uGlow + pulse * (0.22 + fres * 0.8);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  })
}

export function createJellyBellMaterial(pulse: PulseUniforms, color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse, uColor: { value: color }, uGlow: { value: 0.02 } },
    vertexShader: WORLD_VERTEX,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      uniform vec3 uColor;
      uniform float uGlow;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vDist;
      void main() {
        float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(cameraPosition - vWorld))), 2.0);
        float bands = 0.55 + 0.45 * sin(vWorld.y * 3.0 - uTime * 1.8);
        vec3 pulse = pulseLight(vWorld);
        vec3 col = uColor * (0.12 + fres * 0.55 + bands * 0.18) * uGlow + pulse * 0.16;
        float alpha = clamp((0.14 + fres * 0.62) * uGlow, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  })
}

export function createTendrilMaterial(pulse: PulseUniforms, color: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse, uColor: { value: color }, uGlow: { value: 0.02 } },
    vertexShader: /* glsl */ `
      ${PULSE_GLSL}
      attribute float aFade;
      attribute float aPhase;
      varying float vFade;
      varying vec3 vWorld;
      void main() {
        vFade = aFade;
        vec3 p = position;
        p.x += sin(uTime * 0.9 + aPhase + position.y * 0.3) * (1.0 - aFade) * 0.45;
        p.z += cos(uTime * 0.7 + aPhase) * (1.0 - aFade) * 0.25;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      uniform vec3 uColor;
      uniform float uGlow;
      varying float vFade;
      varying vec3 vWorld;
      void main() {
        vec3 pulse = pulseLight(vWorld);
        vec3 col = uColor * (0.45 + length(pulse) * 0.8) * uGlow * vFade;
        gl_FragColor = vec4(col, vFade * uGlow * 0.75);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
}

/** A dense curtain of kelp. It sways in the current and parts when the four bursts land. */
export function createKelpMaterial(pulse: PulseUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...pulse, uPart: { value: 0 } },
    vertexShader: /* glsl */ `
      ${PULSE_GLSL}
      attribute float aSide;
      attribute float aPhase;
      uniform float uPart;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        float h = uv.y;
        vec3 p = position;
        p.x += sin(uTime * 0.65 + aPhase + position.y * 0.18) * (0.25 + h * 1.6);
        p.z += cos(uTime * 0.4 + aPhase) * (0.15 + h * 0.5);
        p.x += aSide * uPart * (6.0 + h * 28.0);
        p.z += aSide * uPart * (2.0 + h * 7.0);
        vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      ${PULSE_GLSL}
      uniform float uPart;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vec3 pulse = pulseLight(vWorld);
        float tip = smoothstep(0.12, 1.0, vUv.y);
        vec3 base = mix(vec3(0.002, 0.014, 0.012), vec3(0.035, 0.22, 0.18), tip);
        vec3 col = base * 0.8 + pulse * (0.10 + tip * 0.30) + vec3(0.008, 0.05, 0.04) * tip * 0.3;
        float alpha = (0.10 + tip * 0.22) * (1.0 - smoothstep(0.55, 1.0, uPart));
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
}
