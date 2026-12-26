"""Compare the ephemeris with JPL's DE440 at every new and full moon from 1900 to 2100.

    pip install skyfield naif-de440     # DE440 is a 114 MB download
    python tools/compare-de440.py

Positions are compared in Earth-fixed axes, so precession, nutation and sidereal time are
checked along with the series. The last line of each table is the one that matters for
eclipses: how far the Moon's shadow is displaced where it passes the Earth, or the Moon
where it passes the axis of the Earth's shadow.
"""
import json
import subprocess
from pathlib import Path

import numpy as np
from naif_de440 import de440
from skyfield.api import load, load_file
from skyfield.framelib import itrs

ROOT = Path(__file__).resolve().parent.parent
OURS = """
import { nutation, rotZ, sunAndMoon } from './src/ephemeris.js'
import { deltaT, gmst } from './src/time.js'
const rows = []
for (let k = -1237; k < 1249; k += 0.5) {
  const tt = 2451550.09766 + 29.530588861 * k
  const dt = deltaT(tt)
  const { obliquity, dpsi } = nutation(tt)
  const spin = gmst(tt - dt / 86400, tt) + dpsi * Math.cos(obliquity)
  const { sun, moon } = sunAndMoon(tt)
  rows.push([tt, dt, ...rotZ(spin, sun), ...rotZ(spin, moon)])
}
console.log(JSON.stringify(rows))
"""


def angle(a, b):
    """Separation of two nearly parallel vectors, in arcseconds."""
    return np.degrees(np.linalg.norm(a / np.linalg.norm(a) - b / np.linalg.norm(b))) * 3600


def offset(sun, moon, full):
    """From the Earth's centre to the axis of the Moon's shadow, or at full moon from the
    axis of the Earth's shadow to the Moon."""
    axis = -sun if full else moon - sun
    axis = axis / np.linalg.norm(axis)
    return moon - axis * np.dot(moon, axis)


rows = np.array(json.loads(subprocess.check_output(
    ["node", "--input-type=module", "-e", OURS], cwd=ROOT)))
kernel = load_file(str(de440))
errors = []
for i, (tt, dt, *vectors) in enumerate(rows):
    sun, moon = np.array(vectors[:3]), np.array(vectors[3:])
    earth = kernel["earth"].at(load.timescale(delta_t=dt).tt_jd(tt))
    jpl_sun, jpl_moon = (
        earth.observe(kernel[body]).apparent().frame_xyz(itrs).km for body in ("sun", "moon"))
    errors.append([
        angle(sun, jpl_sun), angle(moon, jpl_moon),
        np.linalg.norm(offset(sun, moon, i % 2) - offset(jpl_sun, jpl_moon, i % 2))])

errors = np.array(errors)
for title, table in ("New moons", errors[::2]), ("Full moons", errors[1::2]):
    print(title)
    for name, column in zip(("Sun (arcsec)", "Moon (arcsec)", "offset (km)"), table.T):
        print(f"  {name:14} rms {np.sqrt(np.mean(column ** 2)):.2f}   max {column.max():.2f}")
