# HideX — Zero-Knowledge Steganography Studio

**HideX** is a 100% client-side web studio for encrypting files and secret messages with **AES-256-GCM** and hiding them invisibly inside lossless PNG images using **password-keyed Feistel LSB steganography**.

Every operation — compression, key derivation, authenticated encryption, pixel permutation, ZIP packaging, and LSB bit-plane forensics — runs locally inside your browser (off the main thread via a Web Worker). Zero uploads, zero servers, zero external CDNs.

---

## Key Features

- **Dual Payload Modes** — Hide **any file** (PDF, code, images, archives, keys) or type/paste a **Secret Message** directly without creating a temporary file.
- **HideX v2 Authenticated Encryption**
  - **AES-256-GCM** with header-bound **Additional Authenticated Data (AAD)**
  - **PBKDF2-HMAC-SHA256** with **600,000 iterations** (non-extractable Web Crypto `CryptoKey`)
  - Encrypts **file bytes, filename, MIME type, and content kind** (legacy SecureImage v1 leaked filenames in plaintext)
  - Optional native **`DEFLATE-raw` compression** via `CompressionStream` before encryption
  - Built-in **cryptographic passphrase generator** & entropy/crack-time strength estimator
- **Upgraded Steganography Engine**
  - **Password-Keyed 4-Round Balanced Feistel Permutation** (cycle-walking): O(1) memory, collision-free scattering across opaque RGB channels with no sequential top-row noise band
  - **Configurable Bit Depth**: `1-bit LSB` (maximum stealth, ±1/255) or `2-bit LSB` (2× capacity, ±3/255)
  - **Auto-Detect Extraction**: automatically probes `1-bit` / `2-bit` × `Scatter` / `Sequential` plus backward-compatible **legacy SecureImage v1** decoding
  - **Alpha-Safe Embedding**: skips pixels with `alpha < 255` to prevent browser premultiplied-alpha corruption
- **Built-in Cover Generator** — Generate high-resolution, grain-textured cover PNGs right in the browser with one click.
- **Interactive Output Stage**
  - **Before / After Split Comparison Slider**
  - **Amplified Diff Heatmap** showing exact touched RGB channels
  - Live **PSNR (dB)**, **MSE**, **channels modified %**, **compression savings**, and **elapsed ms**
- **Offline Safe `.ZIP` Export** — Zero-dependency pure TypeScript uncompressed (`STORE`) ZIP builder with CRC-32 so messaging apps cannot recompress and destroy hidden LSB bits.
- **LSB Plane Inspector** — Inspect raw `R`, `G`, `B`, and combined `RGB` LSB bit-planes, Shannon entropy, channel balance, and Pair-of-Values uniformity on any image.
- **Obsidian Dark & Lab Light Themes** + keyboard shortcuts (`1` Hide, `2` Reveal, `3` Inspector, `Ctrl+V` paste image).

---

## Architecture & Wire Format

### HideX v2 Crypto Envelope (`HX2`)
```
Header (34 bytes — passed as AES-GCM AAD):
  [0..2]   Magic:   "HX2" (0x48 0x58 0x32)
  [3]      Version: 0x02
  [4]      Flags:   bit 0 = DEFLATE-raw compressed
  [5]      KDF ID:  0x01 (PBKDF2-HMAC-SHA256, 600,000 rounds)
  [6..21]  Salt:    16 random bytes
  [22..33] IV:      12 random bytes

Encrypted Inner Payload (AES-256-GCM ciphertext + 16-byte tag):
  [0..1]   fileNameLen (uint16 BE)
  [...]    UTF-8 filename
  [+1]     mimeLen (uint8)
  [...]    UTF-8 MIME type
  [+1]     kind (0 = file, 1 = text note)
  [...]    raw or DEFLATE-raw compressed payload bytes
```

### Stego Frame Format
```
[0..2] Magic:  "HX2"
[3]    Mode:   0x21 (1-bit scatter) | 0x22 (2-bit scatter) | 0x11 (1-bit seq) | 0x12 (2-bit seq)
[4..7] Length: uint32 BE byte length of encrypted envelope
[8..]  Envelope bytes embedded via Feistel-permuted (or sequential) opaque RGB channels
```

---

## Project Structure

```text
HideX/
├── App.tsx                      # App shell, navigation, shortcuts, themes, toasts
├── index.tsx                    # React entry point
├── index.html                   # App HTML & metadata
├── styles.css                   # Custom Obsidian Dark / Lab Light design system
├── public/
│   └── favicon.svg              # HideX brand mark
├── components/
│   ├── EncryptView.tsx          # Hide workbench + comparison slider + diff map
│   ├── DecryptView.tsx          # Reveal workbench + inline preview + SHA-256
│   ├── InspectorView.tsx        # LSB bit-plane forensics lab
│   ├── ShareModal.tsx           # Safe .ZIP / PNG / Web Share export modal
│   └── ui/                      # Icons, FileDropzone, Modal, StrengthMeter, Toast
├── hooks/
│   └── usePasswordStrength.ts   # Entropy strength hook
├── services/
│   ├── cryptoService.ts         # AES-256-GCM, PBKDF2-600k, DEFLATE, v1 compat
│   ├── feistelPermutation.ts    # O(1)-memory bijective Feistel permutation
│   ├── steganographyService.ts  # Pure pixel embed/extract/analyze/visualize engine
│   ├── hideXWorker.ts           # Off-thread Web Worker
│   └── engineClient.ts          # Worker client & canvas Blob helpers
├── utils/
│   ├── zipUtils.ts              # Zero-dependency STORE ZIP + CRC-32 builder
│   ├── coverGenerator.ts        # Procedural cover PNG generator
│   └── fileUtils.ts             # Formatting, MIME preview, filename helpers
└── tests/
    └── core.test.ts             # Node.js core algorithm verification suite
```

---

## Getting Started

```bash
npm install
npm run dev
```

Build for production:
```bash
npm run build
npm run preview
```

Verify core algorithms & types:
```bash
npm run typecheck
npm run test:core
```

---

## Sharing Tips

- Always transfer stego images as an **uncompressed file or `.ZIP`** (use HideX's built-in **Safe .ZIP** button).
- Messaging platforms that resize or re-encode images as JPEG/WebP destroy hidden LSB bits.
- Send the passphrase over a **separate secure channel**.

---

## Author

**Manish S P**
- Email: `manish.payaprapp.01@gmail.com`

## License

Released under the [MIT License](https://opensource.org/licenses/MIT).
