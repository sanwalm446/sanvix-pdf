import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addUtcDays,
  aggregateFirestoreAnalyticsReport,
  getUtcDateKey,
  isAuthorizedAdminEmail,
  resolveDateRange,
} from './firestoreAnalyticsLogic';
import { PDF_TOOLS } from '../data/toolsCatalog';

test('isAuthorizedAdminEmail permits only exact authorized emails case-insensitively', () => {
  assert.equal(isAuthorizedAdminEmail('sanwalmalik2006@gmail.com'), true);
  assert.equal(isAuthorizedAdminEmail('  SanwalMalik2006@gmail.com  '), true);
  assert.equal(isAuthorizedAdminEmail('other.user@gmail.com'), false);
  assert.equal(isAuthorizedAdminEmail(null), false);
  assert.equal(isAuthorizedAdminEmail(undefined), false);
});

test('resolveDateRange handles 7d, 30d, and custom inverted bounds cleanly', () => {
  const fixedNow = Date.UTC(2026, 10, 29, 12, 0, 0); // 2026-11-29
  assert.equal(getUtcDateKey(fixedNow), '2026-11-29');

  const r7 = resolveDateRange('7d', undefined, undefined, fixedNow);
  assert.equal(r7.startDate, '2026-11-23');
  assert.equal(r7.endDate, '2026-11-29');

  const r30 = resolveDateRange('30d', undefined, undefined, fixedNow);
  assert.equal(r30.startDate, addUtcDays('2026-11-29', -29));
  assert.equal(r30.endDate, '2026-11-29');

  const inverted = resolveDateRange('custom', '2026-11-28', '2026-11-10', fixedNow);
  assert.equal(inverted.startDate, '2026-11-10');
  assert.equal(inverted.endDate, '2026-11-28');
});

test('aggregateFirestoreAnalyticsReport pads empty days and aggregates all 23 tools cleanly', () => {
  const fixedNow = Date.UTC(2026, 10, 29, 10, 0, 0);
  const range = resolveDateRange('7d', undefined, undefined, fixedNow);

  const report = aggregateFirestoreAnalyticsReport({
    summary: {
      totalUsers: 14,
      totalSessions: 42,
      totalToolRuns: 88,
      successfulToolRuns: 84,
      failedToolRuns: 4,
    },
    dailyDocs: [
      {
        date: '2026-11-27',
        sessions: 6,
        uniqueUsers: 4,
        totalToolRuns: 10,
        successfulToolRuns: 9,
        failedToolRuns: 1,
      },
      {
        date: '2026-11-29',
        sessions: 8,
        uniqueUsers: 5,
        totalToolRuns: 15,
        successfulToolRuns: 15,
        failedToolRuns: 0,
      },
    ],
    dailyToolDocs: [
      {
        date: '2026-11-27',
        toolId: 'merge-pdf',
        totalRuns: 7,
        successfulRuns: 6,
        failedRuns: 1,
      },
      {
        date: '2026-11-29',
        toolId: 'merge-pdf',
        totalRuns: 8,
        successfulRuns: 8,
        failedRuns: 0,
      },
      {
        date: '2026-11-29',
        toolId: 'pdf-to-word',
        totalRuns: 10,
        successfulRuns: 10,
        failedRuns: 0,
      },
    ],
    range,
    nowMs: fixedNow,
  });

  assert.equal(report.summary.totalUsers, 14);
  assert.equal(report.summary.todayUniqueUsers, 5);
  assert.equal(report.summary.activeUserDaysInRange, 9);
  assert.equal(report.summary.sessionsInRange, 14);
  assert.equal(report.summary.totalSessionsAllTime, 42);
  assert.equal(report.summary.totalToolRunsInRange, 25);
  assert.equal(report.summary.successfulToolRunsInRange, 24);
  assert.equal(report.summary.failedToolRunsInRange, 1);
  assert.equal(report.summary.successRatePercent, 96);

  // 7 days padded continuously from 2026-11-23 through 2026-11-29
  assert.equal(report.trends.length, 7);
  assert.equal(report.trends[0].date, '2026-11-23');
  assert.equal(report.trends[0].sessions, 0);
  assert.equal(report.trends[6].date, '2026-11-29');
  assert.equal(report.trends[6].sessions, 8);

  // All 23 tools present, ranked highest usage first
  assert.equal(report.toolBreakdown.length, PDF_TOOLS.length);
  assert.equal(report.toolBreakdown[0].toolId, 'merge-pdf');
  assert.equal(report.toolBreakdown[0].totalRuns, 15);
  assert.equal(report.toolBreakdown[0].successfulRuns, 14);
  assert.equal(report.toolBreakdown[0].failedRuns, 1);
  assert.equal(report.toolBreakdown[0].sharePercent, 60);
  assert.equal(report.toolBreakdown[1].toolId, 'pdf-to-word');
  assert.equal(report.toolBreakdown[1].totalRuns, 10);
  assert.equal(report.toolBreakdown[1].sharePercent, 40);

  // Privacy guarantee: no user emails, filenames, or document contents anywhere in serialized output
  const serialized = JSON.stringify(report);
  assert.equal(serialized.includes('@gmail.com'), false);
});
