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

// Optical depth of a vertical column at wavelengths in nm: of air by Rayleigh scattering
// (Hansen & Travis 1974), and of 300 Dobson units of ozone by its Chappuis band.
const airDepth = (nm) => {
  const w = (nm / 1000) ** -2
  return 0.008569 * w * w * (1 + 0.0113 * w + 0.00013 * w * w)
}
const CHAPPUIS = [0, 0.04, 0.13, 0.35, 0.68, 1.2, 1.8, 2.9, 3.9, 4.6, 5.1, 4, 2.9, 2.1, 1.4, 0.9, 0.6] // 1e-21 cm2, 400-720 nm
const ozoneDepth = (nm) => {
  const x = (nm - 400) / 20, i = Math.min(Math.floor(x), CHAPPUIS.length - 2)
  return 0.00807 * (CHAPPUIS[i] + (x - i) * (CHAPPUIS[i + 1] - CHAPPUIS[i]))
}

/**
 * What each wavelength adds to linear sRGB, scaled so that plain sunlight is white: the
 * Sun as a black body, the CIE 1931 observer as fitted by Wyman et al. (2013).
 */
const BANDS = (() => {
  const lobe = (nm, peak, below, above) => Math.exp(-0.5 * ((nm - peak) / (nm < peak ? below : above)) ** 2)
  const bands = Array.from({ length: 33 }, (_, i) => {
    const nm = 400 + 10 * i
    const sun = nm ** -5 / (Math.exp(1.4388e7 / (nm * 5772)) - 1)
    const x = 1.056 * lobe(nm, 599.8, 37.9, 31) + 0.362 * lobe(nm, 442, 16, 26.7) - 0.065 * lobe(nm, 501.1, 20.4, 26.2)
    const y = 0.821 * lobe(nm, 568.8, 46.9, 40.5) + 0.286 * lobe(nm, 530.9, 16.3, 31.1)
    const z = 1.217 * lobe(nm, 437, 11.8, 36) + 0.681 * lobe(nm, 459, 26, 13.8)
    return {
      air: airDepth(nm), ozone: ozoneDepth(nm),
      rgb: [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z]
        .map((v) => v * sun),
    }
  })
  const white = [0, 1, 2].map((k) => bands.reduce((sum, { rgb }) => sum + rgb[k], 0))
  for (const band of bands) band.rgb = band.rgb.map((v, k) => v / white[k])
  return bands
})()

/** Brightness to the eye of a linear sRGB colour. */
export const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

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
/** Bending in radians, and colour after the passage, of rays with lowest point h. */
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
      pass: [0, 1, 2].map((k) => clear(h) * BANDS.reduce((sum, band) =>
        sum + band.rgb[k] * Math.exp(-path * ((band.air * air) / AIR_COLUMN + band.ozone * ozone)), 0)),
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
 * Light at a distance from the shadow's axis, in linear sRGB with full sunlight as white.
 * The deepest reds lie outside sRGB, and have a slightly negative blue.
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
