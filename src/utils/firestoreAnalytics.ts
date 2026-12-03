import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { ToolId } from '../types/pdf';
import {
  aggregateFirestoreAnalyticsReport,
  getUtcDateKey,
  isValidToolId,
  resolveDateRange,
  type AnalyticsDatePreset,
  type FirestoreAnalyticsReport,
  type FirestoreDailyDoc,
  type FirestoreDailyToolDoc,
  type FirestoreSummaryDoc,
} from './firestoreAnalyticsLogic';

const SESSION_FLAG_PREFIX = 'sanvix_firestore_session_v1';
const inFlightSessions = new Set<string>();

function getErrorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}

async function upsertCounterDoc(
  ref: DocumentReference<DocumentData>,
  path: string,
  updateData: Record<string, unknown>,
  createData: Record<string, unknown>
): Promise<void> {
  try {
    await updateDoc(ref, updateData);
  } catch (error) {
    const code = getErrorCode(error);
    if (code === 'not-found' || code === 'permission-denied') {
      try {
        await setDoc(ref, createData);
        return;
      } catch (createError) {
        const createCode = getErrorCode(createError);
        if (createCode === 'permission-denied' || createCode === 'already-exists') {
          try {
            await updateDoc(ref, updateData);
            return;
          } catch (retryError) {
            handleFirestoreError(retryError, OperationType.UPDATE, path);
          }
        }
        handleFirestoreError(createError, OperationType.CREATE, path);
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordFirestoreSession(
  uid: string,
  hasUserProfile: boolean
): Promise<void> {
  if (!uid) return;
  const dateKey = getUtcDateKey();
  const dedupeKey = `${SESSION_FLAG_PREFIX}:${dateKey}:${uid}`;

  if (inFlightSessions.has(dedupeKey)) return;
  if (typeof window !== 'undefined') {
    try {
      if (window.sessionStorage.getItem(dedupeKey) === '1') {
        return;
      }
    } catch {
      // sessionStorage unavailable; proceed safely
    }
  }

  inFlightSessions.add(dedupeKey);
  try {
    const presenceId = `${dateKey}_${uid}`;
    const presencePath = `daily_user_presence/${presenceId}`;
    const presenceRef = doc(db, 'daily_user_presence', presenceId);
    const dailyPath = `analytics_daily/${dateKey}`;
    const dailyRef = doc(db, 'analytics_daily', dateKey);
    const summaryPath = 'analytics_summary/global';
    const summaryRef = doc(db, 'analytics_summary', 'global');

    let alreadyPresentToday = false;
    try {
      const presenceSnap = await getDoc(presenceRef);
      alreadyPresentToday = presenceSnap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, presencePath);
    }

    if (!alreadyPresentToday) {
      const presenceData = {
        uid,
        dateKey,
        createdAt: serverTimestamp(),
      };
      try {
        const batch = writeBatch(db);
        batch.set(presenceRef, presenceData);
        batch.update(dailyRef, {
          sessions: increment(1),
          uniqueUsers: increment(1),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
      } catch (error) {
        const code = getErrorCode(error);
        if (code === 'not-found' || code === 'permission-denied') {
          try {
            const createBatch = writeBatch(db);
            createBatch.set(presenceRef, presenceData);
            createBatch.set(dailyRef, {
              date: dateKey,
              sessions: 1,
              uniqueUsers: 1,
              totalToolRuns: 0,
              successfulToolRuns: 0,
              failedToolRuns: 0,
              updatedAt: serverTimestamp(),
            });
            await createBatch.commit();
          } catch (retryError) {
            const retryCode = getErrorCode(retryError);
            if (retryCode === 'permission-denied' || retryCode === 'already-exists') {
              try {
                const raceBatch = writeBatch(db);
                raceBatch.set(presenceRef, presenceData);
                raceBatch.update(dailyRef, {
                  sessions: increment(1),
                  uniqueUsers: increment(1),
                  updatedAt: serverTimestamp(),
                });
                await raceBatch.commit();
              } catch {
                await upsertCounterDoc(
                  dailyRef,
                  dailyPath,
                  { sessions: increment(1), updatedAt: serverTimestamp() },
                  {
                    date: dateKey,
                    sessions: 1,
                    uniqueUsers: 0,
                    totalToolRuns: 0,
                    successfulToolRuns: 0,
                    failedToolRuns: 0,
                    updatedAt: serverTimestamp(),
                  }
                );
              }
            } else {
              handleFirestoreError(retryError, OperationType.WRITE, dailyPath);
            }
          }
        } else {
          handleFirestoreError(error, OperationType.WRITE, dailyPath);
        }
      }
    } else {
      await upsertCounterDoc(
        dailyRef,
        dailyPath,
        {
          sessions: increment(1),
          updatedAt: serverTimestamp(),
        },
        {
          date: dateKey,
          sessions: 1,
          uniqueUsers: 0,
          totalToolRuns: 0,
          successfulToolRuns: 0,
          failedToolRuns: 0,
          updatedAt: serverTimestamp(),
        }
      );
    }

    await upsertCounterDoc(
      summaryRef,
      summaryPath,
      {
        totalSessions: increment(1),
        updatedAt: serverTimestamp(),
      },
      {
        totalUsers: hasUserProfile ? 1 : 0,
        totalSessions: 1,
        totalToolRuns: 0,
        successfulToolRuns: 0,
        failedToolRuns: 0,
        updatedAt: serverTimestamp(),
      }
    );

    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(dedupeKey, '1');
      } catch {
        // Ignore storage write restriction
      }
    }
  } finally {
    inFlightSessions.delete(dedupeKey);
  }
}

export async function recordFirestoreToolRun(
  uid: string,
  toolId: ToolId,
  success = true
): Promise<void> {
  if (!uid || !isValidToolId(toolId)) return;
  const dateKey = getUtcDateKey();

  const summaryRef = doc(db, 'analytics_summary', 'global');
  const dailyRef = doc(db, 'analytics_daily', dateKey);
  const dailyToolId = `${dateKey}__${toolId}`;
  const dailyToolRef = doc(db, 'analytics_daily_tools', dailyToolId);

  const summaryUpdate: Record<string, unknown> = {
    totalToolRuns: increment(1),
    updatedAt: serverTimestamp(),
  };
  if (success) {
    summaryUpdate.successfulToolRuns = increment(1);
  } else {
    summaryUpdate.failedToolRuns = increment(1);
  }

  const dailyToolUpdate: Record<string, unknown> = {
    totalRuns: increment(1),
    updatedAt: serverTimestamp(),
  };
  if (success) {
    dailyToolUpdate.successfulRuns = increment(1);
  } else {
    dailyToolUpdate.failedRuns = increment(1);
  }

  const results = await Promise.allSettled([
    upsertCounterDoc(summaryRef, 'analytics_summary/global', summaryUpdate, {
      totalUsers: 0,
      totalSessions: 0,
      totalToolRuns: 1,
      successfulToolRuns: success ? 1 : 0,
      failedToolRuns: success ? 0 : 1,
      updatedAt: serverTimestamp(),
    }),
    upsertCounterDoc(dailyRef, `analytics_daily/${dateKey}`, summaryUpdate, {
      date: dateKey,
      sessions: 0,
      uniqueUsers: 0,
      totalToolRuns: 1,
      successfulToolRuns: success ? 1 : 0,
      failedToolRuns: success ? 0 : 1,
      updatedAt: serverTimestamp(),
    }),
    upsertCounterDoc(
      dailyToolRef,
      `analytics_daily_tools/${dailyToolId}`,
      dailyToolUpdate,
      {
        date: dateKey,
        toolId,
        totalRuns: 1,
        successfulRuns: success ? 1 : 0,
        failedRuns: success ? 0 : 1,
        updatedAt: serverTimestamp(),
      }
    ),
  ]);

  const firstRejection = results.find(
    (r): r is PromiseRejectedResult => r.status === 'rejected'
  );
  if (firstRejection && results.every((r) => r.status === 'rejected')) {
    throw firstRejection.reason;
  }
}

function mapSummaryDoc(data: DocumentData | undefined): Partial<FirestoreSummaryDoc> | null {
  if (!data) return null;
  return {
    totalUsers: typeof data.totalUsers === 'number' ? data.totalUsers : 0,
    totalSessions: typeof data.totalSessions === 'number' ? data.totalSessions : 0,
    totalToolRuns: typeof data.totalToolRuns === 'number' ? data.totalToolRuns : 0,
    successfulToolRuns: typeof data.successfulToolRuns === 'number' ? data.successfulToolRuns : 0,
    failedToolRuns: typeof data.failedToolRuns === 'number' ? data.failedToolRuns : 0,
  };
}

function mapDailyDoc(data: DocumentData): FirestoreDailyDoc | null {
  if (typeof data.date !== 'string') return null;
  return {
    date: data.date,
    sessions: typeof data.sessions === 'number' ? data.sessions : 0,
    uniqueUsers: typeof data.uniqueUsers === 'number' ? data.uniqueUsers : 0,
    totalToolRuns: typeof data.totalToolRuns === 'number' ? data.totalToolRuns : 0,
    successfulToolRuns: typeof data.successfulToolRuns === 'number' ? data.successfulToolRuns : 0,
    failedToolRuns: typeof data.failedToolRuns === 'number' ? data.failedToolRuns : 0,
  };
}

function mapDailyToolDoc(data: DocumentData): FirestoreDailyToolDoc | null {
  if (typeof data.date !== 'string' || typeof data.toolId !== 'string') return null;
  if (!isValidToolId(data.toolId)) return null;
  return {
    date: data.date,
    toolId: data.toolId,
    totalRuns: typeof data.totalRuns === 'number' ? data.totalRuns : 0,
    successfulRuns: typeof data.successfulRuns === 'number' ? data.successfulRuns : 0,
    failedRuns: typeof data.failedRuns === 'number' ? data.failedRuns : 0,
  };
}

function buildDailyQueries(preset: AnalyticsDatePreset, startDate?: string, endDate?: string) {
  const resolved = resolveDateRange(preset, startDate, endDate);
  if (preset === 'all') {
    return {
      resolved,
      dailyQuery: query(collection(db, 'analytics_daily'), orderBy('date', 'asc')),
      toolsQuery: query(collection(db, 'analytics_daily_tools')),
    };
  }
  return {
    resolved,
    dailyQuery: query(
      collection(db, 'analytics_daily'),
      where('date', '>=', resolved.startDate),
      where('date', '<=', resolved.endDate),
      orderBy('date', 'asc')
    ),
    toolsQuery: query(
      collection(db, 'analytics_daily_tools'),
      where('date', '>=', resolved.startDate),
      where('date', '<=', resolved.endDate)
    ),
  };
}

export async function fetchAdminFirestoreAnalyticsOnce(opts: {
  preset: AnalyticsDatePreset;
  startDate?: string;
  endDate?: string;
}): Promise<FirestoreAnalyticsReport> {
  const { resolved, dailyQuery, toolsQuery } = buildDailyQueries(
    opts.preset,
    opts.startDate,
    opts.endDate
  );

  const summaryRef = doc(db, 'analytics_summary', 'global');
  let summarySnap;
  try {
    summarySnap = await getDoc(summaryRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'analytics_summary/global');
  }

  let dailySnap;
  try {
    dailySnap = await getDocs(dailyQuery);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'analytics_daily');
  }

  let toolsSnap;
  try {
    toolsSnap = await getDocs(toolsQuery);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'analytics_daily_tools');
  }

  const dailyDocs = dailySnap.docs
    .map((d) => mapDailyDoc(d.data()))
    .filter((item): item is FirestoreDailyDoc => item !== null);

  const dailyToolDocs = toolsSnap.docs
    .map((d) => mapDailyToolDoc(d.data()))
    .filter((item): item is FirestoreDailyToolDoc => item !== null);

  const finalRange =
    opts.preset === 'all' && dailyDocs.length > 0
      ? resolveDateRange('all', undefined, undefined, Date.now(), dailyDocs[0].date)
      : resolved;

  return aggregateFirestoreAnalyticsReport({
    summary: mapSummaryDoc(summarySnap.data()),
    dailyDocs,
    dailyToolDocs,
    range: finalRange,
  });
}

export function subscribeAdminFirestoreAnalytics(
  opts: {
    preset: AnalyticsDatePreset;
    startDate?: string;
    endDate?: string;
  },
  onData: (report: FirestoreAnalyticsReport) => void,
  onError: (message: string) => void
): Unsubscribe {
  const { resolved, dailyQuery, toolsQuery } = buildDailyQueries(
    opts.preset,
    opts.startDate,
    opts.endDate
  );

  let latestSummary: Partial<FirestoreSummaryDoc> | null = null;
  let latestDaily: FirestoreDailyDoc[] = [];
  let latestTools: FirestoreDailyToolDoc[] = [];
  let gotSummary = false;
  let gotDaily = false;
  let gotTools = false;

  const emitIfReady = () => {
    if (!gotSummary || !gotDaily || !gotTools) return;
    const finalRange =
      opts.preset === 'all' && latestDaily.length > 0
        ? resolveDateRange('all', undefined, undefined, Date.now(), latestDaily[0].date)
        : resolved;
    onData(
      aggregateFirestoreAnalyticsReport({
        summary: latestSummary,
        dailyDocs: latestDaily,
        dailyToolDocs: latestTools,
        range: finalRange,
      })
    );
  };

  const reportError = (err: unknown, op: OperationType, path: string) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped.message : String(err));
    }
  };

  const unsubSummary = onSnapshot(
    doc(db, 'analytics_summary', 'global'),
    (snap) => {
      latestSummary = snap.exists() ? mapSummaryDoc(snap.data()) : null;
      gotSummary = true;
      emitIfReady();
    },
    (err) => reportError(err, OperationType.GET, 'analytics_summary/global')
  );

  const unsubDaily = onSnapshot(
    dailyQuery,
    (snap) => {
      latestDaily = snap.docs
        .map((d) => mapDailyDoc(d.data()))
        .filter((item): item is FirestoreDailyDoc => item !== null);
      gotDaily = true;
      emitIfReady();
    },
    (err) => reportError(err, OperationType.LIST, 'analytics_daily')
  );

  const unsubTools = onSnapshot(
    toolsQuery,
    (snap) => {
      latestTools = snap.docs
        .map((d) => mapDailyToolDoc(d.data()))
        .filter((item): item is FirestoreDailyToolDoc => item !== null);
      gotTools = true;
      emitIfReady();
    },
    (err) => reportError(err, OperationType.LIST, 'analytics_daily_tools')
  );

  return () => {
    unsubSummary();
    unsubDaily();
    unsubTools();
  };
}
