import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider, syncUserProfileToFirestore } from '../firebase';
import {
  recordFirestoreSession,
  recordFirestoreToolRun,
} from '../utils/firestoreAnalytics';
import { isAuthorizedAdminEmail } from '../utils/firestoreAnalyticsLogic';
import type { ToolId } from '../types/pdf';

const SESSION_KEY = 'sanvix_analytics_session_id';

export function getOrCreateAnalyticsSessionId(): string {
  if (typeof window === 'undefined') return 'ssr-session';
  try {
    let existing = window.sessionStorage.getItem(SESSION_KEY);
    if (!existing) {
      existing =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem(SESSION_KEY, existing);
    }
    return existing;
  } catch {
    return `mem-${Date.now()}`;
  }
}

// Client-only tools that do not already hit a backend conversion endpoint
export const CLIENT_ONLY_TOOL_IDS = new Set<ToolId>([
  'merge-pdf',
  'split-pdf',
  'pdf-to-images',
  'images-to-pdf',
  'rotate-pdf',
  'delete-pages',
  'extract-pages',
  'organize-pages',
  'scan-to-pdf',
  'ocr-pdf',
  'add-page-numbers',
  'add-watermark',
  'crop-pdf',
  'pdf-forms',
  'sign-pdf',
  'compare-pdf',
  'pdf-to-markdown',
]);

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  isAdmin: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGmail: () => Promise<void>;
  signOutUser: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
  recordClientToolEvent: (toolId: ToolId, success?: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const postSession = useCallback(async (idToken: string | null) => {
    try {
      const sessionId = getOrCreateAnalyticsSessionId();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
      await fetch('/api/analytics/session', {
        method: 'POST',
        headers,
        body: JSON.stringify({ sessionId }),
      });
    } catch {
      // Analytics tracking must never disrupt the user's PDF workspace
    }
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      setUser(nextUser);

      if (!nextUser) {
        setIsAdmin(false);
        setLoading(false);
        await postSession(null);
        return;
      }

      try {
        const token = await nextUser.getIdToken();
        const meRes = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => null);

        if (meRes && meRes.ok) {
          const meData = (await meRes.json()) as { isAdmin?: boolean };
          if (active) {
            setIsAdmin(Boolean(nextUser.emailVerified && meData.isAdmin));
          }
        } else if (active) {
          setIsAdmin(
            Boolean(nextUser.emailVerified && isAuthorizedAdminEmail(nextUser.email))
          );
        }

        // Synchronize private user profile document + atomic totalUsers count in Firestore
        let hasProfile = false;
        try {
          hasProfile = await syncUserProfileToFirestore(nextUser);
        } catch (err) {
          console.warn('Profile sync skipped:', err instanceof Error ? err.message : err);
        }

        // Record privacy-safe aggregated session & daily presence in Firestore
        if (nextUser.emailVerified) {
          recordFirestoreSession(nextUser.uid, hasProfile).catch((err) => {
            console.warn(
              'Firestore session tracking skipped:',
              err instanceof Error ? err.message : err
            );
          });
        }

        await postSession(token);
      } catch {
        if (active) setIsAdmin(false);
      } finally {
        if (active) setLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [postSession]);

  const signInWithGmail = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed before completing Google login.');
      } else if (msg.includes('popup-blocked')) {
        setAuthError('Browser blocked the sign-in popup. Please allow popups for this site and try again.');
      } else {
        setAuthError(msg);
      }
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
    setIsAdmin(false);
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const recordClientToolEvent = useCallback(async (toolId: ToolId, success = true) => {
    try {
      const current = auth.currentUser;
      const tasks: Promise<unknown>[] = [];

      if (current && current.emailVerified) {
        tasks.push(
          recordFirestoreToolRun(current.uid, toolId, success).catch((err) => {
            console.warn(
              'Firestore tool analytics skipped:',
              err instanceof Error ? err.message : err
            );
          })
        );
      }

      if (CLIENT_ONLY_TOOL_IDS.has(toolId)) {
        const token = current ? await current.getIdToken() : null;
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        tasks.push(
          fetch('/api/analytics/tool-event', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              toolId,
              success,
              sessionId: getOrCreateAnalyticsSessionId(),
            }),
          })
        );
      }

      await Promise.allSettled(tasks);
    } catch {
      // Never interrupt user workflow
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAdmin,
      authError,
      clearAuthError: () => setAuthError(null),
      signInWithGmail,
      signOutUser,
      getIdToken,
      recordClientToolEvent,
    }),
    [user, loading, isAdmin, authError, signInWithGmail, signOutUser, getIdToken, recordClientToolEvent]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
