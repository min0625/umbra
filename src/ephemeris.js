// Apparent geocentric positions of the Sun and Moon, in km, on the true equator and
// equinox of date.
import * as EARTH from './data/earth.js'
import * as MOON from './data/moon.js'
import { DAY, J2000 } from './time.js'

const ARCSEC = Math.PI / 180 / 3600
const AU = 149597870.7
const LIGHT = 299792.458 // km/s
const MOON_DELAY = 385000.5 / LIGHT / DAY // using the mean distance costs under 0.1 km

function horner(x, c) {
  let y = 0
  for (let i = c.length - 1; i >= 0; i--) y = y * x + c[i]
  return y
}

function moonSeries(T, powers) {
  let total = 0
  for (let n = powers.length - 1; n >= 0; n--) {
    let sum = 0
    for (const [a, p0, p1, p2, p3] of powers[n]) sum += a * Math.sin(p0 + T * (p1 + T * (p2 + T * p3)))
    total = total * T + sum
  }
  return total
}

function earthSeries(tau, powers) {
  let total = 0
  for (let n = powers.length - 1; n >= 0; n--) {
    let sum = 0
    for (const [a, b, c] of powers[n]) sum += a * Math.cos(b + c * tau)
    total = total * tau + sum
  }
  return total
}

const spherical = (lon, lat, r) => [
  r * Math.cos(lat) * Math.cos(lon),
  r * Math.cos(lat) * Math.sin(lon),
  r * Math.sin(lat),
]

// Laskar's P and Q: the ecliptic of date relative to the ecliptic of J2000.
const LASKAR_P = [0, 0.10180391e-4, 0.47020439e-6, -0.5417367e-9, -0.2507948e-11, 0.463486e-14]
const LASKAR_Q = [0, -0.113469002e-3, 0.12372674e-6, 0.1265417e-8, -0.1371808e-11, -0.320334e-14]

/** Geometric geocentric Moon in km, ecliptic and equinox of J2000. */
function moonEcliptic(jd) {
  const T = (jd - J2000) / 36525
  const lon = horner(T, MOON.W1) + moonSeries(T, MOON.LON) * ARCSEC
  const [x, y, z] = spherical(lon, moonSeries(T, MOON.LAT) * ARCSEC, moonSeries(T, MOON.DIST))
  const p = horner(T, LASKAR_P)
  const q = horner(T, LASKAR_Q)
  const s = 2 * Math.sqrt(1 - p * p - q * q)
  return [
    (1 - 2 * p * p) * x + 2 * p * q * y + p * s * z,
    2 * p * q * x + (1 - 2 * q * q) * y - q * s * z,
    -p * s * x + q * s * y + (1 - 2 * p * p - 2 * q * q) * z,
  ]
}

/** Geometric geocentric Sun in km, ecliptic and equinox of J2000. */
function sunEcliptic(jd) {
  const tau = (jd - J2000) / 365250
  return spherical(
    earthSeries(tau, EARTH.L) + Math.PI, -earthSeries(tau, EARTH.B), earthSeries(tau, EARTH.R) * AU)
}

// Ecliptic of J2000 to the FK5 mean equator of J2000 (Bretagnon & Francou 1988).
const toEquator = ([x, y, z]) => [
  x + 4.4036e-7 * y - 1.90919e-7 * z,
  -4.79966e-7 * x + 0.917482137087 * y - 0.397776982902 * z,
  0.397776982902 * y + 0.917482137087 * z,
]

const rotX = (a, [x, y, z]) => {
  const c = Math.cos(a), s = Math.sin(a)
  return [x, c * y + s * z, c * z - s * y]
}
const rotY = (a, [x, y, z]) => {
  const c = Math.cos(a), s = Math.sin(a)
  return [c * x - s * z, y, s * x + c * z]
}
/** Coordinates of a vector in axes turned by `a` about z. */
export const rotZ = (a, [x, y, z]) => {
  const c = Math.cos(a), s = Math.sin(a)
  return [c * x + s * y, c * y - s * x, z]
}

/** Mean obliquity and the leading nutation terms, in radians. */
export function nutation(jd) {
  const T = (jd - J2000) / 36525
  const deg = Math.PI / 180
  const node = (125.04452 - 1934.136261 * T) * deg
  const sun2 = 2 * (280.4665 + 36000.7698 * T) * deg
  const moon2 = 2 * (218.3165 + 481267.8813 * T) * deg
  return {
    obliquity: (84381.406 - T * (46.836769 + T * (0.0001831 - T * 0.0020034))) * ARCSEC,
    dpsi: (-17.2 * Math.sin(node) - 1.32 * Math.sin(sun2) - 0.23 * Math.sin(moon2) + 0.21 * Math.sin(2 * node)) * ARCSEC,
    deps: (9.2 * Math.cos(node) + 0.57 * Math.cos(sun2) + 0.1 * Math.cos(moon2) - 0.09 * Math.cos(2 * node)) * ARCSEC,
  }
}

/** Mean equator of J2000 to the true equator of date (IAU 2006 precession). */
function toDate(jd, v) {
  const T = (jd - J2000) / 36525
  const zeta = (2.650545 + T * (2306.083227 + T * (0.2988499 + T * 0.01801828))) * ARCSEC
  const z = (-2.650545 + T * (2306.077181 + T * (1.0927348 + T * 0.01826837))) * ARCSEC
  const theta = T * (2004.191903 - T * (0.4294934 + T * 0.04182264)) * ARCSEC
  const { obliquity, dpsi, deps } = nutation(jd)
  const mean = rotZ(-z, rotY(theta, rotZ(-zeta, v)))
  return rotX(-obliquity - deps, rotZ(-dpsi, rotX(obliquity, mean)))
}

/**
 * Apparent geocentric Sun and Moon at a TT Julian date.
 *
 * To first order, light-time plus annual aberration for a body seen from the Earth's
 * centre amounts to its geometric geocentric position one light-time earlier.
 */
export function sunAndMoon(jd) {
  const sunDelay = Math.hypot(...sunEcliptic(jd)) / LIGHT / DAY
  return {
    sun: toDate(jd, toEquator(sunEcliptic(jd - sunDelay))),
    moon: toDate(jd, toEquator(moonEcliptic(jd - MOON_DELAY))),
  }
}
