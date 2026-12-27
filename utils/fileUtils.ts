export type FileType =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'archive'
  | 'code'
  | 'text'
  | 'document'
  | 'unknown';

export function getFileType(fileName: string): FileType {
  const extension = fileName.split('.').pop()?.toLowerCase();
  if (!extension) return 'unknown';

  if (['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'bmp'].includes(extension)) return 'image';
  if (['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(extension)) return 'video';
  if (['mp3', 'wav', 'ogg', 'flac', 'm4a'].includes(extension)) return 'audio';
  if (extension === 'pdf') return 'pdf';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2'].includes(extension)) return 'archive';
  if (['js', 'jsx', 'ts', 'tsx', 'html', 'css', 'json', 'py', 'java', 'c', 'cpp', 'rs', 'go', 'sql', 'yaml', 'yml', 'xml', 'sh'].includes(extension)) return 'code';
  if (['txt', 'md', 'rtf', 'csv', 'log'].includes(extension)) return 'text';
  if (['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt'].includes(extension)) return 'document';

  return 'unknown';
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const k = 1024;
  const units = ['KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)) - 1);
  return `${(bytes / Math.pow(k, i + 1)).toFixed(decimals)} ${units[i]}`;
}

export function sanitizeDownloadName(name: string): string {
  const trimmed = name.trim() || 'recovered-file';
  return trimmed.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
}

export function isPreviewableText(fileName: string, mimeType: string, kind: 'file' | 'text'): boolean {
  if (kind === 'text') return true;
  if (mimeType.startsWith('text/')) return true;
  if (['application/json', 'application/xml', 'application/javascript'].includes(mimeType)) return true;
  const ft = getFileType(fileName);
  return ft === 'text' || ft === 'code';
}

export function isPreviewableImage(fileName: string, mimeType: string): boolean {
  if (mimeType.startsWith('image/') && !mimeType.includes('svg')) return true;
  const ext = fileName.split('.').pop()?.toLowerCase();
  return !!ext && ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext);
}
