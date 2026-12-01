import { currentDownloadRef, stampBlob } from '../download-otp/download-stamp';

/**
 * Opens a PDF the server built (e.g. the visit summary) in a new tab, stamped
 * with the current Download ID like every other download.
 */
export async function openServerPdf(blob: Blob, fileName: string): Promise<void> {
  const ref = currentDownloadRef();
  const stamped = ref ? await stampBlob(blob, fileName, ref).catch(() => null) : null;
  const url = URL.createObjectURL(stamped ?? blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A blob request's error body is a Blob too — read the server's `error` text out of it. */
export async function serverPdfErrorMessage(err: any, fallback: string): Promise<string> {
  try {
    const text = err?.error instanceof Blob ? await err.error.text() : '';
    return (text && JSON.parse(text)?.error) || fallback;
  } catch {
    return fallback;
  }
}
