// Small one-dimensional solvers. Times are in days, hence the default tolerance (~1 ms).

const TOL = 1e-8

/** Root of f in [a, b]; f(a) and f(b) must differ in sign. */
export function bisect(f, a, b, tol = TOL) {
  const rising = f(a) < 0
  while (b - a > tol) {
    const m = (a + b) / 2
    if (f(m) < 0 === rising) a = m
    else b = m
  }
  return (a + b) / 2
}

/** Minimum of a unimodal f in [a, b] by golden-section search. */
export function minimise(f, a, b, tol = TOL) {
  const g = (Math.sqrt(5) - 1) / 2
  let c = b - g * (b - a), d = a + g * (b - a)
  let fc = f(c), fd = f(d)
  while (b - a > tol) {
    if (fc < fd) {
      b = d; d = c; fd = fc
      c = b - g * (b - a); fc = f(c)
    } else {
      a = c; c = d; fc = fd
      d = a + g * (b - a); fd = f(d)
    }
  }
  return (a + b) / 2
}

/**
 * Interpolate a smooth vector function over [a, b] through Chebyshev nodes, so that an
 * expensive series is summed a dozen times per eclipse instead of thousands.
 */
export function chebyshev(f, a, b, n) {
  const mid = (a + b) / 2, half = (b - a) / 2
  const theta = Array.from({ length: n }, (_, k) => (Math.PI * (k + 0.5)) / n)
  const samples = theta.map((t) => f(mid + half * Math.cos(t)))
  const coeffs = samples[0].map((_, dim) => theta.map((_, j) =>
    (j ? 2 : 1) / n * samples.reduce((sum, v, k) => sum + v[dim] * Math.cos(j * theta[k]), 0)))
  return (t) => {
    const x = (t - mid) / half
    return coeffs.map((c) => {
      let b1 = 0, b2 = 0
      for (let j = n - 1; j > 0; j--) [b1, b2] = [2 * x * b1 - b2 + c[j], b1]
      return x * b1 - b2 + c[0]
    })
  }
}
