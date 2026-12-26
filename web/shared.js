// What the pages for solar and lunar eclipses have in common: places, wording, the lists
// of eclipses and sites, and the clock.
import { LAST_YEAR, dateFromJd, observer } from '../src/index.js'

export const $ = (id) => document.getElementById(id)
export const calm = matchMedia('(prefers-reduced-motion: reduce)')

// ---- Places -----------------------------------------------------------------------

const PLACES = [
  ['台灣', 'Asia/Taipei', [
    ['台北', 25.048, 121.532], ['台中', 24.147, 120.674], ['嘉義', 23.48, 120.449], ['台南', 22.999, 120.227],
    ['高雄', 22.627, 120.301], ['恆春', 22.002, 120.744], ['花蓮', 23.991, 121.611], ['台東', 22.758, 121.144],
    ['澎湖馬公', 23.566, 119.579], ['金門', 24.436, 118.318], ['蘭嶼', 22.046, 121.548],
  ]],
  ['亞洲與大洋洲', null, [
    ['東京', 35.682, 139.767, 'Asia/Tokyo'], ['首爾', 37.566, 126.978, 'Asia/Seoul'], ['香港', 22.302, 114.177, 'Asia/Hong_Kong'],
    ['馬尼拉', 14.599, 120.984, 'Asia/Manila'], ['曼谷', 13.756, 100.502, 'Asia/Bangkok'], ['新加坡', 1.29, 103.852, 'Asia/Singapore'],
    ['孟買', 19.076, 72.878, 'Asia/Kolkata'], ['雪梨', -33.869, 151.209, 'Australia/Sydney'], ['奧克蘭', -36.85, 174.763, 'Pacific/Auckland'],
  ]],
  ['歐洲與非洲', null, [
    ['雷克雅維克', 64.147, -21.942, 'Atlantic/Reykjavik'], ['倫敦', 51.507, -0.128, 'Europe/London'], ['巴黎', 48.857, 2.352, 'Europe/Paris'],
    ['馬德里', 40.417, -3.704, 'Europe/Madrid'], ['伊斯坦堡', 41.008, 28.978, 'Europe/Istanbul'], ['路克索', 25.687, 32.64, 'Africa/Cairo'],
    ['奈洛比', -1.286, 36.817, 'Africa/Nairobi'], ['開普敦', -33.925, 18.424, 'Africa/Johannesburg'],
  ]],
  ['美洲', null, [
    ['紐約', 40.713, -74.006, 'America/New_York'], ['達拉斯', 32.777, -96.797, 'America/Chicago'], ['洛杉磯', 34.052, -118.244, 'America/Los_Angeles'],
    ['墨西哥城', 19.433, -99.133, 'America/Mexico_City'], ['聖保羅', -23.55, -46.633, 'America/Sao_Paulo'], ['布宜諾斯艾利斯', -34.604, -58.382, 'America/Argentina/Buenos_Aires'],
  ]],
].map(([group, zone, cities]) => [group, cities.map(([name, lat, lon, tz = zone]) => ({ name, tz, ...observer(lat, lon) }))])
const CITIES = PLACES.flatMap(([, cities]) => cities)

const store = {
  get() { try { return JSON.parse(localStorage.getItem('umbra-site')) } catch { return null } },
  set(value) { try { localStorage.setItem('umbra-site', JSON.stringify(value)) } catch { /* private mode */ } },
}

export const customSite = (lat, lon) => ({ name: '自選地點', tz: 'UTC', custom: true, ...observer(lat, lon) })
export function savedSite() {
  const saved = store.get()
  if (Number.isFinite(saved?.lat) && Number.isFinite(saved?.lon)) {
    try { return customSite(saved.lat, saved.lon) } catch { /* out of range */ }
  }
  return CITIES.find((c) => c.name === saved?.name) ?? CITIES[0]
}

/** Remember a site for the next visit, and offer it in the list. */
export function chooseSite(site) {
  store.set(site.custom ? { lat: site.lat, lon: site.lon } : { name: site.name })
  fillSites(site)
}

export function fillSites(site) {
  const custom = site.custom ? `<option value="custom">自選地點（${coordinates(site)}）</option>` : ''
  $('site').innerHTML = custom + PLACES.map(([group, cities]) =>
    `<optgroup label="${group}">${cities.map((c) => `<option>${c.name}</option>`).join('')}</optgroup>`).join('')
  $('site').value = site.custom ? 'custom' : site.name
}

/** The city picked in the list, if it is one. */
export const pickedCity = () => CITIES.find((c) => c.name === $('site').value)

// ---- Wording ----------------------------------------------------------------------

const formats = new Map()
function format(jd, tz, options) {
  const key = tz + JSON.stringify(options)
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat('zh-TW', { timeZone: tz, hourCycle: 'h23', ...options }))
  return formats.get(key).format(dateFromJd(jd))
}
export const time = (jd, tz) => format(jd, tz, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
export const longDate = (jd, tz) => format(jd, tz, { year: 'numeric', month: 'long', day: 'numeric' })
/** YYYY-MM-DD in a time zone. */
export function localDay(jd, tz) {
  const key = `day ${tz}`
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat('sv-SE', { timeZone: tz }))
  return formats.get(key).format(dateFromJd(jd))
}
export const utcDay = (eclipse) => eclipse.date.toISOString().slice(0, 10)
export const duration = (seconds) => {
  const s = Math.round(seconds)
  if (s < 60) return `${s} 秒`
  return s % 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s / 60} 分鐘`
}
export const coordinates = ({ lat, lon }) =>
  `${lat < 0 ? '南緯' : '北緯'} ${Math.abs(lat).toFixed(1)}°、${lon < 0 ? '西經' : '東經'} ${Math.abs(lon).toFixed(1)}°`
/** Never rounds a partial eclipse up to 100%, nor a visible one down to 0%. */
export const percent = (x) => (x >= 1 ? '100%' : `${Math.min(99.9, Math.max(0.1, x * 100)).toFixed(x > 0.99 || x < 0.01 ? 1 : 0)}%`)
export const compass = (azimuth) => ['北', '東北', '東', '東南', '南', '西南', '西', '西北'][Math.round(azimuth / 45) % 8]

// ---- Eclipses ---------------------------------------------------------------------

/**
 * The eclipse named in the address, or else the next one of the kind wanted.
 * @param {function} find eclipses() or lunarEclipses()
 */
export function firstEclipse(find, type) {
  const day = location.hash.slice(1)
  if (/^\d{4}-\d\d-\d\d$/.test(day)) {
    try {
      const start = new Date(`${day}T00:00:00Z`)
      const [found] = find(start, new Date(start.valueOf() + 864e5))
      if (found) return found
    } catch { /* not a date in range */ }
  }
  let any
  for (const e of find(new Date(Math.min(Date.now(), Date.UTC(LAST_YEAR, 0, 1))), LAST_YEAR)) {
    any = e
    if (e.type === type) break
  }
  return any
}

/** Every eclipse of two centuries, in short slices, so the page stays responsive. */
export async function buildCatalog(find, current) {
  const list = []
  let slice = performance.now()
  for (const e of find()) {
    list.push(utcDay(e) === utcDay(current) ? current : e)
    if (performance.now() - slice > 12) {
      await new Promise((resolve) => setTimeout(resolve))
      slice = performance.now()
    }
  }
  return list
}

/** @param {function} day the date to list an eclipse under; its value is always the UTC day */
export function fillEclipses(catalog, names, day = utcDay) {
  const decades = new Map()
  for (const e of catalog) {
    const decade = Math.floor(e.date.getUTCFullYear() / 10)
    if (!decades.has(decade)) decades.set(decade, [])
    decades.get(decade).push(e)
  }
  $('eclipse').innerHTML = [...decades].map(([decade, list]) =>
    `<optgroup label="${decade}0 年代">${list.map((e) => `<option value="${utcDay(e)}">${day(e)}　${names[e.type]}</option>`).join('')}</optgroup>`).join('')
  $('eclipse').disabled = false
}

// ---- Clock ------------------------------------------------------------------------

/**
 * The play button and time slider.
 * @param {function} span gives the first and last instant
 * @param {function} show draws the page for an instant
 */
export function createClock(span, show) {
  let jd = 0
  let playing = false
  const stop = () => {
    playing = false
    $('icon').setAttribute('d', 'M5 3l12 7-12 7z')
    $('play').setAttribute('aria-label', '播放')
  }
  const go = (t) => {
    jd = t
    show(jd)
  }
  const play = () => {
    const [first, last] = span()
    if (jd >= last - 1e-4) jd = first
    playing = true
    $('icon').setAttribute('d', 'M4 3h4v14H4zM12 3h4v14h-4z')
    $('play').setAttribute('aria-label', '暫停')
    let before = performance.now()
    const step = (now) => {
      if (!playing) return
      const next = Math.min(last, jd + ((now - before) / 1000) * (10 / 1440)) // ten minutes a second
      before = now
      go(next)
      if (jd >= last) stop()
      else requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
  $('play').addEventListener('click', () => (playing ? stop() : play()))
  $('time').addEventListener('input', () => {
    const [first, last] = span()
    stop()
    go(first + ($('time').value / 1000) * (last - first))
  })
  return {
    get jd() { return jd },
    /** Go to an instant and stay there. */
    set(t) {
      stop()
      go(t)
    },
    /** Put the slider and the clock face at the present instant. */
    draw(site) {
      const [first, last] = span()
      const zone = site.tz === 'UTC' ? '世界時（UTC）' : `${site.name}時間`
      $('time').value = Math.round(((jd - first) / (last - first)) * 1000)
      $('time').setAttribute('aria-valuetext', `${zone} ${time(jd, site.tz)}`)
      $('clock').innerHTML = `${time(jd, site.tz)}<small></small>`
      $('clock').lastChild.textContent = zone
    },
  }
}
