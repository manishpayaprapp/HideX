/**
 * HideX Web Worker
 * Offloads PBKDF2-600k derivation, AES-256-GCM encryption/decryption,
 * DEFLATE compression, Feistel LSB embedding/extraction, and stego
 * statistical analysis off the main UI thread.
 */

import {
  encryptPayload,
  decryptPayload,
  deriveScatterSeed,
  type ContentKind,
  type DecryptResult,
} from './cryptoService.ts';
import {
  embedBytesInPixels,
  extractBytesFromPixels,
  extractLegacyV1Bytes,
  analyzeImageStego,
  type BitsPerChannel,
  type EmbedStats,
  type ImageStegoAnalysis,
} from './steganographyService.ts';

export type WorkerRequest =
  | {
      id: number;
      type: 'embed';
      pixels: ArrayBuffer;
      payloadBytes: ArrayBuffer;
      fileName: string;
      mimeType: string;
      kind: ContentKind;
      password: string;
      compress: boolean;
      bitsPerChannel: BitsPerChannel;
      scatter: boolean;
    }
  | {
      id: number;
      type: 'extract';
      pixels: ArrayBuffer;
      password: string;
    }
  | {
      id: number;
      type: 'analyze';
      pixels: ArrayBuffer;
      width: number;
      height: number;
    };

export type WorkerStage = 'compress' | 'derive' | 'encrypt' | 'embed' | 'scan' | 'decrypt' | 'analyze';

export type WorkerMessage =
  | { id: number; kind: 'progress'; stage: WorkerStage; progress: number; message: string }
  | {
      id: number;
      kind: 'embed-done';
      stegoPixels: ArrayBuffer;
      stats: EmbedStats;
      originalSize: number;
      storedSize: number;
      compressed: boolean;
      compressionRatio: number;
      iterations: number;
      totalElapsedMs: number;
    }
  | {
      id: number;
      kind: 'extract-done';
      result: Omit<DecryptResult, 'bytes'> & { bytes: ArrayBuffer };
      bitsPerChannel: BitsPerChannel;
      scatter: boolean;
      totalElapsedMs: number;
    }
  | { id: number; kind: 'analyze-done'; analysis: ImageStegoAnalysis }
  | { id: number; kind: 'error'; message: string };

const ctx = self as unknown as DedicatedWorkerGlobalScope;

function post(msg: WorkerMessage, transfer?: Transferable[]) {
  if (transfer && transfer.length > 0) {
    ctx.postMessage(msg, transfer);
  } else {
    ctx.postMessage(msg);
  }
}

ctx.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  const started = performance.now();

  try {
    if (req.type === 'embed') {
      const encrypted = await encryptPayload(
        {
          bytes: new Uint8Array(req.payloadBytes),
          fileName: req.fileName,
          mimeType: req.mimeType,
          kind: req.kind,
          password: req.password,
          compress: req.compress,
        },
        (stage) => {
          if (stage === 'compress') {
            post({
              id: req.id,
              kind: 'progress',
              stage: 'compress',
              progress: 12,
              message: 'Compressing payload (DEFLATE-raw)…',
            });
          } else if (stage === 'derive') {
            post({
              id: req.id,
              kind: 'progress',
              stage: 'derive',
              progress: 24,
              message: 'Deriving AES-256 key (PBKDF2 · 600k)…',
            });
          } else if (stage === 'encrypt') {
            post({
              id: req.id,
              kind: 'progress',
              stage: 'encrypt',
              progress: 38,
              message: 'Encrypting file & metadata (AES-256-GCM)…',
            });
          }
        }
      );

      post({
        id: req.id,
        kind: 'progress',
        stage: 'embed',
        progress: 45,
        message: req.scatter ? 'Scattering ciphertext with keyed Feistel map…' : 'Embedding ciphertext into pixel LSBs…',
      });

      const scatterSeed = req.scatter ? await deriveScatterSeed(req.password) : undefined;
      const sourcePixels = new Uint8ClampedArray(req.pixels);

      const { pixels: stegoPixels, stats } = embedBytesInPixels(
        sourcePixels,
        encrypted.envelope,
        {
          bitsPerChannel: req.bitsPerChannel,
          scatter: req.scatter,
          scatterSeed,
        },
        (p) => {
          post({
            id: req.id,
            kind: 'progress',
            stage: 'embed',
            progress: Math.round(45 + p * 50),
            message: req.scatter
              ? `Scattering ciphertext (${Math.round(p * 100)}%)…`
              : `Embedding ciphertext (${Math.round(p * 100)}%)…`,
          });
        }
      );

      const transferBuf = stegoPixels.buffer as ArrayBuffer;
      post(
        {
          id: req.id,
          kind: 'embed-done',
          stegoPixels: transferBuf,
          stats,
          originalSize: encrypted.originalSize,
          storedSize: encrypted.storedSize,
          compressed: encrypted.compressed,
          compressionRatio: encrypted.compressionRatio,
          iterations: encrypted.iterations,
          totalElapsedMs: Math.round(performance.now() - started),
        },
        [transferBuf]
      );
      return;
    }

    if (req.type === 'extract') {
      post({
        id: req.id,
        kind: 'progress',
        stage: 'scan',
        progress: 15,
        message: 'Probing pixel planes with passphrase key…',
      });

      const pixels = new Uint8ClampedArray(req.pixels);
      const scatterSeed = await deriveScatterSeed(req.password);

      const extracted = extractBytesFromPixels(pixels, scatterSeed, (p) => {
        post({
          id: req.id,
          kind: 'progress',
          stage: 'scan',
          progress: Math.round(15 + p * 40),
          message: `Extracting encrypted frame (${Math.round(p * 100)}%)…`,
        });
      });

      let payloadBytes: Uint8Array | null = null;
      let bitsPerChannel: BitsPerChannel = 1;
      let scatter = true;

      if (extracted) {
        payloadBytes = extracted.payload;
        bitsPerChannel = extracted.bitsPerChannel;
        scatter = extracted.scatter;
      } else {
        // Fallback: try legacy SecureImage v1 sequential 1-bit stream
        const legacy = extractLegacyV1Bytes(pixels);
        if (legacy) {
          payloadBytes = legacy;
          bitsPerChannel = 1;
          scatter = false;
        }
      }

      if (!payloadBytes) {
        throw new Error(
          'No matching HideX payload found. Double-check your passphrase and confirm the image is the original unmodified PNG.'
        );
      }

      post({
        id: req.id,
        kind: 'progress',
        stage: 'decrypt',
        progress: 65,
        message: 'Verifying integrity & decrypting payload…',
      });

      const decrypted = await decryptPayload(payloadBytes, req.password);
      // Copy to fresh transferable buffer
      const outBytes = decrypted.bytes.slice().buffer as ArrayBuffer;

      post(
        {
          id: req.id,
          kind: 'extract-done',
          result: {
            ...decrypted,
            bytes: outBytes,
          },
          bitsPerChannel,
          scatter,
          totalElapsedMs: Math.round(performance.now() - started),
        },
        [outBytes]
      );
      return;
    }

    if (req.type === 'analyze') {
      post({
        id: req.id,
        kind: 'progress',
        stage: 'analyze',
        progress: 30,
        message: 'Sampling LSB distribution & entropy…',
      });

      const pixels = new Uint8ClampedArray(req.pixels);
      const analysis = analyzeImageStego(pixels, req.width, req.height);
      post({ id: req.id, kind: 'analyze-done', analysis });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected processing error.';
    post({ id: req.id, kind: 'error', message });
  }
};
