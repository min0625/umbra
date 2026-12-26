import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SUN_RADIUS } from '../src/geometry.js'
import { lunarEclipseOn } from '../src/index.js'
import { luminance, moonlight, sunlightAt } from '../src/moonlight.js'

const AU = 149597870

test("refraction puts the edge of the umbra where Danjon's rule does", () => {
  for (const [moon, sun] of [[357000, 147.1e6], [384400, AU], [406000, 152.1e6]]) {
    let edge = 0, steepest = 0
    for (let r = 4300; r < 5100; r += 4) {
      const slope = Math.log(luminance(sunlightAt(r + 8, moon, sun)) / luminance(sunlightAt(r - 8, moon, sun)))
      if (slope > steepest) [steepest, edge] = [slope, r]
    }
    const danjon = 1.01 * 6378.137 - (moon * (SUN_RADIUS - 1.01 * 6378.137)) / sun
    assert.ok(Math.abs(edge - danjon) < 12, `edge at ${edge} km, Danjon has ${danjon.toFixed(0)}`)
  }
})

test('the umbra is dim and red within, with a blue rim from ozone', () => {
  const centre = sunlightAt(1, 384400, AU)
  assert.ok(centre[0] > 3 * centre[1] && centre[1] > 10 * centre[2])
  const magnitudes = -2.5 * Math.log10(luminance(centre))
  assert.ok(magnitudes > 10 && magnitudes < 15, `${magnitudes} magnitudes fainter`)
  const rim = sunlightAt(4400, 384400, AU)
  assert.ok(rim[2] > 1.3 * rim[0], `rim is ${rim}`)
})

test('light grows steadily outward to full sunlight', () => {
  const { at, reach } = moonlight(384400, AU)
  let last = 0
  for (let r = 1500; r <= reach; r += 50) {
    const light = luminance(at(r))
    assert.ok(light >= last, `at ${r} km`)
    last = light
  }
  assert.deepEqual(at(reach + 1), [1, 1, 1])
  // Half the Sun is hidden about where the centre of its disc sits on the Earth's limb.
  assert.ok(Math.abs(luminance(at(6350)) - 0.5) < 0.02)
})

test('a total eclipse lies wholly inside the dim zone', () => {
  const eclipse = lunarEclipseOn('2026-03-03')
  const { miss, moon, sun } = eclipse.shadowAt(eclipse.jd)
  const { at } = moonlight(Math.hypot(...moon), Math.hypot(...sun))
  assert.ok(luminance(at(miss + 1738)) < 2e-3)
})
