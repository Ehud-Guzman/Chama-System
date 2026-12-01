// "Send the statement to everybody" — the batch behind Reports → Statements.
//
// Two things make this worth its own panel rather than a button. The first is that "everybody" is
// never everybody: some members have no address, some have switched emails off, and a batch that
// silently reaches twenty of thirty is a fact the office would only learn from the ten who did not
// get one — so the list is shown, with the reason beside each member it cannot reach. The second is
// that a slow batch has to be honest about progress: it goes in chunks, the count moves, and each
// member's outcome is reported rather than one summary sentence that hides a failure.
import { useCallback, useEffect, useState } from 'react';
import api, { apiMessage } from '../../services/api';
import { useToast } from '../../components/shared/Toast';
import StatementPeriodPicker, { useStatementPeriod } from '../../components/shared/StatementPeriodPicker';
import { periodBody, periodQuery } from '../../utils/statementPeriod';
import { batchSentence, batchTotals } from '../../utils/statementRegister';

// Ten at a time. The server allows twenty-five in one request; ten keeps each request well inside the
// browser's patience, and lets the number on the screen move while the office watches it.
const CHUNK = 10;

export default function BulkStatementsPanel({ onIssued }) {
  const toast = useToast();
  const period = useStatementPeriod();
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    const fragment = periodQuery(period.preset, period.from, period.to);
    return api
      .get(`/api/reports/statements/recipients${fragment ? `?${fragment.slice(1)}` : ''}`)
      .then((res) => {
        const rows = res.data.members || [];
        setData(res.data);
        // Everyone who can be emailed starts ticked: a button called "send to everybody" that arrives
        // with the reachable members unticked is a button that does nothing when it is pressed.
        setPicked(new Set(rows.filter((row) => row.mailed).map((row) => row.id)));
      })
      .catch((err) => setError(apiMessage(err, 'Could not read the members')))
      .finally(() => setLoading(false));
  }, [period.preset, period.from, period.to]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = data?.members || [];
  const mailable = rows.filter((row) => row.mailed);
  const filedOnly = rows.filter((row) => !row.mailed);

  function toggle(id) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function send() {
    const ids = [...picked];
    if (ids.length === 0 || busy) return;
    setBusy(true);
    setResult(null);
    setError('');
    const collected = [];
    try {
      const periodBodyValue = periodBody(period.preset, period.from, period.to);
      for (let start = 0; start < ids.length; start += CHUNK) {
        const chunk = ids.slice(start, start + CHUNK);
        setProgress(`${Math.min(start + chunk.length, ids.length)} of ${ids.length}`);
        const res = await api.post(
          '/api/reports/statements/bulk',
          { memberIds: chunk, period: periodBodyValue },
          { timeout: 120000 }
        );
        collected.push(...(res.data.results || []));
      }
      const totals = batchTotals(collected);
      setResult({ results: collected, totals });
      toast(batchSentence(totals));
      onIssued?.();
    } catch (err) {
      setError(apiMessage(err, 'Could not send the statements'));
    } finally {
      setBusy(false);
      setProgress('');
    }
  }

  if (loading) {
    return <p className="text-sm text-muted">Reading the members…</p>;
  }

  const failures = (result?.results || []).filter((row) => row.status === 'failed');

  return (
    <section className="space-y-3 rounded-xl border border-rule bg-surface p-4">
      <div>
        <h2 className="text-base font-semibold">Send the statement to everybody</h2>
        <p className="mt-1 text-sm leading-6 text-muted">
          Every active member gets his own statement for the period — filed on the register, and emailed
          where there is an address. A member who cannot be emailed is still filed for, and named.
        </p>
      </div>

      <StatementPeriodPicker
        preset={period.preset}
        from={period.from}
        to={period.to}
        idPrefix="bulk"
        onChange={(next) => {
          if (next.preset !== undefined) period.setPreset(next.preset);
          if (next.from !== undefined) period.setFrom(next.from);
          if (next.to !== undefined) period.setTo(next.to);
        }}
      />

      {error && <p className="text-sm text-alert">{error}</p>}

      <p className="text-sm">
        {rows.length} active member{rows.length === 1 ? '' : 's'} ·{' '}
        <span className="font-semibold">{mailable.length}</span> can be emailed
        {filedOnly.length > 0 && ` · ${filedOnly.length} filed only`}
      </p>

      {filedOnly.length > 0 && (
        <details className="rounded-lg border border-rule bg-canvas px-3 py-2">
          <summary className="cursor-pointer text-xs font-semibold">
            {filedOnly.length} cannot be emailed — why
          </summary>
          <ul className="mt-2 space-y-1 text-xs leading-5 text-muted">
            {filedOnly.map((row) => (
              <li key={row.id}>
                <span className="font-semibold">{row.name}</span> — {row.reason}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="flex flex-wrap gap-2">
        {[
          ['Everyone who can be emailed', () => setPicked(new Set(mailable.map((row) => row.id)))],
          ['Everyone', () => setPicked(new Set(rows.map((row) => row.id)))],
          ['Nobody', () => setPicked(new Set())],
        ].map(([label, onClick]) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            disabled={busy}
            className="min-h-10 rounded-lg border border-rule px-3 text-xs font-semibold disabled:opacity-50"
          >
            {label}
          </button>
        ))}
      </div>

      <ul className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-rule bg-canvas p-2">
        {rows.map((row) => (
          <li key={row.id}>
            <label className="flex items-start gap-2 rounded px-1 py-1 text-sm">
              <input
                type="checkbox"
                checked={picked.has(row.id)}
                onChange={() => toggle(row.id)}
                disabled={busy}
                className="mt-1"
              />
              <span className="min-w-0">
                <span className="font-medium">{row.name}</span>
                {row.regNumber && (
                  <span className="amount ml-1.5 text-xs font-normal text-muted">{row.regNumber}</span>
                )}
                <span className="block text-xs leading-5 text-muted">
                  {row.mailed ? `Will be emailed to ${row.email}` : `Filed only — ${row.reason}`}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-start gap-3">
        <button
          type="button"
          onClick={send}
          disabled={busy || picked.size === 0}
          className="min-h-12 rounded-xl bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy
            ? progress
              ? `Sending ${progress}…`
              : 'Sending…'
            : `Send ${picked.size} statement${picked.size === 1 ? '' : 's'}`}
        </button>

        {result && (
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">{batchSentence(result.totals)}</p>
            {failures.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-xs leading-5 text-alert">
                {failures.slice(0, 5).map((row) => (
                  <li key={row.id}>
                    {row.name || 'A member'}: {row.error || 'no statement could be produced'}
                  </li>
                ))}
                {failures.length > 5 && <li>…and {failures.length - 5} more.</li>}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
