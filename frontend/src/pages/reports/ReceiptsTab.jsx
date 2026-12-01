import { useCallback, useEffect, useState } from 'react';
import api, { apiMessage } from '../../services/api';
import { useToast } from '../../components/shared/Toast';
import { money, shortDate, METHOD_LABELS } from '../../utils/format';
import { receiptHeading, searchReceipts } from '../../utils/receiptRegister';

// The receipts the office has issued, as documents it can hand out again.
//
// Every payment now leaves a numbered receipt behind (controllers/contributionDocuments), so this is
// the screen a member's question is answered from: "I paid but I have nothing to show for it" is the
// number in the list, downloaded as the page that was issued. The figures come from the register row,
// not from the payment, so a contribution corrected afterwards does not rewrite a receipt somebody is
// already holding.
//
// Unlike the other tabs this one reads its own data rather than being handed figures by the page: it
// is the only one with an action of its own (download), and threading a callback through Reports to
// keep it dumb would make both files harder to read than this.
export default function ReceiptsTab() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [term, setTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // The row being downloaded, so one slow request cannot be started twice and the button that was
  // pressed says so.
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    return api
      .get('/api/reports/receipts')
      .then((res) => {
        setRows(res.data.receipts || []);
        setTotal(Number(res.data.total) || 0);
      })
      .catch((err) => setError(apiMessage(err, 'Could not load the issued receipts')))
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
      a.download = row.fileName || 'receipt.pdf';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(apiMessage(err, 'Could not download that receipt'), 'error');
    } finally {
      setBusy('');
    }
  }

  const shown = searchReceipts(rows, term);

  if (loading) {
    return <p className="text-sm text-muted">Reading the issued receipts…</p>;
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
      {/* What this tab is for, said once at the top: the receipts a payment issues, not a place to
          take a payment (that is the member's own page in Finance). */}
      <p className="text-sm leading-6 text-muted">
        Every payment logged in Finance issues a numbered receipt, and it is kept here exactly as it
        was issued — the same page that was handed over, so it can be printed again when a member asks
        for his copy.
      </p>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-rule px-5 py-8 text-center text-sm text-muted">
          No receipts have been issued yet. They appear here the moment a payment is logged.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0 flex-1">
              <label
                htmlFor="receipt-search"
                className="text-xs font-semibold uppercase tracking-widest text-muted"
              >
                Find a receipt
              </label>
              <input
                id="receipt-search"
                type="search"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Receipt number, member or fund"
                className="mt-1 min-h-11 w-full rounded-lg border border-rule bg-surface px-3 text-sm"
              />
            </div>
            <p className="pb-2 text-xs text-muted">{receiptHeading({ shown: rows.length, total })}</p>
          </div>

          {shown.length === 0 ? (
            <p className="rounded-xl border border-dashed border-rule px-5 py-6 text-center text-sm text-muted">
              No receipt matches &ldquo;{term}&rdquo;.
            </p>
          ) : (
            <ul className="divide-y divide-rule rounded-xl border border-rule bg-surface">
              {shown.map((row) => {
                const working = busy === row.id;
                return (
                  <li key={row.id} className="px-4 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <p className="min-w-0 text-sm font-semibold">
                        <span className="amount">{row.receiptNo}</span>
                        {row.memberName && <span className="ml-2">{row.memberName}</span>}
                        {row.regNumber && (
                          <span className="amount ml-1.5 text-xs font-normal text-muted">{row.regNumber}</span>
                        )}
                      </p>
                      <p className="amount text-sm font-semibold">{money(row.amount)}</p>
                    </div>

                    <p className="mt-0.5 text-xs text-muted">
                      {[
                        row.typeName,
                        row.paidAt ? shortDate(row.paidAt) : '',
                        METHOD_LABELS[row.method] || row.method,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {row.fineDeducted > 0 && (
                      <p className="mt-0.5 text-xs text-alert">
                        {money(row.grossAmount ?? row.amount)} handed over, {money(row.fineDeducted)} of it
                        cleared his fines.
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => download(row)}
                        disabled={working}
                        className="min-h-10 rounded-lg border border-rule px-3 text-xs font-semibold disabled:opacity-50"
                      >
                        {working ? 'Working…' : 'Download PDF'}
                      </button>
                      {row.issuedByName && (
                        <span className="min-w-0 flex-1 truncate text-xs text-muted">
                          Received by {row.issuedByName}
                        </span>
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
