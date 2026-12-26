// Finding solar eclipses and describing them for the Earth as a whole.
import { earthFixed } from './ephemeris.js'
import {
  EARTH_RADIUS, POLAR_RATIO, along, cross, dot, hitEarth, norm, placeInShadow, shadow, sub,
  surfaceNormal, toGeodetic, unit,
} from './geometry.js'
import { FIRST_YEAR, LAST_YEAR, search, searchDay, solarSaros } from './lunation.js'
import { bisect, minimise } from './solve.js'
import { DAY, dateFromJd, deltaT } from './time.js'

const MINUTE = 1 / 1440
const WINDOW = 4.5 / 24 // half-width of the interpolated span; the longest eclipses last ~6.2 h

/** Point of the shadow axis nearest the Earth's centre. */
const axisFoot = ({ body, axis }) => along(body, axis, -dot(body, axis))

/** Radius of the Earth's outline, seen along the axis, in the direction of `foot`. */
function limbRadius(axis, foot) {
  // The outline is an ellipse, full width east-west and squashed by rho north-south.
  const cos2 = 1 - axis[2] ** 2
  const rho2 = axis[2] ** 2 + POLAR_RATIO ** 2 * cos2
  const north2 = foot[2] ** 2 / dot(foot, foot) / cos2
  return EARTH_RADIUS / Math.sqrt(1 - north2 + north2 / rho2)
}

/**
 * One solar eclipse. Times are UT Julian dates; positions are Earth-fixed km unless they
 * are {lat, lon} in degrees.
 */
export class Eclipse {
  /**
   * @param {number} k lunation number, 0 for the new moon of 2000 January 6
   * @param {number} jdTt rough TT Julian date of that new moon, within half an hour or so
   * @param {number} [dt] TT - UT in seconds, to override the built-in estimate
   */
  constructor(k, jdTt, dt = deltaT(jdTt)) {
    const offset = dt / DAY
    const guess = jdTt - offset

    const at = earthFixed(guess - WINDOW, guess + WINDOW, offset)
    this.shadowAt = (jd) => {
      const { sun, moon } = at(jd)
      return shadow(sun, moon)
    }
    this.lunation = k
    this.deltaT = dt
    this.start = guess - WINDOW
    this.end = guess + WINDOW
    this.jd = minimise((t) => norm(axisFoot(this.shadowAt(t))), this.start + 1 / 24, this.end - 1 / 24)
    this.date = dateFromJd(this.jd)
    this.saros = solarSaros(k)
    this.#classify()
  }

  #classify() {
    const shade = this.shadowAt(this.jd)
    const foot = axisFoot(shade)
    const miss = norm(foot)
    const s = -dot(shade.body, shade.axis)
    const limb = limbRadius(shade.axis, foot)
    const umbra = shade.umbra(s)

    /** Least distance of the axis from the Earth's centre, in equatorial radii, + north. */
    this.gamma = (Math.sign(foot[2]) * miss) / EARTH_RADIUS
    this.type = null
    if (miss > limb + shade.penumbra(s)) return

    const hit = hitEarth(shade.body, shade.axis)
    this.central = hit !== null
    // Greatest eclipse falls where the axis comes closest: on it, or on the nearest limb.
    const point = hit ?? hitEarth(along([0, 0, 0], foot, (limb / miss) * (1 - 1e-8)), shade.axis)
    this.greatest = toGeodetic(point)

    const here = placeInShadow(shade, point)
    if (this.central) {
      this.span = this.#axisSpan()
      const signs = [this.span[0], this.jd, this.span[1]].map((t) => this.umbraOnAxis(t) > 0)
      this.type = signs.every((x) => x === signs[0]) ? (signs[0] ? 'total' : 'annular') : 'hybrid'
    } else if (miss < limb + Math.abs(umbra)) {
      this.type = umbra > 0 ? 'total' : 'annular'
    } else {
      this.type = 'partial'
    }
    // On the axis, the ratio of the discs' diameters; off it, the fraction of the Sun's covered.
    this.magnitude = this.central
      ? (here.penumbra + here.umbra) / (here.penumbra - here.umbra)
      : (here.penumbra - here.miss) / (here.penumbra - here.umbra)
  }

  /** First and last instants at which the shadow axis meets the Earth. */
  #axisSpan() {
    const clear = (t) => {
      const shade = this.shadowAt(t)
      return hitEarth(shade.body, shade.axis) ? -1 : 1
    }
    // Step just inside, so that the axis is certain to meet the ground at both ends.
    const inside = 0.01 / DAY
    return [bisect(clear, this.start, this.jd) + inside, bisect(clear, this.jd, this.end) - inside]
  }

  /** Radius of the umbra (negative: antumbra) where its axis meets the ground, or null. */
  umbraOnAxis(jd) {
    const shade = this.shadowAt(jd)
    const hit = hitEarth(shade.body, shade.axis)
    return hit && placeInShadow(shade, hit).umbra
  }

  /** Instants at which the penumbra first and last touches the Earth. */
  get contacts() {
    const clear = (t) => {
      const shade = this.shadowAt(t)
      const foot = axisFoot(shade)
      return norm(foot) - limbRadius(shade.axis, foot) - shade.penumbra(-dot(shade.body, shade.axis))
    }
    const value = [bisect(clear, this.start, this.jd), bisect(clear, this.jd, this.end)]
    Object.defineProperty(this, 'contacts', { value })
    return value
  }

  /**
   * The central path at one instant, or null when the axis misses the Earth:
   * {jd, total, center, left, right, width, duration}. `left` and `right` are the path's
   * limits as seen travelling with the shadow, null where its edge misses the Earth.
   * Width is in km, duration in seconds.
   */
  pathAt(jd) {
    const shade = this.shadowAt(jd)
    const hit = hitEarth(shade.body, shade.axis)
    if (!hit) return null
    const step = 5 / DAY
    const before = this.shadowAt(jd - step), after = this.shadowAt(jd + step)

    const clearance = (s, p) => {
      const { miss, umbra } = placeInShadow(s, p)
      return miss - Math.abs(umbra)
    }
    // A path limit is a ground point grazed by the shadow: on its edge, and momentarily
    // neither being covered nor uncovered.
    const u = unit(cross(shade.axis, [0, 0, 1]))
    const v = cross(shade.axis, u)
    const edge = (q) => {
      const rim = along(along([0, 0, 0], u, Math.cos(q)), v, Math.sin(q))
      const ray = along(along([0, 0, 0], shade.axis, shade.cosU), rim, shade.sinU)
      return hitEarth(shade.apex, ray)
    }
    const drift = (q) => {
      const p = edge(q)
      return p && clearance(after, p) - clearance(before, p)
    }
    const grazed = []
    const n = 24
    let last = drift(0)
    for (let i = 1; i <= n; i++) {
      const next = drift((2 * Math.PI * i) / n)
      if (last !== null && next !== null && last < 0 !== next < 0) {
        grazed.push(edge(bisect((q) => drift(q) ?? 0, (2 * Math.PI * (i - 1)) / n, (2 * Math.PI * i) / n, 1e-6)))
      }
      last = next
    }

    const umbra = placeInShadow(shade, hit).umbra
    const up = surfaceNormal(hit)
    const ahead = hitEarth(after.body, after.axis) ?? hit
    const behind = hitEarth(before.body, before.axis) ?? hit
    const leftward = unit(cross(up, sub(ahead, behind)))
    const sideways = (p) => dot(sub(p, hit), leftward)
    const left = grazed.find((p) => sideways(p) > 0) ?? null
    const right = grazed.find((p) => sideways(p) < 0) ?? null
    return {
      jd,
      total: umbra > 0,
      center: toGeodetic(hit),
      left: left && toGeodetic(left),
      right: right && toGeodetic(right),
      width: left && right && sideways(left) - sideways(right),
      duration: this.#durationAt(hit, jd),
    }
  }

  /** Seconds of totality or annularity at a point on the central line. */
  #durationAt(point, jd) {
    const inside = (t) => {
      const { miss, umbra } = placeInShadow(this.shadowAt(t), point)
      return miss - Math.abs(umbra)
    }
    const reach = 15 * MINUTE // longer than any central phase
    if (inside(jd) >= 0) return 0
    return (bisect(inside, jd, jd + reach) - bisect(inside, jd - reach, jd)) * DAY
  }

  /** The central path sampled evenly in time; empty for eclipses without one. */
  path(samples = 120) {
    if (!this.central) return []
    const [a, b] = this.span
    return Array.from({ length: samples + 1 }, (_, i) => this.pathAt(a + ((b - a) * i) / samples))
      .filter(Boolean)
  }
}

/**
 * All solar eclipses from one instant to another, in order.
 * @param {number|Date} from year, or Date
 * @param {number|Date} to year (inclusive), or Date
 */
export const eclipses = (from = FIRST_YEAR, to = LAST_YEAR) => search(Eclipse, 0, from, to)

/** The eclipse on a given UT calendar date ('YYYY-MM-DD'), or null. */
export const eclipseOn = (day) => searchDay(eclipses, day)
