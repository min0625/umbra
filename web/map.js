// A flat map of the world showing who can see a lunar eclipse.
import { HORIZON } from '../src/local.js'
import { landImage } from './globe.js'

const DEG = Math.PI / 180
const WIDTH = 360, HEIGHT = 180 // of the shading, in pixels
const STEPS = 16

const LAND = [[24, 50, 60], [232, 220, 190]] // unseen, and seen throughout
const SEA = [[14, 34, 42], [70, 140, 160]]

const direction = ([x, y, z]) => {
  const d = Math.hypot(x, y, z)
  // The sine of the altitude at which the Moon rises, less its parallax.
  return { n: [x / d, y / d, z / d], rise: Math.sin(HORIZON * DEG) + 6371 / d }
}

const layer = (width, height) => Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')

export class WorldMap {
  #canvas
  #sea = layer(WIDTH, HEIGHT)
  #land = layer(2048, 1024) // the coasts are sharper than the shading
  #state = {}
  #frame = 0

  constructor(canvas) {
    this.#canvas = canvas
  }

  /** Change eclipse, site or jd; redraws on the next frame. */
  set(change) {
    if (change.eclipse && change.eclipse !== this.#state.eclipse) this.#shade(change.eclipse)
    Object.assign(this.#state, change)
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0
      this.#draw()
    })
  }

  /** Latitude and longitude under a point in CSS pixels. */
  pick(x, y) {
    const { clientWidth: w, clientHeight: h } = this.#canvas
    return { lat: Math.max(-90, Math.min(90, 90 - (y / h) * 180)), lon: Math.max(-180, Math.min(180, (x / w) * 360 - 180)) }
  }

  /** The brighter a place, the more of the eclipse has the Moon above its horizon. */
  #shade(eclipse) {
    const { p1, p4, u1 = p1, u4 = p4 } = eclipse.contacts
    const moons = Array.from({ length: STEPS + 1 }, (_, i) => direction(eclipse.shadowAt(u1 + ((u4 - u1) * i) / STEPS).moon))
    const shading = layer(WIDTH, HEIGHT)
    const images = [SEA, LAND].map(() => shading.createImageData(WIDTH, HEIGHT))
    for (let j = 0, at = 0; j < HEIGHT; j++) {
      const lat = (90 - ((j + 0.5) / HEIGHT) * 180) * DEG
      const z = Math.sin(lat), cos = Math.cos(lat)
      for (let i = 0; i < WIDTH; i++, at += 4) {
        const lon = (((i + 0.5) / WIDTH) * 360 - 180) * DEG
        const x = cos * Math.cos(lon), y = cos * Math.sin(lon)
        // Each moonrise is blurred over the time between steps.
        let up = 0
        for (const { n, rise } of moons) up += Math.min(1, Math.max(0, (n[0] * x + n[1] * y + n[2] * z - rise) * 20 + 0.5))
        const seen = up / moons.length
        for (const [n, [dark, bright]] of [SEA, LAND].entries()) {
          for (let k = 0; k < 3; k++) images[n].data[at + k] = dark[k] + (bright[k] - dark[k]) * seen
          images[n].data[at + 3] = 255
        }
      }
    }
    this.#sea.putImageData(images[0], 0, 0)
    shading.putImageData(images[1], 0, 0)
    const { width, height } = this.#land.canvas
    this.#land.globalCompositeOperation = 'copy'
    this.#land.drawImage(landImage(width, false), 0, 0)
    this.#land.globalCompositeOperation = 'source-in'
    this.#land.drawImage(shading.canvas, 0, 0, width, height)
  }

  #draw() {
    const { eclipse, site, jd } = this.#state
    const { clientWidth: w, clientHeight: h } = this.#canvas
    if (!w || !h || !eclipse || !site) return
    const ratio = Math.min(devicePixelRatio, 2.5)
    Object.assign(this.#canvas, { width: Math.round(w * ratio), height: Math.round(h * ratio) })
    const c = this.#canvas.getContext('2d')
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    c.imageSmoothingQuality = 'high'
    c.drawImage(this.#sea.canvas, 0, 0, w, h)
    c.drawImage(this.#land.canvas, 0, 0, w, h)
    const place = ({ lat, lon }) => [((lon + 180) / 360) * w, ((90 - lat) / 180) * h]

    // Where the Moon stands on the horizon at this instant.
    const { moon } = eclipse.shadowAt(jd)
    const { rise } = direction(moon)
    const under = eclipse.overhead(jd)
    const away = Math.acos(rise)
    c.beginPath()
    let last = null
    for (let i = 0; i <= 180; i++) {
      const q = i * 2 * DEG, lat0 = under.lat * DEG
      const lat = Math.asin(Math.sin(lat0) * Math.cos(away) + Math.cos(lat0) * Math.sin(away) * Math.cos(q))
      const lon = under.lon + Math.atan2(Math.sin(q) * Math.sin(away) * Math.cos(lat0), Math.cos(away) - Math.sin(lat0) * Math.sin(lat)) / DEG
      const [x, y] = place({ lat: lat / DEG, lon: ((lon + 540) % 360) - 180 })
      if (last === null || Math.abs(x - last) > w / 2) c.moveTo(x, y)
      else c.lineTo(x, y)
      last = x
    }
    c.strokeStyle = '#f0965f'
    c.lineWidth = 2
    c.stroke()

    const dot = (at, fill, radius) => {
      const [x, y] = place(at)
      c.beginPath()
      c.arc(x, y, radius, 0, 2 * Math.PI)
      c.fillStyle = fill
      c.strokeStyle = '#0d2730'
      c.lineWidth = 2.5
      c.fill()
      c.stroke()
      return [x, y]
    }
    const [moonX, moonY] = dot(under, '#f0965f', 7)
    const [x, y] = dot(site, '#fff', 5)
    c.lineJoin = 'round'
    c.font = '700 14px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif'
    const reach = c.measureText(site.name).width + 20
    const leftward = x + reach > w || (Math.abs(moonY - y) < 16 && moonX > x && moonX - x < reach && x > reach)
    c.textAlign = leftward ? 'right' : 'left'
    c.lineWidth = 4
    c.strokeText(site.name, x + (leftward ? -11 : 11), y + 5)
    c.fillText(site.name, x + (leftward ? -11 : 11), y + 5)
  }
}
