import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Plus,
  Send,
  UploadCloud,
  AlertCircle,
  CheckCircle2,
  ArrowRight,
  FileText,
  X,
  Sparkles,
  Download,
  Lock,
  Search,
  Scale,
  Landmark,
  FileSpreadsheet,
  FolderArchive,
} from 'lucide-react';
import { apiRequest, downloadReportFile } from '../lib/api.ts';
import { formatBytes, formatMoney, type AppView, type Organization, type User } from '../types.ts';

interface DashboardProps {
  org: Organization;
  user: User;
  darkMode: boolean;
  mode: 'dashboard' | 'overview';
  onNavigate: (view: AppView) => void;
  refreshTrigger: number;
}

type InlineReportTab =
  | 'overview'
  | 'transactions'
  | 'profit_loss'
  | 'balance_sheet'
  | 'cash_flow'
  | 'trial_balance'
  | 'gst_tax';

type HeroSummaryKey = 'net' | 'inflows' | 'outflows' | 'balance';

export const DashboardView: React.FC<DashboardProps> = ({
  org,
  user,
  darkMode,
  mode,
  onNavigate,
  refreshTrigger,
}) => {
  const heroUploadInputRef = useRef<HTMLInputElement>(null);
  const composerFileInputRef = useRef<HTMLInputElement>(null);

  const [data, setData] = useState<any>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [txns, setTxns] = useState<any[]>([]);
  const [gstTax, setGstTax] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Interactive Hero & Upload state
  const [activeHeroMetric, setActiveHeroMetric] = useState<HeroSummaryKey>('net');
  const [activeReportTab, setActiveReportTab] = useState<InlineReportTab>('overview');
  const [txnSearch, setTxnSearch] = useState('');
  const [downloadingFmt, setDownloadingFmt] = useState<string | null>(null);

  // Gemini-style Upload + Ask Bar state
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [promptText, setPromptText] = useState('');
  const [processingComposer, setProcessingComposer] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  // Password retry for encrypted PDFs
  const [pendingEncryptedFiles, setPendingEncryptedFiles] = useState<File[]>([]);
  const [docPassword, setDocPassword] = useState('');

  const [composerResult, setComposerResult] = useState<{
    type: 'upload' | 'ai' | 'both';
    uploadSummary?: any[];
    aiAnswer?: any;
    error?: string;
  } | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [stmtRes, docRes, txnRes, gstRes] = await Promise.all([
        apiRequest(`/api/workspaces/${org.id}/statements`),
        apiRequest(`/api/workspaces/${org.id}/documents`),
        apiRequest(`/api/workspaces/${org.id}/transactions`),
        apiRequest(`/api/workspaces/${org.id}/gst-tax`),
      ]);
      setData(stmtRes);
      setDocs(docRes.documents || []);
      setTxns(txnRes.transactions || []);
      setGstTax(gstRes);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [org.id, refreshTrigger]);

  const executeUploadAndReport = async (filesToUpload: File[], password?: string, question?: string) => {
    if (filesToUpload.length === 0 && !question?.trim()) return;
    setProcessingComposer(true);
    setComposerResult(null);

    try {
      let uploadSummary: any[] | undefined;
      let autoAiInsight: any | undefined;

      if (filesToUpload.length > 0) {
        const fd = new FormData();
        filesToUpload.forEach((f) => fd.append('files', f));
        if (password) fd.append('password', password);
        fd.append('autoPost', 'true');

        const upRes = await apiRequest(`/api/workspaces/${org.id}/documents/upload`, {
          method: 'POST',
          body: fd,
        });

        uploadSummary = upRes.processed || [];
        const needsPassword = uploadSummary?.some((s) => s.status === 'password_required');
        if (needsPassword) {
          setPendingEncryptedFiles(filesToUpload);
        } else {
          setPendingEncryptedFiles([]);
          setDocPassword('');
        }

        if (upRes.autoReport?.statements) {
          setData(upRes.autoReport.statements);
        }
        if (upRes.autoReport?.gstTax) {
          setGstTax(upRes.autoReport.gstTax);
        }
        if (upRes.autoReport?.aiInsight) {
          autoAiInsight = upRes.autoReport.aiInsight;
        }

        const [docRes, txnRes] = await Promise.all([
          apiRequest(`/api/workspaces/${org.id}/documents`),
          apiRequest(`/api/workspaces/${org.id}/transactions`),
        ]);
        setDocs(docRes.documents || []);
        setTxns(txnRes.transactions || []);
        setQueuedFiles([]);
      }

      let aiAnswer = autoAiInsight;
      if (question?.trim()) {
        const aiRes = await apiRequest(`/api/workspaces/${org.id}/ai/ask`, {
          method: 'POST',
          body: JSON.stringify({ question: question.trim() }),
        });
        aiAnswer = aiRes.reply;
      }

      setComposerResult({
        type: uploadSummary && aiAnswer ? 'both' : uploadSummary ? 'upload' : 'ai',
        uploadSummary,
        aiAnswer,
      });
    } catch (err: any) {
      setComposerResult({ type: 'ai', error: err.message || 'Processing failed' });
    } finally {
      setProcessingComposer(false);
    }
  };

  const handleInstantFileSelection = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = Array.from(files);
    await executeUploadAndReport(picked, undefined, promptText.trim() || undefined);
    if (promptText.trim()) setPromptText('');
  };

  const handleComposerSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = promptText.trim();
    if (queuedFiles.length === 0 && !q) return;
    setPromptText('');
    await executeUploadAndReport(queuedFiles, undefined, q || undefined);
  };

  const handlePasswordRetry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingEncryptedFiles.length === 0 || !docPassword) return;
    await executeUploadAndReport(pendingEncryptedFiles, docPassword);
  };

  const handleDownload = async (format: 'pdf' | 'xlsx' | 'csv' | 'zip', reportType = 'full_suite') => {
    setDownloadingFmt(format);
    try {
      await downloadReportFile(org.id, { format, reportType });
    } finally {
      setDownloadingFmt(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-64 rounded-2xl bg-slate-200 dark:bg-slate-800/60" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800/60" />
          ))}
        </div>
      </div>
    );
  }

  const currency = org.currency || 'INR';
  const pnl = data?.profitAndLoss || {};
  const bs = data?.balanceSheet || {};
  const cf = data?.cashFlow || {};
  const tb = data?.trialBalance || {};
  const prov = data?.provisionalBankCashflow || {};
  const bankAccounts = data?.bankAccounts || [];
  const contraSummary = data?.contraSummary || [];

  const totalInflows = pnl.grossRevenue || prov.inflows || 0;
  const totalOutflows =
    (pnl.totalDirectExpenses || 0) + (pnl.totalOperatingExpenses || 0) + (pnl.financeCosts || 0) ||
    prov.outflows ||
    0;
  const netSurplus = pnl.netProfit || prov.netCashflow || 0;
  const latestBankBalance =
    bankAccounts.length > 0
      ? bankAccounts.reduce((s: number, a: any) => s + (a.current_balance || 0), 0)
      : bs.totalAssets || 0;

  const hasAnyData = docs.length > 0 || txns.length > 0 || prov.transactionCount > 0;

  const heroSummaries: Record<HeroSummaryKey, { label: string; value: string; detail: string }> = {
    net: {
      label: org.workspace_type === 'personal' ? 'Net Savings / Surplus' : 'Net Profit / (Loss)',
      value: formatMoney(netSurplus, currency),
      detail: hasAnyData
        ? `Net margin ${data?.ratios?.netMarginPct ?? 0}% across ${txns.length} extracted transaction(s)`
        : 'Upload your bank statement to calculate real income, expenses, and net surplus automatically.',
    },
    inflows: {
      label: 'Total Deposits / Revenue',
      value: formatMoney(totalInflows, currency),
      detail: hasAnyData
        ? `Excludes internal account transfers and cash deposits across ${docs.length} document(s)`
        : 'All salary, sales receipts, interest, and business inflows will appear here once uploaded.',
    },
    outflows: {
      label: 'Total Withdrawals / Expenses',
      value: formatMoney(totalOutflows, currency),
      detail: hasAnyData
        ? `Categorized across ${data?.expenseBreakdown?.length || 0} active expenditure ledger(s)`
        : 'Expenses, supplier payouts, rent, utilities, and card spends are classified automatically.',
    },
    balance: {
      label: bankAccounts.length > 0 ? 'Bank Closing Balance' : 'Total Ledger Assets',
      value: formatMoney(latestBankBalance, currency),
      detail:
        bankAccounts.length > 0
          ? `${bankAccounts.length} linked bank account(s) validated against Opening + Credits - Debits = Closing`
          : 'Statement closing balances and Balance Sheet assets reconcile automatically on upload.',
    },
  };

  const kpis =
    org.workspace_type === 'personal'
      ? [
          {
            label: 'Total Income / Inflows',
            value: formatMoney(totalInflows, currency),
            sub: `${data?.postedJournalEntriesCount || 0} posted ledger entries`,
          },
          {
            label: 'Total Expenses / Outflows',
            value: formatMoney(totalOutflows, currency),
            sub: 'Excludes ATM & self-transfers',
          },
          {
            label: 'Net Savings',
            value: formatMoney(netSurplus, currency),
            sub: `Net margin ${data?.ratios?.netMarginPct ?? 0}%`,
          },
          {
            label: 'Bank Closing Balance',
            value: formatMoney(latestBankBalance, currency),
            sub: `${docs.length} uploaded statement(s)`,
          },
        ]
      : [
          {
            label: 'Gross Revenue',
            value: formatMoney(pnl.grossRevenue || prov.inflows || 0, currency),
            sub: `Posted entries: ${data?.postedJournalEntriesCount || 0}`,
          },
          {
            label: 'Net Profit / (Loss)',
            value: formatMoney(pnl.netProfit || prov.netCashflow || 0, currency),
            sub: `Net margin: ${data?.ratios?.netMarginPct ?? 0}%`,
          },
          {
            label: 'Total Assets',
            value: formatMoney(bs.totalAssets || 0, currency),
            sub: bs.isBalanced ? 'Assets = Liabilities + Equity' : `${data?.pendingTransactionsCount || 0} pending review`,
          },
          {
            label: 'Bank Closing Balance',
            value: formatMoney(latestBankBalance, currency),
            sub: `${docs.length} document(s) in vault`,
          },
        ];

  const filteredTxns = txns.filter((t) => {
    if (!txnSearch.trim()) return true;
    const q = txnSearch.toLowerCase();
    return (
      String(t.description || '').toLowerCase().includes(q) ||
      String(t.category || '').toLowerCase().includes(q) ||
      String(t.counterparty || '').toLowerCase().includes(q) ||
      String(t.txn_date || '').includes(q)
    );
  });

  const duplicateCount = txns.filter((t) => t.validation_status === 'duplicate').length;
  const latestDoc = docs[0];

  return (
    <div className="space-y-7">
      {/* Gemini-Style Framer Motion Animated Hero Section */}
      {mode === 'dashboard' && (
        <motion.section
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            if (e.dataTransfer.files?.length) {
              executeUploadAndReport(Array.from(e.dataTransfer.files));
            }
          }}
          className={`relative overflow-hidden rounded-2xl border bg-white dark:bg-[#0F172A] p-6 md:p-9 transition-colors ${
            dragActive
              ? 'border-blue-600 ring-2 ring-blue-600/25'
              : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          {/* Subtle animated radial ambient gradient behind Gemini hero */}
          <motion.div
            aria-hidden="true"
            animate={{ opacity: [0.4, 0.75, 0.4], scale: [0.98, 1.04, 0.98] }}
            transition={{ duration: 7, repeat: Infinity, ease: 'easeInOut' }}
            className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[560px] h-[260px] rounded-full bg-gradient-to-r from-blue-600/12 via-indigo-500/10 to-emerald-500/10 blur-3xl"
          />

          <div className="relative max-w-4xl mx-auto">
            {/* Greeting */}
            <div className="text-center mb-6">
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.08 }}
                className="text-xs font-mono text-blue-700 dark:text-blue-400 mb-2"
              >
                0% Commission · Automatic Double-Entry Accounting · Real-Time Self-Reporting
              </motion.p>
              <motion.h1
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.12, duration: 0.4 }}
                className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-white"
              >
                {user.name === 'FinPilot Studio' ? 'Upload Your Bank Statement' : `Hello, ${user.name}`}
              </motion.h1>
              <motion.p
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.18, duration: 0.4 }}
                className="text-sm md:text-base text-slate-600 dark:text-slate-400 mt-2 max-w-2xl mx-auto"
              >
                Upload any bank statement or financial document below — FinPilot AI automatically reads every line, balances your books, explains everything, and prepares downloadable reports.
              </motion.p>
            </div>

            {/* Interactive Financial Summary Selector */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22 }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#090D16]/90 p-4 mb-6"
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                {(['net', 'inflows', 'outflows', 'balance'] as HeroSummaryKey[]).map((key) => {
                  const active = activeHeroMetric === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveHeroMetric(key)}
                      className={`text-left px-3 py-2.5 rounded-lg border transition-all cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-[#0F172A] border-blue-600/60 shadow-sm'
                          : 'border-transparent hover:bg-white/60 dark:hover:bg-slate-900/50'
                      }`}
                    >
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                        {heroSummaries[key].label}
                      </p>
                      <p className="font-mono text-sm md:text-base font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums truncate">
                        {heroSummaries[key].value}
                      </p>
                    </button>
                  );
                })}
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={activeHeroMetric}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.2 }}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-xs"
                >
                  <span className="text-slate-600 dark:text-slate-300">
                    {heroSummaries[activeHeroMetric].detail}
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                    {org.name} · {currency}
                  </span>
                </motion.div>
              </AnimatePresence>
            </motion.div>

            {/* Prominent Pulsating 'Upload Document' CTA Button */}
            <div className="flex flex-col items-center justify-center mb-6">
              <input
                ref={heroUploadInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleInstantFileSelection(e.target.files);
                  e.target.value = '';
                }}
              />
              <div className="relative inline-flex items-center justify-center">
                <motion.span
                  aria-hidden="true"
                  animate={{ scale: [1, 1.14, 1], opacity: [0.55, 0.08, 0.55] }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                  className="absolute inset-0 rounded-xl bg-blue-600/35 dark:bg-blue-500/35 pointer-events-none"
                />
                <motion.button
                  type="button"
                  animate={{ scale: [1, 1.02, 1] }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.97 }}
                  disabled={processingComposer}
                  onClick={() => heroUploadInputRef.current?.click()}
                  className="relative px-7 py-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-display text-sm md:text-base font-semibold inline-flex items-center gap-2.5 shadow-lg shadow-blue-700/20 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <UploadCloud className="w-5 h-5" />
                  <span>{processingComposer ? 'Analyzing & Reporting...' : 'Upload Document'}</span>
                </motion.button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2.5">
                Instant automatic extraction, balance verification, Profit & Loss, Balance Sheet, and Tax report generation
              </p>
            </div>

            {/* Gemini-inspired Composer Input (Attach multiple statements or ask AI anything) */}
            <form
              onSubmit={handleComposerSubmit}
              className="rounded-2xl border border-slate-300 dark:border-slate-700 focus-within:border-blue-600 transition-all p-3 bg-slate-50/80 dark:bg-[#090D16]"
            >
              <input
                ref={composerFileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    setQueuedFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
                  }
                  e.target.value = '';
                }}
              />

              <AnimatePresence>
                {queuedFiles.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="flex flex-wrap gap-2 pb-2.5 mb-2.5 border-b border-slate-200 dark:border-slate-800"
                  >
                    {queuedFiles.map((f, idx) => (
                      <div
                        key={`${f.name}-${idx}`}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                      >
                        <FileText className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                        <span className="font-medium text-slate-800 dark:text-slate-200 max-w-[180px] truncate">
                          {f.name}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">{formatBytes(f.size)}</span>
                        <button
                          type="button"
                          onClick={() => setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={() => composerFileInputRef.current?.click()}
                  className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <span>Attach File</span>
                </button>

                <input
                  type="text"
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  placeholder="Ask FinPilot AI about your statement (e.g., 'Summarize my income, top expenses, and tax')..."
                  className="flex-1 px-3 py-2 text-sm bg-transparent text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
                />

                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  disabled={processingComposer || (queuedFiles.length === 0 && !promptText.trim())}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
                >
                  <span>{queuedFiles.length > 0 ? 'Analyze & Post' : 'Ask AI'}</span>
                  <Send className="w-3.5 h-3.5" />
                </motion.button>
              </div>
            </form>

            {/* Encrypted PDF Password Entry Prompt */}
            <AnimatePresence>
              {pendingEncryptedFiles.length > 0 && (
                <motion.form
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  onSubmit={handlePasswordRetry}
                  className="mt-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
                >
                  <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200 flex-1">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>
                      <strong>{pendingEncryptedFiles[0].name}</strong> is password-protected. Enter the PDF password to unlock and extract transactions:
                    </span>
                  </div>
                  <input
                    type="password"
                    required
                    value={docPassword}
                    onChange={(e) => setDocPassword(e.target.value)}
                    placeholder="Document password"
                    className="px-3 py-1.5 text-xs rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={processingComposer}
                    className="px-4 py-1.5 rounded-lg bg-amber-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Unlock & Extract
                  </button>
                </motion.form>
              )}
            </AnimatePresence>

            {/* Live Upload / AI Self-Report Banner inside Composer */}
            <AnimatePresence>
              {composerResult && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="mt-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D16] p-5 text-sm space-y-4"
                >
                  {composerResult.error && (
                    <div className="text-red-600 dark:text-red-400 text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{composerResult.error}</span>
                    </div>
                  )}

                  {composerResult.uploadSummary && (
                    <div className="space-y-3">
                      {composerResult.uploadSummary.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`text-xs font-semibold inline-flex items-center gap-1.5 ${
                                item.status === 'failed' || item.status === 'unsupported'
                                  ? 'text-red-600 dark:text-red-400'
                                  : item.status === 'password_required'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>
                                {item.filename} — {item.message}
                              </span>
                            </span>
                            <span className="font-mono text-[11px] text-slate-500">
                              {item.format}
                              {item.bankName ? ` · ${item.bankName}` : ''}
                            </span>
                          </div>

                          {(item.transactionCount || 0) > 0 && (
                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs font-mono tabular-nums">
                              <div>
                                <p className="font-sans text-[11px] text-slate-500">Opening Balance</p>
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  {item.openingBalance !== null && item.openingBalance !== undefined
                                    ? formatMoney(item.openingBalance, item.currency || currency)
                                    : '—'}
                                </p>
                              </div>
                              <div>
                                <p className="font-sans text-[11px] text-slate-500">Total Credits</p>
                                <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                                  {formatMoney(item.totalCredits || 0, item.currency || currency)}
                                </p>
                              </div>
                              <div>
                                <p className="font-sans text-[11px] text-slate-500">Total Debits</p>
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  {formatMoney(item.totalDebits || 0, item.currency || currency)}
                                </p>
                              </div>
                              <div>
                                <p className="font-sans text-[11px] text-slate-500">Closing Balance</p>
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  {item.closingBalance !== null && item.closingBalance !== undefined
                                    ? formatMoney(item.closingBalance, item.currency || currency)
                                    : '—'}
                                </p>
                              </div>
                              <div>
                                <p className="font-sans text-[11px] text-slate-500">Equation Check</p>
                                <p
                                  className={`font-sans font-semibold ${
                                    item.balanceValidated
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                  }`}
                                >
                                  {item.balanceValidated ? 'Balanced (Dr = Cr)' : 'Check Warnings'}
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {composerResult.aiAnswer && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400">
                        <Sparkles className="w-3.5 h-3.5" /> FinPilot AI Statement Report
                      </div>
                      {composerResult.aiAnswer.amountHighlight && (
                        <p className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                          {composerResult.aiAnswer.amountHighlight}
                        </p>
                      )}
                      <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        {composerResult.aiAnswer.answer}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Period: {composerResult.aiAnswer.reportingPeriod} · Basis: {composerResult.aiAnswer.calculationBasis}
                      </p>
                      {composerResult.aiAnswer.completenessWarning && (
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          {composerResult.aiAnswer.completenessWarning}
                        </p>
                      )}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.section>
      )}

      {/* Overview Header when on Financial Overview tab */}
      {mode === 'overview' && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Financial Overview & Ratios
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Workspace: {org.name} · Currency: {currency} · {data?.isProvisional ? 'Provisional Status' : 'Verified Double-Entry Ledger'}
            </p>
          </div>
          <button
            onClick={() => onNavigate('download_center')}
            className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Export Reports
          </button>
        </div>
      )}

      {/* Self-Reporting Everything-In-One-Place Financial Suite (visible immediately once user uploads a real statement) */}
      {hasAnyData && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="space-y-6"
        >
          {/* Complete Statement Breakdown & Instant Downloads Bar */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                  Automatic Statement Self-Report · {docs.length} Statement(s) · {txns.length} Transaction(s)
                </p>
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                  Complete Statement Intelligence & Accounting Report
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  {latestDoc
                    ? `Latest: ${latestDoc.filename} · Period ${latestDoc.period_start || '—'} to ${latestDoc.period_end || '—'} · ${
                        latestDoc.balance_validated ? 'Balance Equation Verified' : 'Review Balance Notes'
                      }`
                    : 'Live double-entry calculations grounded directly in your uploaded records'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleDownload('pdf', 'full_suite')}
                  disabled={downloadingFmt === 'pdf'}
                  className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{downloadingFmt === 'pdf' ? 'Building...' : 'Download PDF'}</span>
                </button>
                <button
                  onClick={() => handleDownload('xlsx', 'full_suite')}
                  disabled={downloadingFmt === 'xlsx'}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Excel (.xlsx)</span>
                </button>
                <button
                  onClick={() => handleDownload('csv', 'transactions')}
                  disabled={downloadingFmt === 'csv'}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>CSV</span>
                </button>
                <button
                  onClick={() => handleDownload('zip', 'full_suite')}
                  disabled={downloadingFmt === 'zip'}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderArchive className="w-3.5 h-3.5 text-blue-600" />
                  <span>All (ZIP)</span>
                </button>
              </div>
            </div>

            {/* Everything Explained Summary Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090D16] p-4 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Landmark className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <span>Bank & Balance Validation</span>
                </div>
                {bankAccounts.length > 0 ? (
                  bankAccounts.map((acc: any) => (
                    <div key={acc.id} className="space-y-1 text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      <p className="font-sans font-medium text-slate-800 dark:text-slate-200">
                        {acc.bank_name} ({acc.masked_number})
                      </p>
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-500">Opening</span>
                        <span>{formatMoney(acc.opening_balance, acc.currency || currency)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-500">Closing</span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {formatMoney(acc.current_balance, acc.currency || currency)}
                        </span>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-slate-500">
                    Computed from {txns.length} uploaded entries across {docs.length} document(s).
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090D16] p-4 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Scale className="w-4 h-4 text-emerald-600" />
                  <span>Accounting & Contra Rules</span>
                </div>
                <div className="space-y-1 text-slate-600 dark:text-slate-300">
                  <div className="flex justify-between">
                    <span>Trial Balance (Dr = Cr)</span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {tb.isBalanced ? 'Balanced' : 'Check'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Balance Sheet Eq.</span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {bs.isBalanced ? 'Balanced' : 'Check'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Contra (ATM / Self-Transfers)</span>
                    <span className="font-mono tabular-nums">
                      {contraSummary.reduce((s: number, c: any) => s + (c.count || 0), 0)} excluded from P&L
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Potential Duplicates Flagged</span>
                    <span className={`font-mono ${duplicateCount > 0 ? 'text-amber-600 font-semibold' : ''}`}>
                      {duplicateCount}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#090D16] p-4 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                  <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <span>Top Outflows & Tax Snapshot</span>
                </div>
                {(data?.expenseBreakdown || []).slice(0, 3).map((cat: any) => (
                  <div key={cat.name} className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span className="truncate pr-2">{cat.name}</span>
                    <span className="font-mono font-semibold tabular-nums">{formatMoney(cat.value, currency)}</span>
                  </div>
                ))}
                <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200">
                  <span>Est. Income Tax</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatMoney(gstTax?.incomeTaxEstimate?.estimatedTaxPayable || 0, currency)}
                  </span>
                </div>
              </div>
            </div>

            {data?.missingPrerequisites?.length > 0 && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3.5 flex items-start gap-3">
                <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
                  {data.missingPrerequisites.map((m: string, idx: number) => (
                    <p key={idx}>{m}</p>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Animated 4-Column KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {kpis.map((k, idx) => (
              <motion.div
                key={k.label}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: idx * 0.05 }}
                whileHover={{ y: -2 }}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5"
              >
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{k.label}</p>
                <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white mt-2 tabular-nums">
                  {k.value}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">{k.sub}</p>
              </motion.div>
            ))}
          </div>

          {/* Inline Self-Reporting Tab Switcher Directly Inside Dashboard */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="flex flex-wrap items-center gap-1 p-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D16]">
              {(
                [
                  { id: 'overview', label: 'Overview & Charts' },
                  { id: 'transactions', label: `Transactions (${txns.length})` },
                  { id: 'profit_loss', label: 'Profit & Loss' },
                  { id: 'balance_sheet', label: 'Balance Sheet' },
                  { id: 'cash_flow', label: 'Cash Flow' },
                  { id: 'trial_balance', label: 'Trial Balance' },
                  { id: 'gst_tax', label: 'GST & Tax' },
                ] as Array<{ id: InlineReportTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveReportTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    activeReportTab === tab.id
                      ? 'bg-white dark:bg-[#0F172A] text-blue-700 dark:text-blue-400 shadow-sm border border-slate-200 dark:border-slate-800'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="p-6">
              {activeReportTab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7">
                      <div className="mb-4">
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                          Monthly Cash Inflows vs Outflows
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Excludes internal transfers and ATM contra movements
                        </p>
                      </div>
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={data?.monthlySeries || []}>
                            <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1E293B' : '#E2E8F0'} />
                            <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} />
                            <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: darkMode ? '#0F172A' : '#FFFFFF',
                                borderColor: darkMode ? '#1E293B' : '#E2E8F0',
                                fontSize: '12px',
                              }}
                            />
                            <Area type="monotone" dataKey="inflows" name="Inflows" stroke="#1D4ED8" fill="#1D4ED8" fillOpacity={0.18} strokeWidth={2} />
                            <Area type="monotone" dataKey="outflows" name="Outflows" stroke="#D97706" fill="#D97706" fillOpacity={0.12} strokeWidth={2} />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="lg:col-span-5">
                      <div className="mb-4">
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                          Expense Distribution by Category
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">Top expenditure ledgers</p>
                      </div>
                      <div className="h-64">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={data?.expenseBreakdown || []} layout="vertical" margin={{ left: 10 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1E293B' : '#E2E8F0'} />
                            <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} />
                            <YAxis dataKey="name" type="category" width={115} tick={{ fontSize: 11, fill: '#64748B' }} />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: darkMode ? '#0F172A' : '#FFFFFF',
                                borderColor: darkMode ? '#1E293B' : '#E2E8F0',
                                fontSize: '12px',
                              }}
                            />
                            <Bar dataKey="value" name="Amount" fill="#1D4ED8" radius={[0, 4, 4, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-6 border-t border-slate-200 dark:border-slate-800">
                    <div className="lg:col-span-5">
                      <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-3">
                        Key Accounting Ratios
                      </h3>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                        {[
                          { name: 'Gross Profit Margin', val: `${data?.ratios?.grossMarginPct ?? 0}%` },
                          { name: 'Net Profit Margin', val: `${data?.ratios?.netMarginPct ?? 0}%` },
                          { name: 'Current Ratio', val: `${data?.ratios?.currentRatio ?? 0}x` },
                          { name: 'Debt-to-Equity Ratio', val: `${data?.ratios?.debtToEquity ?? 0}x` },
                          { name: 'Trial Balance Equality', val: tb.isBalanced ? 'Balanced (Dr = Cr)' : 'Check Postings' },
                        ].map((r) => (
                          <div key={r.name} className="py-2.5 flex items-center justify-between">
                            <span className="text-slate-600 dark:text-slate-400">{r.name}</span>
                            <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">{r.val}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                          Uploaded Statements & Records
                        </h3>
                        <button
                          onClick={() => onNavigate('extracted_review')}
                          className="text-xs font-medium text-blue-700 dark:text-blue-400 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Edit / Audit Entries</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                              <th className="py-2 pr-3">Document</th>
                              <th className="py-2 pr-3">Classification</th>
                              <th className="py-2 pr-3 text-right">Rows</th>
                              <th className="py-2 text-right">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                            {docs.slice(0, 8).map((d) => (
                              <tr key={d.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-white max-w-[200px] truncate">{d.filename}</td>
                                <td className="py-2.5 pr-3 text-slate-500 dark:text-slate-400 capitalize">
                                  {String(d.doc_category).replace(/_/g, ' ')}
                                </td>
                                <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{d.transaction_count}</td>
                                <td className="py-2.5 text-right">
                                  <span
                                    className={`inline-flex items-center gap-1 font-medium ${
                                      d.status === 'approved'
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : d.status === 'needs_review'
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-red-700 dark:text-red-400'
                                    }`}
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span className="capitalize">{d.status.replace(/_/g, ' ')}</span>
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeReportTab === 'transactions' && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      All Extracted Statement Transactions
                    </h3>
                    <div className="relative w-full sm:w-72">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={txnSearch}
                        onChange={(e) => setTxnSearch(e.target.value)}
                        placeholder="Filter narration, category, date..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto max-h-[440px]">
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-[#090D16]">
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                          <th className="py-2 pr-3">Date</th>
                          <th className="py-2 pr-3">Description</th>
                          <th className="py-2 pr-3">Category</th>
                          <th className="py-2 pr-3 text-right">Debit</th>
                          <th className="py-2 pr-3 text-right">Credit</th>
                          <th className="py-2 pr-3 text-right">Balance</th>
                          <th className="py-2 text-right">Ledger Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                        {filteredTxns.map((t) => (
                          <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="py-2 pr-3 font-mono whitespace-nowrap">{t.txn_date}</td>
                            <td className="py-2 pr-3 text-slate-900 dark:text-white max-w-[280px] truncate" title={t.description}>
                              {t.description}
                            </td>
                            <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">{t.category}</td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums">
                              {t.debit_amount > 0 ? formatMoney(t.debit_amount, currency) : '—'}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                              {t.credit_amount > 0 ? formatMoney(t.credit_amount, currency) : '—'}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums text-slate-500">
                              {t.running_balance !== null && t.running_balance !== undefined
                                ? formatMoney(t.running_balance, currency)
                                : '—'}
                            </td>
                            <td className="py-2 text-right">
                              <span
                                className={`font-medium ${
                                  t.approval_status === 'approved'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {t.approval_status === 'approved' ? 'Posted' : t.validation_status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeReportTab === 'profit_loss' && (
                <div className="max-w-3xl space-y-4 text-sm">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      Profit & Loss Statement
                    </h3>
                    <span className="font-mono text-xs text-slate-500">Double-Entry General Ledger</span>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                    {(pnl.revenueItems || []).map((r: any) => (
                      <div key={r.code} className="py-2.5 flex justify-between">
                        <span className="text-slate-700 dark:text-slate-300">{r.code} · {r.name}</span>
                        <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(r.amount, currency)}</span>
                      </div>
                    ))}
                    <div className="py-2.5 flex justify-between font-semibold bg-slate-50 dark:bg-slate-900/40 px-2">
                      <span>Gross Revenue</span>
                      <span className="font-mono tabular-nums">{formatMoney(pnl.grossRevenue || 0, currency)}</span>
                    </div>
                    {(pnl.directExpenses || []).map((e: any) => (
                      <div key={e.code} className="py-2.5 flex justify-between">
                        <span className="text-slate-700 dark:text-slate-300">{e.code} · {e.name}</span>
                        <span className="font-mono tabular-nums">({formatMoney(e.amount, currency)})</span>
                      </div>
                    ))}
                    <div className="py-2.5 flex justify-between font-semibold bg-slate-50 dark:bg-slate-900/40 px-2">
                      <span>Gross Profit</span>
                      <span className="font-mono tabular-nums">{formatMoney(pnl.grossProfit || 0, currency)}</span>
                    </div>
                    {(pnl.operatingExpenses || []).map((e: any) => (
                      <div key={e.code} className="py-2.5 flex justify-between">
                        <span className="text-slate-700 dark:text-slate-300">{e.code} · {e.name}</span>
                        <span className="font-mono tabular-nums">({formatMoney(e.amount, currency)})</span>
                      </div>
                    ))}
                    <div className="py-3 flex justify-between font-bold text-base bg-blue-50/70 dark:bg-blue-950/30 px-2">
                      <span>Net Profit / (Loss)</span>
                      <span className={`font-mono tabular-nums ${(pnl.netProfit || 0) >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                        {formatMoney(pnl.netProfit || 0, currency)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {activeReportTab === 'balance_sheet' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
                  <div className="space-y-3">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Assets</h3>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                      {(bs.assets || []).map((a: any) => (
                        <div key={a.code} className="py-2 flex justify-between">
                          <span>{a.code} · {a.name}</span>
                          <span className="font-mono tabular-nums">{formatMoney(a.amount, currency)}</span>
                        </div>
                      ))}
                      <div className="py-2.5 flex justify-between font-bold bg-slate-50 dark:bg-slate-900/40 px-2">
                        <span>Total Assets</span>
                        <span className="font-mono tabular-nums">{formatMoney(bs.totalAssets || 0, currency)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-3">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">Liabilities & Equity</h3>
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                      {(bs.liabilities || []).map((l: any) => (
                        <div key={l.code} className="py-2 flex justify-between">
                          <span>{l.code} · {l.name}</span>
                          <span className="font-mono tabular-nums">{formatMoney(l.amount, currency)}</span>
                        </div>
                      ))}
                      {(bs.equity || []).map((eq: any) => (
                        <div key={eq.code} className="py-2 flex justify-between">
                          <span>{eq.code} · {eq.name}</span>
                          <span className="font-mono tabular-nums">{formatMoney(eq.amount, currency)}</span>
                        </div>
                      ))}
                      <div className="py-2 flex justify-between">
                        <span>Current Period Retained Earnings</span>
                        <span className="font-mono tabular-nums">{formatMoney(bs.retainedEarningsCurrentPeriod || 0, currency)}</span>
                      </div>
                      <div className="py-2.5 flex justify-between font-bold bg-slate-50 dark:bg-slate-900/40 px-2">
                        <span>Total Liabilities & Equity</span>
                        <span className="font-mono tabular-nums">{formatMoney(bs.totalLiabilitiesAndEquity || 0, currency)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeReportTab === 'cash_flow' && (
                <div className="max-w-2xl space-y-3 text-sm">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Cash Flow Statement (Direct Cash & Bank Movement)
                  </h3>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
                    <div className="py-2.5 flex justify-between">
                      <span>Operating Inflows</span>
                      <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(cf.operatingInflows || 0, currency)}</span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span>Operating Outflows</span>
                      <span className="font-mono tabular-nums">({formatMoney(cf.operatingOutflows || 0, currency)})</span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span>Investing Activities (Net)</span>
                      <span className="font-mono tabular-nums">{formatMoney(cf.investingNet || 0, currency)}</span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span>Financing Activities (Net)</span>
                      <span className="font-mono tabular-nums">{formatMoney(cf.financingNet || 0, currency)}</span>
                    </div>
                    <div className="py-2.5 flex justify-between font-semibold bg-slate-50 dark:bg-slate-900/40 px-2">
                      <span>Net Cash Movement</span>
                      <span className="font-mono tabular-nums">{formatMoney(cf.netCashMovement || 0, currency)}</span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span>Opening Cash & Bank</span>
                      <span className="font-mono tabular-nums">{formatMoney(cf.openingCash || 0, currency)}</span>
                    </div>
                    <div className="py-3 flex justify-between font-bold bg-blue-50/70 dark:bg-blue-950/30 px-2">
                      <span>Closing Cash & Bank</span>
                      <span className="font-mono tabular-nums">{formatMoney(cf.closingCash || 0, currency)}</span>
                    </div>
                  </div>
                </div>
              )}

              {activeReportTab === 'trial_balance' && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                        <th className="py-2 pr-3">Code</th>
                        <th className="py-2 pr-3">Account</th>
                        <th className="py-2 pr-3 text-right">Period Debit</th>
                        <th className="py-2 pr-3 text-right">Period Credit</th>
                        <th className="py-2 pr-3 text-right">Closing Debit</th>
                        <th className="py-2 text-right">Closing Credit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 font-mono tabular-nums">
                      {(tb.rows || []).map((r: any) => (
                        <tr key={r.accountId}>
                          <td className="py-2 pr-3 text-slate-500">{r.code}</td>
                          <td className="py-2 pr-3 font-sans font-medium text-slate-900 dark:text-white">{r.name}</td>
                          <td className="py-2 pr-3 text-right">{formatMoney(r.periodDebit, currency)}</td>
                          <td className="py-2 pr-3 text-right">{formatMoney(r.periodCredit, currency)}</td>
                          <td className="py-2 pr-3 text-right font-semibold">{r.closingDebit > 0 ? formatMoney(r.closingDebit, currency) : '—'}</td>
                          <td className="py-2 text-right font-semibold">{r.closingCredit > 0 ? formatMoney(r.closingCredit, currency) : '—'}</td>
                        </tr>
                      ))}
                      {tb.totals && (
                        <tr className="border-t-2 border-slate-300 dark:border-slate-700 font-bold bg-slate-50 dark:bg-slate-900/40">
                          <td colSpan={2} className="py-2.5 pr-3 font-sans">Totals</td>
                          <td className="py-2.5 pr-3 text-right">{formatMoney(tb.totals.periodDebit, currency)}</td>
                          <td className="py-2.5 pr-3 text-right">{formatMoney(tb.totals.periodCredit, currency)}</td>
                          <td className="py-2.5 pr-3 text-right">{formatMoney(tb.totals.closingDebit, currency)}</td>
                          <td className="py-2.5 text-right">{formatMoney(tb.totals.closingCredit, currency)}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {activeReportTab === 'gst_tax' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
                  <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                    <h3 className="font-display font-semibold text-slate-900 dark:text-white">GSTR-3B Summary</h3>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Output Tax (GSTR-1)</span>
                      <span className="font-mono tabular-nums">{formatMoney(gstTax?.gstr3b?.outputTax || 0, currency)}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Eligible Input Tax Credit (GSTR-2B)</span>
                      <span className="font-mono tabular-nums">{formatMoney(gstTax?.gstr3b?.eligibleItc || 0, currency)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-semibold pt-2 border-t border-slate-200 dark:border-slate-800">
                      <span>Net GST Payable</span>
                      <span className="font-mono tabular-nums">{formatMoney(gstTax?.gstr3b?.netGstPayable || 0, currency)}</span>
                    </div>
                  </div>
                  <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                    <h3 className="font-display font-semibold text-slate-900 dark:text-white">TDS & Income Tax Estimate</h3>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Estimated Taxable Income</span>
                      <span className="font-mono tabular-nums">{formatMoney(gstTax?.incomeTaxEstimate?.estimatedTaxableIncome || 0, currency)}</span>
                    </div>
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500">Total TDS Recorded</span>
                      <span className="font-mono tabular-nums">{formatMoney(gstTax?.tds?.totalTds || 0, currency)}</span>
                    </div>
                    <div className="flex justify-between text-xs font-semibold pt-2 border-t border-slate-200 dark:border-slate-800">
                      <span>Estimated Income Tax Payable</span>
                      <span className="font-mono tabular-nums">{formatMoney(gstTax?.incomeTaxEstimate?.estimatedTaxPayable || 0, currency)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
};
