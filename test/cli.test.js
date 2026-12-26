import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const bin = fileURLToPath(new URL('../bin/umbra.js', import.meta.url))
const umbra = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' })

test('lists a range of years', () => {
  const { stdout, status } = umbra('list', '2026', '2027')
  assert.equal(status, 0)
  const rows = stdout.trim().split('\n')
  assert.equal(rows.length, 5)
  assert.match(rows[2], /^2026-08-12 17:45:\d\d {2}total .*293 km {2}2m18s$/)
})

test('takes negative coordinates and time zones', () => {
  const { stdout, status } = umbra('show', '2024-04-08', '32.7767', '-96.797', '--tz', 'America/Chicago')
  assert.equal(status, 0)
  assert.match(stdout, /From 32\.78N 96\.80W: total, 3m5\ds long, at most 100\.0%/)
  assert.match(stdout, /maximum +2024-04-08 13:42:\d\d/)
})

test("answers when totality next reaches a place", () => {
  assert.match(umbra('at', '22.0', '120.744', '--from', '2026', '--type', 'total').stdout, /\n2070-04-11 01:54:\d\d {2}total /)
  assert.match(umbra('at', '25.05', '121.53', '--from', '2026', '--type', 'total').stdout, /^No total eclipse/)
})

test('answers the same questions about the Moon', () => {
  const list = umbra('list', '2026', '2027', '--moon')
  assert.equal(list.status, 0)
  assert.equal(list.stdout.trim().split('\n').length, 6)
  assert.match(list.stdout, /\n2026-03-03 11:33:\d\d {2}total +133 +1\.15\d\d .*207m\d\ds +58m\d\ds\n/)

  const show = umbra('show', '2026-03-03', '25.048', '121.532', '--moon', '--tz', 'Asia/Taipei').stdout
  assert.match(show, /From 25\.05N 121\.53E: total, with the Moon up from 2026-03-03 17:49:\d\d to 2026-03-03 22:23:\d\d/)
  assert.match(show, /penumbral begins +2026-03-03 16:44:\d\d +below horizon/)
  assert.match(show, /total begins +2026-03-03 19:04:\d\d +15\.\d° +90\.\d°/)

  assert.match(umbra('at', '25.05', '121.53', '--from', '2027', '--type', 'total', '--moon').stdout, /^.*\n2028-12-31 16:52:\d\d {2}total /)
  assert.match(umbra('show', '2026-03-03').stderr, /but a lunar one: add --moon/)
})

test('explains bad input without a stack trace', () => {
  for (const args of [['bogus'], ['show'], ['show', 'soon'], ['show', '2024-04-09'], ['at', '95', '0'], ['at', '1'],
    ['list', '1500'], ['list', '--type', 'lunar'], ['list', '--tz', 'Mars/Base'], ['list', '--nope'],
    ['show', '2026-08-12', '--moon'], ['list', '--type', 'annular', '--moon']]) {
    const { stderr, status } = umbra(...args)
    assert.equal(status, 2, args.join(' '))
    assert.match(stderr, /^umbra: .+\nTry "umbra --help"\.\n$/, args.join(' '))
  }
})
