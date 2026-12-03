import type { RecentFileEntry, ToolId } from '../types/pdf';
import { getToolById } from '../data/toolsCatalog';

const RECENT_KEY = 'sanvix_pdf_recent_files_v1';
const MAX_RECENT = 12;

export function getRecentFiles(): RecentFileEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordRecentFile(params: {
  name: string;
  size: number;
  toolId: ToolId;
  pageCount?: number;
  enabled: boolean;
}): RecentFileEntry[] {
  if (!params.enabled) return getRecentFiles();
  const tool = getToolById(params.toolId);
  const entry: RecentFileEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: params.name,
    size: params.size,
    toolId: params.toolId,
    toolTitle: tool?.title ?? params.toolId,
    processedAt: Date.now(),
    pageCount: params.pageCount,
  };

  const existing = getRecentFiles().filter(
    (item) => !(item.name === entry.name && item.toolId === entry.toolId)
  );
  const next = [entry, ...existing].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function removeRecentFile(id: string): RecentFileEntry[] {
  const next = getRecentFiles().filter((item) => item.id !== id);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function clearRecentFiles(): RecentFileEntry[] {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // Ignore storage errors
  }
  return [];
}
