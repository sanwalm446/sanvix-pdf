import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PDF_TOOLS } from '../data/toolsCatalog';
import type { ToolId } from '../types/pdf';

const VALID_TOOL_IDS = new Set<string>(PDF_TOOLS.map((t) => t.id));

export interface DailyToolStat {
  success: number;
  failed: number;
}

export interface DailyRollup {
  visits: number;
  visitorKeys: string[];
  registeredVisitorKeys: string[];
  totalOps: number;
  successOps: number;
  failedOps: number;
  byTool: Record<string, DailyToolStat>;
}

export interface PersistedAnalyticsData {
  version: 1;
  registeredUsers: Record<string, { firstSeenAt: number; lastSeenAt: number }>;
  knownSessions: Record<string, number>; // sessionHash -> lastSeenAt
  recentActors: Array<{ key: string; isRegistered: boolean; at: number }>;
  daily: Record<string, DailyRollup>;
}

export interface AdminAnalyticsResponse {
  generatedAt: string;
  range: {
    preset: string;
    startDate: string;
    endDate: string;
  };
  countingMethodology: {
    sessions: string;
    activeUsers: string;
    registeredUsers: string;
    toolOperations: string;
  };
  summary: {
    totalRegisteredUsers: number;
    dau: number;
    wau: number;
    mau: number;
    registeredDau: number;
    registeredWau: number;
    registeredMau: number;
    totalVisitsAllTime: number;
    visitsInRange: number;
    totalOperationsInRange: number;
    successfulOperationsInRange: number;
    failedOperationsInRange: number;
    successRatePercent: number | null;
  };
  trends: Array<{
    date: string;
    visits: number;
    activeVisitors: number;
    totalOps: number;
    successOps: number;
    failedOps: number;
  }>;
  toolBreakdown: Array<{
    toolId: ToolId;
    title: string;
    category: string;
    success: number;
    failed: number;
    total: number;
  }>;
}

function toDayString(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function hashIdentifier(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

function emptyStore(): PersistedAnalyticsData {
  return {
    version: 1,
    registeredUsers: {},
    knownSessions: {},
    recentActors: [],
    daily: {},
  };
}

export function isValidToolId(id: string): id is ToolId {
  return VALID_TOOL_IDS.has(id);
}

export class AnalyticsStore {
  private readonly filePath: string;
  private data: PersistedAnalyticsData;

  constructor(customPath?: string) {
    this.filePath =
      customPath || path.resolve(process.cwd(), '.sanvix-data', 'analytics.json');
    this.data = this.loadFromDisk();
  }

  private loadFromDisk(): PersistedAnalyticsData {
    try {
      if (!fs.existsSync(this.filePath)) {
        return emptyStore();
      }
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<PersistedAnalyticsData>;
      return {
        version: 1,
        registeredUsers: parsed.registeredUsers && typeof parsed.registeredUsers === 'object' ? parsed.registeredUsers : {},
        knownSessions: parsed.knownSessions && typeof parsed.knownSessions === 'object' ? parsed.knownSessions : {},
        recentActors: Array.isArray(parsed.recentActors) ? parsed.recentActors : [],
        daily: parsed.daily && typeof parsed.daily === 'object' ? parsed.daily : {},
      };
    } catch {
      return emptyStore();
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.filePath);
  }

  private ensureDay(day: string): DailyRollup {
    if (!this.data.daily[day]) {
      this.data.daily[day] = {
        visits: 0,
        visitorKeys: [],
        registeredVisitorKeys: [],
        totalOps: 0,
        successOps: 0,
        failedOps: 0,
        byTool: {},
      };
    }
    return this.data.daily[day];
  }

  private recordActor(actorKey: string, isRegistered: boolean, now: number): void {
    const day = toDayString(now);
    const rollup = this.ensureDay(day);
    if (!rollup.visitorKeys.includes(actorKey)) {
      rollup.visitorKeys.push(actorKey);
    }
    if (isRegistered && !rollup.registeredVisitorKeys.includes(actorKey)) {
      rollup.registeredVisitorKeys.push(actorKey);
    }

    // Keep rolling window list pruned to 31 days max
    const cutoff = now - 31 * 24 * 60 * 60 * 1000;
    this.data.recentActors = this.data.recentActors.filter((a) => a.at >= cutoff);
    const existingIdx = this.data.recentActors.findIndex((a) => a.key === actorKey && a.isRegistered === isRegistered);
    if (existingIdx >= 0) {
      this.data.recentActors[existingIdx].at = Math.max(this.data.recentActors[existingIdx].at, now);
    } else {
      this.data.recentActors.push({ key: actorKey, isRegistered, at: now });
    }
  }

  public recordSession(params: {
    sessionId: string;
    uid?: string | null;
    now?: number;
  }): void {
    const now = params.now ?? Date.now();
    const day = toDayString(now);
    const rollup = this.ensureDay(day);
    const cleanSession = (params.sessionId || '').trim().slice(0, 128);
    if (!cleanSession) return;

    const sessionHash = `s_${hashIdentifier(cleanSession)}`;
    const sessionDayKey = `${day}:${sessionHash}`;
    if (!this.data.knownSessions[sessionDayKey]) {
      this.data.knownSessions[sessionDayKey] = now;
      rollup.visits += 1;
    } else {
      this.data.knownSessions[sessionDayKey] = now;
    }

    if (params.uid && params.uid.trim()) {
      const uidHash = `u_${hashIdentifier(params.uid.trim())}`;
      if (!this.data.registeredUsers[uidHash]) {
        this.data.registeredUsers[uidHash] = { firstSeenAt: now, lastSeenAt: now };
      } else {
        this.data.registeredUsers[uidHash].lastSeenAt = Math.max(
          this.data.registeredUsers[uidHash].lastSeenAt,
          now
        );
      }
      this.recordActor(uidHash, true, now);
    } else {
      this.recordActor(sessionHash, false, now);
    }

    this.persist();
  }

  public recordToolOperation(params: {
    toolId: ToolId;
    success: boolean;
    uid?: string | null;
    sessionId?: string | null;
    now?: number;
  }): void {
    if (!isValidToolId(params.toolId)) return;
    const now = params.now ?? Date.now();
    const day = toDayString(now);
    const rollup = this.ensureDay(day);

    rollup.totalOps += 1;
    if (params.success) {
      rollup.successOps += 1;
    } else {
      rollup.failedOps += 1;
    }

    if (!rollup.byTool[params.toolId]) {
      rollup.byTool[params.toolId] = { success: 0, failed: 0 };
    }
    if (params.success) {
      rollup.byTool[params.toolId].success += 1;
    } else {
      rollup.byTool[params.toolId].failed += 1;
    }

    if (params.uid && params.uid.trim()) {
      const uidHash = `u_${hashIdentifier(params.uid.trim())}`;
      if (!this.data.registeredUsers[uidHash]) {
        this.data.registeredUsers[uidHash] = { firstSeenAt: now, lastSeenAt: now };
      } else {
        this.data.registeredUsers[uidHash].lastSeenAt = Math.max(
          this.data.registeredUsers[uidHash].lastSeenAt,
          now
        );
      }
      this.recordActor(uidHash, true, now);
    } else if (params.sessionId && params.sessionId.trim()) {
      const sessionHash = `s_${hashIdentifier(params.sessionId.trim())}`;
      this.recordActor(sessionHash, false, now);
    }

    this.persist();
  }

  public queryAdminAnalytics(params: {
    preset?: string;
    startDate?: string;
    endDate?: string;
    now?: number;
  }): AdminAnalyticsResponse {
    const now = params.now ?? Date.now();
    const todayStr = toDayString(now);

    const preset = params.preset || '30d';
    let startDate = params.startDate && /^\d{4}-\d{2}-\d{2}$/.test(params.startDate)
      ? params.startDate
      : '';
    let endDate = params.endDate && /^\d{4}-\d{2}-\d{2}$/.test(params.endDate)
      ? params.endDate
      : todayStr;

    if (!startDate) {
      if (preset === '7d') {
        startDate = toDayString(now - 6 * 24 * 60 * 60 * 1000);
      } else if (preset === 'all') {
        const allDays = Object.keys(this.data.daily).sort();
        startDate = allDays[0] || todayStr;
      } else {
        startDate = toDayString(now - 29 * 24 * 60 * 60 * 1000);
      }
    }
    if (startDate > endDate) {
      const tmp = startDate;
      startDate = endDate;
      endDate = tmp;
    }

    // Enumerate all calendar days in range (up to 366 days to avoid unbounded loops)
    const daysInRange: string[] = [];
    const cursor = new Date(`${startDate}T00:00:00.000Z`);
    const endCursor = new Date(`${endDate}T00:00:00.000Z`);
    let guard = 0;
    while (cursor <= endCursor && guard < 366) {
      daysInRange.push(cursor.toISOString().slice(0, 10));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      guard++;
    }

    let visitsInRange = 0;
    let totalOperationsInRange = 0;
    let successfulOperationsInRange = 0;
    let failedOperationsInRange = 0;
    const toolMap = new Map<ToolId, { success: number; failed: number }>();

    for (const tool of PDF_TOOLS) {
      toolMap.set(tool.id, { success: 0, failed: 0 });
    }

    const trends = daysInRange.map((date) => {
      const rollup = this.data.daily[date];
      if (!rollup) {
        return {
          date,
          visits: 0,
          activeVisitors: 0,
          totalOps: 0,
          successOps: 0,
          failedOps: 0,
        };
      }
      visitsInRange += rollup.visits;
      totalOperationsInRange += rollup.totalOps;
      successfulOperationsInRange += rollup.successOps;
      failedOperationsInRange += rollup.failedOps;

      for (const [tid, counts] of Object.entries(rollup.byTool)) {
        if (!isValidToolId(tid)) continue;
        const entry = toolMap.get(tid)!;
        entry.success += counts.success;
        entry.failed += counts.failed;
      }

      return {
        date,
        visits: rollup.visits,
        activeVisitors: rollup.visitorKeys.length,
        totalOps: rollup.totalOps,
        successOps: rollup.successOps,
        failedOps: rollup.failedOps,
      };
    });

    const totalVisitsAllTime = Object.values(this.data.daily).reduce(
      (sum, d) => sum + d.visits,
      0
    );

    const cut24h = now - 24 * 60 * 60 * 1000;
    const cut7d = now - 7 * 24 * 60 * 60 * 1000;
    const cut30d = now - 30 * 24 * 60 * 60 * 1000;

    const dauAll = new Set<string>();
    const wauAll = new Set<string>();
    const mauAll = new Set<string>();
    const dauReg = new Set<string>();
    const wauReg = new Set<string>();
    const mauReg = new Set<string>();

    for (const actor of this.data.recentActors) {
      if (actor.at >= cut30d) {
        mauAll.add(actor.key);
        if (actor.isRegistered) mauReg.add(actor.key);
      }
      if (actor.at >= cut7d) {
        wauAll.add(actor.key);
        if (actor.isRegistered) wauReg.add(actor.key);
      }
      if (actor.at >= cut24h) {
        dauAll.add(actor.key);
        if (actor.isRegistered) dauReg.add(actor.key);
      }
    }

    const toolBreakdown = PDF_TOOLS.map((t) => {
      const c = toolMap.get(t.id) || { success: 0, failed: 0 };
      return {
        toolId: t.id,
        title: t.title,
        category: t.category,
        success: c.success,
        failed: c.failed,
        total: c.success + c.failed,
      };
    }).sort((a, b) => b.total - a.total || a.title.localeCompare(b.title));

    const successRatePercent =
      totalOperationsInRange > 0
        ? Math.round((successfulOperationsInRange / totalOperationsInRange) * 1000) / 10
        : null;

    return {
      generatedAt: new Date(now).toISOString(),
      range: { preset, startDate, endDate },
      countingMethodology: {
        sessions: 'Unique per-browser session IDs initialized per UTC calendar day.',
        activeUsers:
          'Rolling 24h (DAU), 7d (WAU), and 30d (MAU) distinct active keys across signed-in Google accounts and unique browser sessions.',
        registeredUsers: 'Distinct verified Gmail accounts that have signed in to Sanvix PDF.',
        toolOperations:
          'Real completed and failed tool runs recorded by backend conversion endpoints and client-side tool executions.',
      },
      summary: {
        totalRegisteredUsers: Object.keys(this.data.registeredUsers).length,
        dau: dauAll.size,
        wau: wauAll.size,
        mau: mauAll.size,
        registeredDau: dauReg.size,
        registeredWau: wauReg.size,
        registeredMau: mauReg.size,
        totalVisitsAllTime,
        visitsInRange,
        totalOperationsInRange,
        successfulOperationsInRange,
        failedOperationsInRange,
        successRatePercent,
      },
      trends,
      toolBreakdown,
    };
  }
}
