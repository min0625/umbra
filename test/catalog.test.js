// Every solar eclipse of 1901-2100 against NASA's Five Millennium Catalog.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { eclipseOn, eclipses } from '../src/index.js'

const TYPES = { P: 'partial', A: 'annular', T: 'total', H: 'hybrid' }
const SIDEREAL_DAY = 86164.1

const [header, ...lines] = readFileSync(new URL('fixtures/nasa-catalog.tsv', import.meta.url), 'utf8')
  .trim().split('\n').filter((l) => !l.startsWith('#')).map((l) => l.split('\t'))
const nasa = lines.map((cells) => Object.fromEntries(header.map((k, i) => [k, cells[i] ?? ''])))
const ours = [...eclipses(1901, 2100)]

const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: got ${actual}, NASA has ${expected}`)

test('finds the same eclipses, with the same types and saros series', () => {
  assert.equal(nasa.length, 452)
  assert.deepEqual(
    ours.map((e) => `${new Date(e.date.valueOf() + e.deltaT * 1000).toISOString().slice(0, 10)} ${e.type} ${e.saros}`),
    nasa.map((n) => `${n.date} ${TYPES[n.type[0]]} ${n.saros}`))
})

test('greatest eclipse agrees in time, gamma, magnitude and place', () => {
  nasa.forEach((n, i) => {
    const e = ours[i]
    // Compare in dynamical time, so that differing Delta T estimates cancel out.
    near(e.date / 1000 + e.deltaT, Date.parse(`${n.date}T${n.td}Z`) / 1000, 2, `${n.date} time`)
    near(e.gamma, +n.gamma, 0.0003, `${n.date} gamma`)
    near(e.magnitude, +n.magnitude, 0.0004, `${n.date} magnitude`)
    near(e.greatest.lat, +n.lat, 0.7, `${n.date} latitude`)
    const turned = ((n.deltaT - e.deltaT) / SIDEREAL_DAY) * 360
    const dLon = ((((e.greatest.lon + turned - n.lon) % 360) + 540) % 360) - 180
    near(dLon * Math.cos((e.greatest.lat * Math.PI) / 180), 0, 0.7, `${n.date} longitude`)
  })
})

test('central line duration and path width agree', () => {
  nasa.forEach((n, i) => {
    if (n.duration === '') return
    const p = ours[i].pathAt(ours[i].jd)
    near(p.duration, +n.duration, 0.7, `${n.date} duration`)
    // Near the limb the shadow falls so obliquely that "width" depends on its definition.
    if (Math.abs(n.gamma) < 0.9) near(p.width, +n.width, Math.max(1.3, 0.015 * n.width), `${n.date} width`)
  })
})

test('the path runs along its centre line, between its limits', () => {
  const path = eclipseOn('2024-04-08').path(60)
  assert.equal(path.length, 61)
  assert.ok(path.every((p) => p.total && p.duration > 0))
  // From the Pacific to the Atlantic, by way of Mexico and Newfoundland.
  assert.ok(path[0].center.lon < -150 && path[0].center.lat < 0)
  assert.ok(path.at(-1).center.lon > -25 && path.at(-1).center.lat > 45)
  for (const p of path.slice(5, -5)) {
    assert.ok(p.left.lat > p.center.lat && p.center.lat > p.right.lat)
  }
  assert.deepEqual(eclipseOn('2025-03-29').path(), [])
})

test('dates are validated', () => {
  assert.equal(eclipseOn('2024-04-09'), null)
  assert.throws(() => eclipseOn('yesterday'), RangeError)
  assert.throws(() => [...eclipses(1800, 1810)], RangeError)
})
