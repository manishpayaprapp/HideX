import React, { useState, useCallback, useEffect, useRef } from 'react';
import { UploadIcon, FileIcon, XIcon } from './Icons';
import { formatBytes, getFileType } from '../../utils/fileUtils';

interface FileDropzoneProps {
  id: string;
  file: File | null;
  onFileChange: (file: File | null) => void;
  accept?: string;
  disabled?: boolean;
  prompt: string;
  hint?: string;
  showImagePreview?: boolean;
  metaSuffix?: string;
}

export const FileDropzone: React.FC<FileDropzoneProps> = ({
  id,
  file,
  onFileChange,
  accept,
  disabled = false,
  prompt,
  hint,
  showImagePreview = false,
  metaSuffix,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (file && showImagePreview && file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setPreviewUrl(null);
  }, [file, showImagePreview]);

  const handleDrag = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (disabled) return;
      if (e.type === 'dragenter' || e.type === 'dragover') {
        setIsDragging(true);
      } else if (e.type === 'dragleave') {
        setIsDragging(false);
      }
    },
    [disabled]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);
      if (!disabled && e.dataTransfer.files?.[0]) {
        onFileChange(e.dataTransfer.files[0]);
      }
    },
    [disabled, onFileChange]
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) {
      onFileChange(e.target.files[0]);
    }
    e.target.value = '';
  };

  const classes = [
    'dz',
    isDragging ? 'dragging' : '',
    file ? 'filled' : '',
    disabled ? 'disabled' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={prompt}
      onDragEnter={handleDrag}
      onDragOver={handleDrag}
      onDragLeave={handleDrag}
      onDrop={handleDrop}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
    >
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={handleChange}
        style={{ display: 'none' }}
      />

      {file ? (
        <>
          {previewUrl ? (
            <img src={previewUrl} alt="Selected preview" className="dz-thumb" />
          ) : (
            <div className="dz-icon">
              <FileIcon fileType={getFileType(file.name)} size={18} />
            </div>
          )}
          <div className="dz-body">
            <div className="dz-primary">{file.name}</div>
            <div className="dz-secondary">
              {formatBytes(file.size)}
              {metaSuffix ? ` · ${metaSuffix}` : ''}
            </div>
          </div>
          {!disabled && (
            <button
              type="button"
              className="icon-btn"
              style={{ width: 30, height: 30 }}
              title="Remove"
              aria-label="Remove file"
              onClick={(e) => {
                e.stopPropagation();
                onFileChange(null);
              }}
            >
              <XIcon size={15} />
            </button>
          )}
        </>
      ) : (
        <>
          <div className="dz-icon">
            <UploadIcon size={17} />
          </div>
          <div className="dz-body">
            <div className="dz-primary">{prompt}</div>
            {hint && <div className="dz-secondary">{hint}</div>}
          </div>
        </>
      )}
    </div>
  );
};
