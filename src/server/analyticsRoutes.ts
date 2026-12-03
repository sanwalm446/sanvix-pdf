import express from 'express';
import { AnalyticsStore, isValidToolId } from './analyticsStore';
import {
  authenticateOptionalCaller,
  isVerifiedAdminCaller,
  requireVerifiedAdmin,
  type TokenVerifier,
} from './firebaseAuthMiddleware';

export function createAnalyticsRouter(
  store: AnalyticsStore,
  verifier: TokenVerifier
): express.Router {
  const router = express.Router();

  // Returns server-verified auth status & admin eligibility (never trusted from client state)
  router.get('/auth/me', async (req, res) => {
    const caller = await authenticateOptionalCaller(req, verifier);
    if (!caller) {
      res.json({
        authenticated: false,
        email: null,
        emailVerified: false,
        isAdmin: false,
      });
      return;
    }

    res.json({
      authenticated: true,
      uid: caller.uid,
      email: caller.email,
      emailVerified: caller.emailVerified,
      isAdmin: isVerifiedAdminCaller(caller),
    });
  });

  // Records a browser visit/session and optional verified Gmail sign-in
  router.post('/analytics/session', async (req, res) => {
    const sessionId =
      typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim().slice(0, 128) : '';
    if (!sessionId) {
      res.status(400).json({ error: 'Valid sessionId is required.' });
      return;
    }

    const caller = await authenticateOptionalCaller(req, verifier);
    const verifiedUid = caller && caller.emailVerified ? caller.uid : null;

    store.recordSession({
      sessionId,
      uid: verifiedUid,
    });

    res.json({ ok: true });
  });

  // Records client-side PDF/image tool execution (split, merge, rotate, organize, etc.)
  router.post('/analytics/tool-event', async (req, res) => {
    const toolId = typeof req.body?.toolId === 'string' ? req.body.toolId.trim() : '';
    if (!isValidToolId(toolId)) {
      res.status(400).json({ error: 'Invalid toolId.' });
      return;
    }

    const success = req.body?.success !== false;
    const sessionId =
      typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim().slice(0, 128) : null;
    const caller = await authenticateOptionalCaller(req, verifier);
    const verifiedUid = caller && caller.emailVerified ? caller.uid : null;

    store.recordToolOperation({
      toolId,
      success,
      uid: verifiedUid,
      sessionId,
    });

    res.json({ ok: true });
  });

  // Strictly protected Admin Analytics Endpoint
  router.get('/admin/analytics', requireVerifiedAdmin(verifier), (req, res) => {
    const preset = typeof req.query.preset === 'string' ? req.query.preset : '30d';
    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

    const report = store.queryAdminAnalytics({
      preset,
      startDate,
      endDate,
    });

    res.json(report);
  });

  return router;
}
