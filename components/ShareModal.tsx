import React, { useState, useEffect, useCallback } from 'react';
import { Modal } from './ui/Modal';
import { createZipBlob } from '../utils/zipUtils';

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  stegoBlob: Blob;
  fileName: string;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  onClose,
  stegoBlob,
  fileName,
  onNotify,
}) => {
  const [canShare, setCanShare] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof navigator.share === 'function') {
      if (typeof navigator.canShare === 'function') {
        const probe = new File([new Uint8Array(1)], 'probe.png', { type: 'image/png' });
        setCanShare(navigator.canShare({ files: [probe] }));
      } else {
        setCanShare(true);
      }
    }
  }, []);

  const handleDownloadZip = useCallback(async () => {
    setBusy(true);
    try {
      const data = new Uint8Array(await stegoBlob.arrayBuffer());
      const zipBlob = createZipBlob([{ name: fileName, data }]);
      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName.replace(/\.png$/i, '') + '.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify('Saved uncompressed .zip archive', 'success');
      onClose();
    } catch {
      onNotify('Failed to build archive', 'error');
    } finally {
      setBusy(false);
    }
  }, [stegoBlob, fileName, onClose, onNotify]);

  const handleDownloadPng = useCallback(() => {
    const url = URL.createObjectURL(stegoBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify('Saved lossless PNG', 'success');
    onClose();
  }, [stegoBlob, fileName, onClose, onNotify]);

  const handleWebShare = useCallback(async () => {
    setBusy(true);
    try {
      const file = new File([stegoBlob], fileName, { type: 'image/png' });
      await navigator.share({
        files: [file],
        title: 'HideX Image',
        text: 'Protected PNG generated locally with HideX.',
      });
      onClose();
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        onNotify('Native share sheet unavailable', 'error');
      }
    } finally {
      setBusy(false);
    }
  }, [stegoBlob, fileName, onClose, onNotify]);

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Export image">
      <p className="rail-sub" style={{ fontSize: '0.81rem', color: 'var(--ink-2)' }}>
        Messaging platforms recompress PNGs and erase hidden pixel bits. Sending as an uncompressed <strong>.zip</strong> preserves the file bit-for-bit.
      </p>

      <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={handleDownloadZip}>
        {busy ? 'Packaging…' : 'Download safe .zip'}
      </button>

      <div className={canShare ? 'btn-grid' : ''}>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ width: canShare ? undefined : '100%' }}
          disabled={busy}
          onClick={handleDownloadPng}
        >
          Lossless PNG
        </button>
        {canShare && (
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={handleWebShare}>
            Share sheet
          </button>
        )}
      </div>

      <div className="notice warn">
        Send the passphrase separately from the image file.
      </div>
    </Modal>
  );
};
