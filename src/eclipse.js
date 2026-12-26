// Finding solar eclipses and describing them for the Earth as a whole.
import { earthFixed } from './ephemeris.js'
import {
  EARTH_RADIUS, POLAR_RATIO, along, cross, dot, hitEarth, norm, placeInShadow, shadow, strike, sub,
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

  /** How far the shadow axis passes outside the Earth's outline, and both cone radii there. */
  #clearance(jd) {
    const shade = this.shadowAt(jd)
    const foot = axisFoot(shade)
    const s = -dot(shade.body, shade.axis)
    return { gap: norm(foot) - limbRadius(shade.axis, foot), penumbra: shade.penumbra(s), umbra: Math.abs(shade.umbra(s)) }
  }

  /** Instants at which the penumbra first and last touches the Earth. */
  get contacts() {
    const clear = (t) => {
      const { gap, penumbra } = this.#clearance(t)
      return gap - penumbra
    }
    const value = [bisect(clear, this.start, this.jd), bisect(clear, this.jd, this.end)]
    Object.defineProperty(this, 'contacts', { value })
    return value
  }

  /**
   * The central shadow's outline on the ground at one instant, as strikes: a negative depth
   * marks a point off the Earth. `left` and `right` are where it grazes the ground, neither
   * covering nor uncovering it: the path's limits as seen travelling with the shadow.
   * `corners` are the two points where the Earth's limb cuts the outline, if it does.
   */
  #outline(jd) {
    const shade = this.shadowAt(jd)
    const step = 5 / DAY
    const before = this.shadowAt(jd - step), after = this.shadowAt(jd + step)
    // Angles count from the Earth's centre, so that samples fall where the outline is deepest
    // inside the limb and where it is shallowest: no cut is too short to be noticed.
    const u = unit(axisFoot(shade))
    const v = cross(shade.axis, u)
    const edge = (q) => {
      const rim = along(along([0, 0, 0], u, Math.cos(q)), v, Math.sin(q))
      return strike(shade.apex, along(along([0, 0, 0], shade.axis, shade.cosU), rim, shade.sinU))
    }
    const clearance = (s, p) => {
      const { miss, umbra } = placeInShadow(s, p)
      return miss - Math.abs(umbra)
    }
    const drift = ({ point }) => clearance(after, point) - clearance(before, point)

    const n = 24
    const angle = (i) => (2 * Math.PI * i) / n
    const rim = Array.from({ length: n + 1 }, (_, i) => edge(angle(i % n)))
    const axis = strike(shade.body, shade.axis)
    const motion = sub(strike(after.body, after.axis).point, strike(before.body, before.axis).point)
    const leftward = cross(motion, shade.axis)
    /** Where f changes sign around the outline, leftmost first. */
    const crossings = (f) => {
      const values = rim.map(f)
      return rim.slice(1).flatMap((_, i) => (values[i] < 0 === values[i + 1] < 0 ? []
        : [edge(bisect((q) => f(edge(q)), angle(i), angle(i + 1), 1e-6))]))
        .sort((a, b) => dot(sub(b.point, a.point), leftward))
    }
    const grazed = crossings(drift)
    return { axis, motion, left: grazed[0], right: grazed.at(-1), corners: crossings((e) => e.depth) }
  }

  /**
   * The central path at one instant, or null when the axis misses the Earth:
   * {jd, total, center, left, right, width, duration}. `left` and `right` are the path's
   * limits as seen travelling with the shadow, null where its edge misses the Earth.
   * Width is in km, duration in seconds.
   */
  pathAt(jd) {
    const { axis, motion, ...limits } = this.#outline(jd)
    if (axis.depth < 0) return null
    const hit = axis.point
    const [left, right] = [limits.left, limits.right].map((e) => (e?.depth >= 0 ? e.point : null))
    return {
      jd,
      total: placeInShadow(this.shadowAt(jd), hit).umbra > 0,
      center: toGeodetic(hit),
      left: left && toGeodetic(left),
      right: right && toGeodetic(right),
      width: left && right && dot(sub(left, right), unit(cross(surfaceNormal(hit), motion))),
      duration: this.#durationAt(hit, jd),
    }
  }

  /**
   * The ground the central shadow crosses, for drawing on a map: its outline at successive
   * instants, closest together near sunrise and sunset, where it moves fastest. Each is
   * {jd, center, left, right, limb}: `left` and `right` are the path's limits, or the ends of
   * the outline where it runs off the Earth; `limb` is the pair of points between which the
   * Sun is rising or setting inside the shadow, or null; `center` is null off the Earth.
   *
   * Between them, the lines left-right and limb pass over the whole path and nothing else,
   * even when the axis itself misses the Earth. Empty for partial eclipses.
   */
  sweep(samples = 160) {
    if (this.type === 'partial') return []
    const outer = (t) => { const { gap, umbra } = this.#clearance(t); return gap - umbra }
    const inner = (t) => { const { gap, umbra } = this.#clearance(t); return gap + umbra }
    // The shadow touches the Earth, its axis does, it is wholly on it; then all that backwards.
    const first = bisect(outer, this.start, this.jd), last = bisect(outer, this.jd, this.end)
    const [a, b] = this.span ?? [first, last]
    const whole = inner(this.jd) < 0 ? [bisect(inner, a, this.jd), bisect(inner, this.jd, b)] : []
    const knots = [...new Set([first, a, ...whole, b, last])]
    const times = knots.slice(1).flatMap((end, i) => {
      const from = knots[i]
      const n = Math.round(from < this.jd && end > this.jd ? samples * 0.6 : samples * 0.1)
      return Array.from({ length: n }, (_, j) => from + ((end - from) * (1 - Math.cos((Math.PI * j) / n))) / 2)
    })
    return times.flatMap((jd) => {
      const { axis, left, right, corners } = this.#outline(jd)
      const ends = [left?.depth >= 0 ? left : corners[0], right?.depth >= 0 ? right : corners.at(-1)]
      if (!ends[0] || !ends[1]) return []
      return [{
        jd,
        center: axis.depth < 0 ? null : toGeodetic(axis.point),
        left: toGeodetic(ends[0].point),
        right: toGeodetic(ends[1].point),
        limb: corners.length ? corners.map((e) => toGeodetic(e.point)) : null,
      }]
    })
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
