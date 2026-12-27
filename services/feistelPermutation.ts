/**
 * HideX O(1)-memory bijective permutation over [0, n)
 * using a 4-round balanced Feistel network with cycle-walking.
 *
 * Guarantees every slot index is visited exactly once with zero
 * collisions and zero large index-array allocations.
 */

export class FeistelPermutation {
  private readonly n: number;
  private readonly halfBits: number;
  private readonly mask: number;
  private readonly roundKeys: Uint32Array;

  constructor(n: number, seed: Uint32Array) {
    if (!Number.isInteger(n) || n <= 0) {
      throw new RangeError(`Permutation domain size must be a positive integer, got ${n}`);
    }
    this.n = n;

    // Smallest even bit-width such that 2^(2*halfBits) >= n
    const totalBits = n <= 1 ? 2 : Math.max(2, Math.ceil(Math.log2(n)));
    this.halfBits = Math.ceil(totalBits / 2);
    this.mask = (1 << this.halfBits) - 1;

    // Derive 4 round keys from the 128-bit seed (fallback mixing if shorter)
    this.roundKeys = new Uint32Array(4);
    const s0 = seed[0] >>> 0;
    const s1 = (seed[1] ?? (s0 ^ 0x9e3779b9)) >>> 0;
    const s2 = (seed[2] ?? (s1 ^ 0x85ebca6b)) >>> 0;
    const s3 = (seed[3] ?? (s2 ^ 0xc2b2ae35)) >>> 0;

    this.roundKeys[0] = this.mix(s0 ^ 0x243f6a88);
    this.roundKeys[1] = this.mix(s1 ^ 0x85a308d3);
    this.roundKeys[2] = this.mix(s2 ^ 0x13198a2e);
    this.roundKeys[3] = this.mix(s3 ^ 0x03707344);
  }

  private mix(v: number): number {
    let x = v >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
    return (x ^ (x >>> 16)) >>> 0;
  }

  private roundFn(r: number, key: number): number {
    let x = (r ^ key) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
    return ((x ^ (x >>> 16)) >>> 0) & this.mask;
  }

  private feistel(x: number): number {
    let left = (x >>> this.halfBits) & this.mask;
    let right = x & this.mask;

    const k0 = this.roundKeys[0];
    const k1 = this.roundKeys[1];
    const k2 = this.roundKeys[2];
    const k3 = this.roundKeys[3];

    let nextRight = (left ^ this.roundFn(right, k0)) & this.mask;
    left = right;
    right = nextRight;

    nextRight = (left ^ this.roundFn(right, k1)) & this.mask;
    left = right;
    right = nextRight;

    nextRight = (left ^ this.roundFn(right, k2)) & this.mask;
    left = right;
    right = nextRight;

    nextRight = (left ^ this.roundFn(right, k3)) & this.mask;
    left = right;
    right = nextRight;

    return ((left << this.halfBits) | right) >>> 0;
  }

  /**
   * Maps sequential index i in [0, n) to a unique pseudo-random index in [0, n).
   */
  public map(i: number): number {
    if (this.n === 1) return 0;
    let x = this.feistel(i >>> 0);
    while (x >= this.n) {
      x = this.feistel(x);
    }
    return x;
  }
}
