import React, { useEffect, useState } from 'react';
import { Download, Plus, RotateCcw, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiRequest, downloadReportFile } from '../lib/api.ts';
import { formatMoney, type Organization } from '../types.ts';

interface AccountingViewsProps {
  org: Organization;
  view:
    | 'accounting'
    | 'chart_of_accounts'
    | 'general_ledger'
    | 'trial_balance'
    | 'profit_loss'
    | 'balance_sheet'
    | 'cash_flow';
  onDataChanged: () => void;
}

export const AccountingViews: React.FC<AccountingViewsProps> = ({ org, view, onDataChanged }) => {
  const [journals, setJournals] = useState<any[]>([]);
  const [coa, setCoa] = useState<any[]>([]);
  const [glLines, setGlLines] = useState<any[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState('all');
  const [statements, setStatements] = useState<any>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Manual Journal Modal State
  const [showNewJe, setShowNewJe] = useState(false);
  const [jeDate, setJeDate] = useState(new Date().toISOString().slice(0, 10));
  const [jeNarration, setJeNarration] = useState('');
  const [debitAcc, setDebitAcc] = useState('');
  const [creditAcc, setCreditAcc] = useState('');
  const [jeAmount, setJeAmount] = useState('');

  // New COA Account State
  const [showNewCoa, setShowNewCoa] = useState(false);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState('indirect_expense');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const coaRes = await apiRequest(`/api/workspaces/${org.id}/chart-of-accounts`);
      const accs = coaRes.accounts || [];
      setCoa(accs);
      if (!debitAcc && accs.length > 1) {
        setDebitAcc(accs[0].id);
        setCreditAcc(accs[1].id);
      }

      if (view === 'accounting') {
        const res = await apiRequest(`/api/workspaces/${org.id}/journal-entries`);
        setJournals(res.journalEntries || []);
      } else if (view === 'general_ledger') {
        const res = await apiRequest(`/api/workspaces/${org.id}/general-ledger?accountId=${selectedAccountId}`);
        setGlLines(res.lines || []);
      } else if (['trial_balance', 'profit_loss', 'balance_sheet', 'cash_flow'].includes(view)) {
        const q = new URLSearchParams();
        if (startDate) q.set('startDate', startDate);
        if (endDate) q.set('endDate', endDate);
        const res = await apiRequest(`/api/workspaces/${org.id}/statements?${q.toString()}`);
        setStatements(res);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [org.id, view, selectedAccountId]);

  const handleCreateJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const amt = parseFloat(jeAmount);
    if (!amt || amt <= 0) {
      setError('Enter a valid positive amount.');
      return;
    }
    try {
      await apiRequest(`/api/workspaces/${org.id}/journal-entries`, {
        method: 'POST',
        body: JSON.stringify({
          entryDate: jeDate,
          narration: jeNarration,
          entryType: 'adjustment',
          lines: [
            { accountId: debitAcc, debitAmount: amt, creditAmount: 0 },
            { accountId: creditAcc, debitAmount: 0, creditAmount: amt },
          ],
        }),
      });
      setShowNewJe(false);
      setJeNarration('');
      setJeAmount('');
      await load();
      onDataChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleReverse = async (entryId: string) => {
    await apiRequest(`/api/workspaces/${org.id}/journal-entries/${entryId}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'User initiated controlled reversal' }),
    });
    await load();
    onDataChanged();
  };

  const handleCreateCoa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest(`/api/workspaces/${org.id}/chart-of-accounts`, {
        method: 'POST',
        body: JSON.stringify({ code: newCode, name: newName, accountType: newType }),
      });
      setShowNewCoa(false);
      setNewCode('');
      setNewName('');
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const currency = org.currency || 'INR';

  if (view === 'accounting') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Double-Entry Journal Entries
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Immutable posted vouchers enforcing Total Debit = Total Credit with controlled reversal trails.
            </p>
          </div>
          <button
            onClick={() => setShowNewJe((v) => !v)}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Adjustment Voucher</span>
          </button>
        </div>

        {error && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">{error}</div>}

        {showNewJe && (
          <form onSubmit={handleCreateJournal} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Post Balanced Journal Voucher</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Entry Date</label>
                <input type="date" required value={jeDate} onChange={(e) => setJeDate(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-slate-500 mb-1">Narration</label>
                <input type="text" required value={jeNarration} onChange={(e) => setJeNarration(e.target.value)} placeholder="Accrual adjustment / Depreciation / Opening balance" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Debit Ledger Account</label>
                <select value={debitAcc} onChange={(e) => setDebitAcc(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                  {coa.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Credit Ledger Account</label>
                <select value={creditAcc} onChange={(e) => setCreditAcc(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                  {coa.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Amount ({currency})</label>
                <input type="number" step="0.01" min="0.01" required value={jeAmount} onChange={(e) => setJeAmount(e.target.value)} placeholder="10000.00" className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewJe(false)} className="px-4 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 text-white cursor-pointer">Post Voucher (Dr = Cr)</button>
            </div>
          </form>
        )}

        <div className="space-y-4">
          {journals.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-10 text-center text-sm text-slate-500">
              No journal entries posted yet. Approve extracted transactions or create an adjustment voucher above.
            </div>
          ) : (
            journals.map((je) => (
              <div key={je.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold text-blue-700 dark:text-blue-400">{je.entry_number}</span>
                    <span className="font-mono text-slate-500">{je.entry_date}</span>
                    <span className="font-medium text-slate-900 dark:text-white">{je.narration}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`font-medium capitalize ${je.status === 'reversed' ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400'}`}>
                      {je.status}
                    </span>
                    {je.status === 'posted' && je.entry_type !== 'reversal' && (
                      <button
                        onClick={() => handleReverse(je.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" /> Reverse
                      </button>
                    )}
                  </div>
                </div>
                <table className="w-full text-xs mt-3">
                  <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                    {(je.lines || []).map((l: any) => (
                      <tr key={l.id}>
                        <td className="py-1.5 font-mono text-slate-500 w-20">{l.code}</td>
                        <td className="py-1.5 font-medium text-slate-800 dark:text-slate-200">{l.account_name}</td>
                        <td className="py-1.5 text-right font-mono tabular-nums w-32">
                          {l.debit_amount > 0 ? formatMoney(l.debit_amount, currency) : '—'}
                        </td>
                        <td className="py-1.5 text-right font-mono tabular-nums w-32">
                          {l.credit_amount > 0 ? formatMoney(l.credit_amount, currency) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (view === 'chart_of_accounts') {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Chart of Accounts</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Structured Assets, Liabilities, Equity, Revenue, Direct & Indirect Expense ledgers.</p>
          </div>
          <button
            onClick={() => setShowNewCoa((v) => !v)}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Ledger Account
          </button>
        </div>

        {showNewCoa && (
          <form onSubmit={handleCreateCoa} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Code</label>
              <input type="text" required value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="6150" className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Account Name</label>
              <input type="text" required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Logistics & Courier" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Classification</label>
              <select value={newType} onChange={(e) => setNewType(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="revenue">Revenue</option>
                <option value="direct_expense">Direct Expense</option>
                <option value="indirect_expense">Indirect Expense</option>
              </select>
            </div>
            <button type="submit" className="py-2 px-4 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">Save Account</button>
          </form>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Ledger Name</th>
                <th className="py-3 px-4">Classification</th>
                <th className="py-3 px-4">Sub-Type</th>
                <th className="py-3 px-4">Normal Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {coa.map((a) => (
                <tr key={a.id}>
                  <td className="py-2.5 px-4 font-mono font-semibold">{a.code}</td>
                  <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">{a.name}</td>
                  <td className="py-2.5 px-4 capitalize">{String(a.account_type).replace(/_/g, ' ')}</td>
                  <td className="py-2.5 px-4 capitalize text-slate-500">{String(a.sub_type).replace(/_/g, ' ')}</td>
                  <td className="py-2.5 px-4 uppercase font-mono text-[11px]">{a.normal_balance}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (view === 'general_ledger') {
    let running = 0;
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">General Ledger</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Account-wise posted debit and credit movements.</p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={selectedAccountId}
              onChange={(e) => setSelectedAccountId(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="all">All Ledger Accounts</option>
              {coa.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
            </select>
            <button
              onClick={() => downloadReportFile(org.id, { format: 'pdf', reportType: 'general_ledger' })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Voucher</th>
                <th className="py-3 px-4">Account</th>
                <th className="py-3 px-4">Narration</th>
                <th className="py-3 px-4 text-right">Debit</th>
                <th className="py-3 px-4 text-right">Credit</th>
                {selectedAccountId !== 'all' && <th className="py-3 px-4 text-right">Running Bal</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {glLines.map((l) => {
                running += (l.debit_amount || 0) - (l.credit_amount || 0);
                return (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-mono whitespace-nowrap">{l.entry_date}</td>
                    <td className="py-2.5 px-4 font-mono text-blue-700 dark:text-blue-400">{l.entry_number}</td>
                    <td className="py-2.5 px-4 font-medium">{l.code} {l.account_name}</td>
                    <td className="py-2.5 px-4 max-w-[240px] truncate text-slate-600 dark:text-slate-300">{l.narration}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{l.debit_amount > 0 ? l.debit_amount.toFixed(2) : '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{l.credit_amount > 0 ? l.credit_amount.toFixed(2) : '—'}</td>
                    {selectedAccountId !== 'all' && (
                      <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                        {formatMoney(Math.abs(running), currency)} {running >= 0 ? 'Dr' : 'Cr'}
                      </td>
                    )}
                  </tr>
                );
              })}
              {glLines.length === 0 && (
                <tr><td colSpan={7} className="p-8 text-center text-slate-500">No ledger movements recorded.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // FINANCIAL STATEMENTS: TRIAL BALANCE / P&L / BALANCE SHEET / CASH FLOW
  const reportTypeMap: Record<string, string> = {
    trial_balance: 'trial_balance',
    profit_loss: 'profit_loss',
    balance_sheet: 'balance_sheet',
    cash_flow: 'cash_flow',
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            {view === 'trial_balance' && 'Trial Balance'}
            {view === 'profit_loss' && 'Profit & Loss Statement'}
            {view === 'balance_sheet' && 'Balance Sheet'}
            {view === 'cash_flow' && 'Cash Flow Statement'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {org.name} · {statements?.isProvisional ? 'Provisional Status (Review Pending / Partial Accrual)' : 'Verified Double-Entry Ledger'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          <button onClick={load} className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer">
            Apply Period
          </button>
          <button
            onClick={() => downloadReportFile(org.id, { format: 'pdf', reportType: reportTypeMap[view], startDate, endDate })}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-700 text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Download PDF
          </button>
          <button
            onClick={() => downloadReportFile(org.id, { format: 'xlsx', reportType: reportTypeMap[view], startDate, endDate })}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
        </div>
      </div>

      {loading || !statements ? (
        <div className="p-8 text-xs text-slate-500">Computing live accounting statements...</div>
      ) : (
        <>
          {view === 'trial_balance' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-semibold">6-Column Trial Balance</span>
                <span className={`inline-flex items-center gap-1 font-semibold ${statements.trialBalance.isBalanced ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                  {statements.trialBalance.isBalanced ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                  {statements.trialBalance.isBalanced ? 'Total Debit = Total Credit' : 'Imbalance Detected'}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                      <th className="py-2.5 px-4">Ledger Account</th>
                      <th className="py-2.5 px-4 text-right">Opening Dr</th>
                      <th className="py-2.5 px-4 text-right">Opening Cr</th>
                      <th className="py-2.5 px-4 text-right">Period Dr</th>
                      <th className="py-2.5 px-4 text-right">Period Cr</th>
                      <th className="py-2.5 px-4 text-right">Closing Dr</th>
                      <th className="py-2.5 px-4 text-right">Closing Cr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                    {statements.trialBalance.rows.map((r: any) => (
                      <tr key={r.accountId}>
                        <td className="py-2.5 px-4 font-sans font-medium text-slate-900 dark:text-white">{r.code} · {r.name}</td>
                        <td className="py-2.5 px-4 text-right">{r.openingDebit.toFixed(2)}</td>
                        <td className="py-2.5 px-4 text-right">{r.openingCredit.toFixed(2)}</td>
                        <td className="py-2.5 px-4 text-right">{r.periodDebit.toFixed(2)}</td>
                        <td className="py-2.5 px-4 text-right">{r.periodCredit.toFixed(2)}</td>
                        <td className="py-2.5 px-4 text-right font-semibold">{r.closingDebit.toFixed(2)}</td>
                        <td className="py-2.5 px-4 text-right font-semibold">{r.closingCredit.toFixed(2)}</td>
                      </tr>
                    ))}
                    <tr className="bg-slate-50 dark:bg-slate-900/60 font-bold">
                      <td className="py-3 px-4 font-sans">TOTAL</td>
                      <td className="py-3 px-4 text-right">{statements.trialBalance.totals.openingDebit.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right">{statements.trialBalance.totals.openingCredit.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right">{statements.trialBalance.totals.periodDebit.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right">{statements.trialBalance.totals.periodCredit.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right">{statements.trialBalance.totals.closingDebit.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right">{statements.trialBalance.totals.closingCredit.toFixed(2)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {view === 'profit_loss' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-6">
              {[
                {
                  title: 'Revenue & Income',
                  rows: [
                    { label: 'Sales & Service Revenue', val: statements.profitAndLoss.salesRevenue },
                    { label: 'Other Operating & Interest Income', val: statements.profitAndLoss.otherIncome },
                    { label: 'Gross Revenue', val: statements.profitAndLoss.grossRevenue, bold: true },
                  ],
                },
                {
                  title: 'Direct Expenses & COGS',
                  rows: [
                    ...statements.profitAndLoss.directExpenses.map((d: any) => ({ label: `${d.code} · ${d.name}`, val: d.amount })),
                    { label: 'Total Direct Expenses', val: statements.profitAndLoss.totalDirectExpenses, bold: true },
                    { label: 'Gross Profit', val: statements.profitAndLoss.grossProfit, bold: true },
                  ],
                },
                {
                  title: 'Operating Expenses, Depreciation & Net Profit',
                  rows: [
                    ...statements.profitAndLoss.operatingExpenses.map((o: any) => ({ label: `${o.code} · ${o.name}`, val: o.amount })),
                    { label: 'Depreciation & Amortization', val: statements.profitAndLoss.depreciation },
                    { label: 'Finance Costs', val: statements.profitAndLoss.financeCosts },
                    { label: 'Profit Before Tax (PBT)', val: statements.profitAndLoss.profitBeforeTax, bold: true },
                    { label: 'Tax Expense', val: statements.profitAndLoss.taxExpense },
                    { label: 'Net Profit / (Loss)', val: statements.profitAndLoss.netProfit, bold: true },
                  ],
                },
              ].map((sec) => (
                <div key={sec.title}>
                  <h3 className="font-display text-sm font-semibold text-blue-700 dark:text-blue-400 pb-2 border-b border-slate-200 dark:border-slate-800 mb-2">
                    {sec.title}
                  </h3>
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800/60 text-sm">
                    {sec.rows.map((r: any, idx: number) => (
                      <div key={idx} className={`py-2.5 flex justify-between ${r.bold ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}>
                        <span>{r.label}</span>
                        <span className="font-mono tabular-nums">{formatMoney(r.val, currency)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {view === 'balance_sheet' && (
            <div className="space-y-4">
              <div className={`rounded-xl border p-4 text-xs flex items-center justify-between ${statements.balanceSheet.isBalanced ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300' : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300'}`}>
                <span className="font-semibold">
                  {statements.balanceSheet.isBalanced
                    ? 'Accounting Equation Verified: Assets = Liabilities + Equity'
                    : 'Balance Sheet has unposted differences — approve pending items or review suspense entries.'}
                </span>
                <span className="font-mono font-bold tabular-nums">
                  {formatMoney(statements.balanceSheet.totalAssets, currency)} = {formatMoney(statements.balanceSheet.totalLiabilitiesAndEquity, currency)}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white pb-3 border-b border-slate-200 dark:border-slate-800 mb-3">
                    Assets
                  </h3>
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800/60 text-sm">
                    {statements.balanceSheet.assets.map((a: any) => (
                      <div key={a.code} className="py-2.5 flex justify-between">
                        <span className="text-slate-700 dark:text-slate-300">{a.code} · {a.name}</span>
                        <span className="font-mono tabular-nums">{formatMoney(a.amount, currency)}</span>
                      </div>
                    ))}
                    <div className="py-3 flex justify-between font-bold text-slate-900 dark:text-white">
                      <span>Total Assets</span>
                      <span className="font-mono tabular-nums">{formatMoney(statements.balanceSheet.totalAssets, currency)}</span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white pb-3 border-b border-slate-200 dark:border-slate-800 mb-3">
                    Liabilities & Equity
                  </h3>
                  <div className="divide-y divide-slate-200/60 dark:divide-slate-800/60 text-sm">
                    {statements.balanceSheet.liabilities.map((l: any) => (
                      <div key={l.code} className="py-2.5 flex justify-between">
                        <span className="text-slate-700 dark:text-slate-300">{l.code} · {l.name}</span>
                        <span className="font-mono tabular-nums">{formatMoney(l.amount, currency)}</span>
                      </div>
                    ))}
                    <div className="py-2.5 flex justify-between font-semibold">
                      <span>Total Liabilities</span>
                      <span className="font-mono tabular-nums">{formatMoney(statements.balanceSheet.totalLiabilities, currency)}</span>
                    </div>
                    {statements.balanceSheet.equity.map((e: any) => (
                      <div key={e.code} className="py-2.5 flex justify-between">
                        <span className="text-slate-700 dark:text-slate-300">{e.code} · {e.name}</span>
                        <span className="font-mono tabular-nums">{formatMoney(e.amount, currency)}</span>
                      </div>
                    ))}
                    <div className="py-2.5 flex justify-between">
                      <span className="text-slate-700 dark:text-slate-300">Current Period Net Profit</span>
                      <span className="font-mono tabular-nums">{formatMoney(statements.balanceSheet.retainedEarningsCurrentPeriod, currency)}</span>
                    </div>
                    <div className="py-3 flex justify-between font-bold text-slate-900 dark:text-white">
                      <span>Total Liabilities & Equity</span>
                      <span className="font-mono tabular-nums">{formatMoney(statements.balanceSheet.totalLiabilitiesAndEquity, currency)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {view === 'cash_flow' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6">
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {[
                  { label: 'Operating Cash Inflows', val: statements.cashFlow.operatingInflows },
                  { label: 'Operating Cash Outflows', val: -statements.cashFlow.operatingOutflows },
                  { label: 'Net Cash from Operating Activities', val: statements.cashFlow.operatingInflows - statements.cashFlow.operatingOutflows, bold: true },
                  { label: 'Net Cash from Investing Activities', val: statements.cashFlow.investingNet },
                  { label: 'Net Cash from Financing Activities', val: statements.cashFlow.financingNet },
                  { label: 'Net Cash Movement', val: statements.cashFlow.netCashMovement, bold: true },
                  { label: 'Opening Cash & Bank Balance', val: statements.cashFlow.openingCash },
                  { label: 'Closing Cash & Bank Balance', val: statements.cashFlow.closingCash, bold: true },
                ].map((row) => (
                  <div key={row.label} className={`py-3 flex justify-between ${row.bold ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}`}>
                    <span>{row.label}</span>
                    <span className="font-mono tabular-nums">{formatMoney(row.val, currency)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
