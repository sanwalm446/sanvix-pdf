import { PDF_TOOLS } from '../data/toolsCatalog';
import type { ToolCategory, ToolId } from '../types/pdf';

export const AUTHORIZED_ADMIN_EMAILS = ['sanwalmalik2006@gmail.com'] as const;

export const VALID_TOOL_IDS = new Set<ToolId>(PDF_TOOLS.map((tool) => tool.id));

export type AnalyticsDatePreset = '7d' | '30d' | 'all' | 'custom';

export interface FirestoreSummaryDoc {
  totalUsers: number;
  totalSessions: number;
  totalToolRuns: number;
  successfulToolRuns: number;
  failedToolRuns: number;
}

export interface FirestoreDailyDoc {
  date: string;
  sessions: number;
  uniqueUsers: number;
  totalToolRuns: number;
  successfulToolRuns: number;
  failedToolRuns: number;
}

export interface FirestoreDailyToolDoc {
  date: string;
  toolId: ToolId;
  totalRuns: number;
  successfulRuns: number;
  failedRuns: number;
}

export interface SessionTrendPoint {
  date: string;
  sessions: number;
  uniqueUsers: number;
  totalToolRuns: number;
  successfulToolRuns: number;
  failedToolRuns: number;
}

export interface ToolFrequencyRow {
  toolId: ToolId;
  title: string;
  category: Exclude<ToolCategory, 'all'>;
  totalRuns: number;
  successfulRuns: number;
  failedRuns: number;
  sharePercent: number;
}

export interface AnalyticsDateRange {
  preset: AnalyticsDatePreset;
  startDate: string;
  endDate: string;
}

export interface FirestoreAnalyticsReport {
  range: AnalyticsDateRange;
  summary: {
    totalUsers: number;
    todayUniqueUsers: number;
    activeUserDaysInRange: number;
    sessionsInRange: number;
    totalSessionsAllTime: number;
    totalToolRunsAllTime: number;
    totalToolRunsInRange: number;
    successfulToolRunsInRange: number;
    failedToolRunsInRange: number;
    successRatePercent: number | null;
  };
  trends: SessionTrendPoint[];
  toolBreakdown: ToolFrequencyRow[];
  privacyGuarantee: {
    source: string;
    storedFieldsOnly: string[];
  };
}

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return AUTHORIZED_ADMIN_EMAILS.some((allowed) => allowed === normalized);
}

export function isValidToolId(value: string): value is ToolId {
  return VALID_TOOL_IDS.has(value as ToolId);
}

export function getUtcDateKey(timestampMs: number = Date.now()): string {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

export function isValidDateKeyFormat(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function addUtcDays(dateKey: string, deltaDays: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function enumerateUtcDates(startDate: string, endDate: string, maxDays = 365): string[] {
  if (!isValidDateKeyFormat(startDate) || !isValidDateKeyFormat(endDate)) return [];
  if (startDate > endDate) return [];

  const result: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate && result.length < maxDays) {
    result.push(cursor);
    cursor = addUtcDays(cursor, 1);
  }
  return result;
}

export function resolveDateRange(
  preset: AnalyticsDatePreset,
  customStart?: string,
  customEnd?: string,
  nowMs: number = Date.now(),
  earliestKnownDate?: string
): AnalyticsDateRange {
  const today = getUtcDateKey(nowMs);

  if (preset === 'custom') {
    const validStart = customStart && isValidDateKeyFormat(customStart) ? customStart : addUtcDays(today, -29);
    const validEnd = customEnd && isValidDateKeyFormat(customEnd) ? customEnd : today;
    const clampedEnd = validEnd > today ? today : validEnd;
    if (validStart <= clampedEnd) {
      return { preset: 'custom', startDate: validStart, endDate: clampedEnd };
    }
    return { preset: 'custom', startDate: clampedEnd, endDate: validStart > today ? today : validStart };
  }

  if (preset === '7d') {
    return { preset: '7d', startDate: addUtcDays(today, -6), endDate: today };
  }

  if (preset === 'all') {
    const startDate =
      earliestKnownDate && isValidDateKeyFormat(earliestKnownDate) && earliestKnownDate <= today
        ? earliestKnownDate
        : addUtcDays(today, -89);
    return { preset: 'all', startDate, endDate: today };
  }

  return { preset: '30d', startDate: addUtcDays(today, -29), endDate: today };
}

function toSafeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

export function aggregateFirestoreAnalyticsReport(params: {
  summary: Partial<FirestoreSummaryDoc> | null;
  dailyDocs: FirestoreDailyDoc[];
  dailyToolDocs: FirestoreDailyToolDoc[];
  range: AnalyticsDateRange;
  nowMs?: number;
}): FirestoreAnalyticsReport {
  const { summary, dailyDocs, dailyToolDocs, range, nowMs = Date.now() } = params;
  const todayKey = getUtcDateKey(nowMs);

  const dailyByDate = new Map<string, FirestoreDailyDoc>();
  for (const docItem of dailyDocs) {
    if (!isValidDateKeyFormat(docItem.date)) continue;
    if (docItem.date < range.startDate || docItem.date > range.endDate) continue;
    dailyByDate.set(docItem.date, {
      date: docItem.date,
      sessions: toSafeInt(docItem.sessions),
      uniqueUsers: toSafeInt(docItem.uniqueUsers),
      totalToolRuns: toSafeInt(docItem.totalToolRuns),
      successfulToolRuns: toSafeInt(docItem.successfulToolRuns),
      failedToolRuns: toSafeInt(docItem.failedToolRuns),
    });
  }

  // Pad empty days across 7d / 30d / custom windows so session trend charts show continuous timelines
  const datesInWindow =
    range.preset === 'all' && dailyByDate.size > 0
      ? enumerateUtcDates(
          Array.from(dailyByDate.keys()).sort()[0],
          range.endDate,
          365
        )
      : enumerateUtcDates(range.startDate, range.endDate, 365);

  let sessionsInRange = 0;
  let activeUserDaysInRange = 0;
  let totalToolRunsInRange = 0;
  let successfulToolRunsInRange = 0;
  let failedToolRunsInRange = 0;

  const trends: SessionTrendPoint[] = datesInWindow.map((date) => {
    const existing = dailyByDate.get(date);
    const sessions = existing?.sessions ?? 0;
    const uniqueUsers = existing?.uniqueUsers ?? 0;
    const totalToolRuns = existing?.totalToolRuns ?? 0;
    const successfulToolRuns = existing?.successfulToolRuns ?? 0;
    const failedToolRuns = existing?.failedToolRuns ?? 0;

    sessionsInRange += sessions;
    activeUserDaysInRange += uniqueUsers;
    totalToolRunsInRange += totalToolRuns;
    successfulToolRunsInRange += successfulToolRuns;
    failedToolRunsInRange += failedToolRuns;

    return {
      date,
      sessions,
      uniqueUsers,
      totalToolRuns,
      successfulToolRuns,
      failedToolRuns,
    };
  });

  const todayUniqueUsers =
    dailyDocs.find((d) => d.date === todayKey)?.uniqueUsers ??
    dailyByDate.get(todayKey)?.uniqueUsers ??
    0;

  // Aggregate per-tool usage across the selected date window
  const toolAccumulator = new Map<
    ToolId,
    { totalRuns: number; successfulRuns: number; failedRuns: number }
  >();
  for (const tool of PDF_TOOLS) {
    toolAccumulator.set(tool.id, { totalRuns: 0, successfulRuns: 0, failedRuns: 0 });
  }

  for (const entry of dailyToolDocs) {
    if (!isValidDateKeyFormat(entry.date)) continue;
    if (entry.date < range.startDate || entry.date > range.endDate) continue;
    if (!isValidToolId(entry.toolId)) continue;
    const bucket = toolAccumulator.get(entry.toolId);
    if (!bucket) continue;
    bucket.totalRuns += toSafeInt(entry.totalRuns);
    bucket.successfulRuns += toSafeInt(entry.successfulRuns);
    bucket.failedRuns += toSafeInt(entry.failedRuns);
  }

  const totalToolRunsFromBreakdown = Array.from(toolAccumulator.values()).reduce(
    (sum, item) => sum + item.totalRuns,
    0
  );
  const denominator = totalToolRunsFromBreakdown > 0 ? totalToolRunsFromBreakdown : totalToolRunsInRange;

  const toolBreakdown: ToolFrequencyRow[] = PDF_TOOLS.map((tool) => {
    const stats = toolAccumulator.get(tool.id) ?? {
      totalRuns: 0,
      successfulRuns: 0,
      failedRuns: 0,
    };
    return {
      toolId: tool.id,
      title: tool.title,
      category: tool.category,
      totalRuns: stats.totalRuns,
      successfulRuns: stats.successfulRuns,
      failedRuns: stats.failedRuns,
      sharePercent:
        denominator > 0 ? Math.round((stats.totalRuns / denominator) * 1000) / 10 : 0,
    };
  }).sort((a, b) => {
    if (b.totalRuns !== a.totalRuns) return b.totalRuns - a.totalRuns;
    return a.title.localeCompare(b.title);
  });

  const successRatePercent =
    totalToolRunsInRange > 0
      ? Math.round((successfulToolRunsInRange / totalToolRunsInRange) * 1000) / 10
      : null;

  return {
    range,
    summary: {
      totalUsers: toSafeInt(summary?.totalUsers),
      todayUniqueUsers: toSafeInt(todayUniqueUsers),
      activeUserDaysInRange,
      sessionsInRange,
      totalSessionsAllTime: toSafeInt(summary?.totalSessions),
      totalToolRunsAllTime: toSafeInt(summary?.totalToolRuns),
      totalToolRunsInRange,
      successfulToolRunsInRange,
      failedToolRunsInRange,
      successRatePercent,
    },
    trends,
    toolBreakdown,
    privacyGuarantee: {
      source: 'Cloud Firestore (aggregated counters only)',
      storedFieldsOnly: [
        'totalUsers',
        'daily sessions',
        'daily uniqueUsers',
        'per-tool run counts',
      ],
    },
  };
}
