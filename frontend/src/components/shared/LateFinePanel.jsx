import { useCallback, useEffect, useState } from 'react';
import api, { apiMessage } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from './Toast';
import ConfirmDialog from './ConfirmDialog';
import { money, shortDate } from '../../utils/format';

// The automatic late-contribution fine (§7.5).
//
// The group's rule: a week's contribution is paid in its week, the week closes on its Thursday, and
// a member who paid nothing in a closed week is fined under the "Late contribution" fine type —
// KES 50 to begin with, and whatever that type says today, because the amount is the type's own and
// is edited under Fine types like any other.
//
// The panel does three things and no more:
//
//   switch    whether the system charges at all. Off by default, because this is the one switch in
//             the app that spends members' money with nobody pressing anything. Switching it on is
//             confirmed, with what is waiting at that moment, because those are charged at the next
//             run — and the backfill reaches from the week the group carried forward, which is what
//             the committee asked for, so it is said plainly before it happens.
//   from      the first week it may charge for. Blank means the first week the cycle scores (the
//             week after the opening week); a later number draws a line under the past.
//   preview   who would be charged right now, week by week, worked out by the same function the
//             nightly job runs — so the list cannot disagree with what the night writes.
//
// The super admin owns it: the amount of money it decides is not a thing an office should be able
// to change by accident, and every other admin sees it as it stands.
const PREVIEW_ROWS = 12;

export default function LateFinePanel() {
  const toast = useToast();
  const { user } = useAuth();
  const mayEdit = user?.role === 'super_admin';

  const [enabled, setEnabled] = useState(false);
  const [savedEnabled, setSavedEnabled] = useState(false);
  const [fromWeek, setFromWeek] = useState('');
  const [savedFromWeek, setSavedFromWeek] = useState('');
  const [cycleStartWeek, setCycleStartWeek] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const loadPreview = useCallback(async () => {
    try {
      const res = await api.get('/api/fines/late/preview');
      setPreview(res.data);
      setPreviewError('');
      return res.data;
    } catch (err) {
      setPreviewError(apiMessage(err, 'Could not work out who is late'));
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.get('/api/settings'), loadPreview()])
      .then(([settingsRes]) => {
        if (cancelled) return;
        const s = settingsRes.data.settings;
        setEnabled(Boolean(s.lateFineEnabled));
        setSavedEnabled(Boolean(s.lateFineEnabled));
        const week = s.lateFineFromWeek == null ? '' : String(s.lateFineFromWeek);
        setFromWeek(week);
        setSavedFromWeek(week);
        setCycleStartWeek(Number(s.cycleStartWeek) || null);
      })
      .catch((err) => {
        if (!cancelled) setPreviewError(apiMessage(err, 'Could not load the late-fine settings'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadPreview]);

  const trimmedWeek = fromWeek.trim();
  const weekValid = trimmedWeek === '' || (Number.isInteger(Number(trimmedWeek)) && Number(trimmedWeek) >= 1);
  const changed = enabled !== savedEnabled || trimmedWeek !== savedFromWeek;
  const amount = Number(preview?.amount) || 0;
  const due = preview?.due || [];
  const total = Number(preview?.total) || 0;

  async function save() {
    setBusy(true);
    try {
      await api.patch('/api/settings', {
        lateFineEnabled: enabled,
        lateFineFromWeek: trimmedWeek === '' ? null : Number(trimmedWeek),
      });
      setSavedEnabled(enabled);
      setSavedFromWeek(trimmedWeek);
      toast(
        enabled
          ? 'Saved — the late-contribution fine is on, and will be charged at the next run.'
          : 'Saved — the late-contribution fine is off. Nothing will be charged.'
      );
      await loadPreview();
    } catch (err) {
      toast(apiMessage(err, 'Could not save the late-fine settings'), 'error');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  function onSubmit(e) {
    e.preventDefault();
    if (!mayEdit || !weekValid || !changed) return;
    // Switching it on is the one change that starts charging members, so it is confirmed with what
    // is waiting at this moment rather than saved on a stray press.
    if (enabled && !savedEnabled) {
      setConfirming(true);
      return;
    }
    save();
  }

  async function runNow() {
    setBusy(true);
    try {
      const res = await api.post('/api/fines/late/run');
      const summary = res.data?.summary || {};
      if (summary.issued > 0) {
        toast(
          `${summary.issued} late-contribution ${summary.issued === 1 ? 'fine' : 'fines'} of ${money(
            summary.amount
          )} each charged.`
        );
      } else {
        toast(summary.note || 'Nothing to charge — no closed week is unpaid.');
      }
      await loadPreview();
    } catch (err) {
      toast(apiMessage(err, 'The late-contribution run failed'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-rule bg-surface p-4">
      <h2 className="text-sm font-semibold">Late contribution fine</h2>
      <p className="mt-1 text-xs leading-5 text-muted">
        The week&rsquo;s contribution is paid in its week, and a week closes on its Thursday. A member who paid{' '}
        <span className="font-medium">nothing</span> in a closed week is fined{' '}
        {amount > 0 ? <span className="amount font-medium">{money(amount)}</span> : 'the amount on the fine type'} under{' '}
        <span className="font-medium">{preview?.typeName || 'Late contribution'}</span> — once for that week, never
        again, however often the rule runs. A week part-paid is arrears, not a fine; a member holding at least the
        group&rsquo;s money line is not fined; and the week the books opened is never charged, because its money is
        already inside each member&rsquo;s carried-forward balance.
      </p>
      {!mayEdit && !loading && (
        <p className="mt-2 rounded-lg bg-canvas px-3 py-2 text-xs text-muted">
          Only the super admin can change this, because it decides when members are charged. You can see who it would
          charge below.
        </p>
      )}

      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={enabled}
            disabled={!mayEdit || loading}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-5 w-5"
          />
          Fine late contributions automatically
        </label>

        <div>
          <label htmlFor="lateFineFromWeek" className="text-sm font-medium">
            First week to fine
          </label>
          <p className="mt-1 text-xs text-muted">
            Leave blank to start from the first week the cycle scores
            {cycleStartWeek
              ? ` (week ${cycleStartWeek + 1}, the week after the carried-forward week ${cycleStartWeek})`
              : ''}
            . Earlier weeks are never charged, however late they were.
          </p>
          <input
            id="lateFineFromWeek"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            placeholder={cycleStartWeek ? String(cycleStartWeek + 1) : 'the first scored week'}
            value={fromWeek}
            disabled={!mayEdit || loading}
            onChange={(e) => setFromWeek(e.target.value)}
            aria-invalid={!weekValid}
            className="amount mt-2 h-12 w-40 rounded-xl border border-rule px-4 text-sm"
          />
          {!weekValid && <p className="mt-1 text-xs font-medium text-alert">A week number, like 93.</p>}
        </div>

        <p className="rounded-lg bg-canvas px-3 py-2 text-xs leading-5 text-muted" aria-live="polite">
          {loading
            ? 'Reading the books…'
            : enabled
              ? `On. It is worked out every night after midnight (and whenever the system wakes), from week ${
                  preview?.fromWeek ?? '—'
                } to the last week that closed.`
              : 'Off. Nothing is charged; the list below is what it would charge if it were on.'}
        </p>

        {mayEdit && (
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={busy || loading || !weekValid || !changed}
              className="min-h-12 rounded-xl bg-primary px-4 text-sm font-semibold text-white disabled:opacity-60"
            >
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              onClick={runNow}
              disabled={busy || loading || !enabled}
              title={enabled ? 'Charge what is waiting now, without waiting for the night' : 'Switch it on first'}
              className="min-h-12 rounded-xl border border-rule bg-surface px-4 text-sm font-medium disabled:opacity-60"
            >
              Run it now
            </button>
          </div>
        )}
      </form>

      {/* What the rule would charge right now — the job's own working, not a second opinion. */}
      <div className="mt-4 border-t border-rule pt-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h3 className="text-sm font-medium">Waiting to be charged</h3>
          {preview && (
            <p className="text-xs text-muted">
              {due.length === 0
                ? 'Nothing — every closed week is answered.'
                : `${due.length} ${due.length === 1 ? 'member-week' : 'member-weeks'}${
                    amount > 0 ? ` · ${money(total)}` : ''
                  }`}
            </p>
          )}
        </div>

        {loading ? (
          <p className="mt-2 text-xs text-muted">Reading the books…</p>
        ) : previewError ? (
          <p className="mt-2 text-xs font-medium text-alert">{previewError}</p>
        ) : !preview?.ready ? (
          <p className="mt-2 rounded-lg bg-alert/5 px-3 py-2 text-xs text-alert">
            There is no active &ldquo;Late contribution&rdquo; fine type with an amount, so nothing can be charged.
            Add it under Fine types (below) and give it {money(50)}.
          </p>
        ) : due.length === 0 ? (
          <p className="mt-2 text-xs text-muted">
            No member is below the line on a closed week they paid nothing into.
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-rule">
            {due.slice(0, PREVIEW_ROWS).map((row) => (
              <li key={row.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                <span className="min-w-0">
                  <span className="font-medium">{row.name}</span>
                  {row.regNumber ? <span className="text-muted"> · {row.regNumber}</span> : null}
                </span>
                <span className="text-muted">
                  Week {row.week} · {shortDate(row.weekStart)} – {shortDate(row.weekEnd)} · paid{' '}
                  <span className="amount">{money(row.paid)}</span>
                </span>
              </li>
            ))}
            {due.length > PREVIEW_ROWS && (
              <li className="py-2 text-xs text-muted">
                …and {due.length - PREVIEW_ROWS} more. Every one of them is charged at the next run.
              </li>
            )}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title="Charge late contributions automatically?"
        body={
          `From now on, a member who pays nothing in a week that closes is fined ${money(
            amount || 0
          )} by the system, once for that week, with nobody pressing anything. ` +
          `Switching it on charges what is already waiting — ${
            due.length === 0
              ? 'nothing at the moment'
              : `${due.length} ${due.length === 1 ? 'member-week' : 'member-weeks'}${
                  amount > 0 ? `, ${money(total)} in all` : ''
                }`
          } — at the next run (or press “Run it now” straight after saving). ` +
          'A fine charged by mistake can be voided in Fines, and a voided one is never charged again.'
        }
        confirmLabel="Yes, switch it on"
        danger
        busy={busy}
        onConfirm={save}
        onCancel={() => setConfirming(false)}
      />
    </section>
  );
}
