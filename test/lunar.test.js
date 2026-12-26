// Lunar eclipses against NASA's Five Millennium Catalog, JPL's DE440 and Meeus.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { earthFixed, moonAxes } from '../src/ephemeris.js'
import { dot, unit } from '../src/geometry.js'
import {
  LunarEclipse, jdFromDate, localLunarEclipse, lunarEclipseOn, lunarEclipses, moonAt, observer,
} from '../src/index.js'

const DEG = Math.PI / 180
const TYPES = { N: 'penumbral', P: 'partial', T: 'total' }
const SIDEREAL_DAY = 86164.1

const [header, ...lines] = readFileSync(new URL('fixtures/nasa-lunar-catalog.tsv', import.meta.url), 'utf8')
  .trim().split('\n').filter((l) => !l.startsWith('#')).map((l) => l.split('\t'))
const nasa = lines.map((cells) => Object.fromEntries(header.map((k, i) => [k, cells[i] ?? ''])))
const ours = [...lunarEclipses(1901, 2100)]

const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: got ${actual}, expected ${expected}`)

test('finds the same lunar eclipses, with the same types and saros series', () => {
  assert.equal(nasa.length, 457)
  assert.deepEqual(
    ours.map((e) => `${new Date(e.date.valueOf() + e.deltaT * 1000).toISOString().slice(0, 10)} ${e.type} ${e.saros}`),
    nasa.map((n) => `${n.date} ${TYPES[n.type[0]]} ${n.saros}`))
})

test('greatest lunar eclipse agrees in time, depth and place', () => {
  nasa.forEach((n, i) => {
    const e = ours[i]
    // Compare in dynamical time, so that differing Delta T estimates cancel out.
    near(e.date / 1000 + e.deltaT, Date.parse(`${n.date}T${n.td}Z`) / 1000, 4, `${n.date} time`)
    near(e.gamma, +n.gamma, 0.0003, `${n.date} gamma`)
    near(e.penumbralMagnitude, +n.penumbral, 0.0005, `${n.date} penumbral magnitude`)
    near(e.magnitude, +n.umbral, 0.0006, `${n.date} umbral magnitude`)
    near(e.greatest.lat, +n.lat, 0.51, `${n.date} latitude`)
    const turned = ((n.deltaT - e.deltaT) / SIDEREAL_DAY) * 360
    near((((e.greatest.lon + turned - n.lon) % 360) + 540) % 360 - 180, 0, 0.51, `${n.date} longitude`)
  })
})

test('the phases last as long', () => {
  nasa.forEach((n, i) => {
    const { p1, u1, u2, u3, u4, p4 } = ours[i].contacts
    // The catalogue rounds to 0.1 minutes, and a grazing eclipse magnifies any difference.
    near((p4 - p1) * 1440, +n.penumbralPhase, 0.4, `${n.date} penumbral phase`)
    assert.equal(u1 === undefined, n.partialPhase === '')
    if (u1) near((u4 - u1) * 1440, +n.partialPhase, 0.2, `${n.date} partial phase`)
    assert.equal(u2 === undefined, n.totalPhase === '')
    if (u2) near((u3 - u2) * 1440, +n.totalPhase, 0.25, `${n.date} total phase`)
  })
})

test('the Moon stands where DE440 puts it', () => {
  // Airless altitude and azimuth, by Skyfield from DE440, with Delta T = 70 s.
  for (const [lat, lon, time, altitude, azimuth] of [
    [25.048, 121.532, '2026-03-03T11:30Z', 21.0565, 93.1674],
    [-33.925, 18.424, '2025-09-07T18:10Z', 20.0991, 82.9183],
    [40.713, -74.006, '2029-06-26T03:20Z', 21.0452, 155.5638],
  ]) {
    const found = lunarEclipseOn(time.slice(0, 10))
    const sky = moonAt(new LunarEclipse(found.lunation, found.jd, 70), observer(lat, lon), jdFromDate(new Date(time)))
    near(sky.altitude, altitude, 0.0005, `${time} altitude`)
    near(sky.azimuth, azimuth, 0.0005, `${time} azimuth`)
  }
})

test('the Moon turns its face as in Meeus, example 53.a', () => {
  const jd = jdFromDate(Date.UTC(1992, 3, 12))
  const { moon } = earthFixed(jd - 0.1, jd + 0.1, 0)(jd)
  const [front, east, pole] = moonAxes(jd, jd)
  const toEarth = unit(moon).map((x) => -x)
  near(Math.atan2(dot(toEarth, east), dot(toEarth, front)) / DEG, -1.206, 0.01, 'libration in longitude')
  near(Math.asin(dot(toEarth, pole)) / DEG, 4.194, 0.01, 'libration in latitude')
  const eastward = unit([-moon[1], moon[0], 0])
  const u = unit(moon)
  const north = [u[1] * eastward[2] - u[2] * eastward[1], u[2] * eastward[0] - u[0] * eastward[2], u[0] * eastward[1] - u[1] * eastward[0]]
  near(Math.atan2(dot(pole, eastward), dot(pole, north)) / DEG, 15.08, 0.02, 'position angle of the axis')
})

test('seen from the ground, the shadow crosses the Moon from the right side', () => {
  const eclipse = lunarEclipseOn('2026-03-03')
  // North up, the Moon moves left through the shadow, so the shadow leaves to the right.
  const before = moonAt(eclipse, null, eclipse.contacts.u1), after = moonAt(eclipse, null, eclipse.contacts.u4)
  assert.ok(before.shadow.x < 0 && after.shadow.x > 0)
  near(Math.hypot(before.shadow.x, before.shadow.y), before.shadow.umbra + 1, 1e-3, 'limbs touch at U1')
  // The Moon rises in Taipei lying on its side: its north pole points left, which is north.
  const rising = moonAt(eclipse, observer(25.048, 121.532), eclipse.jd)
  assert.ok(rising.azimuth > 90 && rising.azimuth < 100)
  near(rising.tilt, -65, 25, 'tilt of the rising Moon')
})

test('an eclipse in progress at moonrise is judged by what can be seen', () => {
  // The Moon comes up over London on 7 September 2025 already past the middle of totality.
  const eclipse = lunarEclipseOn('2025-09-07')
  const local = localLunarEclipse(eclipse, observer(51.507, -0.128))
  assert.equal(local.type, 'total')
  assert.ok(local.max.altitude < 0)
  near(local.best.altitude, -0.833, 0.01, 'altitude at moonrise')
  assert.deepEqual(local.seen, [[local.best.jd, eclipse.contacts.p4]])
  // Taipei sees all of that one, and none of an eclipse in the middle of its day.
  assert.deepEqual(localLunarEclipse(eclipse, observer(25.048, 121.532)).seen, [[eclipse.contacts.p1, eclipse.contacts.p4]])
  assert.equal(localLunarEclipse(lunarEclipseOn('2029-06-26'), observer(25.048, 121.532)), null)
})

test('the Moon may set and rise again during one eclipse', () => {
  // In the far south in winter the Moon is down for a few hours only, around the maximum.
  const eclipse = lunarEclipseOn('2029-06-26')
  const { p1, u1, u4, p4 } = eclipse.contacts
  const local = localLunarEclipse(eclipse, observer(-62.7, 127.7))
  assert.equal(local.seen.length, 2)
  const [[a, set], [rise, d]] = local.seen
  assert.deepEqual([a, d], [p1, p4])
  assert.ok(set < u1 && rise > u4, 'it is down for the whole of the umbral phase')
  assert.equal(local.type, 'penumbral')
})

test('dates of lunar eclipses are validated', () => {
  assert.equal(lunarEclipseOn('2026-03-04'), null)
  assert.throws(() => lunarEclipseOn('soon'), RangeError)
  assert.throws(() => [...lunarEclipses(1800, 1810)], RangeError)
})
