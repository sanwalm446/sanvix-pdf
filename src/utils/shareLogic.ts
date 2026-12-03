export interface ShareableFilePayload {
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  sourceLabel?: string;
}

export interface ShareCapabilities {
  hasNavigatorShare: boolean;
  canShareFiles: boolean;
}

export interface ShareResult {
  status: 'shared' | 'cancelled' | 'unsupported' | 'failed';
  message: string;
}

export function filePayloadToFile(payload: ShareableFilePayload): File {
  const copy = new Uint8Array(payload.bytes.byteLength);
  copy.set(payload.bytes);
  return new File([copy.buffer], payload.filename, {
    type: payload.mimeType || 'application/octet-stream',
  });
}

export async function browserFileToSharePayload(
  file: File,
  sourceLabel?: string
): Promise<ShareableFilePayload> {
  const buf = await file.arrayBuffer();
  return {
    filename: file.name,
    mimeType: file.type || 'application/octet-stream',
    bytes: new Uint8Array(buf),
    sourceLabel,
  };
}

export function detectShareCapabilities(
  nav: {
    share?: (data: ShareData) => Promise<void>;
    canShare?: (data?: ShareData) => boolean;
  } | undefined,
  samplePayload?: ShareableFilePayload
): ShareCapabilities {
  if (!nav || typeof nav.share !== 'function') {
    return { hasNavigatorShare: false, canShareFiles: false };
  }

  if (typeof nav.canShare !== 'function') {
    return { hasNavigatorShare: true, canShareFiles: false };
  }

  try {
    const testFile = samplePayload
      ? filePayloadToFile(samplePayload)
      : new File([new Uint8Array([37, 80, 68, 70])], 'document.pdf', {
          type: 'application/pdf',
        });
    return {
      hasNavigatorShare: true,
      canShareFiles: Boolean(nav.canShare({ files: [testFile] })),
    };
  } catch {
    return { hasNavigatorShare: true, canShareFiles: false };
  }
}

export async function shareFileWithNavigator(
  payload: ShareableFilePayload,
  options: {
    title?: string;
    text?: string;
  },
  nav: {
    share?: (data: ShareData) => Promise<void>;
    canShare?: (data?: ShareData) => boolean;
  } | undefined = typeof navigator !== 'undefined' ? navigator : undefined
): Promise<ShareResult> {
  const caps = detectShareCapabilities(nav, payload);
  if (!caps.hasNavigatorShare || !nav?.share) {
    return {
      status: 'unsupported',
      message:
        'Native share sheet is unavailable in this browser. Use Download below and attach the file manually in WhatsApp or another app.',
    };
  }

  const file = filePayloadToFile(payload);
  const title = (options.title || payload.filename).trim();
  const text = (options.text || `Sharing ${payload.filename} via Sanvix PDF`).trim();

  if (!caps.canShareFiles) {
    return {
      status: 'unsupported',
      message:
        'Direct file sharing is not supported by this browser’s share sheet. Download the file first and attach it manually in WhatsApp or your chosen app.',
    };
  }

  try {
    await nav.share({
      title,
      text,
      files: [file],
    });
    return {
      status: 'shared',
      message: `Share sheet completed for "${payload.filename}".`,
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    const msg = err instanceof Error ? err.message : String(err ?? '');
    if (name === 'AbortError' || msg.toLowerCase().includes('cancel')) {
      return {
        status: 'cancelled',
        message: 'Share cancelled. No file was sent.',
      };
    }
    if (name === 'NotAllowedError' || msg.toLowerCase().includes('permission')) {
      return {
        status: 'failed',
        message:
          'Browser blocked the share sheet request. Please try clicking Share again or download the file manually.',
      };
    }
    return {
      status: 'failed',
      message: msg || 'Native sharing failed in this browser.',
    };
  }
}

export function buildWhatsAppConfirmationUrl(
  filename: string,
  note?: string,
  recipientDigits?: string
): string {
  const cleanDigits = (recipientDigits || '').replace(/[^\d]/g, '');
  const message = note && note.trim()
    ? `${note.trim()} — File: ${filename}`
    : `Sharing document "${filename}" (attached manually from Sanvix PDF).`;
  const encoded = encodeURIComponent(message);
  if (cleanDigits.length >= 7) {
    return `https://wa.me/${cleanDigits}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}
