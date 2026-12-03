import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Database,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  fetchAdminFirestoreAnalyticsOnce,
  subscribeAdminFirestoreAnalytics,
} from '../../utils/firestoreAnalytics';
import {
  isAuthorizedAdminEmail,
  resolveDateRange,
  type AnalyticsDatePreset,
  type FirestoreAnalyticsReport,
} from '../../utils/firestoreAnalyticsLogic';
import { useAuth } from '../AuthProvider';

interface AdminAnalyticsPageProps {
  onBackToDashboard: () => void;
}

export function AdminAnalyticsPage({ onBackToDashboard }: AdminAnalyticsPageProps) {
  const { user, loading, isAdmin, signInWithGmail } = useAuth();
  const initialRange = resolveDateRange('30d');

  const [preset, setPreset] = useState<AnalyticsDatePreset>('30d');
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [report, setReport] = useState<FirestoreAnalyticsReport | null>(null);
  const [fetching, setFetching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const authorized = Boolean(
    user &&
      user.emailVerified &&
      isAdmin &&
      isAuthorizedAdminEmail(user.email)
  );

  const effectiveRangeKey =
    preset === 'custom' ? `custom:${startDate}:${endDate}` : `preset:${preset}`;

  useEffect(() => {
    if (loading || !authorized) {
      setReport(null);
      return;
    }

    const customStart = preset === 'custom' ? startDate : undefined;
    const customEnd = preset === 'custom' ? endDate : undefined;
    if (preset === 'custom' && (!customStart || !customEnd)) {
      return;
    }

    setFetching(true);
    setErrorMsg(null);

    const unsubscribe = subscribeAdminFirestoreAnalytics(
      {
        preset,
        startDate: customStart,
        endDate: customEnd,
      },
      (nextReport) => {
        setReport(nextReport);
        setFetching(false);
        setErrorMsg(null);
        if (preset !== 'custom') {
          setStartDate(nextReport.range.startDate);
          setEndDate(nextReport.range.endDate);
        }
      },
      (errMessage) => {
        setFetching(false);
        setErrorMsg(
          errMessage.includes('permission-denied')
            ? 'Firestore denied analytics read access for this account.'
            : 'Unable to load real-time Firestore analytics.'
        );
      }
    );

    return () => {
      unsubscribe();
    };
    // effectiveRangeKey avoids re-subscribing when non-custom presets sync startDate/endDate UI inputs
  }, [loading, authorized, effectiveRangeKey]);

  const handleManualRefresh = useCallback(async () => {
    if (!authorized) return;
    setFetching(true);
    setErrorMsg(null);
    try {
      const fresh = await fetchAdminFirestoreAnalyticsOnce({
        preset,
        startDate: preset === 'custom' ? startDate : undefined,
        endDate: preset === 'custom' ? endDate : undefined,
      });
      setReport(fresh);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message.includes('permission-denied')
          ? 'Firestore denied analytics read access for this account.'
          : 'Failed to refresh Firestore analytics.'
      );
    } finally {
      setFetching(false);
    }
  }, [authorized, preset, startDate, endDate]);

  if (loading) {
    return (
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          Verifying administrator authorization…
        </div>
      </main>
    );
  }

  if (!authorized || !user) {
    return (
      <main className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-white p-8 text-center space-y-4"
        >
          <div className="w-12 h-12 rounded-xl bg-red-50 border border-red-100 text-red-700 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Administrator Access Required
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {user
              ? `Signed in as ${user.email}, which is not on the authorized administrator list for Sanvix PDF analytics.`
              : 'This analytics workspace reads live aggregated Firestore data and is restricted to authorized administrator Gmail accounts.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {!user && (
              <button
                type="button"
                onClick={() => void signInWithGmail()}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
              >
                Sign in with Gmail
              </button>
            )}
            <button
              type="button"
              onClick={onBackToDashboard}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-800 cursor-pointer"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      </main>
    );
  }

  const maxTrendValue = Math.max(
    1,
    ...(report?.trends.map((t) => Math.max(t.sessions, t.uniqueUsers, t.totalToolRuns)) ?? [1])
  );
  const maxToolRuns = Math.max(
    1,
    ...(report?.toolBreakdown.map((t) => t.totalRuns) ?? [1])
  );

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      {/* Header & Date Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200 pb-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
            <span className="inline-flex items-center gap-1.5 text-rose-700">
              <Lock className="w-3.5 h-3.5" />
              <span>Authorized Admin · {user.email}</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800">
              <Database className="w-3 h-3" />
              <span>Live Firestore Sync</span>
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Admin Analytics Dashboard
          </h1>
          <p className="text-sm text-slate-600">
            Privacy-safe, aggregated user counts, tool usage frequency, and session trends stored in Cloud Firestore.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
                { id: 'all', label: 'All Time' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPreset(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                  preset === opt.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2.5 py-1">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              aria-label="Start date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPreset('custom');
              }}
              className="text-xs text-slate-700 focus:outline-none"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              aria-label="End date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPreset('custom');
              }}
              className="text-xs text-slate-700 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={fetching}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${fetching ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-sm text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!report && !errorMsg && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading aggregated metrics from Firestore…
        </div>
      )}

      {report && (
        <>
          {/* Summary KPI Grid */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wide">
                  Total Users
                </span>
                <Users className="w-4 h-4 text-rose-700" />
              </div>
              <p className="font-mono-tabular text-3xl font-bold text-slate-900">
                {report.summary.totalUsers}
              </p>
              <p className="text-xs text-slate-500">
                Unique verified Gmail accounts synced
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wide">
                  Daily Active Users
                </span>
                <Activity className="w-4 h-4 text-blue-700" />
              </div>
              <p className="font-mono-tabular text-3xl font-bold text-slate-900">
                {report.summary.todayUniqueUsers}
              </p>
              <p className="text-xs text-slate-500">
                {report.summary.activeUserDaysInRange} unique user-days in range
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wide">
                  Sessions in Range
                </span>
                <BarChart3 className="w-4 h-4 text-indigo-700" />
              </div>
              <p className="font-mono-tabular text-3xl font-bold text-slate-900">
                {report.summary.sessionsInRange}
              </p>
              <p className="text-xs text-slate-500">
                All-time total sessions: {report.summary.totalSessionsAllTime}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-2">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-xs font-semibold uppercase tracking-wide">
                  Tool Runs in Range
                </span>
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              </div>
              <p className="font-mono-tabular text-3xl font-bold text-slate-900">
                {report.summary.totalToolRunsInRange}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {report.summary.successfulToolRunsInRange} ok
                </span>
                <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                  <XCircle className="w-3.5 h-3.5" />
                  {report.summary.failedToolRunsInRange} failed
                </span>
                {report.summary.successRatePercent !== null && (
                  <span className="text-slate-500">
                    ({report.summary.successRatePercent}% success)
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Session & Activity Trends Chart */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Session Trends ({report.range.startDate} to {report.range.endDate})
                </h2>
                <p className="text-xs text-slate-500">
                  Daily sessions, unique active users, and tool runs aggregated by UTC day
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-slate-800 inline-block" />
                  Sessions
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block" />
                  Unique Users
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-700 inline-block" />
                  Tool Runs
                </span>
              </div>
            </div>

            {report.trends.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No daily session trend documents exist yet for the selected range.
              </p>
            ) : (
              <div className="overflow-x-auto pb-2">
                <div className="min-w-[560px] flex items-end gap-1.5 h-48 pt-4 border-b border-slate-200">
                  {report.trends.slice(-31).map((day) => {
                    const sessionPct = Math.round((day.sessions / maxTrendValue) * 100);
                    const userPct = Math.round((day.uniqueUsers / maxTrendValue) * 100);
                    const runsPct = Math.round((day.totalToolRuns / maxTrendValue) * 100);
                    return (
                      <div
                        key={day.date}
                        title={`${day.date}: ${day.sessions} sessions, ${day.uniqueUsers} unique users, ${day.totalToolRuns} tool runs (${day.successfulToolRuns} ok, ${day.failedToolRuns} failed)`}
                        className="flex-1 flex flex-col items-center gap-1 h-full justify-end group"
                      >
                        <div className="w-full flex items-end justify-center gap-0.5 h-full">
                          <div
                            style={{ height: `${Math.max(day.sessions > 0 ? 6 : 2, sessionPct)}%` }}
                            className="w-2 rounded-t bg-slate-800 group-hover:bg-slate-600 transition-all"
                          />
                          <div
                            style={{ height: `${Math.max(day.uniqueUsers > 0 ? 6 : 2, userPct)}%` }}
                            className="w-2 rounded-t bg-blue-600 group-hover:bg-blue-500 transition-all"
                          />
                          <div
                            style={{
                              height: `${Math.max(day.totalToolRuns > 0 ? 6 : 2, runsPct)}%`,
                            }}
                            className="w-2 rounded-t bg-rose-700 group-hover:bg-rose-500 transition-all"
                          />
                        </div>
                        <span className="font-mono-tabular text-[10px] text-slate-400">
                          {day.date.slice(5)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Tool Usage Frequency Breakdown */}
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Tool Usage Frequency ({report.toolBreakdown.length} Tools)
                </h2>
                <p className="text-xs text-slate-500">
                  Ranked by total runs recorded in Firestore during {report.range.startDate} to {report.range.endDate} (All-time total runs: {report.summary.totalToolRunsAllTime})
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Tool</th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4 min-w-[180px]">Usage Frequency</th>
                    <th className="py-2.5 px-4 text-right">Successful</th>
                    <th className="py-2.5 px-4 text-right">Failed</th>
                    <th className="py-2.5 px-4 text-right">Total Runs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {report.toolBreakdown.map((row) => {
                    const barWidth =
                      row.totalRuns > 0 ? Math.max(4, Math.round((row.totalRuns / maxToolRuns) * 100)) : 0;
                    return (
                      <tr key={row.toolId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-medium text-slate-900">{row.title}</td>
                        <td className="py-2.5 px-4 text-xs text-slate-500 capitalize">
                          {row.category.replace('-', ' ')}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                style={{ width: `${barWidth}%` }}
                                className="h-full bg-rose-700 rounded-full transition-all"
                              />
                            </div>
                            <span className="font-mono-tabular text-xs text-slate-500 w-11 text-right">
                              {row.sharePercent.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-tabular text-emerald-700">
                          {row.successfulRuns}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-tabular text-red-700">
                          {row.failedRuns}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-slate-900">
                          {row.totalRuns}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Privacy & Aggregation Disclosure */}
          <section className="rounded-xl border border-slate-200 bg-slate-100/70 p-4 sm:p-5 flex items-start gap-3 text-xs text-slate-600">
            <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-slate-800">
                Privacy-Safe Aggregated Firestore Analytics
              </p>
              <p>
                Metrics are queried in real time from aggregated Firestore counters (
                <code className="font-mono">analytics_summary</code>,{' '}
                <code className="font-mono">analytics_daily</code>, and{' '}
                <code className="font-mono">analytics_daily_tools</code>) and strictly gated by
                Firestore Security Rules to verified authorized administrator emails.
              </p>
              <p>
                Uploaded documents, extracted text, filenames, user emails, and individual identities
                are never written into analytics collections.
              </p>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
