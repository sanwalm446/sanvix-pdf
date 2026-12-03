import { useEffect, useRef } from 'react';
import { Check, RotateCw, Trash2, ArrowLeft, ArrowRight } from 'lucide-react';
import { type PdfJsDocument, renderPdfPageToCanvas } from '../utils/pdfClientOps';

export interface PageCardItem {
  id: string;
  pageNumber: number; // original 1-indexed page number
  rotationDelta: number; // 0, 90, 180, 270
}

interface SingleThumbnailProps {
  pdfDoc: PdfJsDocument;
  pageNumber: number;
  rotationDelta: number;
  selected?: boolean;
  selectionMode?: boolean;
  indexLabel: string;
  onToggleSelect?: () => void;
  onRotate?: (deg: number) => void;
  onDelete?: () => void;
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  canMoveLeft?: boolean;
  canMoveRight?: boolean;
  draggable?: boolean;
  onDragStart?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: () => void;
}

function SingleThumbnailCard({
  pdfDoc,
  pageNumber,
  rotationDelta,
  selected = false,
  selectionMode = false,
  indexLabel,
  onToggleSelect,
  onRotate,
  onDelete,
  onMoveLeft,
  onMoveRight,
  canMoveLeft,
  canMoveRight,
  draggable,
  onDragStart,
  onDragOver,
  onDrop,
}: SingleThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let active = true;
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderPdfPageToCanvas(pdfDoc, pageNumber, canvas, 0.36, rotationDelta).catch(() => {
      // Ignore canceled renders during fast reordering
    });
    return () => {
      active = false;
      void active;
    };
  }, [pdfDoc, pageNumber, rotationDelta]);

  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={`group rounded-xl border bg-white p-3 transition-colors flex flex-col ${
        selected
          ? 'border-rose-600 ring-2 ring-rose-600/20'
          : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      <div className="relative bg-slate-50 rounded-lg border border-slate-100 flex items-center justify-center min-h-[176px] overflow-hidden p-2">
        <canvas ref={canvasRef} className="max-w-full max-h-[190px] object-contain shadow-xs" />

        {selectionMode && onToggleSelect && (
          <button
            type="button"
            onClick={onToggleSelect}
            aria-label={selected ? `Deselect ${indexLabel}` : `Select ${indexLabel}`}
            aria-pressed={selected}
            className={`absolute top-2 right-2 w-7 h-7 rounded-md border flex items-center justify-center transition-colors cursor-pointer ${
              selected
                ? 'bg-rose-700 border-rose-700 text-white'
                : 'bg-white/95 border-slate-300 text-transparent hover:border-slate-400'
            }`}
          >
            <Check className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span className="font-mono-tabular text-xs font-medium text-slate-700 truncate">
          {indexLabel}
          {rotationDelta !== 0 ? ` · ${rotationDelta}°` : ''}
        </span>

        <div className="flex items-center gap-1">
          {onMoveLeft && (
            <button
              type="button"
              onClick={onMoveLeft}
              disabled={!canMoveLeft}
              aria-label={`Move ${indexLabel} earlier`}
              className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          )}
          {onMoveRight && (
            <button
              type="button"
              onClick={onMoveRight}
              disabled={!canMoveRight}
              aria-label={`Move ${indexLabel} later`}
              className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
          {onRotate && (
            <button
              type="button"
              onClick={() => onRotate(90)}
              aria-label={`Rotate ${indexLabel} 90 degrees`}
              className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Remove ${indexLabel}`}
              className="p-1.5 rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {selectionMode && onToggleSelect && (
        <button
          type="button"
          onClick={onToggleSelect}
          className="mt-2 w-full py-1.5 text-xs font-medium rounded-md border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          {selected ? 'Selected' : 'Select Page'}
        </button>
      )}
    </div>
  );
}

interface PageThumbnailGridProps {
  pdfDoc: PdfJsDocument;
  items: PageCardItem[];
  selectedIds?: Set<string>;
  selectionMode?: boolean;
  onToggleSelect?: (id: string) => void;
  onRotateItem?: (id: string, deltaDeg: number) => void;
  onDeleteItem?: (id: string) => void;
  onReorder?: (fromIdx: number, toIdx: number) => void;
}

export function PageThumbnailGrid({
  pdfDoc,
  items,
  selectedIds,
  selectionMode = false,
  onToggleSelect,
  onRotateItem,
  onDeleteItem,
  onReorder,
}: PageThumbnailGridProps) {
  const dragIndexRef = useRef<number | null>(null);

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
      {items.map((item, idx) => (
        <SingleThumbnailCard
          key={item.id}
          pdfDoc={pdfDoc}
          pageNumber={item.pageNumber}
          rotationDelta={item.rotationDelta}
          selected={selectedIds?.has(item.id) ?? false}
          selectionMode={selectionMode}
          indexLabel={`Page ${item.pageNumber}`}
          onToggleSelect={onToggleSelect ? () => onToggleSelect(item.id) : undefined}
          onRotate={onRotateItem ? (deg) => onRotateItem(item.id, deg) : undefined}
          onDelete={onDeleteItem ? () => onDeleteItem(item.id) : undefined}
          onMoveLeft={onReorder ? () => onReorder(idx, idx - 1) : undefined}
          onMoveRight={onReorder ? () => onReorder(idx, idx + 1) : undefined}
          canMoveLeft={idx > 0}
          canMoveRight={idx < items.length - 1}
          draggable={Boolean(onReorder)}
          onDragStart={() => {
            dragIndexRef.current = idx;
          }}
          onDragOver={(e) => {
            if (onReorder) e.preventDefault();
          }}
          onDrop={() => {
            if (onReorder && dragIndexRef.current !== null && dragIndexRef.current !== idx) {
              onReorder(dragIndexRef.current, idx);
            }
            dragIndexRef.current = null;
          }}
        />
      ))}
    </div>
  );
}
