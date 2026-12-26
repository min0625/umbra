import {
  LAST_YEAR, dateFromJd, eclipses, jdFromDate, localEclipse, observer, skyAt, visibleFrom,
} from '../src/index.js'
import { Globe } from './globe.js'
import { discs, skyColor } from './sky.js'

const $ = (id) => document.getElementById(id)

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

const TYPE = { total: '日全食', annular: '日環食', hybrid: '全環食', partial: '日偏食' }
const SEEN = { total: '全食', annular: '環食', partial: '偏食' }
/** What to say when the shadow's axis is not on the Earth. */
const OFF_AXIS = {
  central: '月影的中心這時沒有落在地球上，只看得到偏食。',
  partial: '這次日食只有半影掃過地球，本影從旁邊錯過。',
  total: '月影的中心沒有碰到地球，只有本影的邊緣擦過食甚點附近。',
  annular: '月影的中心沒有碰到地球，只有偽本影的邊緣擦過食甚點附近。',
}
const CONTACTS = { c1: '初虧', c2: '食既', max: '食甚', c3: '生光', c4: '復圓' }

// ---- Formatting -------------------------------------------------------------------

const formats = new Map()
function format(jd, tz, options) {
  const key = tz + JSON.stringify(options)
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat('zh-TW', { timeZone: tz, hourCycle: 'h23', ...options }))
  return formats.get(key).format(dateFromJd(jd))
}
const time = (jd, tz) => format(jd, tz, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const longDate = (jd, tz) => format(jd, tz, { year: 'numeric', month: 'long', day: 'numeric' })
const utcDay = (eclipse) => eclipse.date.toISOString().slice(0, 10)
const duration = (seconds) => {
  const s = Math.round(seconds)
  if (s < 60) return `${s} 秒`
  return s % 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s / 60} 分鐘`
}
const coordinates = ({ lat, lon }) =>
  `${lat < 0 ? '南緯' : '北緯'} ${Math.abs(lat).toFixed(1)}°、${lon < 0 ? '西經' : '東經'} ${Math.abs(lon).toFixed(1)}°`
/** Never rounds a partial eclipse up to 100%, nor a visible one down to 0%. */
const percent = (x) => (x >= 1 ? '100%' : `${Math.min(99.9, Math.max(0.1, x * 100)).toFixed(x > 0.99 || x < 0.01 ? 1 : 0)}%`)
const compass = (azimuth) => ['北', '東北', '東', '東南', '南', '西南', '西', '西北'][Math.round(azimuth / 45) % 8]

// ---- State ------------------------------------------------------------------------

const store = {
  get() { try { return JSON.parse(localStorage.getItem('umbra-site')) } catch { return null } },
  set(value) { try { localStorage.setItem('umbra-site', JSON.stringify(value)) } catch { /* private mode */ } },
}

const customSite = (lat, lon) => ({ name: '自選地點', tz: 'UTC', custom: true, ...observer(lat, lon) })
function savedSite() {
  const saved = store.get()
  if (Number.isFinite(saved?.lat) && Number.isFinite(saved?.lon)) {
    try { return customSite(saved.lat, saved.lon) } catch { /* out of range */ }
  }
  return CITIES.find((c) => c.name === saved?.name) ?? CITIES[0]
}

let site = savedSite()
let catalog = []
let eclipse = null
let local = null
let peakSite = null // where the eclipse is greatest
let jd = 0
let playing = false

let globe = null
try {
  globe = new Globe($('surface'), $('overlay'))
} catch (error) {
  console.error(error)
  $('unsupported').hidden = false
}

// ---- Drawing ----------------------------------------------------------------------

/** One of the two views of the Sun: 'peak' or 'site'. */
function showSky(view, sky) {
  const up = sky.altitude > -0.833
  // One solar radius is 0.267 degrees, so a very low Sun has the horizon in the picture.
  // Refraction lifts it by about 0.57 degrees there.
  const horizon = (sky.altitude + 0.57) / 0.267
  $(`${view}-sky`).innerHTML = `<rect x="-3" y="-3" width="6" height="6" fill="${skyColor(sky)}"/>${up ? discs(sky, `${view}-disc`) : ''}
    ${horizon < 2.6 ? `<rect x="-3" y="${up ? horizon : 0}" width="6" height="6" fill="#071a22"/>` : ''}`
  $(`${view}-now`).textContent = !up ? '太陽在地平線下'
    : `${compass(sky.azimuth)}方，仰角 ${Math.max(0, sky.altitude).toFixed(0)}°，${sky.obscuration > 0 ? `遮住 ${percent(sky.obscuration)}` : '沒有遮住'}`
}

function showInstant() {
  const [first, last] = eclipse.contacts
  const zone = site.tz === 'UTC' ? '世界時（UTC）' : `${site.name}時間`
  $('time').value = Math.round(((jd - first) / (last - first)) * 1000)
  $('time').setAttribute('aria-valuetext', `${zone} ${time(jd, site.tz)}`)
  $('clock').innerHTML = `${time(jd, site.tz)}<small></small>`
  $('clock').lastChild.textContent = zone
  globe?.set({ shade: eclipse.shadowAt(jd) })

  const p = eclipse.pathAt(jd)
  $('center').textContent = p
    ? `影子中心在${coordinates(p.center)}，那裡的${p.total ? '全食' : '環食'}長 ${duration(p.duration)}。`
    : OFF_AXIS[eclipse.central ? 'central' : eclipse.type]

  showSky('peak', skyAt(eclipse, peakSite, jd))
  showSky('site', skyAt(eclipse, site, jd))
  for (const button of $('contacts').querySelectorAll('button')) {
    button.setAttribute('aria-current', Math.abs(Number(button.dataset.jd) - jd) < 2 / 86400)
  }
}

function showLocal() {
  local = localEclipse(eclipse, site)
  const [first, last] = eclipse.contacts
  const at = (t) => Math.min(100, Math.max(0, ((t - first) / (last - first)) * 100))
  const bar = (tag, a, b) => `<${tag} style="left:${at(a)}%;width:${at(b) - at(a)}%"></${tag}>`
  $('marks').innerHTML = (eclipse.central ? bar('i', ...eclipse.span) : '') + (local ? bar('b', local.c1.jd, local.c4.jd) : '')

  if (!local) {
    $('verdict').textContent = `${site.name}看不到這次日食。`
    $('contacts').innerHTML = ''
  } else {
    const { best, max, type } = local
    const when = best.jd === max.jd ? '' : best.jd > max.jd ? '日出時' : '日落時'
    $('verdict').textContent = type === 'partial'
      ? `${site.name}看得到偏食，${when}最多遮住 ${percent(best.obscuration)}。`
      : `${site.name}看得到${SEEN[type]}，長 ${duration(local.duration)}。`
    $('contacts').innerHTML = Object.entries(CONTACTS).filter(([k]) => local[k]).map(([k, name]) => {
      const { jd: t, altitude } = local[k]
      return `<li><button type="button" data-jd="${t}">${name}<strong>${time(t, site.tz)}</strong><small>${altitude < -0.833 ? '地平線下' : `仰角 ${Math.max(0, altitude).toFixed(0)}°`}</small></button></li>`
    }).join('')
  }
  $('site-name').textContent = site.name
  globe?.set({ site })
}

function showEclipse() {
  const e = eclipse
  const [first, last] = e.contacts
  $('title').innerHTML = `<span>${longDate(e.jd, 'UTC')}</span> <span>${TYPE[e.type]}</span>`
  const hours = Math.round((last - first) * 1440)
  const facts = [`月影在地球上停留 ${Math.floor(hours / 60)} 小時 ${hours % 60} 分`]
  if (e.central) {
    const p = e.pathAt(e.jd)
    facts.push(`食甚點的${p.total ? '全食' : '環食'}長 ${duration(p.duration)}${p.width ? `，影帶寬 ${p.width.toFixed(0)} 公里` : ''}`)
  } else {
    facts.push(`最深處食分 ${e.magnitude.toFixed(2)}`)
  }
  $('lede').textContent = `${facts.join('，')}。屬於沙羅序列 ${e.saros}。`
  $('peak-name').textContent = `食甚點（${coordinates(e.greatest)}）`
  $('eclipse').value = utcDay(e)
  const i = catalog.indexOf(e)
  $('previous').disabled = i < 1
  $('next').disabled = i < 0 || i === catalog.length - 1
}

function selectEclipse(next, { scroll = false, record = true } = {}) {
  eclipse = next
  jd = eclipse.jd
  peakSite = observer(eclipse.greatest.lat, eclipse.greatest.lon)
  stop()
  globe?.set({ path: eclipse.path(160), lat: eclipse.greatest.lat * 0.75, lon: eclipse.greatest.lon, zoom: 1 })
  if (record) history.replaceState(null, '', `#${utcDay(eclipse)}`)
  showEclipse()
  showLocal()
  showInstant()
  for (const button of $('visible').querySelectorAll('button')) {
    button.setAttribute('aria-current', button.dataset.day === utcDay(eclipse))
  }
  if (scroll) $('title').scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' })
}

function selectSite(next) {
  site = next
  store.set(site.custom ? { lat: site.lat, lon: site.lon } : { name: site.name })
  fillSites()
  showLocal()
  showInstant()
  showVisible()
}

// ---- Lists ------------------------------------------------------------------------

function fillSites() {
  const custom = site.custom ? `<option value="custom">自選地點（${coordinates(site)}）</option>` : ''
  $('site').innerHTML = custom + PLACES.map(([group, cities]) =>
    `<optgroup label="${group}">${cities.map((c) => `<option>${c.name}</option>`).join('')}</optgroup>`).join('')
  $('site').value = site.custom ? 'custom' : site.name
}

function fillEclipses() {
  const decades = new Map()
  for (const e of catalog) {
    const decade = Math.floor(e.date.getUTCFullYear() / 10)
    if (!decades.has(decade)) decades.set(decade, [])
    decades.get(decade).push(e)
  }
  $('eclipse').innerHTML = [...decades].map(([decade, list]) =>
    `<optgroup label="${decade}0 年代">${list.map((e) => `<option value="${utcDay(e)}">${utcDay(e)}　${TYPE[e.type]}</option>`).join('')}</optgroup>`).join('')
  $('eclipse').disabled = false
}

function showVisible() {
  if (!catalog.length) return
  const today = jdFromDate(new Date())
  const seen = [...visibleFrom(site, catalog)]
  const coming = seen.filter((l) => l.c4.jd >= today)
  const total = coming.find((l) => l.type === 'total')
  const annular = coming.find((l) => l.type === 'annular')
  const day = (l) => longDate(l.best.jd, site.tz)

  $('heading').innerHTML = total ? `<span>${site.name}下一次看到日全食，</span><span>是 ${day(total)}</span>`
    : `<span>到 ${LAST_YEAR} 年為止，</span><span>${site.name}都看不到日全食</span>`
  const next = coming[0]
  $('summary').textContent = [
    next && `下一次看得到的日食在 ${day(next)}，最多遮住 ${percent(next.best.obscuration)}。`,
    annular ? `下一次環食在 ${day(annular)}。` : `到 ${LAST_YEAR} 年為止也沒有環食。`,
  ].filter(Boolean).join('')

  const rows = ($('past').checked ? seen : coming).filter((l) => !$('central').checked || l.type !== 'partial')
  $('visible').innerHTML = rows.map((l, i) => `<li><button type="button" data-day="${utcDay(l.eclipse)}" aria-current="${l.eclipse === eclipse}">
      <svg viewBox="-3.6 -2 7.2 4" aria-hidden="true"><rect x="-4" y="-2" width="8" height="4" fill="${skyColor(l.best)}"/>${discs(l.best, `disc-${i}`)}</svg>
      <span class="date">${longDate(l.best.jd, site.tz)}</span>
      <span class="kind${l.type === 'partial' ? '' : ' rare'}">${SEEN[l.type]} ${l.type === 'partial' ? percent(l.best.obscuration) : duration(l.duration)}</span></button></li>`).join('') ||
    '<li>沒有符合條件的日食。</li>'
}

// ---- Controls ---------------------------------------------------------------------

const calm = matchMedia('(prefers-reduced-motion: reduce)')

function stop() {
  playing = false
  $('icon').setAttribute('d', 'M5 3l12 7-12 7z')
  $('play').setAttribute('aria-label', '播放')
}

function play() {
  const [first, last] = eclipse.contacts
  if (jd >= last - 1e-4) jd = first
  playing = true
  $('icon').setAttribute('d', 'M4 3h4v14H4zM12 3h4v14h-4z')
  $('play').setAttribute('aria-label', '暫停')
  let before = performance.now()
  const step = (now) => {
    if (!playing) return
    jd = Math.min(last, jd + ((now - before) / 1000) * (10 / 1440)) // ten minutes a second
    before = now
    showInstant()
    if (jd >= last) stop()
    else requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

$('play').addEventListener('click', () => (playing ? stop() : play()))
$('time').addEventListener('input', () => {
  stop()
  const [first, last] = eclipse.contacts
  jd = first + ($('time').value / 1000) * (last - first)
  showInstant()
})
$('contacts').addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  stop()
  jd = Number(button.dataset.jd)
  showInstant()
})
$('previous').addEventListener('click', () => selectEclipse(catalog[catalog.indexOf(eclipse) - 1]))
$('next').addEventListener('click', () => selectEclipse(catalog[catalog.indexOf(eclipse) + 1]))
$('eclipse').addEventListener('change', () => selectEclipse(catalog.find((e) => utcDay(e) === $('eclipse').value)))
$('site').addEventListener('change', () => selectSite(CITIES.find((c) => c.name === $('site').value) ?? site))
$('central').addEventListener('change', showVisible)
$('past').addEventListener('change', showVisible)
$('visible').addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  selectEclipse(catalog.find((e) => utcDay(e) === button.dataset.day), { scroll: true })
  if (local) {
    jd = local.best.jd
    showInstant()
  }
})
addEventListener('hashchange', () => {
  const wanted = catalog.find((e) => utcDay(e) === location.hash.slice(1))
  if (wanted && wanted !== eclipse) selectEclipse(wanted, { record: false })
})

function turn(dLon, dLat) {
  const { lat, lon } = globe.center
  globe.set({ lon: ((lon + dLon + 540) % 360) - 180, lat: Math.max(-90, Math.min(90, lat + dLat)) })
}
function zoom(factor) {
  if (!globe) return
  // Coming in from the whole globe, head for the observer, or for the shadow if the
  // eclipse cannot be seen from there.
  const target = globe.zoom === 1 && factor > 1 ? (local ? site : eclipse.pathAt(jd)?.center ?? eclipse.greatest) : globe.center
  globe.set({ lat: target.lat, lon: target.lon, zoom: Math.max(1, Math.min(8, globe.zoom * factor)) })
}
$('in').addEventListener('click', () => zoom(1.6))
$('out').addEventListener('click', () => zoom(1 / 1.6))

let drag = null
$('globe').addEventListener('pointerdown', (event) => {
  if (!globe || !event.isPrimary || event.button) return
  drag = { x: event.clientX, y: event.clientY, moved: false }
  $('globe').setPointerCapture(event.pointerId)
})
$('globe').addEventListener('pointermove', (event) => {
  if (!drag || !event.isPrimary) return
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < 5) return
  const degrees = 180 / Math.PI / globe.radius
  turn((-dx * degrees) / Math.max(0.3, Math.cos((globe.center.lat * Math.PI) / 180)), dy * degrees)
  drag = { x: event.clientX, y: event.clientY, moved: true }
})
$('globe').addEventListener('pointerup', (event) => {
  if (drag && !drag.moved) {
    const box = $('globe').getBoundingClientRect()
    const at = globe.pick(event.clientX - box.left, event.clientY - box.top)
    if (at) selectSite(customSite(at.lat, at.lon))
  }
  drag = null
})
$('globe').addEventListener('pointercancel', () => { drag = null })
$('globe').addEventListener('keydown', (event) => {
  const step = 10 / (globe?.zoom ?? 1)
  const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key]
  if (!move || !globe) return
  event.preventDefault()
  turn(...move)
})
const resized = new ResizeObserver(() => globe?.set({}))
resized.observe($('globe'))

// ---- Start ------------------------------------------------------------------------

/** The eclipse named in the address, or else the next total one. */
function firstEclipse() {
  const day = location.hash.slice(1)
  if (/^\d{4}-\d\d-\d\d$/.test(day)) {
    try {
      const start = new Date(`${day}T00:00:00Z`)
      const [found] = eclipses(start, new Date(start.valueOf() + 864e5))
      if (found) return found
    } catch { /* not a date in range */ }
  }
  let any
  for (const e of eclipses(new Date(Math.min(Date.now(), Date.UTC(LAST_YEAR, 0, 1))), LAST_YEAR)) {
    any = e
    if (e.type === 'total') break
  }
  return any
}

/** Build the two-century catalogue in short slices, so the page stays responsive. */
async function buildCatalog() {
  const list = []
  let slice = performance.now()
  for (const e of eclipses()) {
    list.push(utcDay(e) === utcDay(eclipse) ? eclipse : e)
    if (performance.now() - slice > 12) {
      await new Promise((resolve) => setTimeout(resolve))
      slice = performance.now()
    }
  }
  return list
}

fillSites()
selectEclipse(firstEclipse(), { record: false })
catalog = await buildCatalog()
fillEclipses()
showEclipse()
showVisible()
