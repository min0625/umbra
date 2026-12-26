// What an eclipse looks like from one place on the ground.
import { cross, discOverlap, dot, fromGeodetic, placeInShadow, sub, surfaceNormal, unit } from './geometry.js'
import { bisect, minimise } from './solve.js'

const DEG = Math.PI / 180
/** Altitude of the centre of the Sun or Moon as it rises or sets, with refraction. */
export const HORIZON = -0.833

/** A place on Earth that eclipses can be observed from. Degrees, and metres of height. */
export function observer(lat, lon, height = 0) {
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new RangeError(`not a place: ${lat}, ${lon}`)
  const position = fromGeodetic(lat, lon, height)
  return { lat, lon, height, position, up: surfaceNormal(fromGeodetic(lat, lon)) }
}

/**
 * The sky at one instant. `moon` gives the Moon's disc in units of the Sun's radius: its
 * radius r, and the offset x (rightward) and y (upward) of its centre from the Sun's, for
 * someone facing the Sun with the horizon level.
 */
export function skyAt(eclipse, site, jd) {
  const shade = eclipse.shadowAt(jd)
  const { offset, miss, penumbra, umbra } = placeInShadow(shade, site.position)
  const toSun = unit(sub(shade.sun, site.position))
  const right = unit(cross(toSun, site.up))
  const above = cross(right, toSun)

  // On the plane through the observer the cones' radii are the sum and difference of the
  // two discs, and the observer's offset from the axis is the Moon's, reversed.
  const solar = (penumbra - umbra) / 2
  const r = (penumbra + umbra) / (penumbra - umbra)
  const east = unit([-site.position[1], site.position[0], 0])
  const north = cross(site.up, east)
  const azimuth = Math.atan2(dot(toSun, east), dot(toSun, north)) / DEG
  return {
    jd,
    altitude: Math.asin(dot(toSun, site.up)) / DEG,
    azimuth: (azimuth + 360) % 360,
    moon: { r, x: -dot(offset, right) / solar, y: -dot(offset, above) / solar },
    magnitude: miss < Math.abs(umbra) ? r : Math.max(0, (penumbra - miss) / (2 * solar)),
    obscuration: discOverlap(r, miss / solar),
    phase: miss < Math.abs(umbra) ? (umbra > 0 ? 'total' : 'annular') : miss < penumbra ? 'partial' : 'none',
  }
}

/**
 * The instant closest to `peak`, from a to b, at which something is above the horizon;
 * null if it never is.
 */
export function nearestUp(altitude, a, b, peak) {
  if (altitude(peak) > HORIZON) return peak
  const n = 48
  const up = Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n).filter((jd) => altitude(jd) > HORIZON)
  if (!up.length) return null
  const near = up.reduce((x, y) => (Math.abs(y - peak) < Math.abs(x - peak) ? y : x))
  return bisect((jd) => altitude(jd) - HORIZON, Math.min(near, peak), Math.max(near, peak))
}

/**
 * Local circumstances, or null when no part of the eclipse can be seen from the site.
 *
 * c1..c4 are the contacts (c2 and c3 only inside the central path) and `max` the instant
 * of deepest eclipse; each is a skyAt() record and may lie below the horizon. `best` is
 * the deepest eclipse with the Sun up, and `type` the deepest phase that can be seen.
 */
export function localEclipse(eclipse, site) {
  // Depth inside the penumbra. It keeps falling smoothly outside the cone, unlike magnitude.
  const depth = (jd) => {
    const { miss, penumbra, umbra } = placeInShadow(eclipse.shadowAt(jd), site.position)
    return (penumbra - miss) / (penumbra - umbra)
  }
  const steps = 36
  const grid = Array.from({ length: steps + 1 }, (_, i) => eclipse.start + ((eclipse.end - eclipse.start) * i) / steps)
  const top = grid.reduce((best, jd, i) => (depth(jd) > depth(grid[best]) ? i : best), 0)
  const peak = minimise((jd) => -depth(jd), grid[Math.max(0, top - 1)], grid[Math.min(steps, top + 1)])
  if (depth(peak) <= 0) return null

  const sky = (jd) => skyAt(eclipse, site, jd)
  const c1 = bisect(depth, eclipse.start, peak)
  const c4 = bisect(depth, peak, eclipse.end)
  const up = (jd) => sky(jd).altitude > HORIZON

  // When the peak is out of sight, the deepest visible moment is a sunrise or sunset.
  const best = nearestUp((jd) => sky(jd).altitude, c1, c4, peak)
  if (best === null) return null

  const max = sky(peak)
  const result = { eclipse, site, type: 'partial', c1: sky(c1), max, c4: sky(c4), best: sky(best), duration: 0 }
  if (max.phase === 'total' || max.phase === 'annular') {
    const outside = (jd) => {
      const { miss, umbra } = placeInShadow(eclipse.shadowAt(jd), site.position)
      return miss - Math.abs(umbra)
    }
    const c2 = bisect(outside, c1, peak)
    const c3 = bisect(outside, peak, c4)
    Object.assign(result, { c2: sky(c2), c3: sky(c3), duration: (c3 - c2) * 86400 })
    if (up(c2) || up(peak) || up(c3)) result.type = max.phase
  }
  return result
}

/** Local circumstances of every eclipse in a list that can be seen from the site. */
export function* visibleFrom(site, list) {
  for (const eclipse of list) {
    const local = localEclipse(eclipse, site)
    if (local) yield local
  }
}
