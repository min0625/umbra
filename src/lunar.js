// Lunar eclipses, for the Earth as a whole and from one place on the ground.
import { earthFixed, moonAxes } from './ephemeris.js'
import { EARTH_RADIUS, cross, dot, placeInShadow, shadow, sub, unit } from './geometry.js'
import { FIRST_YEAR, LAST_YEAR, lunarSaros, search, searchDay } from './lunation.js'
import { HORIZON } from './local.js'
import { bisect, minimise } from './solve.js'
import { DAY, dateFromJd, deltaT } from './time.js'

const DEG = Math.PI / 180
const WINDOW = 4.5 / 24 // half-width of the interpolated span; the longest eclipses last ~6.3 h

// As in NASA's predictions: the atmosphere makes the Earth's shadow about 1% larger
// (Danjon's rule), and this is the Moon's mean radius.
const SHADE_RADIUS = 1.01 * EARTH_RADIUS
export const MOON_RADIUS = 0.272488 * EARTH_RADIUS

const EARTH = { position: [0, 0, 0], up: [0, 0, 1] }

/**
 * One lunar eclipse. Times are UT Julian dates; positions are Earth-fixed km unless they
 * are {lat, lon} in degrees.
 */
export class LunarEclipse {
  /**
   * @param {number} k lunation number: the full moon after new moon k of eclipse.js
   * @param {number} jdTt rough TT Julian date of that full moon, within half an hour or so
   * @param {number} [dt] TT - UT in seconds, to override the built-in estimate
   */
  constructor(k, jdTt, dt = deltaT(jdTt)) {
    const offset = dt / DAY
    const guess = jdTt - offset
    const at = earthFixed(guess - WINDOW, guess + WINDOW, offset)

    /**
     * The Earth's shadow where the Moon is: the offset of the Moon's centre from its axis,
     * with length `miss`, and the radii of the penumbra and umbra there.
     */
    this.shadowAt = (jd) => {
      const { sun, moon } = at(jd)
      const shade = shadow(sun, EARTH.position, SHADE_RADIUS, SHADE_RADIUS)
      return { sun, moon, axis: shade.axis, ...placeInShadow(shade, moon) }
    }
    this.moonAxesAt = (jd) => moonAxes(jd, jd + offset)
    this.lunation = k
    this.deltaT = dt
    this.start = guess - WINDOW
    this.end = guess + WINDOW
    // Greatest eclipse is by convention the least angle, not distance, from the axis.
    const angle = (jd) => {
      const { miss, moon, axis } = this.shadowAt(jd)
      return miss / dot(moon, axis)
    }
    this.jd = minimise(angle, this.start + 1 / 24, this.end - 1 / 24)
    this.date = dateFromJd(this.jd)
    this.saros = lunarSaros(k)

    const { offset: [, , north], miss, umbra, penumbra, moon } = this.shadowAt(this.jd)
    const depth = (radius) => (radius + MOON_RADIUS - miss) / (2 * MOON_RADIUS)
    /** Least distance of the Moon's centre from the axis, in equatorial Earth radii, + north. */
    this.gamma = (Math.sign(north) * miss) / EARTH_RADIUS
    /** Fraction of the Moon's diameter inside the umbra; negative when it stays outside. */
    this.magnitude = depth(umbra)
    /** The same for the penumbra. */
    this.penumbralMagnitude = depth(penumbra)
    this.type = this.magnitude >= 1 ? 'total' : this.magnitude > 0 ? 'partial'
      : this.penumbralMagnitude > 0 ? 'penumbral' : null
    /** Where on Earth the Moon is overhead at greatest eclipse. */
    this.greatest = under(moon)
  }

  /**
   * When the Moon's limb touches the shadows: p1 and p4 for the penumbra; u1 and u4 for the
   * umbra, if it is reached; u2 and u3 the start and end of totality, if there is any.
   */
  get contacts() {
    const value = {}
    const cross = (first, last, reach) => {
      const outside = (jd) => {
        const shade = this.shadowAt(jd)
        return shade.miss - reach(shade)
      }
      value[first] = bisect(outside, this.start, this.jd)
      value[last] = bisect(outside, this.jd, this.end)
    }
    cross('p1', 'p4', ({ penumbra }) => penumbra + MOON_RADIUS)
    if (this.type !== 'penumbral') cross('u1', 'u4', ({ umbra }) => umbra + MOON_RADIUS)
    if (this.type === 'total') cross('u2', 'u3', ({ umbra }) => umbra - MOON_RADIUS)
    Object.defineProperty(this, 'contacts', { value })
    return value
  }

  /** What the Moon is going through: 'none', 'penumbral', 'partial' or 'total'. */
  phaseAt(jd) {
    const { miss, umbra, penumbra } = this.shadowAt(jd)
    return miss < umbra - MOON_RADIUS ? 'total' : miss < umbra + MOON_RADIUS ? 'partial'
      : miss < penumbra + MOON_RADIUS ? 'penumbral' : 'none'
  }

  /** Where on Earth the Moon is overhead, as {lat, lon}. */
  overhead(jd) {
    return under(this.shadowAt(jd).moon)
  }
}

const under = ([x, y, z]) => ({ lat: Math.atan2(z, Math.hypot(x, y)) / DEG, lon: Math.atan2(y, x) / DEG })

/** All lunar eclipses from one instant to another; see eclipses(). */
export const lunarEclipses = (from = FIRST_YEAR, to = LAST_YEAR) => search(LunarEclipse, 0.5, from, to)

/** The lunar eclipse greatest on a given UT calendar date ('YYYY-MM-DD'), or null. */
export const lunarEclipseOn = (day) => searchDay(lunarEclipses, day)

/**
 * The Moon at one instant as seen from a site, or with north up from the Earth's centre
 * when there is none. Lengths are in Moon radii, x rightward and y upward.
 *
 * `shadow` holds the offset x, y of the shadow's centre from the Moon's, and the radii of
 * the umbra and penumbra. `tilt` is how far clockwise the Moon's north pole leans from
 * straight up, and `libration` the {lat, lon} on the Moon that faces the observer, all in
 * degrees. A site adds the altitude and azimuth of the Moon, and the altitude of the Sun.
 */
export function moonAt(eclipse, site, jd) {
  const { position, up } = site ?? EARTH
  const { sun, moon, offset, umbra, penumbra } = eclipse.shadowAt(jd)
  const toMoon = unit(sub(moon, position))
  const right = unit(cross(toMoon, up))
  const above = cross(right, toMoon)
  const [front, east, pole] = eclipse.moonAxesAt(jd)
  const sky = {
    jd,
    phase: eclipse.phaseAt(jd),
    shadow: {
      x: -dot(offset, right) / MOON_RADIUS,
      y: -dot(offset, above) / MOON_RADIUS,
      umbra: umbra / MOON_RADIUS,
      penumbra: penumbra / MOON_RADIUS,
    },
    tilt: Math.atan2(dot(pole, right), dot(pole, above)) / DEG,
    libration: {
      lat: Math.asin(-dot(toMoon, pole)) / DEG,
      lon: Math.atan2(-dot(toMoon, east), -dot(toMoon, front)) / DEG,
    },
  }
  if (!site) return sky
  const eastward = unit([-position[1], position[0], 0])
  const north = cross(up, eastward)
  const azimuth = Math.atan2(dot(toMoon, eastward), dot(toMoon, north)) / DEG
  return {
    ...sky,
    altitude: Math.asin(dot(toMoon, up)) / DEG,
    azimuth: (azimuth + 360) % 360,
    sunAltitude: Math.asin(dot(unit(sub(sun, position)), up)) / DEG,
  }
}

/**
 * The spans of time between two instants with the Moon above the horizon. There can be
 * two, near the poles, where it may dip out of sight and come back within hours.
 */
function moonUp(eclipse, site, from, to) {
  const above = (jd) =>
    Math.asin(dot(unit(sub(eclipse.shadowAt(jd).moon, site.position)), site.up)) / DEG - HORIZON
  const steps = 48
  const spans = []
  let rise = above(from) > 0 ? from : null
  let last = from
  for (let i = 1; i <= steps; i++) {
    const jd = i < steps ? from + ((to - from) * i) / steps : to
    const up = above(jd) > 0
    if (up && rise === null) rise = bisect(above, last, jd)
    if (!up && rise !== null) {
      spans.push([rise, bisect(above, last, jd)])
      rise = null
    }
    last = jd
  }
  if (rise !== null) spans.push([rise, to])
  return spans
}

/**
 * Local circumstances, or null when the Moon is down throughout.
 *
 * `max` and the contacts the eclipse has (p1, u1, u2, u3, u4, p4) are moonAt() records and
 * may lie below the horizon. `best` is the deepest eclipse with the Moon up, and `type`
 * the deepest phase that can be seen. `seen` lists the spans [from, to] of the eclipse with
 * the Moon up: one, or rarely two.
 */
export function localLunarEclipse(eclipse, site) {
  const { p1, p4 } = eclipse.contacts
  const seen = moonUp(eclipse, site, p1, p4)
  if (!seen.length) return null
  // When the peak is out of sight, the deepest visible moment is a moonrise or moonset.
  const peak = eclipse.jd
  const away = (jd) => Math.abs(jd - peak)
  const best = moonAt(eclipse, site, seen.some(([a, b]) => a <= peak && peak <= b) ? peak
    : seen.flat().reduce((a, b) => (away(b) < away(a) ? b : a)))
  if (best.phase === 'none') return null
  const contacts = Object.entries(eclipse.contacts).map(([name, jd]) => [name, moonAt(eclipse, site, jd)])
  return {
    eclipse, site, type: best.phase, ...Object.fromEntries(contacts), max: moonAt(eclipse, site, peak), best, seen,
  }
}
