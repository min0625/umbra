import { LAST_YEAR, eclipses, jdFromDate, localEclipse, observer, skyAt, visibleFrom } from '../src/index.js'
import { Globe } from './globe.js'
import {
  $, buildCatalog, calm, chooseSite, compass, coordinates, createClock, customSite, duration, fillEclipses,
  fillSites, firstEclipse, longDate, percent, pickedCity, savedSite, time, utcDay,
} from './shared.js'
import { discs, skyColor } from './sky.js'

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

// ---- State ------------------------------------------------------------------------

let site = savedSite()
let catalog = []
let eclipse = null
let local = null
let peakSite = null // where the eclipse is greatest
const clock = createClock(() => eclipse.contacts, showInstant)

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

function showInstant(jd) {
  clock.draw(site)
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
  peakSite = observer(eclipse.greatest.lat, eclipse.greatest.lon)
  globe?.set({ path: eclipse.path(160), lat: eclipse.greatest.lat * 0.75, lon: eclipse.greatest.lon, zoom: 1 })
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
  showLocal()
  showInstant(clock.jd)
  showVisible()
}

// ---- Lists ------------------------------------------------------------------------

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
    annular ? `下一次環食在 ${day(annular)}。` : `到 ${LAST_YEAR} 年為止${total ? '' : '也'}沒有環食。`,
  ].filter(Boolean).join('')

  const rows = ($('past').checked ? seen : coming).filter((l) => !$('central').checked || l.type !== 'partial')
  $('visible').innerHTML = rows.map((l, i) => `<li><button type="button" data-day="${utcDay(l.eclipse)}" aria-current="${l.eclipse === eclipse}">
      <svg viewBox="-3.6 -2 7.2 4" aria-hidden="true"><rect x="-4" y="-2" width="8" height="4" fill="${skyColor(l.best)}"/>${discs(l.best, `disc-${i}`)}</svg>
      <span class="date">${longDate(l.best.jd, site.tz)}</span>
      <span class="kind${l.type === 'partial' ? '' : ' rare'}">${SEEN[l.type]} ${l.type === 'partial' ? percent(l.best.obscuration) : duration(l.duration)}</span></button></li>`).join('') ||
    '<li>沒有符合條件的日食。</li>'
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
$('central').addEventListener('change', showVisible)
$('past').addEventListener('change', showVisible)
$('visible').addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) return
  selectEclipse(catalog.find((e) => utcDay(e) === button.dataset.day), { scroll: true })
  if (local) clock.set(local.best.jd)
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
  const target = globe.zoom === 1 && factor > 1 ? (local ? site : eclipse.pathAt(clock.jd)?.center ?? eclipse.greatest) : globe.center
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

fillSites(site)
selectEclipse(firstEclipse(eclipses, 'total'), { record: false })
catalog = await buildCatalog(eclipses, eclipse)
fillEclipses(catalog, TYPE)
showEclipse()
showVisible()
