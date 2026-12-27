import React, { useState, useEffect, useCallback, useRef } from 'react';
import { FileDropzone } from './ui/FileDropzone';
import { PasswordStrengthMeter } from './ui/PasswordStrengthMeter';
import { ShareModal } from './ShareModal';
import {
  EyeIcon,
  EyeOffIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  DownloadIcon,
  CopyIcon,
  CompareArrowsIcon,
  LoaderIcon,
} from './ui/Icons';
import { usePasswordStrength } from '../hooks/usePasswordStrength';
import { generatePassphrase, HIDEX_V2_BASE_OVERHEAD } from '../services/cryptoService';
import {
  buildChannelMap,
  calculateByteCapacity,
  renderDiffHeatmap,
  type BitsPerChannel,
} from '../services/steganographyService';
import {
  loadImagePixels,
  pixelsToObjectUrl,
  runEmbedJob,
  type EmbedJobOutput,
  type ProgressEvent,
} from '../services/engineClient';
import { generateCoverImage } from '../utils/coverGenerator';
import { formatBytes } from '../utils/fileUtils';
import { createZipBlob } from '../utils/zipUtils';

type PayloadMode = 'file' | 'text';
type PreviewTab = 'compare' | 'stego' | 'diff';

interface CoverMeta {
  width: number;
  height: number;
  usableChannels: number;
  transparentPixels: number;
  previewUrl: string;
}

interface EncryptViewProps {
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onInspectFile: (file: File) => void;
}

const textEncoder = new TextEncoder();

export const EncryptView: React.FC<EncryptViewProps> = ({ onNotify, onInspectFile }) => {
  const [payloadMode, setPayloadMode] = useState<PayloadMode>('file');
  const [payloadFile, setPayloadFile] = useState<File | null>(null);
  const [secretText, setSecretText] = useState('');
  const [noteTitle, setNoteTitle] = useState('secret-note.txt');

  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [coverMeta, setCoverMeta] = useState<CoverMeta | null>(null);
  const [isGeneratingCover, setIsGeneratingCover] = useState(false);

  const [password, setPassword] = useState('');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [bitsPerChannel, setBitsPerChannel] = useState<BitsPerChannel>(1);
  const [scatter, setScatter] = useState(true);
  const [compress, setCompress] = useState(true);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<ProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [result, setResult] = useState<EmbedJobOutput | null>(null);
  const [resultStale, setResultStale] = useState(false);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('compare');
  const [comparePos, setComparePos] = useState(50);
  const [diffUrl, setDiffUrl] = useState<string | null>(null);
  const [isShareOpen, setIsShareOpen] = useState(false);

  const passwordAnalysis = usePasswordStrength(password);
  const coverUrlRef = useRef<string | null>(null);
  const resultUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    return () => {
      if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current);
      resultUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!coverImage) {
      if (coverUrlRef.current) {
        URL.revokeObjectURL(coverUrlRef.current);
        coverUrlRef.current = null;
      }
      setCoverMeta(null);
      return;
    }

    (async () => {
      try {
        const loaded = await loadImagePixels(coverImage);
        if (cancelled) {
          URL.revokeObjectURL(loaded.objectUrl);
          return;
        }
        const map = buildChannelMap(loaded.pixels);
        if (coverUrlRef.current) URL.revokeObjectURL(coverUrlRef.current);
        coverUrlRef.current = loaded.objectUrl;
        setCoverMeta({
          width: loaded.width,
          height: loaded.height,
          usableChannels: map.usableChannels,
          transparentPixels: map.transparentPixels,
          previewUrl: loaded.objectUrl,
        });
      } catch {
        if (!cancelled) {
          setCoverMeta(null);
          onNotify('Could not read cover image', 'error');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [coverImage, onNotify]);

  const clearPreviousResult = useCallback(() => {
    resultUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    resultUrlsRef.current = [];
    setResult(null);
    setResultStale(false);
    setDiffUrl(null);
    setPreviewTab('compare');
    setComparePos(50);
    setErrorMsg(null);
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            setCoverImage(new File([blob], 'pasted-cover.png', { type: blob.type }));
            clearPreviousResult();
            onNotify('Cover image pasted', 'info');
            e.preventDefault();
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [clearPreviousResult, onNotify]);

  const activePayloadSize =
    payloadMode === 'file' ? payloadFile?.size ?? 0 : textEncoder.encode(secretText).byteLength;
  const activeFileName =
    payloadMode === 'file' ? payloadFile?.name ?? '' : noteTitle.trim() || 'secret-note.txt';
  const hasPayload = payloadMode === 'file' ? Boolean(payloadFile) : secretText.length > 0;

  const estimatedOverhead = hasPayload
    ? HIDEX_V2_BASE_OVERHEAD +
      textEncoder.encode(activeFileName).byteLength +
      (payloadMode === 'file' ? payloadFile?.type.length ?? 24 : 10)
    : 0;

  const requiredBytes = activePayloadSize + estimatedOverhead;
  const capacityBytes = coverMeta
    ? calculateByteCapacity(coverMeta.usableChannels, bitsPerChannel)
    : 0;
  const capacityPercent = capacityBytes > 0 ? Math.min(100, (requiredBytes / capacityBytes) * 100) : 0;
  const hasCapacityError = Boolean(coverMeta && hasPayload && requiredBytes > capacityBytes && !compress);
  const likelyFitsCompressed = Boolean(coverMeta && hasPayload && requiredBytes > capacityBytes && compress);

  useEffect(() => {
    let cancelled = false;
    if (previewTab !== 'diff' || !result || diffUrl) return;

    (async () => {
      const heatmap = renderDiffHeatmap(result.originalPixels, result.stegoPixels);
      const url = await pixelsToObjectUrl(heatmap, result.width, result.height);
      if (cancelled) {
        URL.revokeObjectURL(url);
        return;
      }
      resultUrlsRef.current.push(url);
      setDiffUrl(url);
    })();

    return () => {
      cancelled = true;
    };
  }, [previewTab, result, diffUrl]);

  const handleGenerateCover = async () => {
    setIsGeneratingCover(true);
    try {
      const file = await generateCoverImage(1280, 800);
      setCoverImage(file);
      clearPreviousResult();
      onNotify('Generated cover image (1280×800)', 'info');
    } catch {
      onNotify('Failed to generate cover image', 'error');
    } finally {
      setIsGeneratingCover(false);
    }
  };

  const handleGeneratePassphrase = () => {
    const phrase = generatePassphrase(5);
    setPassword(phrase);
    setIsPasswordVisible(true);
    if (result) setResultStale(true);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(phrase).catch(() => {});
      onNotify('Passphrase generated & copied', 'info');
    }
  };

  const handleEmbed = useCallback(async () => {
    if (!hasPayload || !coverImage || !password) {
      setErrorMsg('Provide a payload, cover image, and passphrase.');
      return;
    }

    clearPreviousResult();
    setIsProcessing(true);
    setErrorMsg(null);
    setProgress({ stage: 'embed', progress: 4, message: 'Preparing engine…' });

    try {
      const bytes =
        payloadMode === 'file' && payloadFile
          ? new Uint8Array(await payloadFile.arrayBuffer())
          : textEncoder.encode(secretText);

      const out = await runEmbedJob(
        {
          coverFile: coverImage,
          payloadBytes: bytes,
          fileName: activeFileName,
          mimeType:
            payloadMode === 'file' && payloadFile
              ? payloadFile.type || 'application/octet-stream'
              : 'text/plain',
          kind: payloadMode,
          password,
          compress,
          bitsPerChannel,
          scatter,
        },
        (ev) => setProgress(ev)
      );

      resultUrlsRef.current.push(out.stegoUrl, out.originalUrl);
      setResult(out);
      setProgress(null);
      onNotify('Payload hidden inside lossless PNG', 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Encryption failed.';
      setErrorMsg(message);
      setProgress(null);
      onNotify(message, 'error');
    } finally {
      setIsProcessing(false);
    }
  }, [
    hasPayload,
    coverImage,
    password,
    clearPreviousResult,
    payloadMode,
    payloadFile,
    secretText,
    activeFileName,
    compress,
    bitsPerChannel,
    scatter,
    onNotify,
  ]);

  const outputFileName = `hidex_${(coverImage?.name || 'image').replace(/\.[^/.]+$/, '')}.png`;

  const handleDownloadPng = () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.stegoUrl;
    a.download = outputFileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify('Downloaded lossless PNG', 'success');
  };

  const handleDownloadZip = async () => {
    if (!result) return;
    const data = new Uint8Array(await result.stegoBlob.arrayBuffer());
    const zipBlob = createZipBlob([{ name: outputFileName, data }]);
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = outputFileName.replace(/\.png$/i, '.zip');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify('Downloaded uncompressed .zip', 'success');
  };

  const handleCopyImage = async () => {
    if (!result) return;
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      onNotify('Clipboard image copy unavailable', 'error');
      return;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': result.stegoBlob })]);
      onNotify('Image copied to clipboard', 'success');
    } catch {
      onNotify('Could not copy image', 'error');
    }
  };

  const handleReset = () => {
    clearPreviousResult();
    setPayloadFile(null);
    setCoverImage(null);
    setSecretText('');
    setNoteTitle('secret-note.txt');
    setPassword('');
  };

  const savedPercent =
    result && result.compressed && result.originalSize > 0
      ? Math.round((1 - result.compressionRatio) * 100)
      : 0;

  return (
    <>
      {/* LEFT: Dominant Open Darkroom Stage */}
      <section className="stage-pane" aria-label="Image canvas">
        <div className="stage-toolbar">
          <div className="stage-file-label">
            {result ? (
              <>
                <strong>{outputFileName}</strong>
                {resultStale ? (
                  <span style={{ color: 'var(--warn)', fontFamily: 'var(--font-mono)', fontSize: '0.7rem' }}>
                    · modified
                  </span>
                ) : (
                  <span style={{ color: 'var(--ok)', fontFamily: 'var(--font-mono)', fontSize: '0.7rem' }}>
                    · sealed
                  </span>
                )}
              </>
            ) : coverImage && coverMeta ? (
              <>
                <strong>{coverImage.name}</strong>
                <span className="stage-dim">
                  {coverMeta.width}×{coverMeta.height}
                </span>
              </>
            ) : (
              <span className="stage-dim">Hide · No carrier loaded</span>
            )}
          </div>

          {result && (
            <div className="inline-tabs" role="tablist" aria-label="Preview view">
              <button
                type="button"
                role="tab"
                aria-selected={previewTab === 'compare'}
                className={`inline-tab ${previewTab === 'compare' ? 'active' : ''}`}
                onClick={() => setPreviewTab('compare')}
              >
                Split
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={previewTab === 'stego'}
                className={`inline-tab ${previewTab === 'stego' ? 'active' : ''}`}
                onClick={() => setPreviewTab('stego')}
              >
                Output
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={previewTab === 'diff'}
                className={`inline-tab ${previewTab === 'diff' ? 'active' : ''}`}
                onClick={() => setPreviewTab('diff')}
              >
                Diff map
              </button>
            </div>
          )}
        </div>

        <div className="stage-surface">
          {result ? (
            <div className="stage-img-wrap">
              {previewTab === 'compare' && (
                <div className="compare-box">
                  <img
                    src={result.originalUrl}
                    alt="Original cover"
                    className="compare-base"
                    draggable={false}
                  />
                  <div
                    className="compare-overlay"
                    style={{ clipPath: `inset(0 0 0 ${comparePos}%)` }}
                  >
                    <img src={result.stegoUrl} alt="HideX output" draggable={false} />
                  </div>
                  <span className="compare-tag left">Original</span>
                  <span className="compare-tag right">HideX</span>
                  <div className="compare-divider" style={{ left: `${comparePos}%` }}>
                    <div className="compare-knob">
                      <CompareArrowsIcon size={13} />
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={comparePos}
                    aria-label="Compare original and output"
                    className="compare-range"
                    onChange={(e) => setComparePos(Number(e.target.value))}
                  />
                </div>
              )}

              {previewTab === 'stego' && (
                <img src={result.stegoUrl} alt="Sealed PNG output" />
              )}

              {previewTab === 'diff' &&
                (diffUrl ? (
                  <img src={diffUrl} alt="Pixel modification diff map" />
                ) : (
                  <div style={{ padding: '2rem', color: 'var(--ink-3)', display: 'flex', gap: 8, alignItems: 'center' }}>
                    <LoaderIcon size={15} /> Rendering diff map…
                  </div>
                ))}
            </div>
          ) : coverMeta ? (
            <div className="stage-img-wrap">
              <img src={coverMeta.previewUrl} alt="Selected cover carrier" />
            </div>
          ) : (
            <div className="empty-frame">
              <div className="crop-br" />
              <h1 className="empty-headline">Hide files in plain sight.</h1>
              <p className="empty-sub">
                Choose or paste a carrier image in the panel to begin. Your file, filename, and passphrase never leave this browser.
              </p>
              <div className="empty-actions">
                <button
                  type="button"
                  className="text-link-btn"
                  onClick={handleGenerateCover}
                  disabled={isGeneratingCover}
                >
                  {isGeneratingCover ? 'Generating…' : 'Generate a sample cover →'}
                </button>
              </div>
            </div>
          )}
        </div>

        {(result || coverMeta) && (
          <div className="stage-statusline">
            {result ? (
              <>
                <div className="stat-group">
                  <span className="stat-item">
                    <span className="stat-k">PSNR</span>
                    <span className="stat-v ok">
                      {Number.isFinite(result.stats.psnr) ? `${result.stats.psnr.toFixed(1)} dB` : '∞'}
                    </span>
                  </span>
                  <span className="stat-item">
                    <span className="stat-k">MOD</span>
                    <span className="stat-v">
                      {((result.stats.channelsModified / Math.max(1, result.stats.usableChannels)) * 100).toFixed(2)}%
                    </span>
                  </span>
                  <span className="stat-item">
                    <span className="stat-k">STORED</span>
                    <span className="stat-v">
                      {formatBytes(result.storedSize)}
                      {result.compressed ? ` (−${savedPercent}%)` : ''}
                    </span>
                  </span>
                  <span className="stat-item">
                    <span className="stat-k">PNG</span>
                    <span className="stat-v">{formatBytes(result.stegoBlob.size)}</span>
                  </span>
                </div>
                <span className="stat-k">{result.totalElapsedMs} ms</span>
              </>
            ) : coverMeta ? (
              <>
                <div className="stat-group">
                  <span className="stat-item">
                    <span className="stat-k">SIZE</span>
                    <span className="stat-v">
                      {coverMeta.width}×{coverMeta.height}
                    </span>
                  </span>
                  <span className="stat-item">
                    <span className="stat-k">1-BIT CAP</span>
                    <span className="stat-v">
                      {formatBytes(calculateByteCapacity(coverMeta.usableChannels, 1))}
                    </span>
                  </span>
                  <span className="stat-item">
                    <span className="stat-k">2-BIT CAP</span>
                    <span className="stat-v">
                      {formatBytes(calculateByteCapacity(coverMeta.usableChannels, 2))}
                    </span>
                  </span>
                </div>
                <span className="stat-k">
                  {coverMeta.transparentPixels > 0
                    ? `${coverMeta.transparentPixels.toLocaleString()} transparent px skipped`
                    : '100% opaque'}
                </span>
              </>
            ) : null}
          </div>
        )}
      </section>

      {/* RIGHT: Precision Docked Control Rail */}
      <aside className="rail-pane" aria-label="Encoding controls">
        {/* 1. Payload */}
        <div className="rail-section">
          <div className="rail-head">
            <span className="rail-label">Payload</span>
            <div className="pair-switch" role="tablist" aria-label="Payload source">
              <button
                type="button"
                role="tab"
                aria-selected={payloadMode === 'file'}
                className={`pair-btn ${payloadMode === 'file' ? 'active' : ''}`}
                disabled={isProcessing}
                onClick={() => setPayloadMode('file')}
              >
                File
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={payloadMode === 'text'}
                className={`pair-btn ${payloadMode === 'text' ? 'active' : ''}`}
                disabled={isProcessing}
                onClick={() => setPayloadMode('text')}
              >
                Note
              </button>
            </div>
          </div>

          {payloadMode === 'file' ? (
            <FileDropzone
              id="hidex-payload-file"
              file={payloadFile}
              onFileChange={(f) => {
                setPayloadFile(f);
                clearPreviousResult();
              }}
              disabled={isProcessing}
              prompt="Select any file"
              hint="Filename & MIME are encrypted"
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <textarea
                className="field-textarea"
                placeholder="Write or paste a secret note…"
                value={secretText}
                disabled={isProcessing}
                onChange={(e) => {
                  setSecretText(e.target.value);
                  clearPreviousResult();
                }}
              />
              <div className="rail-head">
                <span className="mono" style={{ fontSize: '0.75rem', color: 'var(--ink-3)' }}>
                  {formatBytes(activePayloadSize)}
                </span>
                <input
                  type="text"
                  value={noteTitle}
                  onChange={(e) => {
                    setNoteTitle(e.target.value);
                    if (result) setResultStale(true);
                  }}
                  disabled={isProcessing}
                  aria-label="Note filename"
                  className="inline-name-input"
                />
              </div>
            </div>
          )}
        </div>

        {/* 2. Carrier */}
        <div className="rail-section">
          <div className="rail-head">
            <span className="rail-label">Carrier image</span>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleGenerateCover}
              disabled={isProcessing || isGeneratingCover}
            >
              {isGeneratingCover ? 'Generating…' : 'Generate'}
            </button>
          </div>

          <FileDropzone
            id="hidex-cover-image"
            file={coverImage}
            onFileChange={(f) => {
              setCoverImage(f);
              clearPreviousResult();
            }}
            accept="image/png,image/jpeg,image/webp,image/bmp"
            disabled={isProcessing}
            showImagePreview
            prompt="Drop image or Ctrl+V"
            hint="PNG, JPEG, WebP · saved as PNG"
            metaSuffix={coverMeta ? `${coverMeta.width}×${coverMeta.height}` : undefined}
          />

          {coverMeta && (
            <div className="cap-line">
              <div className="cap-track">
                <div
                  className={`cap-fill ${
                    hasCapacityError ? 'err' : likelyFitsCompressed || capacityPercent > 80 ? 'warn' : ''
                  }`}
                  style={{ width: `${hasPayload ? Math.max(2, capacityPercent) : 0}%` }}
                />
              </div>
              <div className="cap-meta">
                <span>{formatBytes(capacityBytes)} max ({bitsPerChannel}-bit)</span>
                {hasPayload && (
                  <span style={{ color: hasCapacityError ? 'var(--err)' : likelyFitsCompressed ? 'var(--warn)' : undefined }}>
                    {requiredBytes > capacityBytes ? `${formatBytes(requiredBytes)} raw` : `${capacityPercent.toFixed(1)}%`}
                  </span>
                )}
              </div>
            </div>
          )}

          {hasCapacityError && (
            <div className="notice err">Exceeds carrier capacity. Enable 2-bit mode, compression, or use a larger image.</div>
          )}
          {likelyFitsCompressed && (
            <div className="notice warn">Raw file exceeds capacity — DEFLATE compression will attempt to fit it.</div>
          )}
        </div>

        {/* 3. Passphrase */}
        <div className="rail-section">
          <div className="rail-head">
            <span className="rail-label">Passphrase</span>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={handleGeneratePassphrase}
              disabled={isProcessing}
            >
              Generate
            </button>
          </div>

          <div className="input-wrap">
            <input
              id="hidex-encrypt-password"
              type={isPasswordVisible ? 'text' : 'password'}
              className="field-input pad-r mono"
              placeholder="Enter passphrase"
              value={password}
              disabled={isProcessing}
              onChange={(e) => {
                setPassword(e.target.value);
                if (result) setResultStale(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hasPayload && coverImage && password && !isProcessing) {
                  handleEmbed();
                }
              }}
            />
            <button
              type="button"
              className="field-end-btn"
              onClick={() => setIsPasswordVisible((v) => !v)}
              aria-label={isPasswordVisible ? 'Hide passphrase' : 'Show passphrase'}
            >
              {isPasswordVisible ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
            </button>
          </div>

          {password && <PasswordStrengthMeter analysis={passwordAnalysis} />}
        </div>

        {/* 4. Engine Options (progressive disclosure) */}
        <div className="rail-section">
          <button
            type="button"
            className="drawer-trigger"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
          >
            <span style={{ fontWeight: 600, fontSize: '0.86rem', color: 'var(--ink)' }}>Engine</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <span className="drawer-summary">
                {bitsPerChannel}-bit · {scatter ? 'Feistel' : 'Seq'} · {compress ? 'DEFLATE' : 'Raw'}
              </span>
              {showAdvanced ? <ChevronUpIcon size={13} /> : <ChevronDownIcon size={13} />}
            </span>
          </button>

          {showAdvanced && (
            <div className="drawer-body">
              <div className="setting-row">
                <div>
                  <div className="setting-name">Bit depth</div>
                  <div className="setting-hint">1-bit stealth or 2-bit capacity</div>
                </div>
                <div className="pair-switch">
                  <button
                    type="button"
                    className={`pair-btn mono ${bitsPerChannel === 1 ? 'active' : ''}`}
                    disabled={isProcessing}
                    onClick={() => {
                      setBitsPerChannel(1);
                      if (result) setResultStale(true);
                    }}
                  >
                    1-bit
                  </button>
                  <button
                    type="button"
                    className={`pair-btn mono ${bitsPerChannel === 2 ? 'active' : ''}`}
                    disabled={isProcessing}
                    onClick={() => {
                      setBitsPerChannel(2);
                      if (result) setResultStale(true);
                    }}
                  >
                    2-bit
                  </button>
                </div>
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-name">Feistel scatter</div>
                  <div className="setting-hint">Keyed dispersion across full frame</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={scatter}
                  className={`toggle ${scatter ? 'on' : ''}`}
                  disabled={isProcessing}
                  onClick={() => {
                    setScatter((v) => !v);
                    if (result) setResultStale(true);
                  }}
                />
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-name">DEFLATE compression</div>
                  <div className="setting-hint">Shrinks compressible files before encrypting</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={compress}
                  className={`toggle ${compress ? 'on' : ''}`}
                  disabled={isProcessing}
                  onClick={() => {
                    setCompress((v) => !v);
                    if (result) setResultStale(true);
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* 5. Primary Action & Export */}
        <div className="rail-section rail-grow" style={{ justifyContent: 'flex-end', gap: '0.6rem' }}>
          {errorMsg && <div className="notice err">{errorMsg}</div>}

          {isProcessing && progress && (
            <div className="prog-wrap">
              <div className="prog-track">
                <div className="prog-fill" style={{ width: `${progress.progress}%` }} />
              </div>
              <div className="prog-meta">
                <span>{progress.message}</span>
                <span>{progress.progress}%</span>
              </div>
            </div>
          )}

          {result ? (
            <>
              {resultStale && (
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={handleEmbed}
                  disabled={isProcessing || !hasPayload || !coverImage || !password || hasCapacityError}
                >
                  Re-encrypt with changes
                </button>
              )}
              <button type="button" className="btn btn-primary btn-block" onClick={handleDownloadPng}>
                <DownloadIcon size={16} /> Download PNG
              </button>
              <div className="btn-grid">
                <button type="button" className="btn btn-secondary" onClick={handleDownloadZip}>
                  Safe .zip
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setIsShareOpen(true)}>
                  Export…
                </button>
              </div>
              <div className="rail-head" style={{ marginTop: '0.2rem' }}>
                <button type="button" className="btn btn-ghost" onClick={handleCopyImage}>
                  <CopyIcon size={12} /> Copy
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() =>
                    onInspectFile(new File([result.stegoBlob], outputFileName, { type: 'image/png' }))
                  }
                >
                  Inspect bits
                </button>
                <button type="button" className="btn btn-ghost" onClick={handleReset}>
                  Reset
                </button>
              </div>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={handleEmbed}
              disabled={isProcessing || !hasPayload || !coverImage || !password || hasCapacityError}
            >
              {isProcessing ? (
                <>
                  <LoaderIcon size={14} /> Processing…
                </>
              ) : (
                'Encrypt & hide payload'
              )}
            </button>
          )}
        </div>
      </aside>

      {result && (
        <ShareModal
          isOpen={isShareOpen}
          onClose={() => setIsShareOpen(false)}
          stegoBlob={result.stegoBlob}
          fileName={outputFileName}
          onNotify={onNotify}
        />
      )}
    </>
  );
};
