import fs from 'node:fs';
import path from 'node:path';

export type ServerFontKey =
  | 'noto-nastaliq-regular'
  | 'noto-nastaliq-bold'
  | 'noto-naskh-regular'
  | 'noto-naskh-bold'
  | 'sans-regular'
  | 'sans-bold'
  | 'serif-regular'
  | 'serif-bold'
  | 'mono-regular'
  | 'mono-bold';

const FONT_CANDIDATES: Record<ServerFontKey, string[]> = {
  'noto-nastaliq-regular': [
    '/usr/share/fonts/truetype/noto/NotoNastaliqUrdu-Regular.ttf',
    '/usr/share/fonts/noto/NotoNastaliqUrdu-Regular.ttf',
  ],
  'noto-nastaliq-bold': [
    '/usr/share/fonts/truetype/noto/NotoNastaliqUrdu-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoNastaliqUrdu-Regular.ttf',
  ],
  'noto-naskh-regular': [
    '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf',
    '/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf',
  ],
  'noto-naskh-bold': [
    '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf',
    '/usr/share/fonts/truetype/noto/NotoNaskhArabic-Regular.ttf',
  ],
  'sans-regular': [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  ],
  'sans-bold': [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  ],
  'serif-regular': [
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf',
  ],
  'serif-bold': [
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
  ],
  'mono-regular': [
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf',
  ],
  'mono-bold': [
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
  ],
};

// Optional local Jameel Noori Nastaleeq paths if installed on host
const JAMEEL_NOORI_CANDIDATES = [
  path.resolve(process.cwd(), 'assets/fonts/JameelNooriNastaleeq.ttf'),
  '/usr/share/fonts/truetype/jameel/JameelNooriNastaleeq.ttf',
  '/usr/share/fonts/Jameel Noori Nastaleeq Regular.ttf',
];

const fontBufferCache = new Map<string, Uint8Array>();

export function resolveFontPath(key: ServerFontKey): string | null {
  for (const candidate of FONT_CANDIDATES[key]) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function resolveSystemJameelNooriPath(): string | null {
  for (const candidate of JAMEEL_NOORI_CANDIDATES) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function loadSystemFontBytes(key: ServerFontKey): Uint8Array | null {
  const cached = fontBufferCache.get(key);
  if (cached) return cached;

  const resolved = resolveFontPath(key);
  if (!resolved) return null;

  const bytes = new Uint8Array(fs.readFileSync(resolved));
  fontBufferCache.set(key, bytes);
  return bytes;
}

export function loadUrduFontBytes(
  preference: 'jameel-noori-nastaleeq' | 'noto-nastaliq-urdu' | 'noto-naskh-arabic',
  bold = false,
  customFontBase64?: string | null
): { bytes: Uint8Array; effectiveFontName: string } | null {
  // 1. If user provided a custom Jameel Noori Nastaleeq TTF in Settings
  if (preference === 'jameel-noori-nastaleeq' && customFontBase64) {
    try {
      const cleanB64 = customFontBase64.replace(/^data:[^;]+;base64,/, '');
      const buf = Buffer.from(cleanB64, 'base64');
      if (buf.length > 1024) {
        return {
          bytes: new Uint8Array(buf),
          effectiveFontName: 'Jameel Noori Nastaleeq (Custom Embedded)',
        };
      }
    } catch {
      // Fall back cleanly if base64 is malformed
    }
  }

  // 2. Check if host OS has Jameel Noori Nastaleeq installed
  if (preference === 'jameel-noori-nastaleeq') {
    const jameelPath = resolveSystemJameelNooriPath();
    if (jameelPath) {
      const cacheKey = `jameel:${jameelPath}`;
      let bytes = fontBufferCache.get(cacheKey);
      if (!bytes) {
        bytes = new Uint8Array(fs.readFileSync(jameelPath));
        fontBufferCache.set(cacheKey, bytes);
      }
      return {
        bytes,
        effectiveFontName: 'Jameel Noori Nastaleeq',
      };
    }
  }

  // 3. Fallback to bundled/system Noto Nastaliq Urdu or Noto Naskh Arabic
  if (preference === 'noto-naskh-arabic') {
    const bytes = loadSystemFontBytes(bold ? 'noto-naskh-bold' : 'noto-naskh-regular');
    if (bytes) return { bytes, effectiveFontName: 'Noto Naskh Arabic' };
  }

  const nastaliqBytes = loadSystemFontBytes(bold ? 'noto-nastaliq-bold' : 'noto-nastaliq-regular');
  if (nastaliqBytes) {
    return {
      bytes: nastaliqBytes,
      effectiveFontName:
        preference === 'jameel-noori-nastaleeq'
          ? 'Noto Nastaliq Urdu (Nastaleeq Fallback)'
          : 'Noto Nastaliq Urdu',
    };
  }

  const naskhFallback = loadSystemFontBytes('noto-naskh-regular');
  if (naskhFallback) {
    return { bytes: naskhFallback, effectiveFontName: 'Noto Naskh Arabic' };
  }

  return null;
}

export function getFontAvailabilitySummary() {
  return {
    jameelNooriSystemInstalled: Boolean(resolveSystemJameelNooriPath()),
    notoNastaliqAvailable: Boolean(resolveFontPath('noto-nastaliq-regular')),
    notoNaskhAvailable: Boolean(resolveFontPath('noto-naskh-regular')),
    sansAvailable: Boolean(resolveFontPath('sans-regular')),
  };
}
