import React, { useEffect, useState } from 'react';
import { Download, Printer, FileArchive, Plus, CheckCircle2 } from 'lucide-react';
import { apiRequest, downloadReportFile } from '../lib/api.ts';
import { formatMoney, type AppView, type Organization, type User } from '../types.ts';

interface ReportsAndGovernanceProps {
  org: Organization;
  user: User;
  view: 'financial_reports' | 'download_center' | 'audit_logs' | 'settings';
  onNavigate: (view: AppView) => void;
  onOrganizationsChanged: (newOrgs?: Organization[], selectId?: string) => void;
}

const REPORT_CATALOG = [
  { id: 'full_suite', title: 'Complete Financial Statements Suite', desc: 'Combined P&L, Balance Sheet, Trial Balance, Cash Flow & GST/TDS', formats: ['pdf', 'xlsx', 'json', 'zip'] },
  { id: 'profit_loss', title: 'Profit & Loss Statement', desc: 'Revenue, Direct Expenses, Gross Profit, Operating Expenses & Net Profit', formats: ['pdf', 'xlsx'] },
  { id: 'balance_sheet', title: 'Balance Sheet', desc: 'Current & Non-Current Assets, Liabilities, Equity & Retained Earnings', formats: ['pdf', 'xlsx'] },
  { id: 'trial_balance', title: '6-Column Trial Balance', desc: 'Opening, Period & Closing Debit/Credit balances per ledger account', formats: ['pdf', 'xlsx', 'csv'] },
  { id: 'cash_flow', title: 'Cash Flow Statement', desc: 'Operating, Investing & Financing cash movements', formats: ['pdf', 'xlsx'] },
  { id: 'general_ledger', title: 'General Ledger', desc: 'Account-wise journal postings and voucher lineage', formats: ['pdf', 'xlsx'] },
  { id: 'bank_reconciliation', title: 'Bank Reconciliation Statement', desc: 'Matched, Bank-Only, Book-Only & Duplicate audit items', formats: ['pdf', 'xlsx'] },
  { id: 'gst_summary', title: 'Indian GST Summary (GSTR-1 / 2B / 3B)', desc: 'Output GST, Input Tax Credit & Net GST Payable', formats: ['pdf', 'xlsx'] },
  { id: 'transactions', title: 'Normalized Transactions & Day Book', desc: 'All extracted transactions with source references & confidence', formats: ['pdf', 'xlsx', 'csv', 'json'] },
  { id: 'tally_vouchers', title: 'Tally Prime Accounting Export', desc: 'Tally-compatible XML journal vouchers for direct ERP import', formats: ['tally_xml', 'json'] },
];

export const ReportsAndGovernanceViews: React.FC<ReportsAndGovernanceProps> = ({
  org,
  user,
  view,
  onNavigate,
  onOrganizationsChanged,
}) => {
  const [statements, setStatements] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [registerTab, setRegisterTab] = useState<'day_book' | 'cash_book' | 'bank_book' | 'sales_register' | 'purchase_register'>('day_book');
  const [txns, setTxns] = useState<any[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [downloading, setDownloading] = useState<string | null>(null);
  const [previewReport, setPreviewReport] = useState<string>('profit_loss');

  // Settings state
  const [orgName, setOrgName] = useState(org.name);
  const [gstin, setGstin] = useState(org.gstin || '');
  const [pan, setPan] = useState(org.pan || '');
  const [currency, setCurrency] = useState(org.currency || 'INR');
  const [savedNotice, setSavedNotice] = useState(false);

  // Create new workspace state
  const [newWsName, setNewWsName] = useState('');
  const [newWsType, setNewWsType] = useState<'business' | 'personal'>('business');

  useEffect(() => {
    setOrgName(org.name);
    setGstin(org.gstin || '');
    setPan(org.pan || '');
    setCurrency(org.currency || 'INR');

    if (view === 'financial_reports' || view === 'download_center') {
      const q = new URLSearchParams();
      if (startDate) q.set('startDate', startDate);
      if (endDate) q.set('endDate', endDate);
      Promise.all([
        apiRequest(`/api/workspaces/${org.id}/statements?${q.toString()}`),
        apiRequest(`/api/workspaces/${org.id}/transactions`),
      ]).then(([st, tx]) => {
        setStatements(st);
        setTxns(tx.transactions || []);
      });
    } else if (view === 'audit_logs') {
      apiRequest(`/api/workspaces/${org.id}/audit-logs`).then((r) => setAuditLogs(r.logs || []));
    }
  }, [org.id, view]);

  const handleDownload = async (reportType: string, format: any) => {
    const key = `${reportType}_${format}`;
    setDownloading(key);
    try {
      await downloadReportFile(org.id, { format, reportType, startDate, endDate });
    } finally {
      setDownloading(null);
    }
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest(`/api/workspaces/${org.id}`, {
      method: 'PUT',
      body: JSON.stringify({ name: orgName, gstin: gstin || null, pan: pan || null, currency }),
    });
    const me = await apiRequest('/api/auth/me');
    onOrganizationsChanged(me.organizations);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim()) return;
    const created = await apiRequest<Organization>('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name: newWsName, workspaceType: newWsType, currency: 'INR' }),
    });
    const me = await apiRequest('/api/auth/me');
    setNewWsName('');
    onOrganizationsChanged(me.organizations, created.id);
  };

  if (view === 'financial_reports') {
    const filteredRegister = txns.filter((t) => {
      if (registerTab === 'cash_book') return t.txn_type === 'ATM_WITHDRAWAL' || t.txn_type === 'CASH_DEPOSIT';
      if (registerTab === 'bank_book') return ['UPI', 'NEFT', 'RTGS', 'IMPS', 'BANK_CHARGE', 'INTEREST', 'CUSTOMER_RECEIPT', 'SUPPLIER_PAYMENT'].includes(t.txn_type);
      if (registerTab === 'sales_register') return t.doc_category === 'sales_invoice' || (t.credit_amount > 0 && t.txn_type !== 'INTERNAL_TRANSFER');
      if (registerTab === 'purchase_register') return t.doc_category === 'purchase_invoice' || t.doc_category === 'expense_bill';
      return true;
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Accounting Books & Registers
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Day Book, Cash Book, Bank Book, Sales Register, and Purchase Register generated from live database records.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleDownload(registerTab, 'pdf')}
              className="px-3.5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export PDF
            </button>
            <button
              onClick={() => onNavigate('download_center')}
              className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              Open Download Center
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg w-fit">
          {[
            { id: 'day_book', label: 'Day Book' },
            { id: 'cash_book', label: 'Cash Book' },
            { id: 'bank_book', label: 'Bank Book' },
            { id: 'sales_register', label: 'Sales Register' },
            { id: 'purchase_register', label: 'Purchase Register' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setRegisterTab(tab.id as any)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                registerTab === tab.id ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Particulars & Counterparty</th>
                <th className="py-3 px-4">Document</th>
                <th className="py-3 px-4 text-right">Debit</th>
                <th className="py-3 px-4 text-right">Credit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredRegister.map((t) => (
                <tr key={t.id}>
                  <td className="py-2.5 px-4 font-mono whitespace-nowrap">{t.txn_date}</td>
                  <td className="py-2.5 px-4">
                    <p className="font-medium text-slate-900 dark:text-white">{t.description}</p>
                    {t.counterparty && <p className="text-[11px] text-slate-500">{t.counterparty}</p>}
                  </td>
                  <td className="py-2.5 px-4 text-slate-500">{t.document_filename}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {t.debit_amount > 0 ? formatMoney(t.debit_amount, org.currency) : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {t.credit_amount > 0 ? formatMoney(t.credit_amount, org.currency) : '—'}
                  </td>
                </tr>
              ))}
              {filteredRegister.length === 0 && (
                <tr><td colSpan={5} className="p-8 text-center text-slate-500">No entries in this register.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (view === 'download_center') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Report Preview & Download Center
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Download audit-ready PDFs, multi-sheet Excel workbooks, CSV, JSON, Tally Prime XML, or a full ZIP archive generated directly from database records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
            <button
              onClick={() => window.print()}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            <button
              onClick={() => handleDownload('full_suite', 'zip')}
              disabled={downloading === 'full_suite_zip'}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <FileArchive className="w-3.5 h-3.5" />
              <span>{downloading === 'full_suite_zip' ? 'Packaging ZIP...' : 'Download All Reports (ZIP)'}</span>
            </button>
          </div>
        </div>

        {/* Report Preview Panel */}
        {statements && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800 mb-4">
              <div>
                <p className="text-xs text-slate-500">Live Report Preview · {org.name}</p>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {previewReport === 'profit_loss' ? 'Profit & Loss Summary' : previewReport === 'balance_sheet' ? 'Balance Sheet Summary' : 'Trial Balance Totals'}
                </h3>
              </div>
              <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg">
                {[
                  { id: 'profit_loss', label: 'P&L Preview' },
                  { id: 'balance_sheet', label: 'Balance Sheet Preview' },
                  { id: 'trial_balance', label: 'Trial Balance Preview' },
                ].map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setPreviewReport(p.id)}
                    className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                      previewReport === p.id ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {previewReport === 'profit_loss' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono tabular-nums text-xs">
                <div><p className="font-sans text-slate-500">Gross Revenue</p><p className="text-base font-bold mt-1">{formatMoney(statements.profitAndLoss.grossRevenue, org.currency)}</p></div>
                <div><p className="font-sans text-slate-500">Gross Profit</p><p className="text-base font-bold mt-1">{formatMoney(statements.profitAndLoss.grossProfit, org.currency)}</p></div>
                <div><p className="font-sans text-slate-500">Operating Expenses</p><p className="text-base font-bold mt-1">{formatMoney(statements.profitAndLoss.totalOperatingExpenses, org.currency)}</p></div>
                <div><p className="font-sans text-slate-500">Net Profit</p><p className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-1">{formatMoney(statements.profitAndLoss.netProfit, org.currency)}</p></div>
              </div>
            )}

            {previewReport === 'balance_sheet' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono tabular-nums text-xs">
                <div><p className="font-sans text-slate-500">Total Assets</p><p className="text-base font-bold mt-1">{formatMoney(statements.balanceSheet.totalAssets, org.currency)}</p></div>
                <div><p className="font-sans text-slate-500">Total Liabilities</p><p className="text-base font-bold mt-1">{formatMoney(statements.balanceSheet.totalLiabilities, org.currency)}</p></div>
                <div><p className="font-sans text-slate-500">Total Equity</p><p className="text-base font-bold mt-1">{formatMoney(statements.balanceSheet.totalEquity, org.currency)}</p></div>
                <div><p className="font-sans text-slate-500">Validation</p><p className="text-base font-bold mt-1">{statements.balanceSheet.isBalanced ? 'Balanced' : 'Unbalanced'}</p></div>
              </div>
            )}

            {previewReport === 'trial_balance' && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 font-mono tabular-nums text-xs">
                <div><p className="font-sans text-slate-500">Period Debit</p><p className="text-base font-bold mt-1">{formatMoney(statements.trialBalance.totals.periodDebit, org.currency)}</p></div>
                <div><p className="font-sans text-slate-500">Period Credit</p><p className="text-base font-bold mt-1">{formatMoney(statements.trialBalance.totals.periodCredit, org.currency)}</p></div>
                <div><p className="font-sans text-slate-500">Closing Debit</p><p className="text-base font-bold mt-1">{formatMoney(statements.trialBalance.totals.closingDebit, org.currency)}</p></div>
                <div><p className="font-sans text-slate-500">Closing Credit</p><p className="text-base font-bold mt-1">{formatMoney(statements.trialBalance.totals.closingCredit, org.currency)}</p></div>
              </div>
            )}
          </div>
        )}

        {/* Export Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {REPORT_CATALOG.map((item) => (
            <div key={item.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between gap-4">
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">{item.title}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{item.desc}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {item.formats.map((fmt) => {
                  const busy = downloading === `${item.id}_${fmt}`;
                  return (
                    <button
                      key={fmt}
                      onClick={() => handleDownload(item.id, fmt)}
                      disabled={busy}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-mono font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3 h-3 text-blue-700 dark:text-blue-400" />
                      <span>{busy ? '...' : fmt === 'tally_xml' ? 'TALLY XML' : fmt.toUpperCase()}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (view === 'audit_logs') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Immutable Audit Trails</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Chronological log of document uploads, extractions, journal postings, reversals, and report downloads.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Entity</th>
                <th className="py-3 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="py-2.5 px-4 font-mono whitespace-nowrap text-slate-500">{log.created_at}</td>
                  <td className="py-2.5 px-4">{log.user_name || log.user_email || log.user_id}</td>
                  <td className="py-2.5 px-4 font-mono font-semibold text-blue-700 dark:text-blue-400">{log.action}</td>
                  <td className="py-2.5 px-4 font-mono">{log.entity_type}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 max-w-xs truncate">{log.details_json || '—'}</td>
                </tr>
              ))}
              {auditLogs.length === 0 && (
                <tr><td colSpan={5} className="p-8 text-center text-slate-500">No audit events recorded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // SETTINGS VIEW
  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Workspace & Organization Settings</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Signed in as {user.name} ({user.email}) · Active Workspace ID: <span className="font-mono">{org.id}</span>
        </p>
      </div>

      <form onSubmit={handleSaveOrg} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Organization Details</h3>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" /> Saved
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Organization / Workspace Name</label>
            <input type="text" required value={orgName} onChange={(e) => setOrgName(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Base Currency</label>
            <select value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              <option value="INR">INR (₹)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
              <option value="GBP">GBP (£)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">GSTIN</label>
            <input type="text" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="29AABCA7842M1Z5" className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">PAN</label>
            <input type="text" value={pan} onChange={(e) => setPan(e.target.value.toUpperCase())} placeholder="AABCA7842M" className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
        </div>

        <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer">
          Save Organization Settings
        </button>
      </form>

      <form onSubmit={handleCreateWorkspace} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-4">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Create Isolated Workspace (Personal or Business Entity)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-500 mb-1">New Workspace Name</label>
            <input type="text" required value={newWsName} onChange={(e) => setNewWsName(e.target.value)} placeholder="e.g. Side Venture LLC or Personal Wealth" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900" />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Type</label>
            <select value={newWsType} onChange={(e) => setNewWsType(e.target.value as any)} className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900">
              <option value="business">Business</option>
              <option value="personal">Personal</option>
            </select>
          </div>
        </div>
        <button type="submit" className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
          <Plus className="w-3.5 h-3.5" /> Create Workspace
        </button>
      </form>
    </div>
  );
};
