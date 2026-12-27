import assert from 'node:assert/strict';
import { FeistelPermutation } from '../services/feistelPermutation.ts';
import {
  encryptPayload,
  decryptPayload,
  deriveScatterSeed,
  analyzePassword,
  generatePassphrase,
  isHideXV2Envelope,
} from '../services/cryptoService.ts';
import {
  embedBytesInPixels,
  extractBytesFromPixels,
  extractLegacyV1Bytes,
  analyzeImageStego,
  calculateByteCapacity,
  buildChannelMap,
  renderDiffHeatmap,
} from '../services/steganographyService.ts';
import { createZipBytes, crc32 } from '../utils/zipUtils.ts';

async function testFeistelBijection() {
  const seed = await deriveScatterSeed('correct-horse-battery-staple');
  const testSizes = [1, 2, 3, 7, 16, 17, 100, 997, 4095, 4096, 4097];

  for (const n of testSizes) {
    const perm = new FeistelPermutation(n, seed);
    const seen = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const mapped = perm.map(i);
      assert.ok(mapped >= 0 && mapped < n, `Out of range for n=${n}: ${mapped}`);
      assert.equal(seen[mapped], 0, `Collision detected for n=${n} at ${mapped}`);
      seen[mapped] = 1;
    }
  }
  console.log('✓ Feistel permutation bijection verified across', testSizes.length, 'domain sizes');
}

async function testCryptoRoundtripAndTamper() {
  const repeatedText = 'HideX-Secret-Payload-Line\n'.repeat(120);
  const inputBytes = new TextEncoder().encode(repeatedText);

  const enc = await encryptPayload({
    bytes: inputBytes,
    fileName: 'vault-notes.md',
    mimeType: 'text/markdown',
    kind: 'text',
    password: 'StrongPassword!99',
    compress: true,
  });

  assert.equal(isHideXV2Envelope(enc.envelope), true, 'Expected HX2 envelope magic');
  assert.equal(enc.compressed, true, 'Expected repetitive text to compress');
  assert.ok(enc.storedSize < enc.originalSize * 0.25, 'Expected strong compression ratio');

  // Verify filename is NOT leaked in plaintext inside the envelope
  const envelopeStr = new TextDecoder('latin1').decode(enc.envelope);
  assert.equal(envelopeStr.includes('vault-notes.md'), false, 'Filename must be encrypted!');

  // Decrypt roundtrip
  const dec = await decryptPayload(enc.envelope, 'StrongPassword!99');
  assert.equal(dec.version, 2);
  assert.equal(dec.fileName, 'vault-notes.md');
  assert.equal(dec.mimeType, 'text/markdown');
  assert.equal(dec.kind, 'text');
  assert.equal(dec.compressed, true);
  assert.deepEqual(dec.bytes, inputBytes);

  // Wrong password must fail
  await assert.rejects(() => decryptPayload(enc.envelope, 'WrongPassword!99'));

  // Tampered header (AAD) must fail
  const tamperedHeader = enc.envelope.slice();
  tamperedHeader[4] ^= 0x01;
  await assert.rejects(() => decryptPayload(tamperedHeader, 'StrongPassword!99'));

  // Tampered ciphertext must fail
  const tamperedBody = enc.envelope.slice();
  tamperedBody[tamperedBody.length - 1] ^= 0xff;
  await assert.rejects(() => decryptPayload(tamperedBody, 'StrongPassword!99'));

  // Verify large (>128 KB) payload does NOT deadlock CompressionStream / DecompressionStream
  const largeIncompressible = new Uint8Array(150_000);
  for (let offset = 0; offset < largeIncompressible.length; offset += 65536) {
    crypto.getRandomValues(
      largeIncompressible.subarray(offset, Math.min(offset + 65536, largeIncompressible.length))
    );
  }
  const largeEnc = await encryptPayload({
    bytes: largeIncompressible,
    fileName: 'large-random.bin',
    mimeType: 'application/octet-stream',
    kind: 'file',
    password: 'LargePayloadKey!42',
    compress: true,
  });
  const largeDec = await decryptPayload(largeEnc.envelope, 'LargePayloadKey!42');
  assert.deepEqual(largeDec.bytes, largeIncompressible);

  // Verify large compressible text (>128 KB) compresses AND decompresses without deadlock
  const largeText = new TextEncoder().encode('HideX-Large-Compressible-Block-0123456789\n'.repeat(4000));
  const largeTextEnc = await encryptPayload({
    bytes: largeText,
    fileName: 'large-log.txt',
    mimeType: 'text/plain',
    kind: 'file',
    password: 'LargeTextKey!42',
    compress: true,
  });
  assert.equal(largeTextEnc.compressed, true, 'Expected large text to compress');
  const largeTextDec = await decryptPayload(largeTextEnc.envelope, 'LargeTextKey!42');
  assert.deepEqual(largeTextDec.bytes, largeText);

  // Verify already-compressed JPEG skips deflate gracefully and roundtrips cleanly
  const fakeJpg = new Uint8Array(41_000);
  crypto.getRandomValues(fakeJpg);
  const jpgEnc = await encryptPayload({
    bytes: fakeJpg,
    fileName: 'SECRET.jpg',
    mimeType: 'image/jpeg',
    kind: 'file',
    password: '12345',
    compress: true,
  });
  assert.equal(jpgEnc.compressed, false, 'Expected JPEG to skip deflate');
  const jpgDec = await decryptPayload(jpgEnc.envelope, '12345');
  assert.deepEqual(jpgDec.bytes, fakeJpg);
  assert.equal(jpgDec.fileName, 'SECRET.jpg');

  // Verify 0-byte empty file roundtrip works cleanly
  const emptyEnc = await encryptPayload({
    bytes: new Uint8Array(0),
    fileName: 'empty.txt',
    mimeType: 'text/plain',
    kind: 'file',
    password: 'EmptyFilePassword!1',
    compress: true,
  });
  const emptyDec = await decryptPayload(emptyEnc.envelope, 'EmptyFilePassword!1');
  assert.equal(emptyDec.bytes.byteLength, 0);
  assert.equal(emptyDec.fileName, 'empty.txt');

  console.log(
    `✓ Crypto v2 roundtrip, 0-byte file, filename privacy, compression (${enc.originalSize}B -> ${enc.storedSize}B), and AAD tamper detection passed`
  );
}

function makeTestImagePixels(width: number, height: number, withTransparency: boolean): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    pixels[o] = (i * 37) & 0xff;
    pixels[o + 1] = (i * 91 + 43) & 0xff;
    pixels[o + 2] = (i * 151 + 17) & 0xff;
    pixels[o + 3] = withTransparency && i % 5 === 0 ? 128 : 255;
  }
  return pixels;
}

async function testStegoModes() {
  const payload = new Uint8Array(256);
  crypto.getRandomValues(payload);
  const seed = await deriveScatterSeed('stego-key-test');

  const configs = [
    { bitsPerChannel: 1 as const, scatter: true, transparent: false },
    { bitsPerChannel: 2 as const, scatter: true, transparent: false },
    { bitsPerChannel: 1 as const, scatter: false, transparent: false },
    { bitsPerChannel: 2 as const, scatter: false, transparent: true },
    { bitsPerChannel: 1 as const, scatter: true, transparent: true },
  ];

  for (const cfg of configs) {
    const src = makeTestImagePixels(48, 48, cfg.transparent);
    const { pixels: stego, stats } = embedBytesInPixels(src, payload, {
      bitsPerChannel: cfg.bitsPerChannel,
      scatter: cfg.scatter,
      scatterSeed: seed,
    });

    // Verify transparent pixels were never modified
    if (cfg.transparent) {
      for (let i = 0; i < src.length; i += 4) {
        if (src[i + 3] !== 255) {
          assert.equal(stego[i], src[i], 'Transparent pixel R modified');
          assert.equal(stego[i + 1], src[i + 1], 'Transparent pixel G modified');
          assert.equal(stego[i + 2], src[i + 2], 'Transparent pixel B modified');
          assert.equal(stego[i + 3], src[i + 3], 'Transparent pixel A modified');
        }
      }
    }

    assert.ok(stats.psnr > 35, `Expected high PSNR, got ${stats.psnr}`);

    const extracted = extractBytesFromPixels(stego, seed);
    assert.ok(extracted !== null, 'Failed to extract payload');
    assert.equal(extracted.bitsPerChannel, cfg.bitsPerChannel);
    assert.equal(extracted.scatter, cfg.scatter);
    assert.deepEqual(extracted.payload, payload);

    // Wrong scatter seed should NOT match scattered frame
    if (cfg.scatter) {
      const wrongSeed = await deriveScatterSeed('wrong-key');
      const miss = extractBytesFromPixels(stego, wrongSeed);
      assert.equal(miss, null, 'Wrong scatter key should fail header check');
    }
  }

  console.log('✓ Stego roundtrip passed for all 5 mode/transparency combinations');
}

async function testAnalysisAndCapacity() {
  const pixels = makeTestImagePixels(64, 64, true);
  const map = buildChannelMap(pixels);
  assert.ok(map.transparentPixels > 0);
  const cap1 = calculateByteCapacity(map.usableChannels, 1);
  const cap2 = calculateByteCapacity(map.usableChannels, 2);
  assert.ok(cap2 > cap1 * 1.9, 'Expected 2-bit capacity to be ~2x 1-bit capacity');

  const analysis = analyzeImageStego(pixels, 64, 64);
  assert.equal(analysis.width, 64);
  assert.equal(analysis.height, 64);
  assert.ok(analysis.lsbByteEntropy >= 0 && analysis.lsbByteEntropy <= 8);
  assert.ok(analysis.chiSquareUniformity >= 0 && analysis.chiSquareUniformity <= 1);
  console.log('✓ Capacity & Inspector analysis verified');
}

function testLegacyV1Extractor() {
  const pixels = makeTestImagePixels(40, 40, false);
  // Realistic v1 header: salt(16) + iv(12) + fnLen(2)=10 + filename(10) + ciphertext(24)
  const fakePayload = new Uint8Array(64);
  for (let i = 0; i < fakePayload.length; i++) fakePayload[i] = i;
  fakePayload[28] = 0;
  fakePayload[29] = 10;

  let pIdx = 0;
  for (let i = 0; i < 32; i++) {
    if ((pIdx + 1) % 4 === 0) pIdx++;
    const bit = (fakePayload.length >>> (31 - i)) & 1;
    pixels[pIdx] = (pixels[pIdx] & ~1) | bit;
    pIdx++;
  }
  for (let i = 0; i < fakePayload.length; i++) {
    for (let j = 0; j < 8; j++) {
      if ((pIdx + 1) % 4 === 0) pIdx++;
      const bit = (fakePayload[i] >>> (7 - j)) & 1;
      pixels[pIdx] = (pixels[pIdx] & ~1) | bit;
      pIdx++;
    }
  }

  const extracted = extractLegacyV1Bytes(pixels);
  assert.deepEqual(extracted, fakePayload);

  // Verify fast-fail rejects absurd fnLen in v1 header without decoding garbage
  const badPixels = makeTestImagePixels(40, 40, false);
  const badLen = 128;
  let bIdx = 0;
  for (let i = 0; i < 32; i++) {
    if ((bIdx + 1) % 4 === 0) bIdx++;
    badPixels[bIdx] = (badPixels[bIdx] & ~1) | ((badLen >>> (31 - i)) & 1);
    bIdx++;
  }
  const badPayload = new Uint8Array(30);
  badPayload[28] = 0xff;
  badPayload[29] = 0xff; // invalid fnLen = 65535
  for (let i = 0; i < 30; i++) {
    for (let j = 0; j < 8; j++) {
      if ((bIdx + 1) % 4 === 0) bIdx++;
      badPixels[bIdx] = (badPixels[bIdx] & ~1) | ((badPayload[i] >>> (7 - j)) & 1);
      bIdx++;
    }
  }
  assert.equal(extractLegacyV1Bytes(badPixels), null, 'Expected legacy v1 fast-fail on invalid fnLen');

  // Verify diff heatmap distinguishes 1-bit channel deltas (emerald) from 2-bit channel deltas (amber)
  const orig = new Uint8ClampedArray([100, 100, 100, 255, 100, 100, 100, 255]);
  const mod = new Uint8ClampedArray([101, 101, 101, 255, 102, 100, 100, 255]);
  const diff = renderDiffHeatmap(orig, mod);
  assert.equal(diff[0], 16, 'Expected 3x1-bit pixel change to be emerald, not amber');
  assert.equal(diff[4], 245, 'Expected 2-bit single-channel change to be amber');

  console.log('✓ Legacy SecureImage v1 extractor (with fast-fail) & diff heatmap delta coloring verified');
}

function testZipAndPasswords() {
  // Known CRC-32 test vector for "123456789" is 0xCBF43926
  const check = crc32(new TextEncoder().encode('123456789'));
  assert.equal(check, 0xcbf43926, `Unexpected CRC32: 0x${check.toString(16)}`);

  const data = new TextEncoder().encode('Hello HideX ZIP!');
  const zip = createZipBytes([{ name: 'hello.txt', data }]);
  const dv = new DataView(zip.buffer);
  assert.equal(dv.getUint32(0, true), 0x04034b50, 'Local file header signature mismatch');
  assert.equal(dv.getUint32(zip.length - 22, true), 0x06054b50, 'EOCD signature mismatch');

  const phrase = generatePassphrase(5);
  const strength = analyzePassword(phrase);
  assert.ok(strength.score >= 3, `Expected generated passphrase to be strong, got ${strength.score} (${phrase})`);
  assert.equal(analyzePassword('1234').score, 0);

  console.log(`✓ Pure-TS ZIP (CRC-32 valid) & passphrase generator ("${phrase}", ${strength.entropyBits} bits) verified`);
}

(async () => {
  await testFeistelBijection();
  await testCryptoRoundtripAndTamper();
  await testStegoModes();
  await testAnalysisAndCapacity();
  testLegacyV1Extractor();
  testZipAndPasswords();
  console.log('\nAll HideX core engine tests passed!');
})();
