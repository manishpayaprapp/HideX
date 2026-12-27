/**
 * HideX v2 Cryptographic Engine
 *
 * Security upgrades over legacy SecureImage v1:
 *  - Encrypts filename, MIME type, content kind, AND payload bytes inside AES-256-GCM
 *  - Uses PBKDF2-HMAC-SHA256 with 600,000 iterations (OWASP recommendation)
 *  - Binds the 34-byte header (magic, version, flags, KDF, salt, IV) as GCM AAD
 *  - Marks derived CryptoKey as non-extractable
 *  - Optional native DEFLATE-raw compression before encryption
 *  - Domain-separated SHA-256 scatter seed for keyed Feistel steganography
 *  - Backward-compatible decryption for legacy SecureImage v1 payloads
 */

const MAGIC = new Uint8Array([0x48, 0x58, 0x32]); // "HX2"
const VERSION = 0x02;
const FLAG_COMPRESSED = 0x01;
const KDF_PBKDF2_SHA256_600K = 0x01;

const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const KEY_LENGTH = 256;
const PBKDF2_ITERATIONS_V2 = 600_000;
const PBKDF2_ITERATIONS_V1 = 100_000;

export const HIDEX_V2_HEADER_LENGTH = 3 + 1 + 1 + 1 + SALT_LENGTH + IV_LENGTH; // 34 bytes
export const HIDEX_V2_GCM_TAG_LENGTH = 16;
export const HIDEX_V2_BASE_OVERHEAD = HIDEX_V2_HEADER_LENGTH + HIDEX_V2_GCM_TAG_LENGTH + 4; // + fnLen(2) + mimeLen(1) + kind(1)

export type ContentKind = 'file' | 'text';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface EncryptInput {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  kind: ContentKind;
  password: string;
  compress: boolean;
}

export interface EncryptResult {
  envelope: Uint8Array;
  originalSize: number;
  storedSize: number;
  compressed: boolean;
  compressionRatio: number; // storedSize / originalSize
  iterations: number;
}

export interface DecryptResult {
  bytes: Uint8Array;
  fileName: string;
  mimeType: string;
  kind: ContentKind;
  compressed: boolean;
  originalSize: number;
  version: 1 | 2;
  iterations: number;
  sha256: string;
}

function getSubtle(): SubtleCrypto {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    const loc =
      typeof globalThis.location !== 'undefined' ? globalThis.location.origin : 'this origin';
    const secureHint =
      typeof globalThis.isSecureContext !== 'undefined' && !globalThis.isSecureContext
        ? ` (${loc} is not a secure context — open HideX via http://localhost or https://)`
        : '';
    throw new Error(`Web Crypto API is unavailable in this environment${secureHint}.`);
  }
  return cryptoApi.subtle;
}

async function deriveKey(
  password: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    textEncoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: KEY_LENGTH },
    false, // Non-extractable key
    usage
  );
}

/**
 * Derives a 128-bit domain-separated seed for the keyed Feistel permutation.
 * Note: This does NOT replace PBKDF2 for encryption; it only disperses bits
 * across the image so payloads are indistinguishable without the password.
 */
export async function deriveScatterSeed(password: string): Promise<Uint32Array> {
  const subtle = getSubtle();
  const digest = await subtle.digest(
    'SHA-256',
    textEncoder.encode(`HideX::v2::scatter::${password}`)
  );
  const view = new DataView(digest);
  return new Uint32Array([
    view.getUint32(0, false),
    view.getUint32(4, false),
    view.getUint32(8, false),
    view.getUint32(12, false),
  ]);
}

export async function sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const subtle = getSubtle();
  const buffer = data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await subtle.digest('SHA-256', buffer as BufferSource);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function deflateRaw(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    // Start consuming the readable side BEFORE writing to prevent backpressure deadlocks
    // on payloads larger than the stream's internal buffer (e.g. >16-32 KB in Chromium).
    const readPromise = new Response(cs.readable).arrayBuffer();
    const writer = cs.writable.getWriter();
    const writePromise = (async () => {
      await writer.write(input as BufferSource);
      await writer.close();
    })();
    const [out] = await Promise.all([readPromise, writePromise]);
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

export async function inflateRaw(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support native DEFLATE decompression.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const readPromise = new Response(ds.readable).arrayBuffer();
  const writer = ds.writable.getWriter();
  const writePromise = (async () => {
    await writer.write(input as BufferSource);
    await writer.close();
  })();
  const [out] = await Promise.all([readPromise, writePromise]);
  return new Uint8Array(out);
}

/** Skip wasting time compressing already-compressed binary formats. */
function isIncompressibleMime(mimeType: string, fileName: string): boolean {
  const lowerMime = mimeType.toLowerCase();
  if (
    lowerMime.startsWith('image/jpeg') ||
    lowerMime.startsWith('image/png') ||
    lowerMime.startsWith('image/webp') ||
    lowerMime.startsWith('image/gif') ||
    lowerMime.startsWith('video/') ||
    lowerMime.startsWith('audio/mpeg') ||
    lowerMime.startsWith('audio/aac') ||
    lowerMime.startsWith('audio/ogg') ||
    lowerMime === 'application/zip' ||
    lowerMime === 'application/gzip' ||
    lowerMime === 'application/x-7z-compressed' ||
    lowerMime === 'application/x-rar-compressed'
  ) {
    return true;
  }
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'mov', 'mkv', 'webm', 'mp3', 'm4a', 'ogg', 'zip', 'gz', 'bz2', '7z', 'rar', 'xz'].includes(ext);
}

export async function encryptPayload(
  input: EncryptInput,
  onStage?: (stage: 'compress' | 'derive' | 'encrypt') => void
): Promise<EncryptResult> {
  const subtle = getSubtle();
  const originalSize = input.bytes.byteLength;

  // Attempt native DEFLATE-raw compression only when requested, beneficial, and compressible
  let payloadToStore = input.bytes;
  let compressed = false;
  if (
    input.compress &&
    originalSize >= 64 &&
    !isIncompressibleMime(input.mimeType, input.fileName)
  ) {
    onStage?.('compress');
    const deflated = await deflateRaw(input.bytes);
    if (deflated && deflated.byteLength < originalSize - 16) {
      payloadToStore = deflated;
      compressed = true;
    }
  }

  const fileNameBytes = textEncoder.encode(input.fileName || 'secret.bin');
  if (fileNameBytes.length > 65535) {
    throw new Error('Filename is too long (maximum 65535 UTF-8 bytes).');
  }

  const safeMime = (input.mimeType || 'application/octet-stream').slice(0, 255);
  const mimeBytes = textEncoder.encode(safeMime).slice(0, 255);

  // Inner plaintext: [fnLen(2) | fnBytes | mimeLen(1) | mimeBytes | kind(1) | payloadBytes]
  const innerLength = 2 + fileNameBytes.length + 1 + mimeBytes.length + 1 + payloadToStore.byteLength;
  const inner = new Uint8Array(innerLength);
  const innerView = new DataView(inner.buffer);
  let pos = 0;

  innerView.setUint16(pos, fileNameBytes.length, false);
  pos += 2;
  inner.set(fileNameBytes, pos);
  pos += fileNameBytes.length;

  inner[pos++] = mimeBytes.length;
  inner.set(mimeBytes, pos);
  pos += mimeBytes.length;

  inner[pos++] = input.kind === 'text' ? 1 : 0;
  inner.set(payloadToStore, pos);

  // Build authenticated header (used as GCM AAD)
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const flags = compressed ? FLAG_COMPRESSED : 0;

  const header = new Uint8Array(HIDEX_V2_HEADER_LENGTH);
  header.set(MAGIC, 0);
  header[3] = VERSION;
  header[4] = flags;
  header[5] = KDF_PBKDF2_SHA256_600K;
  header.set(salt, 6);
  header.set(iv, 6 + SALT_LENGTH);

  onStage?.('derive');
  const key = await deriveKey(input.password, salt, PBKDF2_ITERATIONS_V2, ['encrypt']);

  onStage?.('encrypt');
  const ciphertextBuf = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: header as BufferSource,
    },
    key,
    inner as BufferSource
  );

  const ciphertext = new Uint8Array(ciphertextBuf);
  const envelope = new Uint8Array(header.length + ciphertext.length);
  envelope.set(header, 0);
  envelope.set(ciphertext, header.length);

  return {
    envelope,
    originalSize,
    storedSize: payloadToStore.byteLength,
    compressed,
    compressionRatio: originalSize > 0 ? payloadToStore.byteLength / originalSize : 1,
    iterations: PBKDF2_ITERATIONS_V2,
  };
}

export function isHideXV2Envelope(data: Uint8Array): boolean {
  return (
    data.length >= HIDEX_V2_HEADER_LENGTH + HIDEX_V2_GCM_TAG_LENGTH &&
    data[0] === MAGIC[0] &&
    data[1] === MAGIC[1] &&
    data[2] === MAGIC[2] &&
    data[3] === VERSION
  );
}

export async function decryptPayload(envelope: Uint8Array, password: string): Promise<DecryptResult> {
  const subtle = getSubtle();

  if (isHideXV2Envelope(envelope)) {
    const header = envelope.subarray(0, HIDEX_V2_HEADER_LENGTH);
    const flags = header[4];
    const kdfId = header[5];
    if (kdfId !== KDF_PBKDF2_SHA256_600K) {
      throw new Error('Unsupported key derivation format.');
    }

    const compressed = (flags & FLAG_COMPRESSED) !== 0;
    const salt = header.subarray(6, 6 + SALT_LENGTH);
    const iv = header.subarray(6 + SALT_LENGTH, 6 + SALT_LENGTH + IV_LENGTH);
    const ciphertext = envelope.subarray(HIDEX_V2_HEADER_LENGTH);

    const key = await deriveKey(password, salt, PBKDF2_ITERATIONS_V2, ['decrypt']);

    let innerBuf: ArrayBuffer;
    try {
      innerBuf = await subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: iv as BufferSource,
          additionalData: header as BufferSource,
        },
        key,
        ciphertext as BufferSource
      );
    } catch {
      throw new Error('Decryption failed. Password is incorrect or image data was modified.');
    }

    const inner = new Uint8Array(innerBuf);
    const view = new DataView(inner.buffer, inner.byteOffset, inner.byteLength);
    let pos = 0;

    if (inner.length < 4) throw new Error('Corrupted inner payload header.');
    const fnLen = view.getUint16(pos, false);
    pos += 2;
    if (pos + fnLen + 2 > inner.length) throw new Error('Corrupted filename field.');
    const fileName = textDecoder.decode(inner.subarray(pos, pos + fnLen));
    pos += fnLen;

    const mimeLen = inner[pos++];
    if (pos + mimeLen + 1 > inner.length) throw new Error('Corrupted MIME field.');
    const mimeType = textDecoder.decode(inner.subarray(pos, pos + mimeLen)) || 'application/octet-stream';
    pos += mimeLen;

    const kind: ContentKind = inner[pos++] === 1 ? 'text' : 'file';
    const rawOrCompressed = inner.subarray(pos);

    const bytes = compressed ? await inflateRaw(rawOrCompressed) : rawOrCompressed;
    const sha256 = await sha256Hex(bytes);

    return {
      bytes,
      fileName,
      mimeType,
      kind,
      compressed,
      originalSize: bytes.byteLength,
      version: 2,
      iterations: PBKDF2_ITERATIONS_V2,
      sha256,
    };
  }

  // Backward compatibility: attempt legacy SecureImage v1 decryption
  return decryptLegacyV1(envelope, password);
}

async function decryptLegacyV1(encryptedBytes: Uint8Array, password: string): Promise<DecryptResult> {
  const subtle = getSubtle();
  const minLength = SALT_LENGTH + IV_LENGTH + 2 + HIDEX_V2_GCM_TAG_LENGTH;
  if (encryptedBytes.length < minLength) {
    throw new Error('No valid HideX payload found in this image.');
  }

  let offset = 0;
  const salt = encryptedBytes.subarray(offset, offset + SALT_LENGTH);
  offset += SALT_LENGTH;
  const iv = encryptedBytes.subarray(offset, offset + IV_LENGTH);
  offset += IV_LENGTH;

  const view = new DataView(encryptedBytes.buffer, encryptedBytes.byteOffset, encryptedBytes.byteLength);
  const fileNameLength = view.getUint16(offset, false);
  offset += 2;

  if (fileNameLength > 4096 || offset + fileNameLength + HIDEX_V2_GCM_TAG_LENGTH > encryptedBytes.length) {
    throw new Error('No valid HideX payload found in this image.');
  }

  const fileName = textDecoder.decode(encryptedBytes.subarray(offset, offset + fileNameLength));
  offset += fileNameLength;

  const ciphertext = encryptedBytes.subarray(offset);
  const key = await deriveKey(password, salt, PBKDF2_ITERATIONS_V1, ['decrypt']);

  let decryptedBuf: ArrayBuffer;
  try {
    decryptedBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
  } catch {
    throw new Error('Decryption failed. Password is incorrect or image data was modified.');
  }

  const bytes = new Uint8Array(decryptedBuf);
  const sha256 = await sha256Hex(bytes);

  return {
    bytes,
    fileName,
    mimeType: 'application/octet-stream',
    kind: 'file',
    compressed: false,
    originalSize: bytes.byteLength,
    version: 1,
    iterations: PBKDF2_ITERATIONS_V1,
    sha256,
  };
}

/**
 * Entropy-based passphrase strength estimator.
 */
export interface PasswordAnalysis {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  entropyBits: number;
  crackTimeLabel: string;
}

export function analyzePassword(password: string): PasswordAnalysis {
  if (!password) {
    return { score: 0, label: 'Empty', entropyBits: 0, crackTimeLabel: 'Instant' };
  }

  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^a-zA-Z0-9\s]/.test(password)) pool += 33;
  if (/\s/.test(password)) pool += 1;

  // Penalize repeated characters / simple sequences
  const uniqueChars = new Set(password).size;
  const varietyFactor = uniqueChars / password.length;
  const rawEntropy = Math.log2(Math.max(pool, 2)) * password.length;
  const entropyBits = Math.round(rawEntropy * (0.55 + 0.45 * varietyFactor));

  let score: 0 | 1 | 2 | 3 | 4 = 0;
  let label = 'Very Weak';
  let crackTimeLabel = '< 1 second';

  if (entropyBits >= 80) {
    score = 4;
    label = 'Vault-Grade';
    crackTimeLabel = 'Centuries+';
  } else if (entropyBits >= 60) {
    score = 3;
    label = 'Strong';
    crackTimeLabel = 'Years+';
  } else if (entropyBits >= 42) {
    score = 2;
    label = 'Moderate';
    crackTimeLabel = 'Weeks–Months';
  } else if (entropyBits >= 28) {
    score = 1;
    label = 'Weak';
    crackTimeLabel = 'Hours–Days';
  }

  return { score, label, entropyBits, crackTimeLabel };
}

const PASSPHRASE_WORDS = [
  'amber', 'anchor', 'anvil', 'apex', 'archive', 'atlas', 'aurora', 'badge',
  'basalt', 'beacon', 'binary', 'bison', 'blade', 'bloom', 'bolt', 'bridge',
  'bronze', 'canyon', 'carbon', 'cedar', 'cipher', 'cobalt', 'comet', 'copper',
  'coral', 'cosmos', 'crest', 'crimson', 'crown', 'crystal', 'delta', 'drift',
  'dusk', 'echo', 'ember', 'enigma', 'falcon', 'fathom', 'fern', 'flint',
  'forge', 'fossil', 'frost', 'galaxy', 'garnet', 'glacier', 'glyph', 'granite',
  'grove', 'harbor', 'hawk', 'helix', 'horizon', 'index', 'indigo', 'iron',
  'ivory', 'jade', 'jasper', 'jigsaw', 'kepler', 'kernel', 'kestrel', 'kindle',
  'lantern', 'larch', 'laser', 'lattice', 'ledger', 'lichen', 'linen', 'lotus',
  'lunar', 'lynx', 'magnet', 'maple', 'marble', 'matrix', 'meadow', 'merit',
  'meteor', 'mirror', 'monarch', 'mosaic', 'moss', 'nebula', 'nexus', 'nickel',
  'nimbus', 'nomad', 'nova', 'oak', 'oasis', 'obsidian', 'ochre', 'onyx',
  'opal', 'orbit', 'orchid', 'osprey', 'oxide', 'parcel', 'pebble', 'phantom',
  'photon', 'pillar', 'pine', 'pivot', 'planet', 'plasma', 'prism', 'pulse',
  'pyrite', 'quartz', 'quasar', 'quest', 'quill', 'radar', 'raven', 'realm',
  'reef', 'relic', 'ridge', 'ripple', 'river', 'rocket', 'ruby', 'rune',
  'saffron', 'saber', 'sage', 'satin', 'sector', 'sentry', 'shadow', 'shard',
  'shield', 'shimmer', 'signal', 'silver', 'slate', 'solstice', 'sonar', 'spark',
  'sphere', 'spruce', 'static', 'stellar', 'stone', 'storm', 'stride', 'summit',
  'switch', 'symbol', 'talon', 'tango', 'temple', 'tempo', 'thistle', 'thorn',
  'timber', 'titan', 'topaz', 'torch', 'torrent', 'tower', 'trace', 'trail',
  'trench', 'tundra', 'turbine', 'umbra', 'valley', 'vault', 'vector', 'velvet',
  'vertex', 'vesper', 'viper', 'vision', 'vivid', 'vortex', 'warden', 'willow',
  'winter', 'wizard', 'wrench', 'zenith', 'zephyr', 'zircon',
];

const PASSPHRASE_SYMBOLS = ['!', '@', '#', '$', '%', '&', '*', '+', '=', '?'];

export function generatePassphrase(wordCount = 5): string {
  const buf = new Uint32Array(wordCount + 3);
  globalThis.crypto.getRandomValues(buf);
  const capIdx = buf[wordCount] % wordCount;
  const words: string[] = [];
  for (let i = 0; i < wordCount; i++) {
    const raw = PASSPHRASE_WORDS[buf[i] % PASSPHRASE_WORDS.length];
    words.push(i === capIdx ? raw[0].toUpperCase() + raw.slice(1) : raw);
  }
  const sym = PASSPHRASE_SYMBOLS[buf[wordCount + 1] % PASSPHRASE_SYMBOLS.length];
  const num = (buf[wordCount + 2] % 90) + 10;
  return `${words.join('-')}${sym}${num}`;
}
