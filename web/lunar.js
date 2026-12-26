import { LAST_YEAR, jdFromDate, localLunarEclipse, lunarEclipses, moonAt } from '../src/index.js'
import { discOverlap } from '../src/geometry.js'
import { MOON_RADIUS } from '../src/lunar.js'
import { luminance } from '../src/moonlight.js'
import { WorldMap } from './map.js'
import { loadMap, moonFace, moonIcon, paintMoon, shadowLight } from './moon.js'
import {
  $, buildCatalog, calm, chooseSite, compass, createClock, customSite, duration, fillEclipses,
  fillSites, firstEclipse, localDay, longDate, percent, pickedCity, savedSite, time, utcDay,
} from './shared.js'
import { skyColor } from './sky.js'

const TYPE = { total: '月全食', partial: '月偏食', penumbral: '半影月食' }
const SEEN = { total: '全食', partial: '偏食', penumbral: '半影食' }
const CONTACTS = { p1: '半影食始', u1: '初虧', u2: '食既', max: '食甚', u3: '生光', u4: '復圓', p4: '半影食終' }

// ---- State ------------------------------------------------------------------------

let site = savedSite()
let catalog = []
let eclipse = null
let local = null
let light = null // sunlight inside the shadow of this eclipse
let photo = null // the map of the Moon, once it has loaded
let zoom = 1
const clock = createClock(() => [eclipse.contacts.p1, eclipse.contacts.p4], showInstant)
const map = new WorldMap($('map'))

// ---- Wording ----------------------------------------------------------------------

/** The date where the observer is: the whole world watches at once, but not on one date. */
const day = (e) => localDay(e.jd, site.tz)

/** A length of time in days, to the minute. */
const length = (days) => {
  const m = Math.round(days * 1440)
  if (m < 1) return duration(days * 86400)
  if (m < 60) return `${m} 分鐘`
  return `${Math.floor(m / 60)} 小時${m % 60 ? ` ${m % 60} 分` : ''}`
}
/** Share of the Moon's face that is inside the umbra. */
const covered = ({ shadow }) => discOverlap(shadow.umbra, Math.hypot(shadow.x, shadow.y))
const phaseOf = (sky) => ({
  total: '在全食中',
  partial: `有 ${percent(covered(sky))} 的月面在本影裡`,
  penumbral: '在半影裡',
  none: '不在影子裡',
})[sky.phase]

// ---- Drawing ----------------------------------------------------------------------

/** Fit a canvas to its box and return its context, in CSS pixels, with the size of the box. */
function prepare(canvas) {
  const { clientWidth: w, clientHeight: h } = canvas
  const ratio = Math.min(devicePixelRatio, 2.5)
  Object.assign(canvas, { width: Math.round(w * ratio), height: Math.round(h * ratio) })
  const c = canvas.getContext('2d')
  c.setTransform(ratio, 0, 0, ratio, 0, 0)
  return { c, w, h, ratio }
}

const faces = new Map()
/** The Moon's face for one of the two views, at least as sharp as asked. */
function face(view, libration, pixels) {
  const size = [128, 256, 512, 896].find((s) => s >= pixels) ?? 896
  const key = `${view} ${size}`
  if (!faces.has(key)) {
    faces.set(key, photo ? moonFace(photo, libration, size)
      : moonFace({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(214) }, libration, 128))
  }
  return faces.get(key)
}

/** The Moon on its way through the shadow, from the middle of the Earth, north up. */
function showShadow(jd) {
  const { c, w, h, ratio } = prepare($('shadow'))
  if (!w) return
  const sky = moonAt(eclipse, null, jd)
  const { umbra, penumbra } = sky.shadow
  const stations = Object.values(eclipse.contacts).map((t) => moonAt(eclipse, null, t))
  const [begin, end] = stations // p1 and p4
  const tall = Math.max(penumbra, Math.abs(begin.shadow.y) + 1, Math.abs(end.shadow.y) + 1) + 0.3
  const scale = Math.min(w / 2 / (penumbra + 2.15), h / 2 / tall) * zoom
  // The Moon comes in from the right; keep the buttons out of its way.
  $('zoom').classList.toggle('low', begin.shadow.y < end.shadow.y)
  // Coming closer, the view moves over from the shadow to the Moon.
  const follow = Math.min(1, (zoom - 1) / 1.5)
  const at = ({ shadow }) => ({
    x: w / 2 + (-shadow.x + sky.shadow.x * follow) * scale,
    y: h / 2 + (shadow.y - sky.shadow.y * follow) * scale,
  })
  const centre = at({ shadow: { x: 0, y: 0 } })
  const disc = (radius, fill) => {
    c.beginPath()
    c.arc(centre.x, centre.y, radius * scale, 0, 2 * Math.PI)
    c.fillStyle = fill
    c.fill()
    c.stroke()
  }
  c.strokeStyle = '#2c5563'
  c.lineWidth = 1
  disc(penumbra, '#0a1f27')
  disc(umbra, '#050f14')

  c.font = '500 14px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif'
  c.textAlign = 'center'
  c.fillStyle = '#a9c3c9'
  // On the side of the shadow away from the Moon's path.
  const side = eclipse.gamma > 0 ? 1 : -1
  c.fillText('本影', centre.x, centre.y + side * (umbra * scale - 16) + 5)
  c.fillText('半影', centre.x, centre.y + side * (penumbra * scale - 16) + 5)

  c.beginPath()
  c.moveTo(at(begin).x, at(begin).y)
  c.lineTo(at(end).x, at(end).y)
  c.strokeStyle = 'rgba(240, 150, 95, .7)'
  c.lineWidth = 1.5
  c.stroke()
  c.strokeStyle = 'rgba(169, 195, 201, .45)'
  c.lineWidth = 1
  for (const { x, y } of stations.map(at)) {
    c.beginPath()
    c.arc(x, y, scale, 0, 2 * Math.PI)
    c.stroke()
  }
  paintMoon(c, { ...at(sky), r: scale }, sky, face('north', sky.libration, 2 * scale * ratio), light)
}

/** The Moon as it stands in the sky of the observer. */
function showSky(jd) {
  const sky = moonAt(eclipse, site, jd)
  const { c, w, h, ratio } = prepare($('sky'))
  const up = sky.altitude > -0.833
  c.fillStyle = skyColor({ altitude: sky.sunAltitude, obscuration: 0 })
  c.fillRect(0, 0, w, h)
  const r = h * 0.36
  if (up) {
    // The light of the sky lies in front of the Moon and adds to its own.
    c.globalCompositeOperation = 'lighter'
    paintMoon(c, { x: w / 2, y: h / 2, r }, sky, face('site', local?.best.libration ?? sky.libration, 2 * r * ratio), light)
    c.globalCompositeOperation = 'source-over'
  }
  // The Moon's radius is about 0.26 degrees, and refraction lifts it by 0.57 at the horizon.
  const horizon = up ? h / 2 + ((sky.altitude + 0.57) / 0.26) * r : h / 2
  c.fillStyle = '#071a22'
  if (horizon < h) c.fillRect(0, horizon, w, h - horizon)
  $('site-now').textContent = up
    ? `${compass(sky.azimuth)}方，仰角 ${Math.max(0, sky.altitude).toFixed(0)}°，${phaseOf(sky)}`
    : '月亮在地平線下'
}

/** How the sunlight in the middle of the Moon compares with that on any other night. */
function brightness(jd) {
  const share = luminance(light(eclipse.shadowAt(jd).miss / MOON_RADIUS))
  if (share > 0.995) return '月球在影子外面，照到月面的陽光和平常一樣。'
  if (share > 0.01) return `照到月面中央的陽光剩下平常的 ${percent(share)}。`
  const times = 1 / share
  const digits = 10 ** Math.floor(Math.log10(times))
  return `照到月面中央的陽光大約只有平常的 ${(Math.round(times / digits) * digits).toLocaleString('zh-TW')} 分之一。`
}

function showInstant(jd) {
  clock.draw(site)
  $('center').textContent = brightness(jd)
  showShadow(jd)
  showSky(jd)
  map.set({ jd })
  for (const button of $('contacts').querySelectorAll('button')) {
    button.setAttribute('aria-current', Math.abs(Number(button.dataset.jd) - jd) < 2 / 86400)
  }
}

function showLocal() {
  local = localLunarEclipse(eclipse, site)
  for (const key of [...faces.keys()]) if (key.startsWith('site')) faces.delete(key)
  const { p1, u1, u2, u3, u4, p4 } = eclipse.contacts
  const at = (t) => ((t - p1) / (p4 - p1)) * 100
  const bar = (tag, a, b) => `<${tag} style="left:${at(a)}%;width:${at(b) - at(a)}%"></${tag}>`
  $('marks').innerHTML = (u1 ? bar('u', u1, u4) : '') + (u2 ? bar('i', u2, u3) : '') + (local ? local.seen.map((span) => bar('b', ...span)).join('') : '')

  const contacts = Object.entries(CONTACTS).filter(([k]) => k === 'max' || eclipse.contacts[k])
    .map(([k, name]) => [name, moonAt(eclipse, site, k === 'max' ? eclipse.jd : eclipse.contacts[k])])
  $('contacts').innerHTML = !local ? '' : contacts.map(([name, { jd, altitude }]) =>
    `<li><button type="button" data-jd="${jd}">${name}<strong>${time(jd, site.tz)}</strong><small>${altitude < -0.833 ? '地平線下' : `仰角 ${Math.max(0, altitude).toFixed(0)}°`}</small></button></li>`).join('')
  $('verdict').textContent = verdict()
  $('site-name').textContent = site.name
  map.set({ site })
}

/** What the observer gets to see, in a sentence. */
function verdict() {
  if (!local) return `${site.name}看不到這次月食，當時月亮在地平線下。`
  const { p1, p4 } = eclipse.contacts
  const minute = 1 / 1440
  const story = [`${site.name}看得到${SEEN[local.type]}`]
  const at = (jd) => time(jd, site.tz).slice(0, 5)
  for (const [rise, set] of local.seen) {
    if (rise > p1 + minute) story.push(`月亮 ${at(rise)} 升起時已經${phaseOf(moonAt(eclipse, site, rise))}`)
    if (set < p4 - minute) story.push(`月亮 ${at(set)} 落下時還${phaseOf(moonAt(eclipse, site, set))}`)
  }
  if (story.length === 1) story.push('從頭到尾月亮都在天上')
  return `${story.join('，')}。`
}

function showEclipse() {
  const e = eclipse
  const { p1, u1, u2, u3, u4, p4 } = e.contacts
  $('title').innerHTML = `<span>${longDate(e.jd, site.tz)}</span> <span>${TYPE[e.type]}</span>`
  const facts = u2 ? [`全食長 ${length(u3 - u2)}`, `從初虧到復圓共 ${length(u4 - u1)}`]
    : u1 ? [`最深時有 ${percent(covered(moonAt(e, null, e.jd)))} 的月面進入本影`, `從初虧到復圓共 ${length(u4 - u1)}`]
      : [`月球在半影裡待 ${length(p4 - p1)}，沒有碰到本影`, e.penumbralMagnitude > 0.7 ? '只看得出一側稍微變暗' : '肉眼幾乎看不出變化']
  $('lede').textContent = `${facts.join('，')}。屬於沙羅序列 ${e.saros}。`
  $('eclipse').value = utcDay(e)
  const i = catalog.indexOf(e)
  $('previous').disabled = i < 1
  $('next').disabled = i < 0 || i === catalog.length - 1
}

function selectEclipse(next, { scroll = false, record = true } = {}) {
  eclipse = next
  light = shadowLight(eclipse)
  zoom = 1
  faces.clear()
  map.set({ eclipse })
  if (record) history.replaceState(null, '', `#${utcDay(eclipse)}`)
  showEclipse()
  showLocal()
  clock.set(eclipse.jd)
  for (const button of $('visible').querySelectorAll('button')) {
    button.setAttribute('aria-current', button.dataset.day === utcDay(eclipse))
  }
  if (scroll) $('title').scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' })
}

function selectSite(next) {
  site = next
  chooseSite(site)
  if (catalog.length) fillEclipses(catalog, TYPE, day)
  showEclipse()
  showLocal()
  showInstant(clock.jd)
  showVisible()
}

// ---- List -------------------------------------------------------------------------

function showVisible() {
  if (!catalog.length) return
  const today = jdFromDate(new Date())
  const seen = catalog.map((e) => localLunarEclipse(e, site)).filter(Boolean)
  const coming = seen.filter((l) => l.p4.jd >= today)
  const total = coming.find((l) => l.type === 'total')
  const date = (l) => longDate(l.best.jd, site.tz)
  $('heading').innerHTML = total ? `<span>${site.name}下一次看到月全食，</span><span>是 ${date(total)}</span>`
    : `<span>到 ${LAST_YEAR} 年為止，</span><span>${site.name}都看不到月全食</span>`
  const next = coming.find((l) => l.type !== 'penumbral')
  const totals = coming.filter((l) => l.type === 'total').length
  $('summary').textContent = [
    next && next !== total && `在那之前，${date(next)}有一次月偏食，最多 ${percent(covered(next.best))} 的月面進入本影。`,
    total && `到 ${LAST_YEAR} 年為止，這裡還看得到 ${totals} 次月全食。`,
  ].filter(Boolean).join('')

  const rows = ($('past').checked ? seen : coming).filter((l) =>
    $('central').checked ? l.type === 'total' : $('faint').checked || l.type !== 'penumbral')
  const kind = (l) => l.type === 'total' ? `全食 ${length(l.eclipse.contacts.u3 - l.eclipse.contacts.u2)}`
    : l.type === 'partial' ? `偏食 ${percent(covered(l.best))}` : '半影食'
  $('visible').innerHTML = rows.map((l, i) => `<li><button type="button" data-day="${utcDay(l.eclipse)}" aria-current="${l.eclipse === eclipse}">
      <svg viewBox="-2.7 -1.5 5.4 3" aria-hidden="true"><rect x="-3" y="-2" width="6" height="4" fill="${skyColor({ altitude: l.best.sunAltitude, obscuration: 0 })}"/><g>${moonIcon(l.best, `moon-${i}`)}</g></svg>
      <span class="date">${longDate(l.best.jd, site.tz)}</span>
      <span class="kind${l.type === 'total' ? ' rare' : ''}">${kind(l)}</span></button></li>`).join('') ||
    '<li>沒有符合條件的月食。</li>'
}

// ---- Controls ---------------------------------------------------------------------

$('contacts').addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (button) clock.set(Number(button.dataset.jd))
})
$('previous').addEventListener('click', () => selectEclipse(catalog[catalog.indexOf(eclipse) - 1]))
$('next').addEventListener('click', () => selectEclipse(catalog[catalog.indexOf(eclipse) + 1]))
$('eclipse').addEventListener('change', () => selectEclipse(catalog.find((e) => utcDay(e) === $('eclipse').value)))
$('site').addEventListener('change', () => selectSite(pickedCity() ?? site))
for (const id of ['central', 'faint', 'past']) $(id).addEventListener('change', showVisible)
$('visible').addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  selectEclipse(catalog.find((e) => utcDay(e) === button.dataset.day), { scroll: true })
  if (local) clock.set(local.best.jd)
})
$('map').addEventListener('click', (event) => {
  const { lat, lon } = map.pick(event.offsetX, event.offsetY)
  selectSite(customSite(lat, lon))
})
addEventListener('hashchange', () => {
  const wanted = catalog.find((e) => utcDay(e) === location.hash.slice(1))
  if (wanted && wanted !== eclipse) selectEclipse(wanted, { record: false })
})
function zoomBy(factor) {
  zoom = Math.max(1, Math.min(5, zoom * factor))
  showShadow(clock.jd)
}
$('in').addEventListener('click', () => zoomBy(1.6))
$('out').addEventListener('click', () => zoomBy(1 / 1.6))
const resized = new ResizeObserver(() => {
  showInstant(clock.jd)
})

// ---- Start ------------------------------------------------------------------------

fillSites(site)
selectEclipse(firstEclipse(lunarEclipses, 'total'), { record: false })
for (const id of ['shadow', 'sky', 'map']) resized.observe($(id))
loadMap().then((loaded) => {
  photo = loaded
  faces.clear()
  showInstant(clock.jd)
}, console.error) // a plain Moon will do
catalog = await buildCatalog(lunarEclipses, eclipse)
fillEclipses(catalog, TYPE, day)
showEclipse()
showVisible()
