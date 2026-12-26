// The globe: a WebGL sphere shaded by how much of the Sun each point can see, with the
// central path and the observer drawn over it on a 2D canvas.
import { EARTH_RADIUS, dot, along } from '../src/geometry.js'
import { LAND } from './land.js'

const DEG = Math.PI / 180

const VERTEX = `#version 300 es
in vec2 corner;
void main() { gl_Position = vec4(corner, 0, 1); }`

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size;      // canvas size in device pixels
uniform float radius;   // globe radius in device pixels
uniform mat3 view;      // columns: right, up and toward the viewer, in Earth-fixed axes
uniform vec3 sun;       // direction of the Sun
uniform vec3 axis;      // shadow axis, away from the Sun; lengths are in Earth radii
uniform vec3 foot;      // point of the axis nearest the Earth's centre
uniform vec4 cone;      // penumbra radius at the foot and its growth, then the umbra's
uniform sampler2D land;
out vec4 color;

const float PI = 3.14159265;
const float E2 = 0.00669438;

float overlap(float r, float d) {
  if (d >= 1. + r) return 0.;
  if (d <= abs(1. - r)) return min(1., r * r);
  float a = acos(clamp((1. + d * d - r * r) / (2. * d), -1., 1.));
  float b = acos(clamp((r * r + d * d - 1.) / (2. * d * r), -1., 1.));
  return (a - sin(2. * a) / 2. + r * r * (b - sin(2. * b) / 2.)) / PI;
}

float line(float value, float every, float width) {
  float x = abs(fract(value / every - .5) - .5) * every;
  return 1. - smoothstep(0., width, x);
}

void main() {
  vec2 p = (gl_FragCoord.xy - size * .5) / radius;
  float rr = dot(p, p);
  float rim = 1. - smoothstep(1. - 2.5 / radius, 1., sqrt(rr));
  if (rim <= 0.) { color = vec4(0); return; }
  vec3 n = view * vec3(p, sqrt(max(0., 1. - rr)));
  float lat = asin(clamp(n.z, -1., 1.)), lon = atan(n.y, n.x);

  vec2 uv = vec2(lon / (2. * PI) + .5, .5 - lat / PI);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x -= round(dx.x); // no jump in detail level across the 180th meridian
  dy.x -= round(dy.x);
  vec3 base = mix(vec3(.24, .55, .63), vec3(.95, .89, .76), textureGrad(land, uv, dx, dy).r);
  float px = 1.2 / radius / max(.15, sqrt(max(0., 1. - rr)));
  float grid = max(line(lat / PI * 180., 15., px * 57.), line(lon / PI * 180., 15., px * 57. / max(.02, cos(lat))) * step(abs(lat), 1.4));
  base = mix(base, base * .8, grid * .5);

  // The surface point on the ellipsoid whose normal is n.
  vec3 at = vec3(n.xy, n.z * (1. - E2)) / sqrt(1. - E2 * n.z * n.z);
  float s = dot(at, axis);
  float outer = cone.x + s * cone.y, inner = cone.z - s * cone.w;
  float miss = length(at - foot - axis * s);
  float hidden = overlap((outer + inner) / (outer - inner), 2. * miss / (outer - inner));

  float up = dot(n, sun);
  float day = smoothstep(-.1, .16, up);
  float light = day * mix(.015, 1., pow(1. - hidden, .6));
  vec3 lit = base * (.62 + .38 * sqrt(max(0., up)));
  color.rgb = mix(base * vec3(.10, .15, .19), lit, light);
  // Contours where a fifth, two fifths... of the Sun is covered.
  float slope = fwidth(hidden);
  float contour = hidden > .1 && hidden < .9 ? line(hidden, .2, max(slope, 1e-4) * 1.3) : 0.;
  color.rgb = mix(color.rgb, vec3(1.), contour * .3 * day);
  color = vec4(color.rgb * rim, rim);
}`

function compile(gl, type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
  return shader
}

/** Land in white, on black or on nothing, as an equirectangular image. */
export function landImage(width, background = true) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = width / 2
  const c = canvas.getContext('2d')
  if (background) c.fillRect(0, 0, canvas.width, canvas.height)
  c.fillStyle = '#fff'
  c.beginPath()
  const k = width / 36000
  // Three copies, since rings that cross the 180th meridian run off one side.
  for (const turn of [-36000, 0, 36000]) for (const ring of LAND) {
    let x = 18000 + turn, y = 9000
    for (let i = 0; i < ring.length; i += 2) {
      x += ring[i]
      y -= ring[i + 1]
      if (i) c.lineTo(x * k, y * k)
      else c.moveTo(x * k, y * k)
    }
    c.closePath()
  }
  c.fill('evenodd')
  return canvas
}

export class Globe {
  #gl
  #uniforms
  #overlay
  #frame = 0
  #state = { lon: 0, lat: 0, zoom: 1, shade: null, path: [], site: null }

  constructor(canvas, overlay) {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false })
    if (!gl) throw new Error('WebGL 2 is not available')
    const program = gl.createProgram()
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX))
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
    gl.useProgram(program)

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const corner = gl.getAttribLocation(program, 'corner')
    gl.enableVertexAttribArray(corner)
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, landImage(Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE))))
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)

    this.#gl = gl
    this.#uniforms = Object.fromEntries(['size', 'radius', 'view', 'sun', 'axis', 'foot', 'cone']
      .map((name) => [name, gl.getUniformLocation(program, name)]))
    this.#overlay = overlay
  }

  /** Change any of lon, lat, zoom, shade, path, site; redraws on the next frame. */
  set(change) {
    Object.assign(this.#state, change)
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0
      this.#draw()
    })
  }

  get zoom() { return this.#state.zoom }
  get center() { return { lat: this.#state.lat, lon: this.#state.lon } }

  /** Globe radius in CSS pixels. */
  get radius() {
    return Math.min(this.#overlay.clientWidth, this.#overlay.clientHeight) * 0.485 * this.#state.zoom
  }

  #axes() {
    const { lon, lat } = this.#state
    const a = lon * DEG, b = lat * DEG
    return {
      right: [-Math.sin(a), Math.cos(a), 0],
      up: [-Math.sin(b) * Math.cos(a), -Math.sin(b) * Math.sin(a), Math.cos(b)],
      out: [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)],
    }
  }

  /** Latitude and longitude under a point in CSS pixels, or null off the globe. */
  pick(px, py) {
    const x = (px - this.#overlay.clientWidth / 2) / this.radius
    const y = (this.#overlay.clientHeight / 2 - py) / this.radius
    const z2 = 1 - x * x - y * y
    if (z2 < 0) return null
    const { right, up, out } = this.#axes()
    const n = along(along(along([0, 0, 0], right, x), up, y), out, Math.sqrt(z2))
    return { lat: Math.asin(Math.max(-1, Math.min(1, n[2]))) / DEG, lon: Math.atan2(n[1], n[0]) / DEG }
  }

  #draw() {
    const { shade } = this.#state
    const ratio = Math.min(devicePixelRatio, 2.5)
    const canvas = this.#gl.canvas
    const width = Math.round(this.#overlay.clientWidth * ratio)
    const height = Math.round(this.#overlay.clientHeight * ratio)
    if (!width || !height || !shade) return
    for (const c of [canvas, this.#overlay]) {
      if (c.width !== width || c.height !== height) Object.assign(c, { width, height })
    }

    const { right, up, out } = this.#axes()
    const gl = this.#gl, u = this.#uniforms
    const s = -dot(shade.body, shade.axis)
    const foot = along(shade.body, shade.axis, s).map((x) => x / EARTH_RADIUS)
    const outer = shade.penumbra(s) / EARTH_RADIUS, inner = shade.umbra(s) / EARTH_RADIUS
    gl.viewport(0, 0, width, height)
    gl.uniform2f(u.size, width, height)
    gl.uniform1f(u.radius, this.radius * ratio)
    gl.uniformMatrix3fv(u.view, false, [...right, ...up, ...out])
    gl.uniform3fv(u.sun, shade.axis.map((x) => -x))
    gl.uniform3fv(u.axis, shade.axis)
    gl.uniform3fv(u.foot, foot)
    gl.uniform4f(u.cone, outer, shade.penumbra(s + EARTH_RADIUS) / EARTH_RADIUS - outer,
      inner, inner - shade.umbra(s + EARTH_RADIUS) / EARTH_RADIUS)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    this.#drawOverlay(ratio, { right, up, out })
  }

  #drawOverlay(ratio, { right, up, out }) {
    const { path, site } = this.#state
    const c = this.#overlay.getContext('2d')
    const { clientWidth: w, clientHeight: h } = this.#overlay
    const radius = this.radius
    c.setTransform(ratio, 0, 0, ratio, 0, 0)
    c.clearRect(0, 0, w, h)
    // Points behind the globe are moved to its rim, so that shapes reaching round it end there.
    const project = ({ lat, lon }) => {
      const n = [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)]
      const front = dot(n, out) > 0
      const x = dot(n, right), y = dot(n, up)
      const scale = front ? radius : radius / Math.hypot(x, y)
      return { x: w / 2 + x * scale, y: h / 2 - y * scale, front }
    }

    c.fillStyle = 'rgba(255, 77, 109, .38)'
    c.beginPath()
    const triangle = (p, q, r) => {
      if (!p.front && !q.front && !r.front) return
      // All wound the same way, so that where they overlap they do not cancel out.
      const turn = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
      c.moveTo(p.x, p.y)
      for (const e of turn < 0 ? [r, q] : [q, r]) c.lineTo(e.x, e.y)
      c.closePath()
    }
    const band = (lines) => lines.reduce((p, q) => {
      if (p && q) {
        triangle(p[0], p[1], q[0])
        triangle(p[1], q[0], q[1])
      }
      return q
    }, null)
    band(path.map((p) => [project(p.left), project(p.right)]))
    band(path.map((p) => p.limb && p.limb.map(project)))
    c.fill()

    c.strokeStyle = '#ff4d6d'
    c.lineWidth = 1.5
    c.beginPath()
    path.filter((p) => p.center).map((p) => project(p.center)).reduce((p, q) => {
      if (p?.front || q.front) {
        c.moveTo((p ?? q).x, (p ?? q).y)
        c.lineTo(q.x, q.y)
      }
      return q
    }, null)
    c.stroke()

    if (!site) return
    const at = project(site)
    if (!at.front) return
    c.beginPath()
    c.arc(at.x, at.y, 5, 0, 2 * Math.PI)
    c.fillStyle = '#fff'
    c.strokeStyle = '#0d2730'
    c.lineWidth = 2.5
    c.fill()
    c.stroke()
    c.font = '700 14px "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif'
    c.lineWidth = 4
    c.lineJoin = 'round'
    const leftward = at.x > w - 120
    c.textAlign = leftward ? 'right' : 'left'
    const x = at.x + (leftward ? -11 : 11), y = at.y + 5
    c.strokeText(site.name, x, y)
    c.fillText(site.name, x, y)
  }
}
