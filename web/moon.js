// Pictures of the Moon in the Earth's shadow. The face is a photographic map wrapped on a
// sphere; the light that falls on it is computed.
import { MOON_RADIUS } from '../src/lunar.js'
import { luminance, moonlight } from '../src/moonlight.js'

const DEG = Math.PI / 180
const LIMIT = 100 // web/moon.jpg spans this many degrees of longitude either side of the centre

const canvasOf = (size) => Object.assign(document.createElement('canvas'), { width: size, height: size })

/** The map of the near side as raw pixels. */
export async function loadMap() {
  const image = new Image()
  image.src = new URL('moon.jpg', import.meta.url)
  await image.decode()
  const c = Object.assign(document.createElement('canvas'), { width: image.naturalWidth, height: image.naturalHeight })
    .getContext('2d', { willReadFrequently: true })
  c.drawImage(image, 0, 0)
  return c.getImageData(0, 0, c.canvas.width, c.canvas.height)
}

/** The full Moon, its north pole up, turned so that `libration` is at the centre. */
export function moonFace(map, libration, size) {
  const canvas = canvasOf(size)
  const c = canvas.getContext('2d')
  const image = c.createImageData(size, size)
  const sin = Math.sin(libration.lat * DEG), cos = Math.cos(libration.lat * DEG)
  const r = size / 2
  for (let j = 0, at = 0; j < size; j++) for (let i = 0; i < size; i++, at += 4) {
    let x = (i + 0.5 - r) / r, y = (r - j - 0.5) / r
    const d = Math.hypot(x, y)
    const edge = (1 - d) * r + 0.5 // coverage of the pixel by the disc
    if (edge <= 0) continue
    if (d > 0.9999) { x /= d * 1.0001; y /= d * 1.0001 }
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y))
    const lat = Math.asin(Math.max(-1, Math.min(1, y * cos + z * sin))) / DEG
    const lon = libration.lon + Math.atan2(x, z * cos - y * sin) / DEG
    const u = Math.min(Math.max(((lon + LIMIT) / (2 * LIMIT)) * map.width - 0.5, 0), map.width - 1.001)
    const v = Math.min(Math.max(((90 - lat) / 180) * map.height - 0.5, 0), map.height - 1.001)
    const u0 = Math.floor(u), v0 = Math.floor(v), fu = u - u0, fv = v - v0
    const p = (v0 * map.width + u0) * 4, q = p + map.width * 4
    for (let k = 0; k < 3; k++) {
      image.data[at + k] = (map.data[p + k] * (1 - fu) + map.data[p + 4 + k] * fu) * (1 - fv) +
        (map.data[q + k] * (1 - fu) + map.data[q + 4 + k] * fu) * fv
    }
    image.data[at + 3] = 255 * Math.min(1, edge)
  }
  c.putImageData(image, 0, 0)
  return canvas
}

/**
 * How the eye sees the light at different depths of the shadow. It adapts to the brightest
 * part of the Moon, though not all the way, so the umbra looks black beside a sunlit
 * crescent and turns copper once the last of the crescent has gone.
 * @param {function} at sunlight, in linear sRGB, at a distance from the axis in Moon radii
 * @param {number} deepest distance of the Moon's centre from the axis
 * @returns {function} colour to display, as three numbers from 0 to 1, at a distance
 */
function eye(at, deepest) {
  const reference = luminance(at(deepest + 1)) ** 0.88
  return (rho) => {
    const color = at(rho)
    const bright = luminance(color)
    const shown = Math.min(1, bright / reference) ** 0.75
    return color.map((x) => Math.min(1, Math.max(0, (x / bright) * shown)) ** (1 / 2.2))
  }
}

const css = (color) => `rgb(${color.map((x) => Math.round(x * 255)).join(' ')})`

/** Places along the shadow's radius that keep its sharp edge sharp, in Moon radii. */
function* stops({ umbra, penumbra }) {
  for (let i = 0; i < 16; i++) yield (umbra * 0.96 * i) / 16
  for (let i = 0; i < 16; i++) yield umbra * (0.96 + (0.12 * i) / 16)
  for (let i = 0; i <= 12; i++) yield umbra * 1.08 + ((penumbra * 1.03 - umbra * 1.08) * i) / 12
}

/** Sunlight in the shadow of one eclipse, at a distance from the axis in Moon radii. */
export function shadowLight(eclipse) {
  const { sun, moon } = eclipse.shadowAt(eclipse.jd)
  const light = moonlight(Math.hypot(...moon), Math.hypot(...sun))
  return (rho) => light.at(rho * MOON_RADIUS)
}

/**
 * Paint the Moon with its centre at x, y and radius r.
 * @param {object} sky a moonAt() record
 * @param {HTMLCanvasElement} face from moonFace()
 * @param {function} light from shadowLight()
 */
export function paintMoon(c, { x, y, r }, sky, face, light) {
  const { shadow } = sky
  const size = Math.ceil(r * 2 * c.getTransform().a)
  if (size < 2) return
  const disc = canvasOf(size)
  const d = disc.getContext('2d')
  d.setTransform(size / 2, 0, 0, size / 2, size / 2, size / 2) // units of Moon radii
  const drawFace = () => {
    d.save()
    d.rotate(sky.tilt * DEG)
    d.drawImage(face, -1, -1, 2, 2)
    d.restore()
  }
  drawFace()
  const seen = eye(light, Math.hypot(shadow.x, shadow.y))
  const reach = shadow.penumbra * 1.03
  const gradient = d.createRadialGradient(shadow.x, -shadow.y, 0, shadow.x, -shadow.y, reach)
  for (const rho of stops(shadow)) gradient.addColorStop(Math.min(1, rho / reach), css(seen(rho)))
  d.globalCompositeOperation = 'multiply'
  d.fillStyle = gradient
  d.fillRect(-1, -1, 2, 2)
  d.globalCompositeOperation = 'destination-in'
  drawFace()
  c.drawImage(disc, x - r, y - r, 2 * r, 2 * r)
}

let typical = null
/**
 * A small plain Moon in its shadow, for an <svg> whose unit is the Moon's radius. All of
 * them share one typical shadow, stretched to fit.
 */
export function moonIcon({ shadow }, id) {
  typical ??= moonlight(384400, 149597870)
  const [umbra, penumbra] = [4670, 8247] // km, at those distances
  const light = (rho) => typical.at(rho < shadow.umbra ? (rho / shadow.umbra) * umbra
    : umbra + ((rho - shadow.umbra) / (shadow.penumbra - shadow.umbra)) * (penumbra - umbra))
  const seen = eye(light, Math.hypot(shadow.x, shadow.y))
  const reach = shadow.penumbra * 1.03
  const colors = [...stops(shadow)].filter((_, i) => i % 2 === 0).map((rho) =>
    `<stop offset="${(rho / reach).toFixed(3)}" stop-color="${css(seen(rho).map((x, i) => x * [0.96, 0.94, 0.88][i]))}"/>`).join('')
  return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${shadow.x.toFixed(3)}" cy="${(-shadow.y).toFixed(3)}" r="${reach.toFixed(3)}">${colors}</radialGradient>
    <circle r="1" fill="url(#${id})"/>`
}
