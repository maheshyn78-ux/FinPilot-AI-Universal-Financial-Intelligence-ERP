import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Upload,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Sun,
  Moon,
  Download,
  Sparkles,
  FileCheck2,
  Scale,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';

interface LandingPageProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
}

const PREVIEW_SERIES = [
  { month: 'May', inflow: 420000, outflow: 265000 },
  { month: 'Jun', inflow: 485000, outflow: 290000 },
  { month: 'Jul', inflow: 510000, outflow: 312000 },
  { month: 'Aug', inflow: 562000, outflow: 298000 },
  { month: 'Sep', inflow: 618000, outflow: 325000 },
  { month: 'Oct', inflow: 694500, outflow: 306380 },
];

const ANIMATED_SCAN_STEPS = [
  { label: 'Detecting document structure & currency', metric: 'Verified' },
  { label: 'Extracting deposits, withdrawals & narration', metric: '13 Entries' },
  { label: 'Validating Opening + Credits - Debits = Closing', metric: 'Balanced' },
  { label: 'Generating Profit & Loss, Balance Sheet & Tax', metric: 'Ready' },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  darkMode,
  onToggleTheme,
  onOpenAuth,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<any>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [vaultImgFailed, setVaultImgFailed] = useState(false);
  const [activeStage, setActiveStage] = useState(0);
  const [scanTick, setScanTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setScanTick((t) => (t + 1) % ANIMATED_SCAN_STEPS.length);
    }, 2200);
    return () => clearInterval(timer);
  }, []);

  const stages = [
    {
      idx: '01',
      title: 'Upload Any Financial Document',
      desc: 'Drop any bank statement, invoice, receipt, or spreadsheet regardless of layout, bank, or currency.',
    },
    {
      idx: '02',
      title: 'Intelligent Format Recognition',
      desc: 'Validates true document structure automatically and explains clearly if a file needs conversion.',
    },
    {
      idx: '03',
      title: 'AI Extraction & Categorization',
      desc: 'Reads every line item, separates transfers and cash withdrawals from real expenses, and scores confidence.',
    },
    {
      idx: '04',
      title: 'Mathematical Balance Verification',
      desc: 'Checks Opening + Credits - Debits = Closing on every statement and highlights duplicates or gaps.',
    },
    {
      idx: '05',
      title: 'Double-Entry Ledger Posting',
      desc: 'Builds verified Trial Balance, Profit & Loss, Balance Sheet, and Cash Flow with Debit = Credit accuracy.',
    },
    {
      idx: '06',
      title: 'Instant Download Suite',
      desc: 'Download complete statutory financial reports and tax summaries anytime with zero fees and 0% commission.',
    },
  ];

  const handleAnalyzeFile = async (file: File) => {
    setScanning(true);
    setScanError(null);
    setScanResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/public/demo-analyze', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed');
      setScanResult(data);
    } catch (err: any) {
      setScanError(err.message || 'Unable to scan document.');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#090D16] dark:text-slate-100 overflow-x-hidden">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-[#090D16]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            FinPilot AI
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#pipeline" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Pipeline
            </a>
            <a href="#security" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
            <a href="#zero-commission" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              0% Commission
            </a>
          </nav>

          <div className="shrink-0">
            <button
              onClick={() => onOpenAuth('login')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In with OTP
            </button>
          </div>
        </div>
      </header>

      {/* Animated Hero Section */}
      <section id="top" className="max-w-7xl mx-auto px-6 pt-14 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-7 flex flex-col justify-center"
          >
            <p className="text-xs font-medium tracking-wide text-blue-700 dark:text-blue-400 mb-4">
              0% Commission · Free Forever · OTP Login · Universal Financial Intelligence
            </p>
            <h1
              className="font-display font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08] mb-6 max-w-2xl"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.65rem)', textWrap: 'balance' }}
            >
              Upload any bank statement. Let AI build your complete books.
            </h1>
            <p className="text-base md:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl mb-8">
              Create your free account with instant OTP verification, drop any financial statement or document, and get verified double-entry ledgers, tax summaries, and downloadable reports with 0% fees.
            </p>

            <div className="flex flex-wrap items-center gap-4">
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => onOpenAuth('register')}
                className="px-6 py-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-md shadow-blue-700/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Create Free Account with OTP</span>
                <ArrowRight className="w-4 h-4" />
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => onOpenAuth('login')}
                className="px-6 py-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-200 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                OTP Sign In
              </motion.button>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
              <span>0% Commission Always</span>
              <span aria-hidden="true">·</span>
              <span>Any Bank Statement Accepted</span>
              <span aria-hidden="true">·</span>
              <span>Instant Double-Entry Reports</span>
            </div>
          </motion.div>

          {/* Animated Visual + Live Scan Overlay */}
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5"
          >
            <div className="h-full min-h-[360px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 relative">
              {!heroImgFailed ? (
                <img
                  src="/src/assets/images/finpilot_hero_studio_1796130215555.jpg"
                  alt="FinPilot AI institutional financial workspace architecture"
                  referrerPolicy="no-referrer"
                  onError={() => setHeroImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950 flex items-center justify-center p-8 text-center">
                  <Sparkles className="w-10 h-10 text-blue-400" />
                </div>
              )}

              {/* Animated Scanning Beam */}
              <motion.div
                aria-hidden="true"
                animate={{ y: ['0%', '300%', '0%'] }}
                transition={{ duration: 5.5, repeat: Infinity, ease: 'easeInOut' }}
                className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-blue-500/20 via-blue-400/5 to-transparent pointer-events-none"
              />

              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent flex flex-col justify-end p-6">
                <div className="rounded-lg border border-white/15 bg-slate-950/75 backdrop-blur-md p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span className="font-medium">Live AI Extraction Engine</span>
                    <span className="font-mono text-emerald-400">0% Commission</span>
                  </div>
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={scanTick}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.3 }}
                      className="flex items-center justify-between text-xs"
                    >
                      <span className="text-white font-medium">{ANIMATED_SCAN_STEPS[scanTick].label}</span>
                      <span className="font-mono text-blue-300">{ANIMATED_SCAN_STEPS[scanTick].metric}</span>
                    </motion.div>
                  </AnimatePresence>
                  <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
                    <motion.div
                      key={`bar-${scanTick}`}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: 1 }}
                      transition={{ duration: 2.0, ease: 'easeOut' }}
                      style={{ transformOrigin: 'left' }}
                      className="h-full bg-blue-500"
                    />
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Interactive Live Statement Scanner Demo (No File Names Shown) */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.5 }}
          className="mt-14 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 md:p-8"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                Instant Statement Verification
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                Drop your own bank statement below to verify balances and preview extracted transactions right away, or sign in with OTP for full reporting.
              </p>
            </div>
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => onOpenAuth('register')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-700 hover:bg-blue-800 text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Open Full Dashboard</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </motion.button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-6 items-start">
            <div className="lg:col-span-5">
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleAnalyzeFile(file);
                }}
              />
              <motion.button
                type="button"
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.99 }}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleAnalyzeFile(file);
                }}
                className="w-full border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-600 dark:hover:border-blue-500 rounded-xl p-8 text-center transition-colors bg-slate-50/70 dark:bg-slate-900/40 cursor-pointer relative overflow-hidden"
              >
                {scanning && (
                  <motion.div
                    initial={{ x: '-100%' }}
                    animate={{ x: '100%' }}
                    transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
                    className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-blue-500/15 to-transparent pointer-events-none"
                  />
                )}
                <Upload className="w-7 h-7 text-blue-700 dark:text-blue-400 mx-auto mb-3" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {scanning ? 'Scanning document structure & extracting entries...' : 'Drop any bank statement or click to upload'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                  Automatically identifies layout, currency, balances, and transactions
                </p>
              </motion.button>
            </div>

            <div className="lg:col-span-7">
              <AnimatePresence mode="wait">
                {scanError && (
                  <motion.div
                    key="err"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="p-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300 flex items-start gap-3"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{scanError}</span>
                  </motion.div>
                )}

                {!scanResult && !scanError && (
                  <motion.div
                    key="idle"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="p-6 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/30 text-sm text-slate-600 dark:text-slate-400"
                  >
                    Drop any real financial statement on the left to inspect instant balance verification, automatic classification, and extracted ledger rows.
                  </motion.div>
                )}

                {scanResult && (
                  <motion.div
                    key="res"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35 }}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-5 bg-slate-50/70 dark:bg-slate-900/40"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                        {scanResult.supported ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-amber-600" />
                        )}
                        <span>{scanResult.supported ? 'Verified Financial Statement' : 'Unsupported Document'}</span>
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {scanResult.preview?.category ? String(scanResult.preview.category).replace(/_/g, ' ') : 'Document Scanned'}
                      </div>
                    </div>

                    {!scanResult.supported ? (
                      <div className="mt-3 text-sm text-slate-700 dark:text-slate-300 space-y-1">
                        <p className="font-medium text-amber-700 dark:text-amber-400">{scanResult.reason}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">Suggested action: {scanResult.suggestion}</p>
                      </div>
                    ) : scanResult.preview?.sampleRows ? (
                      <div className="mt-4">
                        <div className="flex flex-wrap gap-6 text-xs text-slate-600 dark:text-slate-400 mb-3 font-mono tabular-nums">
                          <span>Institution: {scanResult.preview.bankName || 'Detected'}</span>
                          <span>Currency: {scanResult.preview.currency}</span>
                          <span>Opening: {scanResult.preview.openingBalance ?? '—'}</span>
                          <span>Closing: {scanResult.preview.closingBalance ?? '—'}</span>
                          <span>Rows: {scanResult.preview.transactionCount}</span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
                                <th className="py-1.5 pr-3">Date</th>
                                <th className="py-1.5 pr-3">Description</th>
                                <th className="py-1.5 pr-3">Classification</th>
                                <th className="py-1.5 text-right">Debit</th>
                                <th className="py-1.5 text-right pl-3">Credit</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 font-mono tabular-nums">
                              {scanResult.preview.sampleRows.map((r: any, idx: number) => (
                                <motion.tr
                                  key={idx}
                                  initial={{ opacity: 0, x: -8 }}
                                  animate={{ opacity: 1, x: 0 }}
                                  transition={{ delay: idx * 0.06 }}
                                >
                                  <td className="py-1.5 pr-3 whitespace-nowrap">{r.txnDate}</td>
                                  <td className="py-1.5 pr-3 font-sans text-slate-800 dark:text-slate-200 max-w-[220px] truncate">{r.description}</td>
                                  <td className="py-1.5 pr-3 font-sans text-slate-600 dark:text-slate-400">{r.category}</td>
                                  <td className="py-1.5 text-right text-slate-800 dark:text-slate-200">{r.debitAmount > 0 ? r.debitAmount.toFixed(2) : '—'}</td>
                                  <td className="py-1.5 text-right pl-3 text-emerald-700 dark:text-emerald-400">{r.creditAmount > 0 ? r.creditAmount.toFixed(2) : '—'}</td>
                                </motion.tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-3 text-sm text-slate-700 dark:text-slate-300">{scanResult.preview?.message}</p>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      </section>

      {/* Animated Pipeline Section */}
      <section id="pipeline" className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1320] py-20">
        <div className="max-w-7xl mx-auto px-6">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.45 }}
            className="max-w-2xl mb-12"
          >
            <h2 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-3">
              End-to-End Automated Accounting Pipeline
            </h2>
            <p className="text-sm md:text-base text-slate-600 dark:text-slate-400">
              Every uploaded statement traverses a verified double-entry pipeline before generating reports.
            </p>
          </motion.div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
              {stages.map((st, idx) => (
                <motion.button
                  key={st.idx}
                  type="button"
                  whileHover={{ x: 4 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => setActiveStage(idx)}
                  className={`w-full text-left py-4 px-4 transition-colors flex items-start gap-5 cursor-pointer ${
                    activeStage === idx
                      ? 'bg-slate-50 dark:bg-slate-900/70'
                      : 'hover:bg-slate-50/60 dark:hover:bg-slate-900/30'
                  }`}
                >
                  <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 pt-1 shrink-0">
                    {st.idx}
                  </span>
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      {st.title}
                    </h3>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                      {st.desc}
                    </p>
                  </div>
                </motion.button>
              ))}
            </div>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5 }}
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090D16] p-6"
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Live Cashflow & Profit Output</p>
                  <h4 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Automated Ledger Synthesis
                  </h4>
                </div>
                <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                  Dr = Cr Balanced
                </span>
              </div>

              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={PREVIEW_SERIES}>
                    <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1E293B' : '#E2E8F0'} />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748B' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: darkMode ? '#0F172A' : '#FFFFFF',
                        borderColor: darkMode ? '#1E293B' : '#E2E8F0',
                        fontSize: '12px',
                      }}
                    />
                    <Area type="monotone" dataKey="inflow" name="Inflows" stroke="#1D4ED8" fill="#1D4ED8" fillOpacity={0.16} strokeWidth={2} />
                    <Area type="monotone" dataKey="outflow" name="Outflows" stroke="#64748B" fill="#64748B" fillOpacity={0.1} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-3 gap-4 font-mono tabular-nums">
                <div>
                  <p className="font-sans text-xs text-slate-500">Revenue</p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">₹6,94,500</p>
                </div>
                <div>
                  <p className="font-sans text-xs text-slate-500">Expenses</p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">₹3,06,380</p>
                </div>
                <div>
                  <p className="font-sans text-xs text-slate-500">Net Margin</p>
                  <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">55.8%</p>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* Capabilities Asymmetric Bento with Hover Motion */}
      <section id="capabilities" className="max-w-7xl mx-auto px-6 py-20">
        <div className="max-w-2xl mb-12">
          <h2 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-3">
            Built as Real Accounting Software
          </h2>
          <p className="text-sm md:text-base text-slate-600 dark:text-slate-400">
            Separate Personal and Business workspaces with complete traceability back to every source statement.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            whileHover={{ y: -4 }}
            transition={{ duration: 0.3 }}
            className="md:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-7"
          >
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-mono text-blue-700 dark:text-blue-400">01 · Double-Entry Accounting Core</p>
              <Scale className="w-4 h-4 text-slate-400" />
            </div>
            <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white mb-3">
              Chart of Accounts, General Ledger, Trial Balance & Statutory Statements
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
              Enforces Total Debit = Total Credit on every posted entry. Cash withdrawals become contra movements, internal bank transfers never inflate revenue or expense, and partial records are clearly labeled provisional.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
              <span>Profit & Loss</span>
              <span>Balance Sheet</span>
              <span>Trial Balance</span>
              <span>Cash Flow</span>
              <span>Bank Reconciliation</span>
              <span>Day & Cash Books</span>
              <span>Sales & Purchase Reg.</span>
              <span>AR / AP Ledgers</span>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            whileHover={{ y: -4 }}
            transition={{ duration: 0.3, delay: 0.08 }}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-7"
          >
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-mono text-blue-700 dark:text-blue-400">02 · Tax Intelligence</p>
              <FileCheck2 className="w-4 h-4 text-slate-400" />
            </div>
            <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white mb-3">
              GST & TDS Compliance
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Automatically tracks CGST, SGST, and IGST across invoices to prepare GSTR-1, GSTR-2B ITC matching, GSTR-3B summaries, TDS tracking, and income tax estimates.
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            whileHover={{ y: -4 }}
            transition={{ duration: 0.3, delay: 0.14 }}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-7"
          >
            <p className="text-xs font-mono text-blue-700 dark:text-blue-400 mb-2">03 · AI Accountant</p>
            <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white mb-3">
              Simple Conversational Insights
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Ask natural-language questions about monthly burn, high-value transactions, GST position, or unreconciled items backed by deterministic SQL calculations.
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            whileHover={{ y: -4 }}
            transition={{ duration: 0.3, delay: 0.2 }}
            className="md:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-7 flex flex-col justify-between"
          >
            <div>
              <p className="text-xs font-mono text-blue-700 dark:text-blue-400 mb-2">04 · Complete Download Center</p>
              <h3 className="font-display text-xl font-semibold text-slate-900 dark:text-white mb-3">
                Preview & Export Every Financial Report Anytime
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Preview every statement live and download formatted printable documents, multi-tab spreadsheets, accounting import data, or a complete bundled archive directly from your database.
              </p>
            </div>
            <div className="mt-6 flex items-center gap-3 text-xs font-mono text-slate-700 dark:text-slate-300">
              <Download className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <span>INSTANT PREVIEW · INDIVIDUAL EXPORTS · COMPLETE ARCHIVE BUNDLE</span>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Security Section */}
      <section id="security" className="border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0D1320] py-20">
        <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-5 min-h-[280px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
            {!vaultImgFailed ? (
              <img
                src="/src/assets/images/finpilot_vault_security_1796130215074.jpg"
                alt="FinPilot AI encrypted vault and workspace isolation architecture"
                referrerPolicy="no-referrer"
                onError={() => setVaultImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center p-8">
                <ShieldCheck className="w-12 h-12 text-blue-400" />
              </div>
            )}
          </div>

          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-mono text-blue-700 dark:text-blue-400 mb-2">Security & Isolation</p>
            <h2 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-4">
              OTP Account Protection & Strict Workspace Isolation
            </h2>
            <p className="text-sm md:text-base text-slate-600 dark:text-slate-400 leading-relaxed mb-6">
              Sign in securely with one-time verification codes. Every uploaded document is treated strictly as untrusted data, validated at the binary level, and isolated to your personal or business workspace.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-slate-700 dark:text-slate-300">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <p className="font-semibold text-slate-900 dark:text-white">Masked Account Identifiers</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Bank account numbers are masked automatically and passwords are never retained unnecessarily.</p>
              </div>
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <p className="font-semibold text-slate-900 dark:text-white">Immutable Audit Trails</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Every upload, approval, reversal, and export is logged chronologically.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 0% Commission Free Access Section (Zero Fees) */}
      <section id="zero-commission" className="max-w-7xl mx-auto px-6 py-20">
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.45 }}
          className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-[#0F172A] p-8 md:p-12"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7">
              <p className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400 mb-2">
                0% Commission · No Subscription Fees · No Per-Report Charges
              </p>
              <h2 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mb-4">
                Completely Free for Every Individual, Business & Accountant
              </h2>
              <p className="text-sm md:text-base text-slate-600 dark:text-slate-300 leading-relaxed mb-6">
                FinPilot AI charges 0% commission and zero platform fees. Create your account with OTP in seconds, upload unlimited statements, and download all financial reports with no paywalls.
              </p>
              <div className="flex flex-wrap gap-3">
                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => onOpenAuth('register')}
                  className="px-6 py-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <span>Create Free Account (OTP)</span>
                  <ArrowRight className="w-4 h-4" />
                </motion.button>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-2 gap-4 font-mono tabular-nums">
              {[
                { label: 'Platform Commission', val: '0%' },
                { label: 'Monthly Fee', val: '₹0' },
                { label: 'Report Downloads', val: 'Unlimited' },
                { label: 'Workspaces', val: 'Personal + Biz' },
              ].map((stat, idx) => (
                <motion.div
                  key={stat.label}
                  initial={{ opacity: 0, scale: 0.96 }}
                  whileInView={{ opacity: 1, scale: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.3, delay: idx * 0.06 }}
                  whileHover={{ y: -3 }}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-slate-50 dark:bg-[#090D16]"
                >
                  <p className="font-sans text-xs text-slate-500">{stat.label}</p>
                  <p className="text-xl font-bold text-slate-900 dark:text-white mt-1">{stat.val}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </motion.div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-10">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="font-display font-semibold text-slate-900 dark:text-white">FinPilot AI</span>
            <span aria-hidden="true">·</span>
            <span>0% Commission Universal Financial Intelligence ERP</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{darkMode ? 'Light Theme' : 'Dark Theme'}</span>
            </button>
            <button onClick={() => onOpenAuth('login')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              OTP Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
