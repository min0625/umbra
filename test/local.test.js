// Local circumstances against the US Naval Observatory's eclipse service
// (https://aa.usno.navy.mil/api/eclipses/solar/date), retrieved December 2026.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Eclipse, eclipseOn, eclipses, localEclipse, observer, skyAt, visibleFrom } from '../src/index.js'

const DEG = Math.PI / 180
const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: got ${actual}, expected ${expected}`)

// Contacts are [UT, altitude, azimuth, vertex angle].
const USNO = [
  {
    place: 'Dallas', at: [32.7767, -96.797], date: '2024-04-08', deltaT: 72.8, type: 'total', duration: 232.6, obscuration: 1,
    c1: ['17:23:14.6', 60.6, 145.3, 255.4], c2: ['18:40:37.6', 64.7, 186.9], max: ['18:42:32.9', 64.6, 188.0],
    c3: ['18:44:30.2', 64.6, 189.1], c4: ['20:02:35.6', 56.8, 226.0, 11.8],
  },
  {
    place: 'Chiayi', at: [23.48, 120.44], date: '2020-06-21', deltaT: 70.9, type: 'annular', duration: 57.9, obscuration: 0.975,
    c1: ['06:49:18.6', 51.3, 278.7, 192.5], c2: ['08:13:41.7', 32.4, 283.8], max: ['08:14:09.6', 32.3, 283.8],
    c3: ['08:14:39.7', 32.1, 283.8], c4: ['09:25:51.2', 16.5, 288.9, 23.8],
  },
  {
    place: 'Taipei', at: [25.0478, 121.5319], date: '2020-06-21', deltaT: 70.9, type: 'partial', duration: 0, obscuration: 0.917,
    c1: ['06:49:58.6', 50.4, 277.1, 192.0], max: ['08:13:28.6', 31.8, 283.1], c4: ['09:24:25.0', 16.4, 288.7, 28.7],
  },
  {
    place: 'Oviedo', at: [43.3623, -5.8494], date: '2026-08-12', deltaT: 74.0, type: 'total', duration: 110.4, obscuration: 1,
    c1: ['17:31:17.3', 20.4, 271.3, 250.5], c2: ['18:27:00.7', 10.3, 280.6], max: ['18:27:55.0', 10.2, 280.8],
    c3: ['18:28:51.0', 10.0, 280.9], c4: ['19:21:01.2', 0.9, 289.7, 72.3],
  },
]

for (const u of USNO) {
  test(`${u.place}, ${u.date}`, () => {
    const found = eclipseOn(u.date)
    const eclipse = new Eclipse(found.lunation, found.jd, u.deltaT)
    const local = localEclipse(eclipse, observer(...u.at))
    assert.equal(local.type, u.type)
    // USNO's umbra is that of a slightly larger Moon (we follow NASA's k = 0.272281), which
    // makes its totalities some seconds longer and its annularities shorter.
    near(local.duration, u.duration, 4, 'duration')
    near(local.max.obscuration, u.obscuration, 0.001, 'obscuration')
    for (const name of ['c1', 'c2', 'max', 'c3', 'c4']) {
      const [time, altitude, azimuth, vertex] = u[name] ?? []
      if (!time) {
        assert.equal(local[name], undefined)
        continue
      }
      const sky = local[name]
      const seconds = (sky.jd - 2440587.5) * 86400
      near(seconds, Date.parse(`${u.date}T${time}Z`) / 1000, 3, `${name} time`)
      // USNO lifts low altitudes by refraction, and we do not.
      near(sky.altitude, altitude, altitude < 15 ? 0.5 : 0.11, `${name} altitude`)
      near(sky.azimuth, azimuth, 0.11, `${name} azimuth`)
      if (vertex !== undefined) {
        // Vertex angles run anticlockwise from the top of the Sun.
        const angle = Math.atan2(-sky.moon.x, sky.moon.y) / DEG
        near(((angle - vertex + 540) % 360) - 180, 0, 0.5, `${name} vertex angle`)
      }
    }
  })
}

test('an eclipse in progress at sunrise is judged by what can be seen', () => {
  const local = localEclipse(eclipseOn('2025-03-29'), observer(45.5, -73.57))
  assert.ok(local.max.altitude < 0, 'maximum happens before sunrise')
  near(local.best.altitude, -0.833, 0.01, 'best moment is sunrise')
  assert.ok(local.best.obscuration < local.max.obscuration)
})

test('nothing is reported from the night side or outside the penumbra', () => {
  const eclipse = eclipseOn('2024-04-08')
  assert.equal(localEclipse(eclipse, observer(25, 121.5)), null)
  assert.equal(localEclipse(eclipse, observer(-34, -58)), null)
})

test('the sky is clear of the Moon before first contact', () => {
  const eclipse = eclipseOn('2024-04-08')
  const sky = skyAt(eclipse, observer(32.7767, -96.797), eclipse.start)
  assert.equal(sky.phase, 'none')
  assert.equal(sky.magnitude, 0)
  assert.equal(sky.obscuration, 0)
})

test("Taiwan's next total eclipse is in 2070, and only the far south sees totality", () => {
  const list = [...eclipses(2026, 2100)]
  const totals = (lat, lon) => [...visibleFrom(observer(lat, lon), list)]
    .filter((l) => l.type === 'total').map((l) => l.eclipse.date.toISOString().slice(0, 10))
  assert.equal(totals(22.0, 120.744)[0], '2070-04-11') // Hengchun
  assert.deepEqual(totals(25.0478, 121.5319), []) // Taipei
})

test('places are validated', () => {
  assert.throws(() => observer(91, 0), RangeError)
  assert.throws(() => observer(NaN, 0), RangeError)
})
