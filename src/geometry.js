// Vectors, the WGS84 ellipsoid, and the shadow cones. Lengths are in km.

export const EARTH_RADIUS = 6378.137
const FLATTENING = 1 / 298.257223563
export const POLAR_RATIO = 1 - FLATTENING
const E2 = FLATTENING * (2 - FLATTENING)

export const SUN_RADIUS = 696000
// Lunar radii follow NASA's eclipse predictions: a mean limb for the penumbra, and a
// smaller one for the umbra because sunlight leaks through valleys on the limb.
const MOON_RADIUS_PENUMBRA = 0.2725076 * EARTH_RADIUS
const MOON_RADIUS_UMBRA = 0.272281 * EARTH_RADIUS

const DEG = Math.PI / 180

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const along = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const norm = (a) => Math.hypot(a[0], a[1], a[2])
export const unit = (a) => { const n = norm(a); return [a[0] / n, a[1] / n, a[2] / n] }

/** Earth-fixed position of a geodetic latitude/longitude (degrees) and height (m). */
export function fromGeodetic(lat, lon, height = 0) {
  const p = lat * DEG, l = lon * DEG, h = height / 1000
  const n = EARTH_RADIUS / Math.sqrt(1 - E2 * Math.sin(p) ** 2)
  return [
    (n + h) * Math.cos(p) * Math.cos(l),
    (n + h) * Math.cos(p) * Math.sin(l),
    (n * (1 - E2) + h) * Math.sin(p),
  ]
}

/** Geodetic latitude/longitude (degrees) of a point on the ellipsoid's surface. */
export const toGeodetic = ([x, y, z]) => ({
  lat: Math.atan2(z, (1 - E2) * Math.hypot(x, y)) / DEG,
  lon: Math.atan2(y, x) / DEG,
})

/** Outward normal of the ellipsoid at a surface point. */
export const surfaceNormal = ([x, y, z]) => unit([x, y, z / (1 - E2)])

/**
 * Where the line p + k*d enters the ellipsoid, at the least k, and how deep it cuts. A line
 * that misses has a negative depth, and gives the point where it passes nearest.
 */
export function strike(p, d) {
  const q = [p[0], p[1], p[2] / POLAR_RATIO]
  const e = [d[0], d[1], d[2] / POLAR_RATIO]
  const a = dot(e, e), b = dot(q, e), c = dot(q, q) - EARTH_RADIUS ** 2
  const depth = b * b - a * c
  return { depth, point: along(p, d, (-b - Math.sqrt(Math.max(0, depth))) / a) }
}

/** The point where the line p + k*d enters the ellipsoid, or null when it misses. */
export function hitEarth(p, d) {
  const { depth, point } = strike(p, d)
  return depth < 0 ? null : point
}

/**
 * The shadow a body casts in sunlight: the Moon's, unless other radii are given.
 *
 * `axis` points from the Sun through the body. At distance s beyond the body the penumbra
 * has radius penumbra(s) and the umbra umbra(s), which turns negative past the umbra's
 * tip, where the eclipse is annular.
 */
export function shadow(sun, body, penumbral = MOON_RADIUS_PENUMBRA, umbral = MOON_RADIUS_UMBRA) {
  const gap = sub(body, sun)
  const distance = norm(gap)
  const axis = unit(gap)
  const sinP = (SUN_RADIUS + penumbral) / distance
  const sinU = (SUN_RADIUS - umbral) / distance
  const cosP = Math.sqrt(1 - sinP * sinP), cosU = Math.sqrt(1 - sinU * sinU)
  return {
    sun, body, axis, sinU, cosU,
    apex: along(body, axis, umbral / sinU),
    penumbra: (s) => (penumbral + s * sinP) / cosP,
    umbra: (s) => (umbral - s * sinU) / cosU,
  }
}

/** Where a point sits inside a shadow: offset from the axis and both cone radii there. */
export function placeInShadow(shade, point) {
  const rel = sub(point, shade.body)
  const s = dot(rel, shade.axis)
  const offset = along(rel, shade.axis, -s)
  return { offset, miss: norm(offset), penumbra: shade.penumbra(s), umbra: shade.umbra(s) }
}

/** Fraction of a unit disc hidden by a disc of radius r whose centre is d away. */
export function discOverlap(r, d) {
  if (d >= 1 + r) return 0
  if (d <= Math.abs(1 - r)) return Math.min(1, r * r)
  const a = Math.acos((1 + d * d - r * r) / (2 * d))
  const b = Math.acos((r * r + d * d - 1) / (2 * d * r))
  return (a - Math.sin(2 * a) / 2 + r * r * (b - Math.sin(2 * b) / 2)) / Math.PI
}
