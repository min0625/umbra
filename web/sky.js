// Pictures of the Sun as the observer sees it, as SVG strings.

const DAY = [111, 176, 208]
const DUSK = [226, 146, 104]
const NIGHT = [9, 24, 32]
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t)
const css = (rgb) => `rgb(${rgb.map(Math.round).join(' ')})`
const clamp = (x) => Math.min(1, Math.max(0, x))

/**
 * Colour of the sky around the Sun. Eyes adapt, so the day looks normal until most of the
 * Sun has gone and then fails quickly; the exponent imitates that.
 */
export function skyColor({ altitude, obscuration }) {
  const sky = mix(DUSK, DAY, clamp(altitude / 14))
  const light = clamp((altitude + 9) / 10) * (1 - obscuration) ** 0.33
  return css(mix(NIGHT, sky, light))
}

/** Corona streamers: long at the Sun's equator, short plumes at its poles. */
const CORONA = Array.from({ length: 40 }, (_, i) => {
  const a = (i / 40) * 2 * Math.PI
  const reach = 1.35 + 0.95 * Math.abs(Math.cos(a)) ** 1.5 + 0.28 * Math.sin(i * 2.4) + 0.16 * Math.sin(i * 5.3)
  const at = (r, da) => `${(r * Math.cos(a + da)).toFixed(3)} ${(r * Math.sin(a + da)).toFixed(3)}`
  return `M${at(0.96, -0.13)}Q${at(1.2, -0.05)} ${at(reach, 0)}Q${at(1.2, 0.05)} ${at(0.96, 0.13)}Z`
}).join('')

/** The two discs, for an <svg> whose units are solar radii with y downward. */
export function discs(sky, id) {
  const { moon, phase, obscuration } = sky
  const color = skyColor(sky)
  const x = moon.x.toFixed(4), y = (-moon.y).toFixed(4), r = moon.r.toFixed(4)
  if (phase === 'total') {
    return `<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="2.5">
        <stop offset=".38" stop-color="#fff"/><stop offset=".5" stop-color="#e6f1f2" stop-opacity=".62"/>
        <stop offset=".72" stop-color="#bcd6dc" stop-opacity=".2"/><stop offset="1" stop-color="#bcd6dc" stop-opacity="0"/>
      </radialGradient></defs>
      <circle r="2.5" fill="url(#${id})" opacity=".55"/><path d="${CORONA}" fill="url(#${id})" opacity=".8"/>
      <circle r="1.012" fill="#ff4d6d"/><circle cx="${x}" cy="${y}" r="${r}" fill="#071318"/>`
  }
  // Glare lies in front of the Moon's dark limb, so the bite is confined to the Sun's disc.
  const glare = 0.42 * (1 - obscuration)
  return `<clipPath id="${id}"><circle r="1.004"/></clipPath>
    <circle r="1.5" fill="#fff6d8" opacity="${(glare * 0.45).toFixed(3)}"/><circle r="1.2" fill="#fff6d8" opacity="${glare.toFixed(3)}"/>
    <circle r="1" fill="#fff3c9"/>${phase === 'none' ? '' : `<g clip-path="url(#${id})"><circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/></g>`}`
}
