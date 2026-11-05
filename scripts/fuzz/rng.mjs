/**
 * A small seeded pseudo-random number generator for the shell-program fuzzer.
 *
 * Every program the fuzzer generates is a pure function of one integer seed,
 * so a failure found anywhere reproduces anywhere from that seed alone. The
 * algorithm is sfc32 (Chris Doty-Humphrey's Small Fast Counting generator),
 * seeded through splitmix32 so that neighbouring seeds (1, 2, 3, ...) start
 * from unrelated states. It is written out here rather than taken from a
 * dependency so that its output can never change under the seeds recorded in
 * a pull request or an issue.
 */

/** splitmix32: one 32-bit output per call, used only to spread a seed into sfc32's state. */
function splitmix32(state) {
  let s = state >>> 0;
  return () => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
}

/**
 * A seeded random source. `seed` is any non-negative integer below 2^32; the
 * same seed always yields the same sequence of draws.
 */
export class Rng {
  /** sfc32's four 32-bit state words. */
  #a;
  #b;
  #c;
  #d;

  constructor(seed) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
      throw new RangeError(`seed must be an integer in [0, 2^32); got ${String(seed)}`);
    }
    const mix = splitmix32(seed);
    this.#a = mix();
    this.#b = mix();
    this.#c = mix();
    this.#d = mix();
    // Discard the first outputs, which still correlate with the seed.
    for (let i = 0; i < 12; i++) this.next();
  }

  /** The next raw 32-bit unsigned output. */
  next() {
    const t = (((this.#a + this.#b) >>> 0) + this.#d) >>> 0;
    this.#d = (this.#d + 1) >>> 0;
    this.#a = this.#b ^ (this.#b >>> 9);
    this.#b = (this.#c + (this.#c << 3)) >>> 0;
    this.#c = ((this.#c << 21) | (this.#c >>> 11)) >>> 0;
    this.#c = (this.#c + t) >>> 0;
    return t;
  }

  /** A uniform integer in `[0, n)`. */
  int(n) {
    if (!Number.isInteger(n) || n <= 0) throw new RangeError(`int(n) needs n >= 1; got ${n}`);
    return Math.floor((this.next() / 0x100000000) * n);
  }

  /** A uniform integer in `[lo, hi]`. */
  range(lo, hi) {
    return lo + this.int(hi - lo + 1);
  }

  /** True with probability `p`. */
  chance(p) {
    return this.next() / 0x100000000 < p;
  }

  /** A uniformly chosen element of a non-empty array. */
  pick(items) {
    return items[this.int(items.length)];
  }

  /**
   * One entry of `table`, a list of `[weight, value]` pairs, chosen with
   * probability proportional to its weight. Zero-weight entries are never
   * chosen, which lets a caller switch alternatives off by context.
   */
  weighted(table) {
    let total = 0;
    for (const [weight] of table) total += weight;
    if (total <= 0) throw new RangeError('weighted() needs a positive total weight');
    let roll = (this.next() / 0x100000000) * total;
    for (const [weight, value] of table) {
      if (roll < weight) return value;
      roll -= weight;
    }
    return table[table.length - 1][1];
  }
}
