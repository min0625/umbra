#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { FIRST_YEAR, LAST_YEAR, dateFromJd, eclipseOn, eclipses, localEclipse, observer, visibleFrom } from '../src/index.js'

const USAGE = `umbra - solar eclipses from ${FIRST_YEAR} to ${LAST_YEAR}

  umbra list [from] [to]           every eclipse in a range of years
  umbra show <date>                one eclipse and its central path
  umbra show <date> <lat> <lon>    the same eclipse seen from one place
  umbra at <lat> <lon>             eclipses that can be seen from a place

  --type <type>   only total, annular, hybrid or partial (for "at": as seen there)
  --from <year>   first year for "at" (default: now)
  --to <year>     last year for "at" (default: ${LAST_YEAR})
  --tz <zone>     time zone such as Asia/Taipei (default: UTC)

Latitudes and longitudes are in degrees, north and east positive. For example:
  umbra at 25.05 121.53 --type total --tz Asia/Taipei`

const TYPES = ['total', 'annular', 'hybrid', 'partial']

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

function table(head, rows) {
  const all = [head, ...rows]
  const widths = head.map((_, i) => Math.max(...all.map((r) => r[i].length)))
  for (const r of all) console.log(r.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd())
}

function list([from = new Date().getUTCFullYear(), to], { type, tz }) {
  const time = clock(tz)
  const first = numberFrom(from, 'from')
  const last = to === undefined ? Math.min(first + 9, LAST_YEAR) : numberFrom(to, 'to')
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
  if (!e) throw new UsageError(`no solar eclipse on ${date} (UT)`)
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
    return [name, time(s.jd), percent(s.obscuration), s.altitude < -0.833 ? 'below horizon' : `${s.altitude.toFixed(1)}°`, `${s.azimuth.toFixed(1)}°`]
  }))
}

function at([lat, lon], { type, from, to = LAST_YEAR, tz }) {
  const time = clock(tz)
  const site = observer(numberFrom(lat, 'latitude'), numberFrom(lon, 'longitude'))
  const start = from === undefined ? new Date() : new Date(Date.UTC(numberFrom(from, '--from'), 0, 1))
  const end = new Date(Date.UTC(numberFrom(to, '--to') + 1, 0, 1))
  const rows = [...visibleFrom(site, eclipses(start, end))].filter((l) => !type || l.type === type)
    .map((l) => [time(l.best.jd), l.type, percent(l.best.obscuration), `${Math.max(0, l.best.altitude).toFixed(0)}°`,
      l.type === 'partial' ? '-' : span(l.duration), l.eclipse.type])
  if (!rows.length) {
    console.log(`No ${type ? `${type} ` : ''}eclipse to be seen from ${place(site)} in that time.`)
    return
  }
  table([`best view (${tz})`, 'seen as', 'covered', 'altitude', 'duration', 'elsewhere'], rows)
}

try {
  const { values, positionals: [command, ...rest] } = parse(process.argv.slice(2))
  if (values.type && !TYPES.includes(values.type)) throw new UsageError(`--type must be one of ${TYPES.join(', ')}`)
  const run = { list, show, at }[command]
  if (values.help || !command) console.log(USAGE)
  else if (!run) throw new UsageError(`unknown command: ${command}`)
  else run(rest, values)
} catch (error) {
  const expected = error instanceof UsageError || error instanceof RangeError || error.code?.startsWith('ERR_PARSE_ARGS')
  if (!expected) throw error
  console.error(`umbra: ${error.message}\nTry "umbra --help".`)
  process.exitCode = 2
}
