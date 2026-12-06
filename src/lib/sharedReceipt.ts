export const SHARED_RECEIPT_CACHE = 'famicash-shared-receipt-v1';
export const SHARED_RECEIPT_KEY = '/shared-receipt-pending';

export interface ConsumedSharedReceipt {
  file: File | null;
  sharedTitle: string;
  sharedText: string;
}

export async function consumePendingSharedReceipt(): Promise<ConsumedSharedReceipt | null> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    return null;
  }

  try {
    const url = new URL(window.location.href);
    const hasShareParam = url.searchParams.has('shared_receipt');
    if (hasShareParam) {
      url.searchParams.delete('shared_receipt');
      const cleaned = `${url.pathname}${url.search ? url.search : ''}${url.hash}`;
      window.history.replaceState({}, '', cleaned || '/');
    }

    const cache = await window.caches.open(SHARED_RECEIPT_CACHE);
    const response = await cache.match(SHARED_RECEIPT_KEY);
    if (!response) {
      return null;
    }

    const mimeType = response.headers.get('Content-Type') || 'application/octet-stream';
    const rawFilename = response.headers.get('X-Share-Filename') || 'comprovante-pix';
    const rawTitle = response.headers.get('X-Share-Title') || '';
    const rawText = response.headers.get('X-Share-Text') || '';

    const filename = decodeURIComponent(rawFilename);
    const sharedTitle = decodeURIComponent(rawTitle);
    const sharedText = decodeURIComponent(rawText);

    const blob = await response.blob();
    await cache.delete(SHARED_RECEIPT_KEY);

    if (blob.size <= 0) {
      return { file: null, sharedTitle, sharedText };
    }

    const file = new File([blob], filename, { type: mimeType });
    return { file, sharedTitle, sharedText };
  } catch {
    return null;
  }
}
