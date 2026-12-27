import React from 'react';
import type { FileType } from '../../utils/fileUtils';

interface IconProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
}

const BaseIcon: React.FC<IconProps & { children: React.ReactNode }> = ({
  size = 18,
  children,
  ...props
}) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    {...props}
  >
    {children}
  </svg>
);

export const HideXLogoMark: React.FC<{ size?: number }> = ({ size = 21 }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="18" height="18" rx="4.5" stroke="currentColor" strokeWidth="1.45" />
    <path d="M5.75 5.75 14.25 14.25M14.25 5.75 5.75 14.25" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    <rect x="8.1" y="8.1" width="3.8" height="3.8" rx="1" fill="var(--canvas, #0f0f0e)" />
    <rect x="8.8" y="8.8" width="2.4" height="2.4" rx="0.6" fill="currentColor" />
  </svg>
);

export const LockIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="3" y="11" width="18" height="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </BaseIcon>
);

export const UnlockIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="3" y="11" width="18" height="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 9.9-1" />
  </BaseIcon>
);

export const ScanIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M3 7V5a2 2 0 0 1 2-2h2" />
    <path d="M17 3h2a2 2 0 0 1 2 2v2" />
    <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
    <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
    <line x1="7" y1="12" x2="17" y2="12" />
    <circle cx="12" cy="12" r="2.2" />
  </BaseIcon>
);

export const ShieldCheckIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <path d="m9 12 2 2 4-4" />
  </BaseIcon>
);

export const UploadIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </BaseIcon>
);

export const DownloadIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </BaseIcon>
);

export const EyeIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
    <circle cx="12" cy="12" r="3" />
  </BaseIcon>
);

export const EyeOffIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
    <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
    <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
    <line x1="2" y1="2" x2="22" y2="22" />
  </BaseIcon>
);

export const KeyIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <circle cx="7.5" cy="15.5" r="5.5" />
    <path d="m21 2-9.6 9.6" />
    <path d="m15.5 7.5 3 3L22 7l-3-3" />
  </BaseIcon>
);

export const DiceIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="3" y="3" width="18" height="18" rx="3" />
    <circle cx="8.5" cy="8.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="15.5" cy="8.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    <circle cx="8.5" cy="15.5" r="1" fill="currentColor" stroke="none" />
    <circle cx="15.5" cy="15.5" r="1" fill="currentColor" stroke="none" />
  </BaseIcon>
);

export const ImageIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="8.5" cy="8.5" r="1.5" />
    <polyline points="21 15 16 10 5 21" />
  </BaseIcon>
);

export const SparklesIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
  </BaseIcon>
);

export const CopyIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </BaseIcon>
);

export const ShareIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <circle cx="18" cy="5" r="3" />
    <circle cx="6" cy="12" r="3" />
    <circle cx="18" cy="19" r="3" />
    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
  </BaseIcon>
);

export const ArchiveIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="2" y="3" width="20" height="5" rx="1" />
    <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
    <path d="M10 12h4" />
  </BaseIcon>
);

export const CheckIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <polyline points="20 6 9 17 4 12" />
  </BaseIcon>
);

export const AlertTriangleIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </BaseIcon>
);

export const XIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </BaseIcon>
);

export const ChevronDownIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <polyline points="6 9 12 15 18 9" />
  </BaseIcon>
);

export const ChevronUpIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <polyline points="18 15 12 9 6 15" />
  </BaseIcon>
);

export const SunIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </BaseIcon>
);

export const MoonIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </BaseIcon>
);

export const CpuIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <rect x="9" y="9" width="6" height="6" />
    <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" />
  </BaseIcon>
);

export const SlidersIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="3" />
    <line x1="1" y1="14" x2="7" y2="14" />
    <line x1="9" y1="8" x2="15" y2="8" />
    <line x1="17" y1="16" x2="23" y2="16" />
  </BaseIcon>
);

export const CompareArrowsIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <polyline points="8 7 3 12 8 17" />
    <polyline points="16 7 21 12 16 17" />
  </BaseIcon>
);

export const RotateCcwIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </BaseIcon>
);

export const LoaderIcon: React.FC<IconProps> = ({ className, ...p }) => (
  <BaseIcon className={`spin ${className ?? ''}`} {...p}>
    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
  </BaseIcon>
);

export const FileGenericIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
  </BaseIcon>
);

export const FileCodeIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <polyline points="10 13 8 15 10 17" />
    <polyline points="14 13 16 15 14 17" />
  </BaseIcon>
);

export const FileTextIcon: React.FC<IconProps> = (p) => (
  <BaseIcon {...p}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
    <line x1="8" y1="13" x2="16" y2="13" />
    <line x1="8" y1="17" x2="13" y2="17" />
  </BaseIcon>
);

export const FileIcon: React.FC<{ fileType: FileType } & IconProps> = ({ fileType, ...props }) => {
  switch (fileType) {
    case 'image':
      return <ImageIcon {...props} />;
    case 'code':
      return <FileCodeIcon {...props} />;
    case 'text':
    case 'pdf':
    case 'document':
      return <FileTextIcon {...props} />;
    case 'archive':
      return <ArchiveIcon {...props} />;
    default:
      return <FileGenericIcon {...props} />;
  }
};
