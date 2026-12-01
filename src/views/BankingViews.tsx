import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Landmark, Search, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatMoney, type Organization } from '../types.ts';

interface BankingViewsProps {
  org: Organization;
  view: 'transactions' | 'bank_accounts' | 'reconciliation';
  onDataChanged: () => void;
}

export const BankingViews: React.FC<BankingViewsProps> = ({ org, view, onDataChanged }) => {
  const [txns, setTxns] = useState<any[]>([]);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [recon, setRecon] = useState<any>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedTxn, setSelectedTxn] = useState<any>(null);
  const [reconTab, setReconTab] = useState<'matched' | 'potential' | 'bankOnly' | 'bookOnly' | 'duplicates'>('matched');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      if (view === 'transactions') {
        const q = new URLSearchParams({ status: statusFilter, search });
        const res = await apiRequest(`/api/workspaces/${org.id}/transactions?${q.toString()}`);
        setTxns(res.transactions || []);
      } else if (view === 'bank_accounts') {
        const res = await apiRequest(`/api/workspaces/${org.id}/bank-accounts`);
        setBankAccounts(res.bankAccounts || []);
      } else if (view === 'reconciliation') {
        const res = await apiRequest(`/api/workspaces/${org.id}/reconciliation`);
        setRecon(res);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [org.id, view, statusFilter]);

  const handleApprove = async (txnId: string) => {
    await apiRequest(`/api/workspaces/${org.id}/transactions/${txnId}/approve`, { method: 'POST' });
    await load();
    onDataChanged();
  };

  if (view === 'bank_accounts') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Bank Accounts & Credit Cards
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Automatically discovered from uploaded statements with masked account numbers and balance validation history.
          </p>
        </div>

        {loading ? (
          <div className="p-8 text-xs text-slate-500">Loading accounts...</div>
        ) : bankAccounts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-10 text-center text-sm text-slate-500">
            No bank accounts detected yet. Upload a bank statement to automatically register an account.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {bankAccounts.map((acc) => (
              <div
                key={acc.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-4"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs text-slate-500 capitalize">{acc.account_type.replace('_', ' ')} Account</p>
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                      {acc.bank_name}
                    </h3>
                  </div>
                  <Landmark className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                </div>

                <div className="font-mono text-xs text-slate-600 dark:text-slate-400 space-y-1">
                  <p>Account: {acc.masked_number}</p>
                  {acc.ifsc_or_swift && <p>IFSC / SWIFT: {acc.ifsc_or_swift}</p>}
                  {acc.account_holder && <p className="font-sans">Holder: {acc.account_holder}</p>}
                </div>

                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-4 font-mono tabular-nums">
                  <div>
                    <p className="font-sans text-[11px] text-slate-500">Opening Balance</p>
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                      {formatMoney(acc.opening_balance, acc.currency)}
                    </p>
                  </div>
                  <div>
                    <p className="font-sans text-[11px] text-slate-500">Closing Balance</p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                      {formatMoney(acc.current_balance, acc.currency)}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (view === 'reconciliation') {
    const s = recon?.summary || {};
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Bank Reconciliation Engine
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Compares extracted bank statement lines against posted double-entry General Ledger vouchers.
          </p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {[
            { label: 'Matched', value: s.matchedCount || 0 },
            { label: 'Potential Matches', value: s.potentialMatchesCount || 0 },
            { label: 'Bank-Only (Unposted)', value: s.bankOnlyCount || 0 },
            { label: 'Book-Only', value: s.bookOnlyCount || 0 },
            { label: 'Unreconciled Diff', value: formatMoney(s.unreconciledDifference || 0, org.currency) },
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
              <p className="text-xs text-slate-500">{k.label}</p>
              <p className="font-mono text-xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{k.value}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg w-fit">
          {[
            { id: 'matched', label: `Matched (${s.matchedCount || 0})` },
            { id: 'potential', label: `Potential (${s.potentialMatchesCount || 0})` },
            { id: 'bankOnly', label: `Bank-Only (${s.bankOnlyCount || 0})` },
            { id: 'bookOnly', label: `Book-Only (${s.bookOnlyCount || 0})` },
            { id: 'duplicates', label: `Duplicates (${s.duplicatesCount || 0})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setReconTab(tab.id as any)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                reconTab === tab.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          {reconTab === 'matched' && (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Bank Statement Narration</th>
                  <th className="py-3 px-4">Ledger Voucher</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(recon?.matched || []).map((m: any, i: number) => (
                  <tr key={i}>
                    <td className="py-2.5 px-4 font-mono">{m.bankTxn.txn_date}</td>
                    <td className="py-2.5 px-4">{m.bankTxn.description}</td>
                    <td className="py-2.5 px-4 font-mono text-emerald-700 dark:text-emerald-400">{m.journalEntry.entry_number}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatMoney(m.bankTxn.credit_amount || m.bankTxn.debit_amount, org.currency)}
                    </td>
                  </tr>
                ))}
                {(recon?.matched || []).length === 0 && (
                  <tr><td colSpan={4} className="p-8 text-center text-slate-500">No matched entries yet.</td></tr>
                )}
              </tbody>
            </table>
          )}

          {reconTab === 'bankOnly' && (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Bank Narration</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(recon?.bankOnly || []).map((b: any) => (
                  <tr key={b.id}>
                    <td className="py-2.5 px-4 font-mono">{b.txn_date}</td>
                    <td className="py-2.5 px-4">{b.description}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatMoney(b.credit_amount || b.debit_amount, org.currency)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => handleApprove(b.id)}
                        className="px-2.5 py-1 rounded bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Post to Books
                      </button>
                    </td>
                  </tr>
                ))}
                {(recon?.bankOnly || []).length === 0 && (
                  <tr><td colSpan={4} className="p-8 text-center text-slate-500">All bank statement lines are posted.</td></tr>
                )}
              </tbody>
            </table>
          )}

          {(reconTab === 'potential' || reconTab === 'bookOnly' || reconTab === 'duplicates') && (
            <div className="p-6 text-xs text-slate-600 dark:text-slate-400">
              {reconTab === 'potential' && (recon?.potentialMatches || []).length === 0 && 'No unlinked potential matches found.'}
              {reconTab === 'bookOnly' && (
                <div className="space-y-2">
                  {(recon?.bookOnly || []).length === 0
                    ? 'No book-only journal vouchers.'
                    : recon.bookOnly.map((b: any) => (
                        <div key={b.id} className="py-2 border-b border-slate-200 dark:border-slate-800 flex justify-between">
                          <span>{b.entry_date} · {b.entry_number} · {b.narration}</span>
                          <span className="font-mono font-semibold">{formatMoney(b.amount, org.currency)}</span>
                        </div>
                      ))}
                </div>
              )}
              {reconTab === 'duplicates' && (
                <div className="space-y-2">
                  {(recon?.duplicates || []).length === 0
                    ? 'Zero duplicate bank entries detected.'
                    : recon.duplicates.map((d: any, i: number) => (
                        <div key={i} className="py-2 border-b border-slate-200 dark:border-slate-800 flex justify-between text-amber-700 dark:text-amber-400">
                          <span>{d.bankTxn.txn_date} · {d.bankTxn.description}</span>
                          <span className="font-mono">{formatMoney(d.bankTxn.credit_amount || d.bankTxn.debit_amount, org.currency)}</span>
                        </div>
                      ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // TRANSACTIONS LEDGER VIEW
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Normalized Transactions Ledger
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Complete data lineage from every uploaded statement, invoice, and receipt. Click any row to inspect provenance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && load()}
              placeholder="Search description, party..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="all">All Statuses</option>
            <option value="approved">Posted / Approved</option>
            <option value="pending">Pending Review</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        {loading ? (
          <div className="p-8 text-xs text-slate-500">Loading transactions...</div>
        ) : txns.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No transactions matching filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Description & Source</th>
                  <th className="py-3 px-4">Type & Category</th>
                  <th className="py-3 px-4 text-right">Debit</th>
                  <th className="py-3 px-4 text-right">Credit</th>
                  <th className="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {txns.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => setSelectedTxn(t)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">{t.txn_date}</td>
                    <td className="py-2.5 px-4 max-w-[280px]">
                      <p className="font-medium text-slate-900 dark:text-white truncate">{t.description}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {t.document_filename} · {t.source_ref}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                      <p>{t.category}</p>
                      <p className="text-[11px] font-mono text-slate-400">{t.txn_type}</p>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {t.debit_amount > 0 ? formatMoney(t.debit_amount, t.currency) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {t.credit_amount > 0 ? formatMoney(t.credit_amount, t.currency) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {t.approval_status === 'approved' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Posted
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5" /> Pending
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Data Lineage Inspection Drawer */}
      {selectedTxn && (
        <div className="fixed inset-0 z-50 bg-black/50 flex justify-end">
          <div className="w-full max-w-md bg-white dark:bg-[#0F172A] h-full p-6 overflow-y-auto border-l border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Transaction Data Lineage
              </h3>
              <button onClick={() => setSelectedTxn(null)} className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <p className="text-slate-500">Original Extracted Description</p>
                <p className="font-mono text-slate-900 dark:text-white mt-0.5">{selectedTxn.original_description}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-slate-500">Source Document</p>
                  <p className="font-medium mt-0.5">{selectedTxn.document_filename}</p>
                </div>
                <div>
                  <p className="text-slate-500">Sheet / Page Ref</p>
                  <p className="font-mono mt-0.5">{selectedTxn.source_ref}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-slate-500">Debit Ledger</p>
                  <p className="font-medium mt-0.5">{selectedTxn.debit_account_code} {selectedTxn.debit_account_name}</p>
                </div>
                <div>
                  <p className="text-slate-500">Credit Ledger</p>
                  <p className="font-medium mt-0.5">{selectedTxn.credit_account_code} {selectedTxn.credit_account_name}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-slate-500">AI Confidence</p>
                  <p className="font-mono font-semibold mt-0.5">{Math.round((selectedTxn.confidence_score || 0) * 100)}%</p>
                </div>
                <div>
                  <p className="text-slate-500">Validation Status</p>
                  <p className="font-semibold capitalize mt-0.5">{selectedTxn.validation_status}</p>
                </div>
              </div>
              {selectedTxn.validation_notes && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300">
                  {selectedTxn.validation_notes}
                </div>
              )}
            </div>
            {selectedTxn.approval_status === 'pending' && (
              <button
                onClick={async () => {
                  await handleApprove(selectedTxn.id);
                  setSelectedTxn(null);
                }}
                className="w-full py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
              >
                Approve & Post Double-Entry Voucher
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
