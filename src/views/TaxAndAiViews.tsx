import React, { useEffect, useState } from 'react';
import { Send, Download, AlertTriangle, Bot } from 'lucide-react';
import { apiRequest, downloadReportFile } from '../lib/api.ts';
import { formatMoney, type Organization } from '../types.ts';

interface TaxAndAiViewsProps {
  org: Organization;
  view: 'gst' | 'tds' | 'ai_accountant';
}

export const TaxAndAiViews: React.FC<TaxAndAiViewsProps> = ({ org, view }) => {
  const [taxData, setTaxData] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [gstTab, setGstTab] = useState<'gstr3b' | 'gstr1' | 'gstr2b' | 'mismatches'>('gstr3b');

  useEffect(() => {
    if (view === 'gst' || view === 'tds') {
      apiRequest(`/api/workspaces/${org.id}/gst-tax`).then(setTaxData);
    } else if (view === 'ai_accountant') {
      apiRequest(`/api/workspaces/${org.id}/ai/history`).then((r) => setHistory(r.history || []));
    }
  }, [org.id, view]);

  const handleAsk = async (qText?: string) => {
    const q = (qText || question).trim();
    if (!q) return;
    setAsking(true);
    setAiError(null);
    if (!qText) setQuestion('');

    setHistory((prev) => [...prev, { id: `tmp_${Date.now()}`, role: 'user', content: q }]);
    try {
      const res = await apiRequest(`/api/workspaces/${org.id}/ai/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setHistory((prev) => [
        ...prev,
        {
          id: `ans_${Date.now()}`,
          role: 'assistant',
          content: res.reply.answer,
          structured_data_json: JSON.stringify(res.reply),
        },
      ]);
    } catch (err: any) {
      setAiError(err.message || 'AI Assistant error');
    } finally {
      setAsking(false);
    }
  };

  const currency = org.currency || 'INR';

  if (view === 'gst') {
    const g3b = taxData?.gstr3b || {};
    const incTax = taxData?.incomeTaxEstimate || {};
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Indian GST & Tax Intelligence
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {taxData?.regime || 'India GST'} · GSTIN: {org.gstin || 'Not configured'}
            </p>
          </div>
          <button
            onClick={() => downloadReportFile(org.id, { format: 'pdf', reportType: 'gst_summary' })}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export GST Report (PDF)
          </button>
        </div>

        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{taxData?.filingDisclaimer || 'Prepared / Estimated tax computations from uploaded documents. Official portal filing is external.'}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Output GST (GSTR-1)', val: formatMoney(g3b.outputTax || 0, currency), sub: `Status: ${taxData?.gstr1?.status || '—'}` },
            { label: 'Eligible Input Tax Credit (2B)', val: formatMoney(g3b.eligibleItc || 0, currency), sub: `Status: ${taxData?.gstr2b?.status || '—'}` },
            { label: 'Net GST Payable (GSTR-3B)', val: formatMoney(g3b.netGstPayable || 0, currency), sub: `Status: ${g3b.status || 'Estimated'}` },
            { label: 'Estimated Income Tax', val: formatMoney(incTax.estimatedTaxPayable || 0, currency), sub: `Status: ${incTax.status || 'Estimated'} (FY 26-27)` },
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
              <p className="text-xs text-slate-500">{k.label}</p>
              <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums">{k.val}</p>
              <p className="text-[11px] text-slate-500 mt-1">{k.sub}</p>
            </div>
          ))}
        </div>

        <div className="flex gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg w-fit">
          {[
            { id: 'gstr3b', label: 'GSTR-3B Summary' },
            { id: 'gstr1', label: `GSTR-1 Sales (${taxData?.gstr1?.entries?.length || 0})` },
            { id: 'gstr2b', label: `GSTR-2B Purchases (${taxData?.gstr2b?.entries?.length || 0})` },
            { id: 'mismatches', label: `Mismatches (${taxData?.mismatches?.length || 0})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setGstTab(t.id as any)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                gstTab === t.id ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          {gstTab === 'gstr3b' && (
            <div className="p-6 divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              <div className="py-3 flex justify-between">
                <span>Outward Taxable Supplies (GSTR-1)</span>
                <span className="font-mono font-semibold tabular-nums">{formatMoney(taxData?.gstr1?.totals?.taxableValue || 0, currency)}</span>
              </div>
              <div className="py-3 flex justify-between">
                <span>Output CGST / SGST / IGST</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(taxData?.gstr1?.totals?.cgst || 0, currency)} / {formatMoney(taxData?.gstr1?.totals?.sgst || 0, currency)} / {formatMoney(taxData?.gstr1?.totals?.igst || 0, currency)}
                </span>
              </div>
              <div className="py-3 flex justify-between">
                <span>Inward Supplies ITC (CGST / SGST / IGST)</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(taxData?.gstr2b?.totals?.cgst || 0, currency)} / {formatMoney(taxData?.gstr2b?.totals?.sgst || 0, currency)} / {formatMoney(taxData?.gstr2b?.totals?.igst || 0, currency)}
                </span>
              </div>
              <div className="py-3 flex justify-between font-bold text-slate-900 dark:text-white">
                <span>Net GST Cash Liability</span>
                <span className="font-mono tabular-nums">{formatMoney(g3b.netGstPayable || 0, currency)}</span>
              </div>
            </div>
          )}

          {(gstTab === 'gstr1' || gstTab === 'gstr2b') && (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Party & GSTIN</th>
                  <th className="py-3 px-4">Invoice No</th>
                  <th className="py-3 px-4 text-right">Taxable</th>
                  <th className="py-3 px-4 text-right">CGST</th>
                  <th className="py-3 px-4 text-right">SGST</th>
                  <th className="py-3 px-4 text-right">IGST</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
                {(taxData?.[gstTab]?.entries || []).map((e: any) => (
                  <tr key={e.id}>
                    <td className="py-2.5 px-4">{e.invoice_date}</td>
                    <td className="py-2.5 px-4 font-sans">
                      <p className="font-medium text-slate-900 dark:text-white">{e.party_name}</p>
                      <p className="font-mono text-[11px] text-slate-500">{e.party_gstin_pan || 'Unregistered / Missing GSTIN'}</p>
                    </td>
                    <td className="py-2.5 px-4">{e.invoice_no || '—'}</td>
                    <td className="py-2.5 px-4 text-right">{Number(e.taxable_value).toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right">{Number(e.cgst).toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right">{Number(e.sgst).toFixed(2)}</td>
                    <td className="py-2.5 px-4 text-right">{Number(e.igst).toFixed(2)}</td>
                  </tr>
                ))}
                {(taxData?.[gstTab]?.entries || []).length === 0 && (
                  <tr><td colSpan={7} className="p-8 text-center font-sans text-slate-500">No invoices posted for this register yet.</td></tr>
                )}
              </tbody>
            </table>
          )}

          {gstTab === 'mismatches' && (
            <div className="p-6 text-xs space-y-3">
              {(taxData?.mismatches || []).length === 0 ? (
                <p className="text-emerald-700 dark:text-emerald-400 font-medium">No GSTIN or tax breakup mismatches detected.</p>
              ) : (
                taxData.mismatches.map((m: any) => (
                  <div key={m.id} className="py-2 border-b border-slate-200 dark:border-slate-800 flex justify-between">
                    <span>{m.partyName} ({m.invoiceNo})</span>
                    <span className="text-amber-700 dark:text-amber-400">{m.issue}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (view === 'tds') {
    const tds = taxData?.tds || { records: [], bySection: [], totalTds: 0 };
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">TDS Deduction & Receivable Tracker</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Section-wise TDS records extracted from invoices and payment vouchers.</p>
          </div>
          <div className="text-right font-mono tabular-nums">
            <p className="font-sans text-xs text-slate-500">Total TDS Tracked</p>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{formatMoney(tds.totalTds || 0, currency)}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {tds.bySection.map((s: any) => (
            <div key={s.section} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
              <p className="text-xs text-slate-500">Section {s.section}</p>
              <p className="font-mono text-xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{formatMoney(s.tdsAmount, currency)}</p>
              <p className="text-xs text-slate-500 mt-1">{s.count} voucher(s) · Base {formatMoney(s.baseAmount, currency)}</p>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Party</th>
                <th className="py-3 px-4">Section</th>
                <th className="py-3 px-4 text-right">Base Amount</th>
                <th className="py-3 px-4 text-right">TDS Amount</th>
                <th className="py-3 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono tabular-nums">
              {tds.records.map((r: any) => (
                <tr key={r.id}>
                  <td className="py-2.5 px-4">{r.invoice_date}</td>
                  <td className="py-2.5 px-4 font-sans font-medium">{r.party_name}</td>
                  <td className="py-2.5 px-4">{r.tds_section}</td>
                  <td className="py-2.5 px-4 text-right">{Number(r.taxable_value).toFixed(2)}</td>
                  <td className="py-2.5 px-4 text-right font-semibold">{Number(r.tds_amount).toFixed(2)}</td>
                  <td className="py-2.5 px-4 text-right font-sans capitalize">{r.verification_status}</td>
                </tr>
              ))}
              {tds.records.length === 0 && (
                <tr><td colSpan={6} className="p-8 text-center font-sans text-slate-500">No TDS records extracted yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // AI FINANCIAL INTELLIGENCE ASSISTANT
  const quickPrompts = [
    'What is my net profit and gross revenue for the current period?',
    'Find all transactions above 10,000 and list them.',
    'What is my GST position (Output Tax vs Input Credit)?',
    'Where am I spending the most and what is my closing bank balance?',
  ];

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          AI Financial Intelligence Assistant
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
          Queries verified SQL accounting tables deterministically before synthesizing Chartered Accountant insights.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {quickPrompts.map((p) => (
          <button
            key={p}
            onClick={() => handleAsk(p)}
            disabled={asking}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
          >
            {p}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-col min-h-[420px]">
        <div className="flex-1 p-6 space-y-5 overflow-y-auto max-h-[520px]">
          {history.length === 0 && (
            <div className="text-center py-12 text-sm text-slate-500">
              <Bot className="w-8 h-8 text-blue-700 dark:text-blue-400 mx-auto mb-3" />
              Ask any question about your bank inflows, expenses, Trial Balance, GST liability, or unreconciled items.
            </div>
          )}

          {history.map((msg) => {
            let meta: any = null;
            if (msg.structured_data_json) {
              try { meta = JSON.parse(msg.structured_data_json); } catch {}
            }
            return (
              <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-xl px-4 py-3 text-sm ${
                    msg.role === 'user'
                      ? 'bg-blue-700 text-white'
                      : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {meta?.amountHighlight && (
                    <p className="font-mono text-base font-bold text-blue-700 dark:text-blue-400 mb-1.5 tabular-nums">
                      {meta.amountHighlight}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  {meta && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                      <p><strong>Period:</strong> {meta.reportingPeriod}</p>
                      <p><strong>Calculation Basis:</strong> {meta.calculationBasis}</p>
                      {meta.completenessWarning && (
                        <p className="text-amber-700 dark:text-amber-400"><strong>Note:</strong> {meta.completenessWarning}</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {asking && <div className="text-xs text-slate-500">Running SQL ledger queries & analyzing...</div>}
        </div>

        {aiError && (
          <div className="mx-6 mb-3 p-3 rounded-lg bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {aiError}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask FinPilot AI Accountant (e.g. 'What is my net profit this month?')"
            className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <button
            type="submit"
            disabled={asking || !question.trim()}
            className="px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" /> Ask
          </button>
        </form>
      </div>
    </div>
  );
};
