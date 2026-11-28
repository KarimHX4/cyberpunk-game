// Générateur pseudo-aléatoire déterministe : une même graine donne toujours la même ville.
import { lerp } from './util.js';

export class RNG {
  constructor(seed) {
    this.a = seed >>> 0;
  }
  next() {
    let a = (this.a = (this.a + 0x6d2b79f5) | 0);
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) {
    return a + (b - a) * this.next();
  }
  int(a, b) {
    return Math.floor(this.range(a, b + 1));
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p) {
    return this.next() < p;
  }
  weighted(table) {
    let total = 0;
    for (const k in table) total += table[k];
    let r = this.next() * total;
    for (const k in table) {
      r -= table[k];
      if (r <= 0) return k;
    }
    return Object.keys(table)[0];
  }
}

export class Noise2 {
  constructor(rng, n = 16) {
    this.n = n;
    this.v = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) this.v[i] = rng.next();
  }
  g(i, j) {
    const n = this.n;
    return this.v[(((j % n) + n) % n) * n + (((i % n) + n) % n)];
  }
  at(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    return lerp(lerp(this.g(xi, yi), this.g(xi + 1, yi), fx), lerp(this.g(xi, yi + 1), this.g(xi + 1, yi + 1), fx), fy);
  }
}
