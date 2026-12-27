/**
 * HideX Pure Pixel Steganography Engine
 *
 * Works identically in Web Workers, browsers, and Node.js unit tests (no DOM required).
 *
 * Optimizations & upgrades over legacy SecureImage v1:
 *  - Password-keyed O(1)-memory Feistel permutation (deniable scatter embedding)
 *  - Configurable bit depth: 1-bit LSB (maximum stealth) or 2-bit LSB (2x capacity)
 *  - Automatic mode detection on extraction (1b/2b x scatter/sequential + v1 legacy)
 *  - Safe alpha handling: skips pixels with alpha < 255 to avoid browser
 *    premultiplied-alpha corruption of RGB channels
 *  - Fixed unsigned 32-bit length decoding (>>> 0)
 *  - Real forensic metrics: MSE, PSNR (dB), modified channels %, LSB entropy, chi-square
 *  - Bit-plane visualizer and amplified diff heatmap generators
 */

import { FeistelPermutation } from './feistelPermutation.ts';

export type BitsPerChannel = 1 | 2;

export const STEGO_FRAME_MAGIC = new Uint8Array([0x48, 0x58, 0x32]); // "HX2"
export const STEGO_FRAME_HEADER_BYTES = 8; // magic(3) + mode(1) + length(4)

const MODE_SEQ_1B = 0x11;
const MODE_SEQ_2B = 0x12;
const MODE_SCATTER_1B = 0x21;
const MODE_SCATTER_2B = 0x22;

export interface ChannelMap {
  totalPixels: number;
  opaquePixels: number;
  transparentPixels: number;
  usableChannels: number;
  /**
   * When null, every pixel is opaque so channel index `ch` maps in O(1):
   *   pixelByteOffset = Math.floor(ch / 3) * 4 + (ch % 3)
   * Otherwise, holds the starting RGBA byte offset of each opaque pixel.
   */
  opaquePixelOffsets: Uint32Array | null;
}

export interface EmbedOptions {
  bitsPerChannel: BitsPerChannel;
  scatter: boolean;
  scatterSeed?: Uint32Array;
}

export interface EmbedStats {
  mse: number;
  psnr: number;
  channelsModified: number;
  channelsUsed: number;
  usableChannels: number;
  capacityBytes: number;
  frameBytes: number;
  usedRatio: number;
  bitsPerChannel: BitsPerChannel;
  scatter: boolean;
  elapsedMs: number;
}

export interface ExtractResult {
  payload: Uint8Array;
  version: 1 | 2;
  bitsPerChannel: BitsPerChannel;
  scatter: boolean;
  elapsedMs: number;
}

export interface ImageStegoAnalysis {
  width: number;
  height: number;
  totalPixels: number;
  opaquePixels: number;
  transparentPixels: number;
  usableChannels: number;
  capacity1BitBytes: number;
  capacity2BitBytes: number;
  lsbOnesRatio: number;
  lsbBalance: { r: number; g: number; b: number };
  lsbByteEntropy: number; // 0..8 bits
  chiSquareUniformity: number; // 0..1 (1 = perfectly uniform pairs)
  assessment: 'natural' | 'elevated' | 'dense';
}

export function buildChannelMap(pixels: Uint8ClampedArray): ChannelMap {
  const totalPixels = pixels.length >>> 2;
  let transparentPixels = 0;

  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] !== 255) {
      transparentPixels++;
    }
  }

  if (transparentPixels === 0) {
    return {
      totalPixels,
      opaquePixels: totalPixels,
      transparentPixels: 0,
      usableChannels: totalPixels * 3,
      opaquePixelOffsets: null,
    };
  }

  const opaquePixels = totalPixels - transparentPixels;
  const opaquePixelOffsets = new Uint32Array(opaquePixels);
  let writeIdx = 0;
  for (let p = 0; p < totalPixels; p++) {
    const byteOffset = p << 2;
    if (pixels[byteOffset + 3] === 255) {
      opaquePixelOffsets[writeIdx++] = byteOffset;
    }
  }

  return {
    totalPixels,
    opaquePixels,
    transparentPixels,
    usableChannels: opaquePixels * 3,
    opaquePixelOffsets,
  };
}

export function calculateByteCapacity(usableChannels: number, bitsPerChannel: BitsPerChannel): number {
  const totalBits = usableChannels * bitsPerChannel;
  const totalBytes = Math.floor(totalBits / 8);
  return Math.max(0, totalBytes - STEGO_FRAME_HEADER_BYTES);
}

function channelToPixelOffset(channelIdx: number, opaquePixelOffsets: Uint32Array | null): number {
  const pixelIdx = Math.floor(channelIdx / 3);
  const component = channelIdx - pixelIdx * 3; // 0=R, 1=G, 2=B
  if (opaquePixelOffsets === null) {
    return (pixelIdx << 2) + component;
  }
  return opaquePixelOffsets[pixelIdx] + component;
}

function encodeFrame(payload: Uint8Array, bitsPerChannel: BitsPerChannel, scatter: boolean): Uint8Array {
  const frame = new Uint8Array(STEGO_FRAME_HEADER_BYTES + payload.byteLength);
  frame.set(STEGO_FRAME_MAGIC, 0);
  frame[3] = scatter
    ? bitsPerChannel === 2
      ? MODE_SCATTER_2B
      : MODE_SCATTER_1B
    : bitsPerChannel === 2
      ? MODE_SEQ_2B
      : MODE_SEQ_1B;

  const view = new DataView(frame.buffer);
  view.setUint32(4, payload.byteLength, false);
  frame.set(payload, STEGO_FRAME_HEADER_BYTES);
  return frame;
}

export function embedBytesInPixels(
  sourcePixels: Uint8ClampedArray,
  payload: Uint8Array,
  options: EmbedOptions,
  onProgress?: (progress: number) => void
): { pixels: Uint8ClampedArray; stats: EmbedStats } {
  const startTime = performance.now();
  const { bitsPerChannel, scatter, scatterSeed } = options;

  if (scatter && !scatterSeed) {
    throw new Error('Scatter seed is required for keyed scatter embedding.');
  }

  const pixels = new Uint8ClampedArray(sourcePixels);
  const channelMap = buildChannelMap(pixels);
  const capacityBytes = calculateByteCapacity(channelMap.usableChannels, bitsPerChannel);

  if (payload.byteLength > capacityBytes) {
    throw new Error(
      `Cover image too small. Need ${payload.byteLength} bytes, available ${capacityBytes} bytes (${bitsPerChannel}-bit mode).`
    );
  }

  const frame = encodeFrame(payload, bitsPerChannel, scatter);
  const slotsPerByte = bitsPerChannel === 2 ? 4 : 8;
  const channelsUsed = frame.length * slotsPerByte;
  const mask = bitsPerChannel === 2 ? 0x03 : 0x01;
  const clearMask = (~mask) & 0xff;
  const shiftStep = bitsPerChannel;

  const perm = scatter ? new FeistelPermutation(channelMap.usableChannels, scatterSeed!) : null;
  const opaqueOffsets = channelMap.opaquePixelOffsets;

  let slot = 0;
  let squaredErrorSum = 0;
  let channelsModified = 0;

  const progressInterval = Math.max(2048, Math.floor(frame.length / 40));

  for (let i = 0; i < frame.length; i++) {
    const byte = frame[i];
    for (let shift = 8 - shiftStep; shift >= 0; shift -= shiftStep) {
      const bits = (byte >>> shift) & mask;
      const mappedCh = perm ? perm.map(slot) : slot;
      const pixelOffset = channelToPixelOffset(mappedCh, opaqueOffsets);

      const oldVal = pixels[pixelOffset];
      const newVal = (oldVal & clearMask) | bits;
      if (newVal !== oldVal) {
        const diff = newVal - oldVal;
        squaredErrorSum += diff * diff;
        channelsModified++;
        pixels[pixelOffset] = newVal;
      }
      slot++;
    }

    if (onProgress && i % progressInterval === 0) {
      onProgress(i / frame.length);
    }
  }

  onProgress?.(1);

  const totalRgbComponents = channelMap.totalPixels * 3;
  const mse = totalRgbComponents > 0 ? squaredErrorSum / totalRgbComponents : 0;
  const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);

  return {
    pixels,
    stats: {
      mse,
      psnr,
      channelsModified,
      channelsUsed,
      usableChannels: channelMap.usableChannels,
      capacityBytes,
      frameBytes: frame.length,
      usedRatio: capacityBytes > 0 ? payload.byteLength / capacityBytes : 1,
      bitsPerChannel,
      scatter,
      elapsedMs: Math.round(performance.now() - startTime),
    },
  };
}

function readBytesFromChannelStream(
  pixels: Uint8ClampedArray,
  opaqueOffsets: Uint32Array | null,
  perm: FeistelPermutation | null,
  bitsPerChannel: BitsPerChannel,
  startByte: number,
  byteCount: number,
  onProgress?: (progress: number) => void
): Uint8Array {
  const out = new Uint8Array(byteCount);
  const slotsPerByte = bitsPerChannel === 2 ? 4 : 8;
  const mask = bitsPerChannel === 2 ? 0x03 : 0x01;
  const shiftStep = bitsPerChannel;

  let slot = startByte * slotsPerByte;
  const progressInterval = Math.max(2048, Math.floor(byteCount / 40));

  for (let i = 0; i < byteCount; i++) {
    let byte = 0;
    for (let k = 0; k < slotsPerByte; k++) {
      const mappedCh = perm ? perm.map(slot) : slot;
      const pixelOffset = channelToPixelOffset(mappedCh, opaqueOffsets);
      byte = (byte << shiftStep) | (pixels[pixelOffset] & mask);
      slot++;
    }
    out[i] = byte;

    if (onProgress && i % progressInterval === 0) {
      onProgress(i / byteCount);
    }
  }

  return out;
}

export function extractBytesFromPixels(
  pixels: Uint8ClampedArray,
  scatterSeed: Uint32Array | null,
  onProgress?: (progress: number) => void
): ExtractResult | null {
  const startTime = performance.now();
  const channelMap = buildChannelMap(pixels);

  if (channelMap.usableChannels < STEGO_FRAME_HEADER_BYTES * 8) {
    return null;
  }

  const candidates: Array<{ bitsPerChannel: BitsPerChannel; scatter: boolean; expectedMode: number }> = [
    ...(scatterSeed
      ? [
          { bitsPerChannel: 1 as BitsPerChannel, scatter: true, expectedMode: MODE_SCATTER_1B },
          { bitsPerChannel: 2 as BitsPerChannel, scatter: true, expectedMode: MODE_SCATTER_2B },
        ]
      : []),
    { bitsPerChannel: 1, scatter: false, expectedMode: MODE_SEQ_1B },
    { bitsPerChannel: 2, scatter: false, expectedMode: MODE_SEQ_2B },
  ];

  for (const candidate of candidates) {
    const perm =
      candidate.scatter && scatterSeed
        ? new FeistelPermutation(channelMap.usableChannels, scatterSeed)
        : null;

    const header = readBytesFromChannelStream(
      pixels,
      channelMap.opaquePixelOffsets,
      perm,
      candidate.bitsPerChannel,
      0,
      STEGO_FRAME_HEADER_BYTES
    );

    if (
      header[0] === STEGO_FRAME_MAGIC[0] &&
      header[1] === STEGO_FRAME_MAGIC[1] &&
      header[2] === STEGO_FRAME_MAGIC[2] &&
      header[3] === candidate.expectedMode
    ) {
      const view = new DataView(header.buffer);
      const payloadLength = view.getUint32(4, false);
      const maxCap = calculateByteCapacity(channelMap.usableChannels, candidate.bitsPerChannel);

      if (payloadLength > 0 && payloadLength <= maxCap) {
        const payload = readBytesFromChannelStream(
          pixels,
          channelMap.opaquePixelOffsets,
          perm,
          candidate.bitsPerChannel,
          STEGO_FRAME_HEADER_BYTES,
          payloadLength,
          onProgress
        );
        onProgress?.(1);
        return {
          payload,
          version: 2,
          bitsPerChannel: candidate.bitsPerChannel,
          scatter: candidate.scatter,
          elapsedMs: Math.round(performance.now() - startTime),
        };
      }
    }
  }

  return null;
}

/**
 * Legacy SecureImage v1 extractor (sequential 1-bit RGB, 32-bit unsigned length prefix).
 * Used as fallback so existing SecureImage PNGs still unlock seamlessly inside HideX.
 */
export function extractLegacyV1Bytes(pixels: Uint8ClampedArray): Uint8Array | null {
  const totalPixels = pixels.length >>> 2;
  const totalRgb = totalPixels * 3;
  if (totalRgb < 32 + 32 * 8) return null;

  let pixelIdx = 0;
  let dataLength = 0;

  for (let i = 0; i < 32; i++) {
    if ((pixelIdx + 1) % 4 === 0) pixelIdx++;
    if (pixelIdx >= pixels.length) return null;
    dataLength = ((dataLength << 1) | (pixels[pixelIdx] & 1)) >>> 0;
    pixelIdx++;
  }

  const maxBytes = Math.floor((totalRgb - 32) / 8);
  if (dataLength < 46 || dataLength > maxBytes) return null;

  // Fast-fail: peek the first 30 bytes (salt 16 + iv 12 + fnLen 2) and validate
  // filename length before extracting a potentially huge random buffer.
  const peek = new Uint8Array(30);
  let peekIdx = pixelIdx;
  for (let i = 0; i < 30; i++) {
    let byte = 0;
    for (let j = 0; j < 8; j++) {
      if ((peekIdx + 1) % 4 === 0) peekIdx++;
      if (peekIdx >= pixels.length) return null;
      byte = (byte << 1) | (pixels[peekIdx] & 1);
      peekIdx++;
    }
    peek[i] = byte;
  }
  const fnLen = (peek[28] << 8) | peek[29];
  if (fnLen === 0 || fnLen > 512 || 30 + fnLen + 16 > dataLength) {
    return null;
  }

  const out = new Uint8Array(dataLength);
  out.set(peek, 0);
  pixelIdx = peekIdx;
  for (let i = 30; i < dataLength; i++) {
    let byte = 0;
    for (let j = 0; j < 8; j++) {
      if ((pixelIdx + 1) % 4 === 0) pixelIdx++;
      if (pixelIdx >= pixels.length) return null;
      byte = (byte << 1) | (pixels[pixelIdx] & 1);
      pixelIdx++;
    }
    out[i] = byte;
  }

  return out;
}

/**
 * Computes statistical steganography indicators for the HideX Inspector.
 */
export function analyzeImageStego(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): ImageStegoAnalysis {
  const channelMap = buildChannelMap(pixels);
  const counts = new Uint32Array(256); // LSB byte histogram (sampled)
  const pairEven = new Uint32Array(128);
  const pairOdd = new Uint32Array(128);

  let rOnes = 0;
  let gOnes = 0;
  let bOnes = 0;
  let sampledRgb = 0;
  let byteAcc = 0;
  let bitCount = 0;
  let byteSamples = 0;

  const step = channelMap.totalPixels > 250_000 ? Math.ceil(channelMap.totalPixels / 250_000) : 1;

  for (let p = 0; p < channelMap.totalPixels; p += step) {
    const o = p << 2;
    if (pixels[o + 3] !== 255) continue;

    const r = pixels[o];
    const g = pixels[o + 1];
    const b = pixels[o + 2];

    const rl = r & 1;
    const gl = g & 1;
    const bl = b & 1;
    rOnes += rl;
    gOnes += gl;
    bOnes += bl;
    sampledRgb++;

    // Pair-of-Values histogram for chi-square uniformity check
    if ((r & 1) === 0) pairEven[r >>> 1]++;
    else pairOdd[r >>> 1]++;
    if ((g & 1) === 0) pairEven[g >>> 1]++;
    else pairOdd[g >>> 1]++;
    if ((b & 1) === 0) pairEven[b >>> 1]++;
    else pairOdd[b >>> 1]++;

    // Pack LSB stream into bytes to measure Shannon entropy
    for (const bit of [rl, gl, bl]) {
      byteAcc = (byteAcc << 1) | bit;
      bitCount++;
      if (bitCount === 8) {
        counts[byteAcc]++;
        byteSamples++;
        byteAcc = 0;
        bitCount = 0;
      }
    }
  }

  let lsbByteEntropy = 0;
  if (byteSamples > 0) {
    for (let i = 0; i < 256; i++) {
      if (counts[i] > 0) {
        const prob = counts[i] / byteSamples;
        lsbByteEntropy -= prob * Math.log2(prob);
      }
    }
  }

  // Normalized PoV equality score (0..1, higher means pairs are closer to 50/50)
  let pairDiffSum = 0;
  let pairTotal = 0;
  for (let i = 0; i < 128; i++) {
    const total = pairEven[i] + pairOdd[i];
    if (total >= 10) {
      pairDiffSum += Math.abs(pairEven[i] - pairOdd[i]);
      pairTotal += total;
    }
  }
  const chiSquareUniformity = pairTotal > 0 ? Math.max(0, 1 - pairDiffSum / pairTotal) : 0;

  const lsbOnesRatio = sampledRgb > 0 ? (rOnes + gOnes + bOnes) / (sampledRgb * 3) : 0;
  const deviationFromHalf = Math.abs(lsbOnesRatio - 0.5);

  let assessment: 'natural' | 'elevated' | 'dense' = 'natural';
  if (lsbByteEntropy > 7.92 && chiSquareUniformity > 0.94 && deviationFromHalf < 0.015) {
    assessment = 'dense';
  } else if (lsbByteEntropy > 7.5 && chiSquareUniformity > 0.86) {
    assessment = 'elevated';
  }

  return {
    width,
    height,
    totalPixels: channelMap.totalPixels,
    opaquePixels: channelMap.opaquePixels,
    transparentPixels: channelMap.transparentPixels,
    usableChannels: channelMap.usableChannels,
    capacity1BitBytes: calculateByteCapacity(channelMap.usableChannels, 1),
    capacity2BitBytes: calculateByteCapacity(channelMap.usableChannels, 2),
    lsbOnesRatio,
    lsbBalance: {
      r: sampledRgb > 0 ? rOnes / sampledRgb : 0,
      g: sampledRgb > 0 ? gOnes / sampledRgb : 0,
      b: sampledRgb > 0 ? bOnes / sampledRgb : 0,
    },
    lsbByteEntropy,
    chiSquareUniformity,
    assessment,
  };
}

/**
 * Generates an RGBA visualization of the image's Least Significant Bit plane.
 */
export function renderBitPlane(
  pixels: Uint8ClampedArray,
  mode: 'all' | 'r' | 'g' | 'b'
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(pixels.length);
  for (let i = 0; i < pixels.length; i += 4) {
    const r = (pixels[i] & 1) * 255;
    const g = (pixels[i + 1] & 1) * 255;
    const b = (pixels[i + 2] & 1) * 255;
    if (mode === 'all') {
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
    } else if (mode === 'r') {
      out[i] = r;
      out[i + 1] = 0;
      out[i + 2] = 0;
    } else if (mode === 'g') {
      out[i] = 0;
      out[i + 1] = g;
      out[i + 2] = 0;
    } else {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = b;
    }
    out[i + 3] = 255;
  }
  return out;
}

/**
 * Generates a high-contrast diff heatmap comparing original and stego pixels.
 */
export function renderDiffHeatmap(
  originalPixels: Uint8ClampedArray,
  stegoPixels: Uint8ClampedArray
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(originalPixels.length);
  for (let i = 0; i < originalPixels.length; i += 4) {
    const dr = Math.abs(stegoPixels[i] - originalPixels[i]);
    const dg = Math.abs(stegoPixels[i + 1] - originalPixels[i + 1]);
    const db = Math.abs(stegoPixels[i + 2] - originalPixels[i + 2]);
    const diff = dr + dg + db;

    if (diff === 0) {
      // Dimmed grayscale original for spatial reference
      const lum = Math.round((originalPixels[i] * 0.299 + originalPixels[i + 1] * 0.587 + originalPixels[i + 2] * 0.114) * 0.18);
      out[i] = lum;
      out[i + 1] = lum;
      out[i + 2] = lum + 3;
      out[i + 3] = 255;
    } else {
      // Bright emerald (1-bit delta) vs amber (2-bit+ delta per channel)
      const maxChanDiff = Math.max(dr, dg, db);
      const intense = maxChanDiff >= 2;
      out[i] = intense ? 245 : 16;
      out[i + 1] = intense ? 158 : 235;
      out[i + 2] = intense ? 11 : 160;
      out[i + 3] = 255;
    }
  }
  return out;
}
