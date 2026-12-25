// Calendar, Delta T and sidereal time.

export const DAY = 86400
export const J2000 = 2451545

const UNIX_EPOCH_JD = 2440587.5

/** Julian date (UT) of a Date or epoch-milliseconds value. */
export const jdFromDate = (date) => Number(date) / (DAY * 1000) + UNIX_EPOCH_JD

/** Date for a Julian date (UT), rounded to the millisecond. */
export const dateFromJd = (jd) => new Date(Math.round((jd - UNIX_EPOCH_JD) * DAY * 1000))

/** Julian date (UT) at 0h on 1 January of a Gregorian year. */
export const jdOfYear = (year) => jdFromDate(Date.UTC(year, 0, 1))

// TT - UT1 in seconds every five years from 1900. Observed up to 2025, then the
// long-term model of Stephenson, Morrison & Hohenkerk (2016). Nobody can predict the
// Earth's rotation well: treat late-century values as good to tens of seconds, and each
// second as shifting an eclipse track by up to 0.46 km in longitude.
const DELTA_T = [
  -1.98, 4.92, 11.14, 17.48, 21.62, 23.79, 24.42, 24.16, 24.42, 27.05, // 1900-1945
  28.93, 30.41, 33.07, 35.09, 39.93, 45.48, 50.54, 54.34, 56.86, 60.79, // 1950-1995
  63.83, 64.69, 66.07, 67.64, 69.36, 69.14, 69.08, 69.26, 69.72, 70.45, // 2000-2045
  71.44, 72.70, 74.23, 76.02, 78.08, 80.40, 82.98, 85.83, 88.94, 92.30, // 2050-2095
  95.93, // 2100
]

/** Delta T = TT - UT in seconds, interpolated from the table and clamped at its ends. */
export function deltaT(jd) {
  const x = Math.min(Math.max(((jd - J2000) / 365.25 + 100) / 5, 0), DELTA_T.length - 1)
  const i = Math.min(Math.floor(x), DELTA_T.length - 2)
  return DELTA_T[i] + (x - i) * (DELTA_T[i + 1] - DELTA_T[i])
}

/** Greenwich mean sidereal time in radians (IAU 2006), from UT and TT Julian dates. */
export function gmst(jdUt, jdTt) {
  const d = jdUt - J2000
  const T = (jdTt - J2000) / 36525
  const era = 2 * Math.PI * ((d % 1) + 0.779057273264 + 0.00273781191135448 * d)
  const arcsec = 0.014506 + T * (4612.156534 + T * (1.3915817 - T * 0.00000044))
  return era + (arcsec / 3600) * (Math.PI / 180)
}
