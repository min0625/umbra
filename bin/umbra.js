#!/usr/bin/env node
import { parseArgs } from 'node:util'
import {
  FIRST_YEAR, LAST_YEAR, dateFromJd, eclipseOn, eclipses, localEclipse, localLunarEclipse, lunarEclipseOn,
  lunarEclipses, observer, visibleFrom,
} from '../src/index.js'

const USAGE = `umbra - solar and lunar eclipses from ${FIRST_YEAR} to ${LAST_YEAR}

  umbra list [from] [to]           every eclipse in a range of years
  umbra show <date>                one eclipse and its central path
  umbra show <date> <lat> <lon>    the same eclipse seen from one place
  umbra at <lat> <lon>             eclipses that can be seen from a place

  --moon          eclipses of the Moon instead of the Sun
  --type <type>   only total, annular, hybrid or partial; with --moon only total,
                  partial or penumbral (for "at": as seen there)
  --from <year>   first year for "at" (default: now)
  --to <year>     last year for "at" (default: ${LAST_YEAR})
  --tz <zone>     time zone such as Asia/Taipei (default: UTC)

Latitudes and longitudes are in degrees, north and east positive. For example:
  umbra at 25.05 121.53 --type total --tz Asia/Taipei
  umbra at 25.05 121.53 --type total --tz Asia/Taipei --moon`

const TYPES = ['total', 'annular', 'hybrid', 'partial']
const LUNAR_TYPES = ['total', 'partial', 'penumbral']

class UsageError extends Error {}

function numberFrom(text, what) {
  const n = Number(text)
  if (text === undefined || text === '' || !Number.isFinite(n)) throw new UsageError(`${what} must be a number`)
  return n
}

/** Negative coordinates look like options to parseArgs, so set them aside first. */
function parse(argv) {
  const isNumber = (a) => /^-\d*\.?\d+$/.test(a)
  const { values, positionals } = parseArgs({
    args: argv.map((a) => (isNumber(a) ? `\0${a}` : a)),
    allowPositionals: true,
    options: {
      type: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      tz: { type: 'string', default: 'UTC' },
      moon: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  return { values, positionals: positionals.map((p) => p.replace('\0', '')) }
}

function clock(tz) {
  let format
  try {
    format = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, dateStyle: 'short', timeStyle: 'medium' })
  } catch {
    throw new UsageError(`unknown time zone: ${tz}`)
  }
  return (jd) => format.format(dateFromJd(jd))
}

const place = ({ lat, lon }) =>
  `${Math.abs(lat).toFixed(2)}${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(2)}${lon < 0 ? 'W' : 'E'}`
const span = (s) => {
  const t = Math.round(s)
  return `${Math.floor(t / 60)}m${String(t % 60).padStart(2, '0')}s`
}
const percent = (x) => `${(x * 100).toFixed(1)}%`
const height = (altitude) => (altitude < -0.833 ? 'below horizon' : `${altitude.toFixed(1)}°`)

function table(head, rows) {
  const all = [head, ...rows]
  const widths = head.map((_, i) => Math.max(...all.map((r) => r[i].length)))
  for (const r of all) console.log(r.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd())
}

function years([from = new Date().getUTCFullYear(), to]) {
  const first = numberFrom(from, 'from')
  return [first, to === undefined ? Math.min(first + 9, LAST_YEAR) : numberFrom(to, 'to')]
}

/** The place and the span of time that "at" was asked about. */
function outlook([lat, lon], { from, to = LAST_YEAR }) {
  return {
    site: observer(numberFrom(lat, 'latitude'), numberFrom(lon, 'longitude')),
    start: from === undefined ? new Date() : new Date(Date.UTC(numberFrom(from, '--from'), 0, 1)),
    end: new Date(Date.UTC(numberFrom(to, '--to') + 1, 0, 1)),
  }
}

function list(range, { type, tz }) {
  const time = clock(tz)
  const [first, last] = years(range)
  const rows = [...eclipses(first, last)].filter((e) => !type || e.type === type).map((e) => {
    const path = e.central ? e.pathAt(e.jd) : null
    return [time(e.jd), e.type, String(e.saros), e.magnitude.toFixed(4), place(e.greatest),
      path?.width ? `${path.width.toFixed(0)} km` : '-', path ? span(path.duration) : '-']
  })
  table([`greatest (${tz})`, 'type', 'saros', 'magnitude', 'where', 'width', 'duration'], rows)
}

function show([date, lat, lon], { tz }) {
  if (!date) throw new UsageError('show needs a date, such as 2027-08-02')
  const time = clock(tz)
  const e = eclipseOn(date)
  if (!e) throw new UsageError(`no solar eclipse on ${date} (UT)${lunarEclipseOn(date) ? ', but a lunar one: add --moon' : ''}`)
  const [first, last] = e.contacts
  console.log(`${date}  ${e.type} solar eclipse  (saros ${e.saros}, magnitude ${e.magnitude.toFixed(4)}, gamma ${e.gamma.toFixed(4)})`)
  console.log(`On Earth from ${time(first)} to ${time(last)} ${tz}; greatest ${time(e.jd)} at ${place(e.greatest)}\n`)

  if (lat === undefined) {
    if (!e.central) return
    table([`time (${tz})`, 'centre line', 'width', 'duration', ''], e.path(16).map((p) =>
      [time(p.jd), place(p.center), p.width ? `${p.width.toFixed(0)} km` : '-', span(p.duration), p.total ? 'total' : 'annular']))
    return
  }

  const site = observer(numberFrom(lat, 'latitude'), numberFrom(lon, 'longitude'))
  const local = localEclipse(e, site)
  if (!local) {
    console.log(`Not visible from ${place(site)}.`)
    return
  }
  const seen = local.type === 'partial' ? '' : `, ${span(local.duration)} long`
  console.log(`From ${place(site)}: ${local.type}${seen}, at most ${percent(local.best.obscuration)} of the Sun covered`)
  const names = { c1: 'partial begins', c2: 'central begins', max: 'maximum', c3: 'central ends', c4: 'partial ends' }
  table([`event (${tz})`, '', 'covered', 'altitude', 'azimuth'], Object.entries(names).filter(([k]) => local[k]).map(([k, name]) => {
    const s = local[k]
    return [name, time(s.jd), percent(s.obscuration), height(s.altitude), `${s.azimuth.toFixed(1)}°`]
  }))
}

function at(where, { type, tz, ...range }) {
  const time = clock(tz)
  const { site, start, end } = outlook(where, range)
  const rows = [...visibleFrom(site, eclipses(start, end))].filter((l) => !type || l.type === type)
    .map((l) => [time(l.best.jd), l.type, percent(l.best.obscuration), `${Math.max(0, l.best.altitude).toFixed(0)}°`,
      l.type === 'partial' ? '-' : span(l.duration), l.eclipse.type])
  if (!rows.length) {
    console.log(`No ${type ? `${type} ` : ''}eclipse to be seen from ${place(site)} in that time.`)
    return
  }
  table([`best view (${tz})`, 'seen as', 'covered', 'altitude', 'duration', 'elsewhere'], rows)
}

// ---- The Moon ---------------------------------------------------------------------

/** Length of an umbral phase, or a dash for an eclipse without one. */
const lasting = (from, to) => (from === undefined ? '-' : span((to - from) * 86400))

function listMoon(range, { type, tz }) {
  const time = clock(tz)
  const [first, last] = years(range)
  const rows = [...lunarEclipses(first, last)].filter((e) => !type || e.type === type).map((e) => {
    const { u1, u2, u3, u4 } = e.contacts
    return [time(e.jd), e.type, String(e.saros), e.magnitude.toFixed(4), e.penumbralMagnitude.toFixed(4),
      place(e.greatest), lasting(u1, u4), lasting(u2, u3)]
  })
  table([`greatest (${tz})`, 'type', 'saros', 'umbral', 'penumbral', 'overhead', 'partial', 'total'], rows)
}

const PHASES = {
  p1: 'penumbral begins', u1: 'partial begins', u2: 'total begins', max: 'maximum',
  u3: 'total ends', u4: 'partial ends', p4: 'penumbral ends',
}

function showMoon([date, lat, lon], { tz }) {
  if (!date) throw new UsageError('show needs a date, such as 2028-12-31')
  const time = clock(tz)
  const e = lunarEclipseOn(date)
  if (!e) throw new UsageError(`no lunar eclipse on ${date} (UT)`)
  console.log(`${date}  ${e.type} lunar eclipse  (saros ${e.saros}, umbral magnitude ${e.magnitude.toFixed(4)}, gamma ${e.gamma.toFixed(4)})`)

  const times = { ...e.contacts, max: e.jd }
  const names = Object.entries(PHASES).filter(([k]) => times[k])
  if (lat === undefined) {
    console.log(`Overhead at ${place(e.greatest)} at greatest eclipse\n`)
    table([`event (${tz})`, ''], names.map(([k, name]) => [name, time(times[k])]))
    return
  }
  const site = observer(numberFrom(lat, 'latitude'), numberFrom(lon, 'longitude'))
  const local = localLunarEclipse(e, site)
  if (!local) {
    console.log(`Not visible from ${place(site)}.`)
    return
  }
  const [[rise, set]] = local.seen
  const whole = rise === times.p1 && set === times.p4
  const spans = local.seen.map(([a, b]) => `from ${time(a)} to ${time(b)}`).join(' and ')
  console.log(`From ${place(site)}: ${local.type}, with the Moon up ${whole ? 'throughout' : spans}\n`)
  table([`event (${tz})`, '', 'altitude', 'azimuth'], names.map(([k, name]) =>
    [name, time(times[k]), height(local[k].altitude), `${local[k].azimuth.toFixed(1)}°`]))
}

function atMoon(where, { type, tz, ...range }) {
  const time = clock(tz)
  const { site, start, end } = outlook(where, range)
  const rows = [...lunarEclipses(start, end)].map((e) => localLunarEclipse(e, site)).filter((l) => l && (!type || l.type === type))
    .map((l) => [time(l.best.jd), l.type, l.eclipse.magnitude > 0 ? l.eclipse.magnitude.toFixed(2) : '-',
      `${Math.max(0, l.best.altitude).toFixed(0)}°`, lasting(l.eclipse.contacts.u2, l.eclipse.contacts.u3), l.eclipse.type])
  if (!rows.length) {
    console.log(`No ${type ? `${type} ` : ''}lunar eclipse to be seen from ${place(site)} in that time.`)
    return
  }
  table([`best view (${tz})`, 'seen as', 'magnitude', 'altitude', 'totality', 'elsewhere'], rows)
}

try {
  const { values, positionals: [command, ...rest] } = parse(process.argv.slice(2))
  const types = values.moon ? LUNAR_TYPES : TYPES
  if (values.type && !types.includes(values.type)) throw new UsageError(`--type must be one of ${types.join(', ')}`)
  const run = (values.moon ? { list: listMoon, show: showMoon, at: atMoon } : { list, show, at })[command]
  if (values.help || !command) console.log(USAGE)
  else if (!run) throw new UsageError(`unknown command: ${command}`)
  else run(rest, values)
} catch (error) {
  const expected = error instanceof UsageError || error instanceof RangeError || error.code?.startsWith('ERR_PARSE_ARGS')
  if (!expected) throw error
  console.error(`umbra: ${error.message}\nTry "umbra --help".`)
  process.exitCode = 2
}
