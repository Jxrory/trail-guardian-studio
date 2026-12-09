export function downloadText(fileName: string, text: string): void {
  downloadBlob(new Blob([text], { type: 'application/gpx+xml;charset=utf-8' }), fileName);
}

export function downloadBytes(fileName: string, bytes: Uint8Array, mime = 'application/zip'): void {
  downloadBlob(new Blob([bytes as BlobPart], { type: mime }), fileName);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
