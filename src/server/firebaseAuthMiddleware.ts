import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type express from 'express';

export interface VerifiedCaller {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

export type TokenVerifier = (idToken: string) => Promise<VerifiedCaller>;

function readFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    const projectId = typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
    if (!projectId || projectId === 'remixed-project-id') return null;
    return projectId;
  } catch {
    return null;
  }
}

export function getAllowedAdminEmails(): Set<string> {
  const raw = (process.env.ADMIN_EMAILS || 'sanwalmalik2006@gmail.com').trim();
  const parts = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) {
    parts.push('sanwalmalik2006@gmail.com');
  }
  return new Set(parts);
}

export function isVerifiedAdminCaller(
  caller: VerifiedCaller | null,
  allowedEmails: Set<string> = getAllowedAdminEmails()
): boolean {
  if (!caller) return false;
  if (!caller.emailVerified || !caller.email) return false;
  return allowedEmails.has(caller.email.toLowerCase());
}

export function extractBearerToken(req: Pick<express.Request, 'headers'>): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export function createFirebaseTokenVerifier(): TokenVerifier {
  const projectId = readFirebaseProjectId();
  if (!projectId) {
    return async () => {
      throw new Error('Firebase project is not configured on this server.');
    };
  }
  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId });
  const auth = getAuth(app);

  return async (idToken: string): Promise<VerifiedCaller> => {
    const decoded = await auth.verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email : null,
      emailVerified: decoded.email_verified === true,
    };
  };
}

export async function authenticateOptionalCaller(
  req: express.Request,
  verifier: TokenVerifier
): Promise<VerifiedCaller | null> {
  const token = extractBearerToken(req);
  if (!token) return null;
  try {
    return await verifier(token);
  } catch {
    return null;
  }
}

export function requireVerifiedAdmin(verifier: TokenVerifier): express.RequestHandler {
  return async (req, res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({
        error: 'Authentication required. Please sign in with an authorized administrator Gmail account.',
      });
      return;
    }

    let caller: VerifiedCaller;
    try {
      caller = await verifier(token);
    } catch {
      res.status(401).json({
        error: 'Invalid or expired authentication token. Please sign in again.',
      });
      return;
    }

    if (!caller.emailVerified) {
      res.status(403).json({
        error: 'Access denied. A verified Google email address is required.',
      });
      return;
    }

    if (!isVerifiedAdminCaller(caller)) {
      res.status(403).json({
        error: 'Access denied. Only authorized administrators may view analytics.',
      });
      return;
    }

    (req as express.Request & { verifiedCaller?: VerifiedCaller }).verifiedCaller = caller;
    next();
  };
}
