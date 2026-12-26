// New and full moons that fall near a node of the Moon's orbit, where eclipses happen.
import { J2000, jdFromDate, jdOfYear } from './time.js'

const DEG = Math.PI / 180
const MONTH = 29.530588861

/** Years the engine has been checked over. */
export const FIRST_YEAR = 1900
export const LAST_YEAR = 2100

/**
 * Approximate TT of a new moon (whole k, 0 on 2000 January 6) or full moon (k + 1/2),
 * after Meeus chapter 49.
 */
function syzygy(k) {
  const T = k / 1236.85
  const M = (2.5534 + 29.1053567 * k) * DEG
  const Mm = (201.5643 + 385.81693528 * k + 0.0107582 * T * T) * DEG
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T) * DEG
  const jd = 2451550.09766 + MONTH * k + 0.00015437 * T * T -
    0.4072 * Math.sin(Mm) + 0.17241 * Math.sin(M) + 0.01608 * Math.sin(2 * Mm) +
    0.01039 * Math.sin(2 * F) + 0.00739 * Math.sin(Mm - M) - 0.00514 * Math.sin(Mm + M)
  return { jd, nearNode: Math.abs(Math.sin(F)) < 0.37 }
}

/** Saros series of the solar eclipse at new moon k, by van Gent's formula. */
export function solarSaros(k) {
  const nd = k + 105
  const ns = 136 + 38 * nd
  const nx = -61 * nd
  const nc = Math.floor(nx / 358 + 0.5 - nd / (12 * 358 * 358))
  return (((ns + nc * 223 - 1) % 223) + 223) % 223 + 1
}

/**
 * Saros series of the lunar eclipse at full moon k + 1/2. Half a saros later the Sun is
 * eclipsed at the same node, in a series numbered seven higher.
 */
export const lunarSaros = (k) => solarSaros(k + 112) - 7

/**
 * Every eclipse of one kind between two instants, in order. `Kind` is constructed from a
 * lunation number and a rough TT, and has no type when nothing is eclipsed.
 * @param {number} phase 0 for new moons, 0.5 for full
 * @param {number|Date} from year, or Date
 * @param {number|Date} to year (inclusive), or Date
 */
export function* search(Kind, phase, from, to) {
  const a = typeof from === 'number' ? jdOfYear(from) : jdFromDate(from)
  const b = typeof to === 'number' ? jdOfYear(to + 1) : jdFromDate(to)
  if (!(a >= jdOfYear(FIRST_YEAR) && b <= jdOfYear(LAST_YEAR + 1))) {
    throw new RangeError(`dates must lie between ${FIRST_YEAR} and ${LAST_YEAR}`)
  }
  for (let k = Math.floor((a - J2000) / MONTH) - 1; ; k++) {
    const { jd, nearNode } = syzygy(k + phase)
    if (jd > b + 1) return
    if (!nearNode) continue
    const eclipse = new Kind(k, jd)
    if (eclipse.type && eclipse.jd >= a && eclipse.jd < b) yield eclipse
  }
}

/** The first eclipse a search finds on a UT calendar date ('YYYY-MM-DD'), or null. */
export function searchDay(find, day) {
  const start = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(start.valueOf())) throw new RangeError(`not a date: ${day}`)
  return find(start, new Date(start.valueOf() + 864e5)).next().value ?? null
}
