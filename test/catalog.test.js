// Every solar eclipse of 1901-2100 against NASA's Five Millennium Catalog.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { cross, dot, fromGeodetic, norm, sub, toGeodetic } from '../src/geometry.js'
import { Eclipse, eclipseOn, eclipses, localEclipse, observer } from '../src/index.js'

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

test('the ground swept by the shadow reaches from sunrise to sunset', () => {
  const inside = (lines, point) => {
    const p = at(point)
    const covers = (a, b, c) => {
      const side = [cross(a, b), cross(b, c), cross(c, a)].map((n) => dot(p, n))
      return dot(p, a) > 0 && (side.every((x) => x >= 0) || side.every((x) => x <= 0))
    }
    return lines.some((line, i) => {
      if (!i || !line || !lines[i - 1]) return false
      const [a, b] = lines[i - 1].map(at), [c, d] = line.map(at)
      return covers(a, b, c) || covers(b, c, d)
    })
  }
  const at = ({ lat, lon }) => fromGeodetic(lat, lon)

  // A path with both limits, two with only one, and two whose axis misses the Earth.
  for (const day of ['2024-04-08', '2003-05-31', '2044-02-28', '2014-04-29', '2043-04-09']) {
    const e = eclipseOn(day)
    const sweep = e.sweep()
    const sides = sweep.map((s) => [s.left, s.right]), limbs = sweep.map((s) => s.limb)
    let hits = 0
    // Compare with the circumstances of places scattered around both ends and the middle.
    for (const { left, right } of [sweep[4], sweep[20], sweep[80], sweep.at(-20), sweep.at(-4)]) {
      for (let i = -3; i <= 13; i++) {
        const place = toGeodetic(at(left).map((x, k) => x + ((at(right)[k] - x) * (i + 0.5)) / 10 + 40 * Math.sin(i * 7 + k)))
        const local = localEclipse(e, observer(place.lat, place.lon))
        const covered = Boolean(local?.c2)
        // Leave out the places where it is a close call: the Sun near the horizon, which
        // refraction shifts, or the edge of the shadow just passing by.
        const heights = covered ? [local.c2.altitude, local.c3.altitude] : []
        if (heights.some((h) => Math.abs(h) < 1) || (covered && local.duration < 5)) continue
        const seen = heights.some((h) => h > 0)
        if (!covered && local && Math.abs(local.max.magnitude - e.magnitude) < 0.02) continue
        assert.equal(inside(sides, place) || inside(limbs, place), seen, `${day} ${place.lat},${place.lon}`)
        hits += seen
      }
    }
    assert.ok(hits > 5, `${day}: only ${hits} places inside`)
  }
  assert.deepEqual(eclipseOn('2025-03-29').sweep(), [])
})

test('the ends of the path agree with NASA', () => {
  // Northern limit, southern limit and centre line at sunrise and sunset, from NASA's path tables.
  const ends = {
    '2024-04-08': [70.6, [[-7.193, -158.732], [-8.453, -158.335], [-7.825, -158.532]], [[48.228, -19.49], [47.007, -20.077], [47.617, -19.787]]],
    '2027-08-02': [71.7, [[28.8, -44.943], [27.122, -44.023], [27.962, -44.477]], [[-11.633, 90.838], [-13.332, 90.05], [-12.483, 90.442]]],
    '2028-01-26': [71.9, [[4.347, -105.245], [1.1, -105.927], [2.713, -105.577]], [[42.097, 1.288], [38.983, 2.767], [40.533, 2.042]]],
  }
  const apart = (a, [lat, lon]) => norm(sub(fromGeodetic(a.lat, a.lon), fromGeodetic(lat, lon)))
  for (const [day, [dt, ...sides]] of Object.entries(ends)) {
    const { lunation, jd, deltaT } = eclipseOn(day)
    const sweep = new Eclipse(lunation, jd + deltaT / 86400, dt).sweep(1000)
    sides.forEach(([north, south, center], i) => {
      const half = i ? sweep.slice(500) : sweep.slice(0, 500)
      const points = half.flatMap((s) => [s.left, s.right])
      // NASA ends the path where the Sun's centre is on the horizon, not its last visible edge.
      for (const limit of [north, south]) {
        const gap = Math.min(...points.map((p) => apart(p, limit)))
        assert.ok(gap < 30, `${day}: ${gap.toFixed(0)} km from ${limit}`)
      }
      const gap = Math.min(...half.filter((s) => s.center).map((s) => apart(s.center, center)))
      assert.ok(gap < 15, `${day}: centre line ends ${gap.toFixed(0)} km from ${center}`)
    })
  }
})

test('dates are validated', () => {
  assert.equal(eclipseOn('2024-04-09'), null)
  assert.throws(() => eclipseOn('yesterday'), RangeError)
  assert.throws(() => [...eclipses(1800, 1810)], RangeError)
})
