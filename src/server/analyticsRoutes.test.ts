import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { AnalyticsStore, type AdminAnalyticsResponse } from './analyticsStore';
import { createAnalyticsRouter } from './analyticsRoutes';
import type { TokenVerifier } from './firebaseAuthMiddleware';

function createTempAnalyticsPath(): { dir: string; filePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanvix-analytics-test-'));
  return { dir, filePath: path.join(dir, 'analytics.json') };
}

const mockVerifier: TokenVerifier = async (token) => {
  if (token === 'token-admin-verified') {
    return {
      uid: 'uid-admin-1',
      email: 'sanwalmalik2006@gmail.com',
      emailVerified: true,
    };
  }
  if (token === 'token-admin-unverified') {
    return {
      uid: 'uid-admin-1',
      email: 'sanwalmalik2006@gmail.com',
      emailVerified: false,
    };
  }
  if (token === 'token-ordinary-user') {
    return {
      uid: 'uid-user-2',
      email: 'ordinary.user@gmail.com',
      emailVerified: true,
    };
  }
  throw new Error('Invalid token');
};

async function withServer(
  store: AnalyticsStore,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use('/api', createAnalyticsRouter(store, mockVerifier));

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const addr = server.address() as AddressInfo;
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('admin analytics API strictly enforces 401/403 authorization on server', async () => {
  const { dir, filePath } = createTempAnalyticsPath();
  try {
    const store = new AnalyticsStore(filePath);
    await withServer(store, async (baseUrl) => {
      // 1. Unauthenticated -> 401
      const unauth = await fetch(`${baseUrl}/api/admin/analytics`);
      assert.equal(unauth.status, 401);

      // 2. Invalid token -> 401
      const badTok = await fetch(`${baseUrl}/api/admin/analytics`, {
        headers: { Authorization: 'Bearer invalid-token-xyz' },
      });
      assert.equal(badTok.status, 401);

      // 3. Ordinary verified Gmail -> 403 on analytics, isAdmin: false on /auth/me
      const ordinaryMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: 'Bearer token-ordinary-user' },
      });
      assert.equal(ordinaryMe.status, 200);
      const ordinaryMeBody = (await ordinaryMe.json()) as { authenticated: boolean; isAdmin: boolean };
      assert.equal(ordinaryMeBody.authenticated, true);
      assert.equal(ordinaryMeBody.isAdmin, false);

      const ordinaryAdmin = await fetch(`${baseUrl}/api/admin/analytics`, {
        headers: { Authorization: 'Bearer token-ordinary-user' },
      });
      assert.equal(ordinaryAdmin.status, 403);

      // 4. Unverified admin email -> 403
      const unverifiedAdmin = await fetch(`${baseUrl}/api/admin/analytics`, {
        headers: { Authorization: 'Bearer token-admin-unverified' },
      });
      assert.equal(unverifiedAdmin.status, 403);

      // 5. Verified admin -> 200 on both /auth/me and /admin/analytics
      const adminMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: 'Bearer token-admin-verified' },
      });
      assert.equal(adminMe.status, 200);
      const adminMeBody = (await adminMe.json()) as { authenticated: boolean; isAdmin: boolean };
      assert.equal(adminMeBody.authenticated, true);
      assert.equal(adminMeBody.isAdmin, true);

      const adminRes = await fetch(`${baseUrl}/api/admin/analytics?preset=30d`, {
        headers: { Authorization: 'Bearer token-admin-verified' },
      });
      assert.equal(adminRes.status, 200);
      const report = (await adminRes.json()) as AdminAnalyticsResponse;
      assert.equal(report.summary.totalRegisteredUsers, 0);
      assert.equal(report.toolBreakdown.length, 40);
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('analytics records real sessions, users, tool outcomes, date filtering, and persists across restarts', async () => {
  const { dir, filePath } = createTempAnalyticsPath();
  try {
    const store = new AnalyticsStore(filePath);
    await withServer(store, async (baseUrl) => {
      // Anonymous session
      const s1 = await fetch(`${baseUrl}/api/analytics/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 'anon-sess-1' }),
      });
      assert.equal(s1.status, 200);

      // Signed-in ordinary user session
      const s2 = await fetch(`${baseUrl}/api/analytics/session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-ordinary-user',
        },
        body: JSON.stringify({ sessionId: 'user-sess-2' }),
      });
      assert.equal(s2.status, 200);

      // Duplicate session ping same day should NOT double-count daily visit
      await fetch(`${baseUrl}/api/analytics/session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-ordinary-user',
        },
        body: JSON.stringify({ sessionId: 'user-sess-2' }),
      });

      // Record tool success and failure
      const ev1 = await fetch(`${baseUrl}/api/analytics/tool-event`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-ordinary-user',
        },
        body: JSON.stringify({ toolId: 'split-pdf', success: true, sessionId: 'user-sess-2' }),
      });
      assert.equal(ev1.status, 200);

      const ev2 = await fetch(`${baseUrl}/api/analytics/tool-event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolId: 'merge-pdf', success: false, sessionId: 'anon-sess-1' }),
      });
      assert.equal(ev2.status, 200);

      // Invalid toolId -> 400
      const badEv = await fetch(`${baseUrl}/api/analytics/tool-event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toolId: 'not-a-real-tool', success: true }),
      });
      assert.equal(badEv.status, 400);

      const res = await fetch(`${baseUrl}/api/admin/analytics?preset=7d`, {
        headers: { Authorization: 'Bearer token-admin-verified' },
      });
      assert.equal(res.status, 200);
      const report = (await res.json()) as AdminAnalyticsResponse;

      assert.equal(report.summary.totalRegisteredUsers, 1);
      assert.equal(report.summary.visitsInRange, 2);
      assert.equal(report.summary.dau, 2); // 1 anon session + 1 registered user
      assert.equal(report.summary.registeredDau, 1);
      assert.equal(report.summary.totalOperationsInRange, 2);
      assert.equal(report.summary.successfulOperationsInRange, 1);
      assert.equal(report.summary.failedOperationsInRange, 1);
      assert.equal(report.summary.successRatePercent, 50);

      const splitRow = report.toolBreakdown.find((t) => t.toolId === 'split-pdf');
      const mergeRow = report.toolBreakdown.find((t) => t.toolId === 'merge-pdf');
      assert.deepEqual(
        { success: splitRow?.success, failed: splitRow?.failed },
        { success: 1, failed: 0 }
      );
      assert.deepEqual(
        { success: mergeRow?.success, failed: mergeRow?.failed },
        { success: 0, failed: 1 }
      );
    });

    // Reload store from disk to verify persistence and date-range filtering
    const reloaded = new AnalyticsStore(filePath);
    const pastOnly = reloaded.queryAdminAnalytics({
      preset: 'custom',
      startDate: '2020-01-01',
      endDate: '2020-01-02',
    });
    assert.equal(pastOnly.summary.totalRegisteredUsers, 1);
    assert.equal(pastOnly.summary.visitsInRange, 0);
    assert.equal(pastOnly.summary.totalOperationsInRange, 0);

    const todayAll = reloaded.queryAdminAnalytics({ preset: 'all' });
    assert.equal(todayAll.summary.visitsInRange, 2);
    assert.equal(todayAll.summary.totalOperationsInRange, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
