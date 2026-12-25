"""Compare the ephemeris with JPL's DE440 at every new moon from 1900 to 2100.

    pip install skyfield naif-de440     # DE440 is a 114 MB download
    python tools/compare-de440.py

Positions are compared in Earth-fixed axes, so precession, nutation and sidereal time are
checked along with the series. The last line is the one that matters for eclipses: how far
the shadow axis is displaced where it passes the Earth.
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
for (let k = -1237; k < 1249; k++) {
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


def axis_foot(sun, moon):
    """Point of the shadow axis nearest the Earth's centre."""
    axis = (moon - sun) / np.linalg.norm(moon - sun)
    return moon - axis * np.dot(moon, axis)


rows = np.array(json.loads(subprocess.check_output(
    ["node", "--input-type=module", "-e", OURS], cwd=ROOT)))
kernel = load_file(str(de440))
errors = []
for tt, dt, *vectors in rows:
    sun, moon = np.array(vectors[:3]), np.array(vectors[3:])
    earth = kernel["earth"].at(load.timescale(delta_t=dt).tt_jd(tt))
    jpl_sun, jpl_moon = (
        earth.observe(kernel[body]).apparent().frame_xyz(itrs).km for body in ("sun", "moon"))
    errors.append([
        angle(sun, jpl_sun), angle(moon, jpl_moon),
        np.linalg.norm(axis_foot(sun, moon) - axis_foot(jpl_sun, jpl_moon))])

for name, column in zip(("Sun (arcsec)", "Moon (arcsec)", "shadow axis (km)"), np.array(errors).T):
    print(f"{name:18} rms {np.sqrt(np.mean(column ** 2)):.2f}   max {column.max():.2f}")
