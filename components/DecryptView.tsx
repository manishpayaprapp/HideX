import React, { useState, useCallback, useEffect, useRef } from 'react';
import { FileDropzone } from './ui/FileDropzone';
import { EyeIcon, EyeOffIcon, DownloadIcon, CopyIcon, CheckIcon, LoaderIcon } from './ui/Icons';
import { runExtractJob, type ExtractJobOutput, type ProgressEvent } from '../services/engineClient';
import {
  formatBytes,
  isPreviewableImage,
  isPreviewableText,
  sanitizeDownloadName,
} from '../utils/fileUtils';

interface DecryptViewProps {
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const textDecoder = new TextDecoder();

export const DecryptView: React.FC<DecryptViewProps> = ({ onNotify }) => {
  const [stegoFile, setStegoFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState<ProgressEvent | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [output, setOutput] = useState<ExtractJobOutput | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  const urlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const clearResult = useCallback(() => {
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setDownloadUrl(null);
    setTextPreview(null);
    setOutput(null);
    setErrorMsg(null);
    setCopiedHash(false);
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type === 'image/png') {
          const blob = item.getAsFile();
          if (blob) {
            setStegoFile(new File([blob], 'pasted-stego.png', { type: 'image/png' }));
            clearResult();
            onNotify('Stego PNG pasted', 'info');
            e.preventDefault();
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [clearResult, onNotify]);

  const isLossyFormat =
    stegoFile !== null &&
    stegoFile.type !== 'image/png' &&
    !stegoFile.name.toLowerCase().endsWith('.png');

  const handleDecrypt = useCallback(async () => {
    if (!stegoFile || !password) {
      setErrorMsg('Provide both the PNG image and passphrase.');
      return;
    }

    clearResult();
    setIsProcessing(true);
    setErrorMsg(null);
    setProgress({ stage: 'scan', progress: 4, message: 'Preparing scanner…' });

    try {
      const res = await runExtractJob({ stegoFile, password }, (ev) => {
        if (mountedRef.current) setProgress(ev);
      });
      const { result } = res;
      const safeMime = result.mimeType || 'application/octet-stream';
      const blob = new Blob([result.bytes.slice().buffer as ArrayBuffer], { type: safeMime });
      const url = URL.createObjectURL(blob);
      if (!mountedRef.current) {
        URL.revokeObjectURL(url);
        return;
      }
      urlRef.current = url;

      setDownloadUrl(url);
      setOutput(res);

      if (isPreviewableText(result.fileName, safeMime, result.kind) && result.bytes.byteLength <= 128_000) {
        setTextPreview(textDecoder.decode(result.bytes));
      } else {
        setTextPreview(null);
      }

      setProgress(null);
      onNotify('Payload authenticated & unlocked', 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Decryption failed.';
      setErrorMsg(message);
      setProgress(null);
      onNotify(message, 'error');
    } finally {
      setIsProcessing(false);
    }
  }, [stegoFile, password, clearResult, onNotify]);

  const handleDownload = () => {
    if (!output || !downloadUrl) return;
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = sanitizeDownloadName(output.result.fileName);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onNotify('Recovered file saved', 'success');
  };

  const handleCopyText = async () => {
    if (!textPreview) return;
    try {
      await navigator.clipboard.writeText(textPreview);
      onNotify('Copied decrypted text', 'success');
    } catch {
      onNotify('Could not copy text', 'error');
    }
  };

  const handleCopyHash = async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output.result.sha256);
      setCopiedHash(true);
      onNotify('SHA-256 copied', 'info');
      window.setTimeout(() => setCopiedHash(false), 1600);
    } catch {
      onNotify('Could not copy checksum', 'error');
    }
  };

  const handleReset = () => {
    clearResult();
    setStegoFile(null);
    setPassword('');
  };

  const showImgPreview =
    output !== null &&
    downloadUrl !== null &&
    isPreviewableImage(output.result.fileName, output.result.mimeType);

  return (
    <>
      <section className="stage-pane" aria-label="Recovered payload view">
        <div className="stage-toolbar">
          <div className="stage-file-label">
            {output ? (
              <>
                <strong>{output.result.fileName}</strong>
                <span style={{ color: 'var(--ok)', fontFamily: 'var(--font-mono)', fontSize: '0.7rem' }}>
                  · verified v{output.result.version}
                </span>
              </>
            ) : stegoFile ? (
              <>
                <strong>{stegoFile.name}</strong>
                <span className="stage-dim">{formatBytes(stegoFile.size)}</span>
              </>
            ) : (
              <span className="stage-dim">Reveal · Waiting for PNG</span>
            )}
          </div>
        </div>

        <div className="stage-surface">
          {output && downloadUrl ? (
            <div className="artifact-stage">
              <div className="artifact-top">
                <div>
                  <h1 className="artifact-name">{output.result.fileName}</h1>
                  <div className="artifact-sub">
                    {formatBytes(output.result.originalSize)} · {output.result.mimeType}
                  </div>
                </div>
                {textPreview !== null && (
                  <button type="button" className="btn btn-secondary" onClick={handleCopyText}>
                    <CopyIcon size={13} /> Copy text
                  </button>
                )}
              </div>

              {textPreview !== null && <pre className="preview-pre">{textPreview}</pre>}

              {showImgPreview && (
                <div className="stage-img-wrap" style={{ alignSelf: 'flex-start' }}>
                  <img src={downloadUrl} alt={output.result.fileName} />
                </div>
              )}

              <div className="checksum-bar">
                <span style={{ color: 'var(--ink-3)', flexShrink: 0 }}>SHA-256</span>
                <span className="checksum-val">{output.result.sha256}</span>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 24, height: 24 }}
                  onClick={handleCopyHash}
                  aria-label="Copy SHA-256"
                >
                  {copiedHash ? <CheckIcon size={13} style={{ color: 'var(--ok)' }} /> : <CopyIcon size={13} />}
                </button>
              </div>
            </div>
          ) : (
            <div className="empty-frame">
              <div className="crop-br" />
              <h1 className="empty-headline">Unlock what is hidden.</h1>
              <p className="empty-sub">
                Without the matching passphrase, scattered headers remain indistinguishable from pixel noise. Bit depth, scatter mode, and v1 frames are detected automatically.
              </p>
            </div>
          )}
        </div>

        {output && (
          <div className="stage-statusline">
            <div className="stat-group">
              <span className="stat-item">
                <span className="stat-k">MODE</span>
                <span className="stat-v">
                  {output.bitsPerChannel}-bit {output.scatter ? 'Feistel' : 'Sequential'}
                </span>
              </span>
              <span className="stat-item">
                <span className="stat-k">KDF</span>
                <span className="stat-v">{(output.result.iterations / 1000).toFixed(0)}k rounds</span>
              </span>
              <span className="stat-item">
                <span className="stat-k">DEFLATE</span>
                <span className="stat-v">{output.result.compressed ? 'Yes' : 'No'}</span>
              </span>
            </div>
            <span className="stat-k">{output.totalElapsedMs} ms</span>
          </div>
        )}
      </section>

      <aside className="rail-pane" aria-label="Decryption controls">
        <div className="rail-section">
          <div className="rail-head">
            <span className="rail-label">Stego PNG</span>
            {(stegoFile || password || output) && !isProcessing && (
              <button type="button" className="btn btn-ghost" onClick={handleReset}>
                Clear
              </button>
            )}
          </div>

          <FileDropzone
            id="hidex-stego-input"
            file={stegoFile}
            onFileChange={(f) => {
              setStegoFile(f);
              clearResult();
            }}
            accept="image/png"
            disabled={isProcessing}
            showImagePreview
            prompt="Drop PNG or Ctrl+V"
            hint="Original unmodified PNG only"
          />

          {isLossyFormat && (
            <div className="notice warn">
              This is not a PNG. Lossy formats (JPEG/WebP) discard least-significant bits and break extraction.
            </div>
          )}
        </div>

        <div className="rail-section">
          <span className="rail-label">Passphrase</span>
          <div className="input-wrap">
            <input
              id="hidex-decrypt-password"
              type={isPasswordVisible ? 'text' : 'password'}
              className="field-input pad-r mono"
              placeholder="Enter passphrase"
              value={password}
              disabled={isProcessing}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && stegoFile && password && !isProcessing) {
                  handleDecrypt();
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
        </div>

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

          {output ? (
            <>
              <button type="button" className="btn btn-primary btn-block" onClick={handleDownload}>
                <DownloadIcon size={16} /> Download {output.result.kind === 'text' ? 'note' : 'file'}
              </button>
              <button type="button" className="btn btn-secondary btn-block" onClick={handleReset}>
                Reveal another
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={handleDecrypt}
              disabled={isProcessing || !stegoFile || !password}
            >
              {isProcessing ? (
                <>
                  <LoaderIcon size={14} /> Scanning…
                </>
              ) : (
                'Scan & unlock'
              )}
            </button>
          )}
        </div>
      </aside>
    </>
  );
};
