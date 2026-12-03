import type {
  ImageCropRect,
  PassportPreset,
  PassportPresetId,
  PassportSheetPaper,
  PassportUnit,
} from '../types/pdf';

export const PASSPORT_PRESETS: PassportPreset[] = [
  {
    id: 'pk-uk-eu-35x45',
    label: '35 × 45 mm (Pakistan / UK / Schengen)',
    country: 'Pakistan, UK, EU / Schengen, Australia',
    width: 35,
    height: 45,
    unit: 'mm',
    notes: 'Standard CNIC, Pakistan passport, UK, and Schengen visa size.',
  },
  {
    id: 'us-in-2x2',
    label: '2 × 2 in (US / India)',
    country: 'United States & India (51 × 51 mm)',
    width: 2,
    height: 2,
    unit: 'in',
    notes: 'Square 2 × 2 inch requirement for US passport, visa, and OCI.',
  },
  {
    id: 'ca-50x70',
    label: '50 × 70 mm (Canada)',
    country: 'Canada',
    width: 50,
    height: 70,
    unit: 'mm',
    notes: 'Canadian passport and PR card standard dimensions.',
  },
  {
    id: 'cn-33x48',
    label: '33 × 48 mm (China)',
    country: 'China',
    width: 33,
    height: 48,
    unit: 'mm',
    notes: 'Chinese visa and passport photo specification.',
  },
  {
    id: 'ae-sa-40x60',
    label: '40 × 60 mm (UAE / Saudi)',
    country: 'UAE, Saudi Arabia & GCC',
    width: 40,
    height: 60,
    unit: 'mm',
    notes: 'Common Gulf ID and residency application size.',
  },
  {
    id: 'custom',
    label: 'Custom Dimensions',
    country: 'Custom mm / cm / in',
    width: 35,
    height: 45,
    unit: 'mm',
    notes: 'Enter your exact required photo dimensions and DPI.',
  },
];

export const PRINT_SHEET_PAPERS_MM: Record<
  PassportSheetPaper,
  { label: string; widthMm: number; heightMm: number }
> = {
  '4x6': { label: '4 × 6 in Photo Paper', widthMm: 152.4, heightMm: 101.6 },
  '5x7': { label: '5 × 7 in Photo Paper', widthMm: 177.8, heightMm: 127.0 },
  a4: { label: 'A4 Sheet (210 × 297 mm)', widthMm: 210, heightMm: 297 },
};

export function getPassportPresetById(id: PassportPresetId): PassportPreset {
  return PASSPORT_PRESETS.find((p) => p.id === id) ?? PASSPORT_PRESETS[0];
}

export function unitToMm(value: number, unit: PassportUnit): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (unit === 'mm') return value;
  if (unit === 'cm') return value * 10;
  return value * 25.4;
}

export function mmToPixels(mm: number, dpi: number): number {
  const safeDpi = Math.max(72, Math.min(1200, Math.round(dpi)));
  return Math.max(16, Math.round((mm / 25.4) * safeDpi));
}

export function passportSizeToPixels(
  width: number,
  height: number,
  unit: PassportUnit,
  dpi: number
): { widthPx: number; heightPx: number; widthMm: number; heightMm: number } {
  const widthMm = unitToMm(width, unit);
  const heightMm = unitToMm(height, unit);
  return {
    widthPx: mmToPixels(widthMm, dpi),
    heightPx: mmToPixels(heightMm, dpi),
    widthMm,
    heightMm,
  };
}

/**
 * Computes a centered aspect-ratio-locked crop box inside an image of size (imgW, imgH).
 */
export function computeCenteredAspectCrop(
  imgW: number,
  imgH: number,
  targetRatio: number,
  zoom = 1
): ImageCropRect {
  const safeW = Math.max(1, imgW);
  const safeH = Math.max(1, imgH);
  const safeRatio = Math.max(0.1, Math.min(10, targetRatio));
  const safeZoom = Math.max(1, Math.min(4, zoom));

  let maxCropW = safeW;
  let maxCropH = maxCropW / safeRatio;
  if (maxCropH > safeH) {
    maxCropH = safeH;
    maxCropW = maxCropH * safeRatio;
  }

  const cropW = Math.max(1, Math.round(maxCropW / safeZoom));
  const cropH = Math.max(1, Math.round(maxCropH / safeZoom));
  const left = Math.max(0, Math.round((safeW - cropW) / 2));
  const top = Math.max(0, Math.round((safeH - cropH) / 2));

  return {
    left: Math.min(safeW - cropW, left),
    top: Math.min(safeH - cropH, top),
    width: cropW,
    height: cropH,
  };
}

export function clampCropRect(
  crop: ImageCropRect,
  imgW: number,
  imgH: number
): ImageCropRect {
  const w = Math.max(16, Math.min(imgW, Math.round(crop.width)));
  const h = Math.max(16, Math.min(imgH, Math.round(crop.height)));
  const left = Math.max(0, Math.min(imgW - w, Math.round(crop.left)));
  const top = Math.max(0, Math.min(imgH - h, Math.round(crop.top)));
  return { left, top, width: w, height: h };
}

export interface SheetLayoutPlan {
  sheetWidthPx: number;
  sheetHeightPx: number;
  photoWidthPx: number;
  photoHeightPx: number;
  cols: number;
  rows: number;
  maxCapacity: number;
  placedCount: number;
  spacingPx: number;
  marginX: number;
  marginY: number;
  positions: Array<{ x: number; y: number }>;
}

export function computePassportSheetLayout(params: {
  paper: PassportSheetPaper;
  photoWidthMm: number;
  photoHeightMm: number;
  dpi: number;
  spacingMm: number;
  requestedCopies: number;
}): SheetLayoutPlan {
  const paperSpec = PRINT_SHEET_PAPERS_MM[params.paper];
  const dpi = Math.max(72, Math.min(600, Math.round(params.dpi)));
  const photoWidthPx = mmToPixels(params.photoWidthMm, dpi);
  const photoHeightPx = mmToPixels(params.photoHeightMm, dpi);
  const spacingPx = Math.max(0, Math.round((params.spacingMm / 25.4) * dpi));
  const outerMarginPx = Math.round((2.5 / 25.4) * dpi);

  const candidates = [
    { wMm: paperSpec.widthMm, hMm: paperSpec.heightMm },
    { wMm: paperSpec.heightMm, hMm: paperSpec.widthMm },
  ].map((dim) => {
    const sheetWidthPx = mmToPixels(dim.wMm, dpi);
    const sheetHeightPx = mmToPixels(dim.hMm, dpi);
    const availW = Math.max(photoWidthPx, sheetWidthPx - outerMarginPx * 2);
    const availH = Math.max(photoHeightPx, sheetHeightPx - outerMarginPx * 2);
    const cols = Math.max(1, Math.floor((availW + spacingPx) / (photoWidthPx + spacingPx)));
    const rows = Math.max(1, Math.floor((availH + spacingPx) / (photoHeightPx + spacingPx)));
    return {
      sheetWidthPx,
      sheetHeightPx,
      cols,
      rows,
      maxCapacity: cols * rows,
    };
  });

  const best = candidates[1].maxCapacity > candidates[0].maxCapacity ? candidates[1] : candidates[0];
  const { sheetWidthPx, sheetHeightPx, cols, rows, maxCapacity } = best;
  const placedCount = Math.max(1, Math.min(maxCapacity, Math.round(params.requestedCopies)));

  const actualCols = Math.min(cols, placedCount);
  const actualRows = Math.ceil(placedCount / cols);
  const gridW = actualCols * photoWidthPx + Math.max(0, actualCols - 1) * spacingPx;
  const gridH = actualRows * photoHeightPx + Math.max(0, actualRows - 1) * spacingPx;

  const marginX = Math.max(0, Math.round((sheetWidthPx - gridW) / 2));
  const marginY = Math.max(0, Math.round((sheetHeightPx - gridH) / 2));

  const positions: Array<{ x: number; y: number }> = [];
  for (let idx = 0; idx < placedCount; idx++) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    positions.push({
      x: marginX + c * (photoWidthPx + spacingPx),
      y: marginY + r * (photoHeightPx + spacingPx),
    });
  }

  return {
    sheetWidthPx,
    sheetHeightPx,
    photoWidthPx,
    photoHeightPx,
    cols,
    rows,
    maxCapacity,
    placedCount,
    spacingPx,
    marginX,
    marginY,
    positions,
  };
}

export function calculateAspectLockedDimensions(params: {
  origWidth: number;
  origHeight: number;
  changedAxis: 'width' | 'height' | 'percent';
  value: number;
  lockAspect: boolean;
  otherDimension: number;
}): { width: number; height: number } {
  const safeOrigW = Math.max(1, params.origWidth);
  const safeOrigH = Math.max(1, params.origHeight);
  const val = Math.max(1, Math.round(params.value));

  if (params.changedAxis === 'percent') {
    const ratio = Math.max(0.05, Math.min(8, params.value / 100));
    return {
      width: Math.max(1, Math.round(safeOrigW * ratio)),
      height: Math.max(1, Math.round(safeOrigH * ratio)),
    };
  }

  if (!params.lockAspect) {
    return params.changedAxis === 'width'
      ? { width: val, height: Math.max(1, Math.round(params.otherDimension)) }
      : { width: Math.max(1, Math.round(params.otherDimension)), height: val };
  }

  if (params.changedAxis === 'width') {
    return {
      width: val,
      height: Math.max(1, Math.round((val * safeOrigH) / safeOrigW)),
    };
  }

  return {
    width: Math.max(1, Math.round((val * safeOrigW) / safeOrigH)),
    height: val,
  };
}

export function calculateSizeReductionPercent(originalBytes: number, outputBytes: number): number {
  if (originalBytes <= 0) return 0;
  return Math.round(((originalBytes - outputBytes) / originalBytes) * 100);
}
