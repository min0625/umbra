// How much sunlight reaches the Moon inside the Earth's shadow, and of what colour.
//
// The shadow is not black, because the atmosphere bends light into it. Rays that graze the
// Earth at a height h are turned toward the axis by an angle that grows as h falls, and on
// the way lose blue light to scattering by air and some orange to ozone. Summing over all
// heights, and over the Sun's disc, gives the light at any distance from the axis.
//
// Nothing here is told that the shadow is 1% larger than the Earth, but its edge comes out
// where Danjon's rule puts it. The brightness deep inside is only typical: it depends on
// the cloud and volcanic dust of the day, and light scattered more than once is left out.
import { SUN_RADIUS, discOverlap } from './geometry.js'

const RADIUS = 6371 // mean Earth, km
const TOP = 90 // km; above this, air makes no difference
const REFRACTIVITY = 2.77e-4 // n - 1 of air at sea level
const AIR_COLUMN = 8.43 // km of sea-level air in a vertical column

// Representative red, green and blue: optical depths of a vertical column of air by
// Rayleigh scattering, and of 300 Dobson units of ozone, at 610, 550 and 465 nm.
const AIR = [0.0639, 0.0973, 0.1941]
const OZONE = [0.0371, 0.0274, 0.0028]

/** Density of air relative to sea level, from the 1976 US Standard Atmosphere. */
function airDensity(z) {
  let t = 288.15, p = 1, base = 0
  for (const [top, lapse] of [[11, -6.5], [20, 0], [32, 1], [47, 2.8], [51, 0], [71, -2.8], [Infinity, -2]]) {
    const dz = Math.min(z, top) - base
    const next = t + lapse * dz
    p *= lapse ? (t / next) ** (34.163 / lapse) : Math.exp((-34.163 * dz) / t)
    t = next
    if (z <= top) return (p * 288.15) / t
    base = top
  }
}

/** Ozone per km of height as a share of the vertical column: a layer around 22 km. */
const ozoneDensity = (z) => Math.exp(-(((z - 22) / 7.5) ** 2)) / (7.5 * Math.sqrt(Math.PI))

/** Share of the Earth's limb that is free of cloud at a height, on an average day. */
const clear = (h) => Math.min(1, 0.1 + 0.9 * (h / 13) ** 1.5)

let rays = null
/** Bending in radians and transmission in three colours of rays with lowest point h. */
function grazingRays() {
  if (rays) return rays
  const list = []
  const dh = 0.5
  for (let h = dh / 2; h < TOP; h += dh) {
    // Along the ray the height is h + u^2, where u is proportional to the path.
    const du = 0.1, eps = 0.05
    let air = 0, ozone = 0, gradient = 0
    for (let u = du / 2; h + u * u < TOP + 10; u += du) {
      const z = h + u * u
      air += airDensity(z) * du
      ozone += ozoneDensity(z) * du
      gradient += ((airDensity(Math.max(0, z - eps)) - airDensity(z + eps)) / (z + eps - Math.max(0, z - eps))) * du
    }
    const path = 2 * Math.sqrt(2 * (RADIUS + h))
    list.push({
      h, dh,
      bend: REFRACTIVITY * path * gradient,
      pass: AIR.map((a, i) => clear(h) * Math.exp(-path * ((a * air) / AIR_COLUMN + OZONE[i] * ozone))),
    })
  }
  return (rays = list)
}

// The Sun's darkening toward its limb, as a pile of uniform discs [radius, share of light].
const SUN_DISCS = (() => {
  const n = 6
  const bright = (r) => 1 - 0.6 * (1 - Math.sqrt(1 - r * r))
  const edges = Array.from({ length: n }, (_, i) => Math.sqrt((i + 1) / n))
  const levels = edges.map((_, i) => bright(Math.sqrt((i + 0.5) / n)))
  const discs = edges.map((r, i) => [r, (levels[i] - (levels[i + 1] ?? 0)) * r * r])
  const total = discs.reduce((sum, [, w]) => sum + w, 0)
  return discs.map(([r, w]) => [r, w / total])
})()

/**
 * Light at a distance from the shadow's axis, as [red, green, blue] relative to full
 * sunlight.
 * @param {number} rho distance from the axis, km
 * @param {number} moon distance of the Moon from the Earth, km
 * @param {number} sun distance of the Sun from the Earth, km
 */
export function sunlightAt(rho, moon, sun) {
  const spread = 1 + moon / sun
  const top = (RADIUS + TOP) * spread
  const light = [0, 0, 0]
  for (const [size, share] of SUN_DISCS) {
    const solar = (size * SUN_RADIUS * moon) / sun // radius of the Sun's image cast by a pinhole
    const open = share * (1 - discOverlap(top / solar, rho / solar))
    for (let i = 0; i < 3; i++) light[i] += open
    // A ring of rays lands on a ring of radius r. The share of it within one solar radius
    // of here is what this place receives.
    for (const { h, dh, bend, pass } of grazingRays()) {
      const r0 = (RADIUS + h) * spread
      const r = Math.abs(r0 - moon * bend)
      const c = (rho * rho + r * r - solar * solar) / (2 * rho * r)
      if (c >= 1) continue
      const arc = c <= -1 ? Math.PI : Math.acos(c)
      const flux = (share * 2 * arc * r0 * spread * dh) / (Math.PI * solar * solar)
      for (let i = 0; i < 3; i++) light[i] += flux * pass[i]
    }
  }
  return light
}

/**
 * Light across the whole shadow: `at(rho)` interpolates sunlightAt() out to where the
 * Sun is no longer covered.
 */
export function moonlight(moon, sun) {
  const reach = RADIUS * 1.03 + (SUN_RADIUS * moon) / sun + 200
  const n = 200
  const table = Array.from({ length: n + 1 }, (_, i) => sunlightAt(Math.max(1, (reach * i) / n), moon, sun))
  return {
    reach,
    at(rho) {
      const x = (rho / reach) * n
      if (x >= n) return [1, 1, 1]
      const i = Math.floor(x)
      return table[i].map((a, k) => a + (x - i) * (table[i + 1][k] - a))
    },
  }
}
