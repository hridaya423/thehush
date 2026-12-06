import * as THREE from 'three'

/**
 * The dive route. A centripetal Catmull-Rom spline gives a smooth, arc-length-parameterised
 * centreline. Everything in the level (gates, jellyfish, kelp, basin, camera) is placed by
 * distance `s` along this line, never by raw world coordinates.
 */
export class DivePath {
  readonly curve: THREE.CatmullRomCurve3
  readonly length: number
  private readonly worldUp = new THREE.Vector3(0, 1, 0)
  private readonly samples = 1200

  constructor() {
    this.curve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0, 0, 30),
        new THREE.Vector3(0, 0, -80),
        new THREE.Vector3(-18, 1, -200),
        new THREE.Vector3(-36, 2, -330),
        new THREE.Vector3(-20, -1, -460),
        new THREE.Vector3(14, 0, -590),
        new THREE.Vector3(34, 1, -720),
        new THREE.Vector3(18, -2, -850),
        new THREE.Vector3(-8, 0, -980),
        new THREE.Vector3(-4, 0, -1110),
        new THREE.Vector3(0, 0, -1240),
        new THREE.Vector3(0, 0, -1340),
      ],
      false,
      'centripetal',
      0.5,
    )
    this.curve.arcLengthDivisions = this.samples
    this.length = this.curve.getLength()
  }

  /** World point at distance `s` (metres, clamped). */
  pointAt(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    const u = THREE.MathUtils.clamp(s / this.length, 0, 1)
    return this.curve.getPointAt(u, out)
  }

  tangentAt(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    const u = THREE.MathUtils.clamp(s / this.length, 0, 1)
    return this.curve.getTangentAt(u, out).normalize()
  }

  /** Right-hand lateral direction (tangent x world up). */
  rightAt(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    const tangent = this.tangentAt(s, out)
    return tangent.cross(this.worldUp).normalize()
  }

  /** Signed heading change over a few metres, used to bank the camera into turns. */
  curvatureAt(s: number): number {
    const a = this.tangentAt(Math.max(0, s - 6), new THREE.Vector3())
    const b = this.tangentAt(Math.min(this.length, s + 6), new THREE.Vector3())
    const headingA = Math.atan2(a.x, a.z)
    const headingB = Math.atan2(b.x, b.z)
    let delta = headingB - headingA
    if (delta > Math.PI) delta -= Math.PI * 2
    if (delta < -Math.PI) delta += Math.PI * 2
    return delta / 12
  }
}
