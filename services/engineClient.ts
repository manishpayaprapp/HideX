/**
 * Main-thread client for the HideX Web Worker + canvas image helpers.
 * Uses transferable ArrayBuffers and Blob Object URLs (never slow base64 dataURLs).
 */

import type { ContentKind, DecryptResult } from './cryptoService.ts';
import type {
  BitsPerChannel,
  EmbedStats,
  ImageStegoAnalysis,
} from './steganographyService.ts';
import type { WorkerMessage, WorkerRequest, WorkerStage } from './hideXWorker.ts';

export interface ProgressEvent {
  stage: WorkerStage;
  progress: number;
  message: string;
}

export interface EmbedJobOutput {
  stegoBlob: Blob;
  stegoUrl: string;
  originalUrl: string;
  stegoPixels: Uint8ClampedArray;
  originalPixels: Uint8ClampedArray;
  width: number;
  height: number;
  stats: EmbedStats;
  originalSize: number;
  storedSize: number;
  compressed: boolean;
  compressionRatio: number;
  iterations: number;
  totalElapsedMs: number;
}

export interface ExtractJobOutput {
  result: DecryptResult;
  bitsPerChannel: BitsPerChannel;
  scatter: boolean;
  totalElapsedMs: number;
}

export interface LoadedImageData {
  width: number;
  height: number;
  pixels: Uint8ClampedArray;
  objectUrl: string;
}

let workerInstance: Worker | null = null;
let nextRequestId = 1;

function getWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./hideXWorker.ts', import.meta.url), {
      type: 'module',
    });
  }
  return workerInstance;
}

function sendWorkerRequest<T extends WorkerMessage>(
  req: WorkerRequest,
  transfer: Transferable[],
  onProgress?: (ev: ProgressEvent) => void
): Promise<T> {
  const worker = getWorker();
  return new Promise<T>((resolve, reject) => {
    const handleMessage = (event: MessageEvent<WorkerMessage>) => {
      const data = event.data;
      if (data.id !== req.id) return;

      if (data.kind === 'progress') {
        onProgress?.({ stage: data.stage, progress: data.progress, message: data.message });
        return;
      }

      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);

      if (data.kind === 'error') {
        reject(new Error(data.message));
      } else {
        resolve(data as T);
      }
    };

    const handleError = (event: ErrorEvent) => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      reject(new Error(event.message || 'Worker execution failed.'));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);
    worker.postMessage(req, transfer);
  });
}

export async function loadImagePixels(file: Blob): Promise<LoadedImageData> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas 2D context is unavailable.');

    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

    return {
      width: canvas.width,
      height: canvas.height,
      pixels: new Uint8ClampedArray(imageData.data),
      objectUrl,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

export async function pixelsToPngBlob(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');

  ctx.putImageData(
    new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, width, height),
    0,
    0
  );

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode lossless PNG image.'));
    }, 'image/png');
  });
}

export async function pixelsToObjectUrl(
  pixels: Uint8ClampedArray,
  width: number,
  height: number
): Promise<string> {
  const blob = await pixelsToPngBlob(pixels, width, height);
  return URL.createObjectURL(blob);
}

export async function runEmbedJob(
  params: {
    coverFile: File;
    payloadBytes: Uint8Array;
    fileName: string;
    mimeType: string;
    kind: ContentKind;
    password: string;
    compress: boolean;
    bitsPerChannel: BitsPerChannel;
    scatter: boolean;
  },
  onProgress?: (ev: ProgressEvent) => void
): Promise<EmbedJobOutput> {
  onProgress?.({ stage: 'embed', progress: 4, message: 'Decoding cover image pixels…' });
  const loaded = await loadImagePixels(params.coverFile);
  const originalCopy = new Uint8ClampedArray(loaded.pixels);
  const pixelBuffer = loaded.pixels.buffer as ArrayBuffer;
  const payloadCopy = params.payloadBytes.slice().buffer as ArrayBuffer;

  const id = nextRequestId++;
  const res = await sendWorkerRequest<Extract<WorkerMessage, { kind: 'embed-done' }>>(
    {
      id,
      type: 'embed',
      pixels: pixelBuffer,
      payloadBytes: payloadCopy,
      fileName: params.fileName,
      mimeType: params.mimeType,
      kind: params.kind,
      password: params.password,
      compress: params.compress,
      bitsPerChannel: params.bitsPerChannel,
      scatter: params.scatter,
    },
    [pixelBuffer, payloadCopy],
    onProgress
  );

  onProgress?.({ stage: 'embed', progress: 97, message: 'Encoding lossless PNG output…' });
  const stegoPixels = new Uint8ClampedArray(res.stegoPixels);
  const stegoBlob = await pixelsToPngBlob(stegoPixels, loaded.width, loaded.height);
  const stegoUrl = URL.createObjectURL(stegoBlob);

  return {
    stegoBlob,
    stegoUrl,
    originalUrl: loaded.objectUrl,
    stegoPixels,
    originalPixels: originalCopy,
    width: loaded.width,
    height: loaded.height,
    stats: res.stats,
    originalSize: res.originalSize,
    storedSize: res.storedSize,
    compressed: res.compressed,
    compressionRatio: res.compressionRatio,
    iterations: res.iterations,
    totalElapsedMs: res.totalElapsedMs,
  };
}

export async function runExtractJob(
  params: { stegoFile: File; password: string },
  onProgress?: (ev: ProgressEvent) => void
): Promise<ExtractJobOutput> {
  onProgress?.({ stage: 'scan', progress: 5, message: 'Decoding PNG pixel planes…' });
  const loaded = await loadImagePixels(params.stegoFile);
  URL.revokeObjectURL(loaded.objectUrl);

  const pixelBuffer = loaded.pixels.buffer as ArrayBuffer;
  const id = nextRequestId++;

  const res = await sendWorkerRequest<Extract<WorkerMessage, { kind: 'extract-done' }>>(
    {
      id,
      type: 'extract',
      pixels: pixelBuffer,
      password: params.password,
    },
    [pixelBuffer],
    onProgress
  );

  return {
    result: {
      ...res.result,
      bytes: new Uint8Array(res.result.bytes),
    },
    bitsPerChannel: res.bitsPerChannel,
    scatter: res.scatter,
    totalElapsedMs: res.totalElapsedMs,
  };
}

export async function runAnalyzeJob(
  file: File,
  onProgress?: (ev: ProgressEvent) => void
): Promise<{ analysis: ImageStegoAnalysis; pixels: Uint8ClampedArray; imageUrl: string }> {
  const loaded = await loadImagePixels(file);
  const pixelsCopy = new Uint8ClampedArray(loaded.pixels);
  const transferBuf = loaded.pixels.buffer as ArrayBuffer;
  const id = nextRequestId++;

  const res = await sendWorkerRequest<Extract<WorkerMessage, { kind: 'analyze-done' }>>(
    {
      id,
      type: 'analyze',
      pixels: transferBuf,
      width: loaded.width,
      height: loaded.height,
    },
    [transferBuf],
    onProgress
  );

  return {
    analysis: res.analysis,
    pixels: pixelsCopy,
    imageUrl: loaded.objectUrl,
  };
}
