import { useCallback, useEffect, useState } from 'react';
import api, { apiMessage } from '../../services/api';
import { useToast } from '../../components/shared/Toast';
import { formatBytes, shortDate } from '../../utils/format';
import {
  emailStatus,
  emailReason,
  searchStatements,
  statementHeading,
} from '../../utils/statementRegister';
import BulkStatementsPanel from './BulkStatementsPanel';

// The statements the office has issued, as documents it can open again.
//
// This is the screen the complaint asked for: emailing a statement used to say "sent" and leave
// nothing behind, so a statement could not be found a week later, re-printed, or sent again when
// the email never arrived. Each row is the document itself — the stored PDF, exactly as it was
// issued — with the email's outcome beside it.
//
// Unlike the other tabs this one reads and writes its own data rather than being handed figures
// by the page: it is the only one with actions of its own (download, send again), and threading
// five callbacks through Reports to keep it dumb would make both files harder to read than this.
export default function StatementsTab({ maySend = false }) {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [term, setTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // The row being downloaded or re-sent, so one slow request cannot be started twice and the
  // button that was pressed says so.
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    return api
      .get('/api/reports/statements')
      .then((res) => {
        setRows(res.data.statements || []);
        setTotal(Number(res.data.total) || 0);
      })
      .catch((err) => setError(apiMessage(err, 'Could not load the issued statements')))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function download(row) {
    setBusy(row.id);
    try {
      const res = await api.get(row.downloadUrl, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = row.fileName || 'statement.pdf';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(apiMessage(err, 'Could not download that statement'), 'error');
    } finally {
      setBusy('');
    }
  }

  async function resend(row) {
    setBusy(row.id);
    try {
      const res = await api.post(`/api/reports/statements/${row.id}/email`, {}, { timeout: 60000 });
      const next = res.data?.statement;
      if (next) setRows((list) => list.map((r) => (r.id === next.id ? next : r)));
      toast(`Statement sent to ${res.data?.to || next?.email?.to || 'the member'}`);
    } catch (err) {
      toast(apiMessage(err, 'Could not send that statement'), 'error');
    } finally {
      setBusy('');
    }
  }

  const shown = searchStatements(rows, term);

  if (loading) {
    return <p className="text-sm text-muted">Reading the issued statements…</p>;
  }

  if (error) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rule bg-surface px-4 py-3">
        <p className="text-sm text-alert">{error}</p>
        <button
          type="button"
          onClick={load}
          className="min-h-10 rounded-lg border border-rule px-3 text-sm font-semibold text-primary"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <section className="space-y-3">
      {/* The one place a statement is made for more than one member at a time. Above the register,
          because it is what the office opens this tab to do at the end of a month. */}
      {maySend && <BulkStatementsPanel onIssued={load} />}

      {/* What this tab is for, said once at the top: it is the office's file of what it has handed
          out, not a place to make a new statement (that is the member's own page). */}
      <p className="text-sm leading-6 text-muted">
        Statements issued from a member&rsquo;s page are kept here, exactly as they were issued — the
        same PDF that was emailed, so a copy can be printed again or sent again later.
      </p>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-rule px-5 py-8 text-center text-sm text-muted">
          No statements have been issued yet. Open a member&rsquo;s page and choose{' '}
          <span className="font-semibold">Issue statement</span>.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="statement-search"
                className="text-xs font-semibold uppercase tracking-widest text-muted"
              >
                Find a statement
              </label>
              <input
                id="statement-search"
                type="search"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Member, register number or period"
                className="mt-1 min-h-11 w-full rounded-lg border border-rule bg-surface px-3 text-sm"
              />
            </div>
            <p className="pb-2 text-xs text-muted">{statementHeading({ shown: rows.length, total })}</p>
          </div>

          {shown.length === 0 ? (
            <p className="rounded-xl border border-dashed border-rule px-5 py-6 text-center text-sm text-muted">
              No statement matches &ldquo;{term}&rdquo;.
            </p>
          ) : (
            <ul className="divide-y divide-rule rounded-xl border border-rule bg-surface">
              {shown.map((row) => {
                const status = emailStatus(row);
                const reason = emailReason(row);
                const working = busy === row.id;
                return (
                  <li key={row.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <p className="min-w-0 text-sm font-semibold">
                        <span className="truncate">{row.memberName}</span>
                        {row.regNumber && (
                          <span className="amount ml-1.5 text-xs font-normal text-muted">{row.regNumber}</span>
                        )}
                      </p>
                      <p className="text-xs text-muted">
                        {row.issuedAt ? shortDate(row.issuedAt) : '—'}
                        {row.issuedByName ? ` · by ${row.issuedByName}` : ''}
                      </p>
                    </div>

                    <p className="mt-0.5 text-xs text-muted">
                      {row.periodLabel || 'Everything to date'}
                      {row.size > 0 ? ` · ${formatBytes(row.size)}` : ''}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span
                        className={`text-xs font-semibold ${
                          status.tone === 'ok'
                            ? 'text-accent'
                            : status.tone === 'alert'
                              ? 'text-alert'
                              : 'text-muted'
                        }`}
                      >
                        {status.label}
                      </span>
                      {reason && <span className="min-w-0 flex-1 truncate text-xs text-muted">{reason}</span>}

                      <button
                        type="button"
                        onClick={() => download(row)}
                        disabled={working}
                        className="min-h-10 rounded-lg border border-rule px-3 text-xs font-semibold disabled:opacity-50"
                      >
                        {working ? 'Working…' : 'Download PDF'}
                      </button>

                      {maySend && (
                        <button
                          type="button"
                          onClick={() => resend(row)}
                          disabled={working}
                          className="min-h-10 rounded-lg border border-rule px-3 text-xs font-semibold text-primary disabled:opacity-50"
                        >
                          {row.email && row.email.status === 'sent' ? 'Send again' : 'Email it'}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
