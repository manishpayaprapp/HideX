import React, { useState, useEffect, useRef } from 'react';
import { FileDropzone } from './ui/FileDropzone';
import { LoaderIcon } from './ui/Icons';
import { pixelsToObjectUrl, runAnalyzeJob } from '../services/engineClient';
import { renderBitPlane, type ImageStegoAnalysis } from '../services/steganographyService';
import { formatBytes } from '../utils/fileUtils';

type PlaneMode = 'original' | 'all' | 'r' | 'g' | 'b';

interface InspectorViewProps {
  externalFile: File | null;
  onConsumeExternal: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const InspectorView: React.FC<InspectorViewProps> = ({
  externalFile,
  onConsumeExternal,
  onNotify,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<ImageStegoAnalysis | null>(null);
  const [rawPixels, setRawPixels] = useState<Uint8ClampedArray | null>(null);
  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [planeMode, setPlaneMode] = useState<PlaneMode>('all');
  const [planeUrls, setPlaneUrls] = useState<Partial<Record<PlaneMode, string>>>({});
  const [isLoading, setIsLoading] = useState(false);

  const createdUrlsRef = useRef<string[]>([]);

  const cleanupUrls = () => {
    createdUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    createdUrlsRef.current = [];
  };

  useEffect(() => {
    return () => cleanupUrls();
  }, []);

  useEffect(() => {
    if (externalFile) {
      setFile(externalFile);
      onConsumeExternal();
    }
  }, [externalFile, onConsumeExternal]);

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
            setFile(new File([blob], 'pasted-inspect.png', { type: blob.type }));
            onNotify('Image pasted for inspection', 'info');
            e.preventDefault();
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onNotify]);

  useEffect(() => {
    let cancelled = false;
    cleanupUrls();
    setPlaneUrls({});
    setAnalysis(null);
    setRawPixels(null);
    setOriginalUrl(null);

    if (!file) return;

    setIsLoading(true);
    (async () => {
      try {
        const res = await runAnalyzeJob(file);
        if (cancelled) {
          URL.revokeObjectURL(res.imageUrl);
          return;
        }
        createdUrlsRef.current.push(res.imageUrl);
        setAnalysis(res.analysis);
        setRawPixels(res.pixels);
        setOriginalUrl(res.imageUrl);
        setPlaneUrls({ original: res.imageUrl });
      } catch {
        if (!cancelled) onNotify('Failed to inspect image', 'error');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [file, onNotify]);

  useEffect(() => {
    let cancelled = false;
    if (!rawPixels || !analysis || planeMode === 'original' || planeUrls[planeMode]) return;

    (async () => {
      const planeData = renderBitPlane(rawPixels, planeMode);
      const url = await pixelsToObjectUrl(planeData, analysis.width, analysis.height);
      if (cancelled) {
        URL.revokeObjectURL(url);
        return;
      }
      createdUrlsRef.current.push(url);
      setPlaneUrls((prev) => ({ ...prev, [planeMode]: url }));
    })();

    return () => {
      cancelled = true;
    };
  }, [rawPixels, analysis, planeMode, planeUrls]);

  const activeImageUrl = planeMode === 'original' ? originalUrl : planeUrls[planeMode];

  const profileLabel =
    analysis?.assessment === 'dense'
      ? { text: 'Dense LSB entropy', cls: 'warn' }
      : analysis?.assessment === 'elevated'
        ? { text: 'Elevated uniformity', cls: 'warn' }
        : { text: 'Natural profile', cls: 'ok' };

  return (
    <>
      <section className="stage-pane" aria-label="Bit-plane canvas">
        <div className="stage-toolbar">
          <div className="stage-file-label">
            {file && analysis ? (
              <>
                <strong>{file.name}</strong>
                <span className="stage-dim">
                  {analysis.width}×{analysis.height}
                </span>
              </>
            ) : (
              <span className="stage-dim">Inspector · LSB Bit-Plane Lab</span>
            )}
          </div>

          {analysis && (
            <div className="inline-tabs" role="tablist" aria-label="Bit plane">
              {(
                [
                  { id: 'original', label: 'Original' },
                  { id: 'all', label: 'RGB' },
                  { id: 'r', label: 'R' },
                  { id: 'g', label: 'G' },
                  { id: 'b', label: 'B' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={planeMode === item.id}
                  className={`inline-tab ${planeMode === item.id ? 'active' : ''}`}
                  onClick={() => setPlaneMode(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="stage-surface">
          {analysis ? (
            <div className="stage-img-wrap">
              {activeImageUrl ? (
                <img
                  src={activeImageUrl}
                  alt={`${planeMode} bit plane`}
                  style={{ imageRendering: planeMode === 'original' ? 'auto' : 'pixelated' }}
                />
              ) : (
                <div style={{ padding: '2rem', color: 'var(--ink-3)', display: 'flex', gap: 8, alignItems: 'center' }}>
                  <LoaderIcon size={15} /> Rendering bit-plane…
                </div>
              )}
            </div>
          ) : (
            <div className="empty-frame">
              <div className="crop-br" />
              <h1 className="empty-headline">Inspect the lowest bit.</h1>
              <p className="empty-sub">
                Drop any image to amplify its red, green, and blue least-significant bit planes, entropy, and pair-of-values uniformity.
              </p>
            </div>
          )}
        </div>

        {analysis && (
          <div className="stage-statusline">
            <div className="stat-group">
              <span className="stat-item">
                <span className="stat-k">ENTROPY</span>
                <span className="stat-v">{analysis.lsbByteEntropy.toFixed(3)} / 8</span>
              </span>
              <span className="stat-item">
                <span className="stat-k">POV</span>
                <span className="stat-v">{(analysis.chiSquareUniformity * 100).toFixed(1)}%</span>
              </span>
              <span className="stat-item">
                <span className="stat-k">ONES</span>
                <span className="stat-v">{(analysis.lsbOnesRatio * 100).toFixed(2)}%</span>
              </span>
            </div>
            <span className={`stat-v ${profileLabel.cls}`}>{profileLabel.text}</span>
          </div>
        )}
      </section>

      <aside className="rail-pane" aria-label="Inspection telemetry">
        <div className="rail-section">
          <div className="rail-head">
            <span className="rail-label">Image source</span>
            {file && (
              <button type="button" className="btn btn-ghost" onClick={() => setFile(null)}>
                Clear
              </button>
            )}
          </div>
          <FileDropzone
            id="hidex-inspector-file"
            file={file}
            onFileChange={setFile}
            accept="image/png,image/jpeg,image/webp,image/bmp"
            showImagePreview
            prompt="Drop image or Ctrl+V"
            hint="Analyzed locally in worker"
            metaSuffix={analysis ? `${analysis.width}×${analysis.height}` : undefined}
          />
        </div>

        {isLoading && (
          <div className="rail-section" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, color: 'var(--ink-2)', fontSize: '0.8rem' }}>
            <LoaderIcon size={14} /> Sampling pixels…
          </div>
        )}

        {analysis && (
          <>
            <div className="rail-section">
              <span className="rail-label">Readings</span>
              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-k">Assessment</span>
                  <span className={`kv-v ${profileLabel.cls}`}>{profileLabel.text}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-k">LSB byte entropy</span>
                  <span className="kv-v">{analysis.lsbByteEntropy.toFixed(3)} bits</span>
                </div>
                <div className="kv-row">
                  <span className="kv-k">PoV uniformity</span>
                  <span className="kv-v">{(analysis.chiSquareUniformity * 100).toFixed(1)}%</span>
                </div>
                <div className="kv-row">
                  <span className="kv-k">1-bit capacity</span>
                  <span className="kv-v">{formatBytes(analysis.capacity1BitBytes)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-k">2-bit capacity</span>
                  <span className="kv-v">{formatBytes(analysis.capacity2BitBytes)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-k">Usable pixels</span>
                  <span className="kv-v">{analysis.opaquePixels.toLocaleString()}</span>
                </div>
              </div>
            </div>

            <div className="rail-section">
              <span className="rail-label">Channel balance (% ones)</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {[
                  { label: 'R', value: analysis.lsbBalance.r, color: '#cf726b' },
                  { label: 'G', value: analysis.lsbBalance.g, color: '#7fa88e' },
                  { label: 'B', value: analysis.lsbBalance.b, color: '#7b9ab8' },
                ].map((row) => (
                  <div className="bal-row" key={row.label}>
                    <span style={{ color: row.color }}>{row.label}</span>
                    <div className="bal-track">
                      <div className="bal-fill" style={{ width: `${row.value * 100}%`, backgroundColor: row.color }} />
                      <div className="bal-mid" />
                    </div>
                    <span style={{ textAlign: 'right', color: 'var(--ink-2)' }}>
                      {(row.value * 100).toFixed(2)}%
                    </span>
                  </div>
                ))}
              </div>
              <p className="rail-sub" style={{ marginTop: '0.35rem' }}>
                Sequential embedding creates a visible top-edge band in the RGB plane. Feistel scatter disperses changes evenly across natural texture.
              </p>
            </div>
          </>
        )}
      </aside>
    </>
  );
};
