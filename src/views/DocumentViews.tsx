import React, { useEffect, useRef, useState } from 'react';
import {
  UploadCloud,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Trash2,
  Eye,
  Download,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatBytes, formatMoney, type AppView, type Organization } from '../types.ts';

interface DocumentViewsProps {
  org: Organization;
  view: 'upload_center' | 'processing_center' | 'document_library' | 'extracted_review';
  onNavigate: (view: AppView) => void;
  onDataChanged: () => void;
}

export const DocumentViews: React.FC<DocumentViewsProps> = ({
  org,
  view,
  onNavigate,
  onDataChanged,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [docs, setDocs] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [docDetail, setDocDetail] = useState<{ document: any; transactions: any[] } | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [docPassword, setDocPassword] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState<any[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const loadDocs = async () => {
    setLoading(true);
    try {
      const [dRes, coaRes] = await Promise.all([
        apiRequest(`/api/workspaces/${org.id}/documents`),
        apiRequest(`/api/workspaces/${org.id}/chart-of-accounts`),
      ]);
      const list = dRes.documents || [];
      setDocs(list);
      setAccounts(coaRes.accounts || []);
      if (!selectedDocId && list.length > 0) {
        const reviewDoc = list.find((x: any) => x.status === 'needs_review') || list[0];
        setSelectedDocId(reviewDoc.id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDocs();
  }, [org.id, view]);

  useEffect(() => {
    if (view === 'extracted_review' && selectedDocId) {
      apiRequest(`/api/workspaces/${org.id}/documents/${selectedDocId}`)
        .then(setDocDetail)
        .catch(() => setDocDetail(null));
    }
  }, [view, selectedDocId, org.id]);

  const handleUpload = async () => {
    if (selectedFiles.length === 0) return;
    setUploading(true);
    setError(null);
    setUploadResult(null);
    try {
      const fd = new FormData();
      selectedFiles.forEach((f) => fd.append('files', f));
      if (docPassword) fd.append('password', docPassword);
      const res = await apiRequest(`/api/workspaces/${org.id}/documents/upload`, {
        method: 'POST',
        body: fd,
      });
      setUploadResult(res.processed || []);
      setSelectedFiles([]);
      setDocPassword('');
      await loadDocs();
      onDataChanged();
    } catch (err: any) {
      setError(err.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleApproveTransaction = async (txnId: string) => {
    await apiRequest(`/api/workspaces/${org.id}/transactions/${txnId}/approve`, { method: 'POST' });
    if (selectedDocId) {
      const updated = await apiRequest(`/api/workspaces/${org.id}/documents/${selectedDocId}`);
      setDocDetail(updated);
    }
    await loadDocs();
    onDataChanged();
  };

  const handleApproveAllDoc = async (docId: string) => {
    await apiRequest(`/api/workspaces/${org.id}/documents/${docId}/approve-all`, { method: 'POST' });
    const updated = await apiRequest(`/api/workspaces/${org.id}/documents/${docId}`);
    setDocDetail(updated);
    await loadDocs();
    onDataChanged();
  };

  const handleUpdateTxnAccount = async (txnId: string, field: 'debitAccountId' | 'creditAccountId', value: string) => {
    await apiRequest(`/api/workspaces/${org.id}/transactions/${txnId}`, {
      method: 'PUT',
      body: JSON.stringify({ [field]: value }),
    });
    if (selectedDocId) {
      const updated = await apiRequest(`/api/workspaces/${org.id}/documents/${selectedDocId}`);
      setDocDetail(updated);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    setError(null);
    try {
      await apiRequest(`/api/workspaces/${org.id}/documents/${docId}`, { method: 'DELETE' });
      await loadDocs();
      onDataChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (view === 'upload_center') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Universal Document Upload Engine
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Upload multiple document types in one batch. Actual file types are verified by binary signature, not filename extension.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  setSelectedFiles((prev) => [...prev, ...Array.from(e.target.files!)]);
                }
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                if (e.dataTransfer.files) {
                  setSelectedFiles((prev) => [...prev, ...Array.from(e.dataTransfer.files)]);
                }
              }}
              className="w-full border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-600 rounded-xl p-10 text-center bg-slate-50/70 dark:bg-slate-900/40 transition-colors cursor-pointer"
            >
              <UploadCloud className="w-9 h-9 text-blue-700 dark:text-blue-400 mx-auto mb-3" />
              <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Drag & drop financial files or ZIP archives here
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-lg mx-auto">
                PDF, DOC, DOCX, RTF, TXT, ODT, CSV, XLS, XLSX, ODS, JPG, PNG, TIFF, BMP, WEBP, JSON, XML, HTML, MT940, OFX, QFX, CAMT.053, CAMT.054, QIF, Tally XML, ZIP
              </p>
            </button>

            {selectedFiles.length > 0 && (
              <div className="mt-6 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Queued Files ({selectedFiles.length})
                  </p>
                  <button
                    onClick={() => setSelectedFiles([])}
                    className="text-xs text-slate-500 hover:text-red-600 cursor-pointer"
                  >
                    Clear All
                  </button>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {selectedFiles.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="px-4 py-2.5 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="font-medium text-slate-900 dark:text-white truncate">{f.name}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-slate-500">{formatBytes(f.size)}</span>
                        <button
                          onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2">
                  <div className="flex-1 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="password"
                      value={docPassword}
                      onChange={(e) => setDocPassword(e.target.value)}
                      placeholder="Optional PDF password (never stored)"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <button
                    onClick={handleUpload}
                    disabled={uploading}
                    className="px-6 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    {uploading ? 'Detecting & Extracting...' : `Process ${selectedFiles.length} File(s)`}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="mt-4 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {uploadResult && (
              <div className="mt-6 rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white">Ingestion Results</p>
                  <button
                    onClick={() => onNavigate('extracted_review')}
                    className="text-xs font-semibold text-blue-700 dark:text-blue-400 cursor-pointer"
                  >
                    Review Extracted Records →
                  </button>
                </div>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {uploadResult.map((r) => (
                    <div key={r.id} className="py-2 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium text-slate-900 dark:text-white">{r.filename}</p>
                        <p className="text-slate-500 dark:text-slate-400">{r.message}</p>
                      </div>
                      <span className="font-mono text-slate-600 dark:text-slate-300 shrink-0">
                        {r.format} · {r.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-5">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2">
                Supported Formats Matrix
              </h3>
              <div className="text-xs text-slate-600 dark:text-slate-400 space-y-2.5">
                <p><strong className="text-slate-900 dark:text-slate-200">Documents:</strong> PDF, DOC, DOCX, RTF, TXT, ODT, PPTX</p>
                <p><strong className="text-slate-900 dark:text-slate-200">Spreadsheets:</strong> CSV, XLS, XLSX, ODS</p>
                <p><strong className="text-slate-900 dark:text-slate-200">Scanned Images:</strong> JPG, JPEG, PNG, TIFF, BMP, WEBP</p>
                <p><strong className="text-slate-900 dark:text-slate-200">Banking & ERP:</strong> MT940, OFX, QFX, CAMT.053, CAMT.054, QIF, JSON, XML, HTML, Tally XML</p>
                <p><strong className="text-slate-900 dark:text-slate-200">Archives:</strong> ZIP (safe decompression, max 50 files / 50MB)</p>
              </div>
            </div>
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <p className="font-semibold text-slate-800 dark:text-slate-200 mb-1">Download Sample Test Files</p>
              <div className="flex flex-col gap-1.5 mt-2">
                <a href="/api/samples/hdfc-csv" download className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-400 hover:underline">
                  <Download className="w-3.5 h-3.5" /> HDFC_Bank_Statement_Sample.csv
                </a>
                <a href="/api/samples/mt940" download className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-400 hover:underline">
                  <Download className="w-3.5 h-3.5" /> SWIFT_Sample.mt940
                </a>
                <a href="/api/samples/camt053" download className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-400 hover:underline">
                  <Download className="w-3.5 h-3.5" /> ISO20022_CAMT053_Sample.xml
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'processing_center' || view === 'document_library') {
    const filtered = docs.filter((d) =>
      d.filename.toLowerCase().includes(searchQuery.toLowerCase()) ||
      String(d.doc_category).toLowerCase().includes(searchQuery.toLowerCase())
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              {view === 'processing_center' ? 'Document Processing Center' : 'Document Library & Lineage'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Persistent extraction state, SHA-256 checksums, balance verification status, and unsupported format diagnostics.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search filename or category..."
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <button
              onClick={loadDocs}
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          {loading ? (
            <div className="p-8 text-xs text-slate-500">Loading document records...</div>
          ) : filtered.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No documents uploaded yet. Visit the Universal Upload Center to ingest financial files.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                    <th className="py-3 px-4">Document & SHA-256</th>
                    <th className="py-3 px-4">Detected Type</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4 text-right">Rows</th>
                    <th className="py-3 px-4">Validation / Stage</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filtered.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900 dark:text-white">{d.filename}</p>
                        <p className="font-mono text-[11px] text-slate-500 mt-0.5">
                          {formatBytes(d.file_size)} · {d.sha256_hash?.slice(0, 12)}
                        </p>
                        {d.error_message && (
                          <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">{d.error_message}</p>
                        )}
                        {d.conversion_suggestion && (
                          <p className="text-[11px] text-slate-500 mt-0.5">Tip: {d.conversion_suggestion}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                        {d.detected_format}
                      </td>
                      <td className="py-3 px-4 capitalize text-slate-700 dark:text-slate-300">
                        {String(d.doc_category).replace(/_/g, ' ')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {d.transaction_count}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5">
                          {d.status === 'approved' || d.balance_validated ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          )}
                          <span className="capitalize font-medium text-slate-800 dark:text-slate-200">
                            {d.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        {d.job_message && (
                          <p className="text-[11px] text-slate-500 mt-0.5">{d.job_message}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          onClick={() => {
                            setSelectedDocId(d.id);
                            onNavigate('extracted_review');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Inspect</span>
                        </button>
                        <button
                          onClick={() => handleDeleteDoc(d.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          title="Delete Document"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // EXTRACTED DATA REVIEW
  const doc = docDetail?.document;
  const txns = docDetail?.transactions || [];
  let summaryParsed: any = {};
  try {
    summaryParsed = doc?.extracted_summary_json ? JSON.parse(doc.extracted_summary_json) : {};
  } catch {
    summaryParsed = {};
  }
  const validation = summaryParsed?.validation;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Extracted Data & Ledger Posting Review
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Verify statement balances, adjust Debit/Credit ledger mappings, and post approved vouchers to the double-entry General Ledger.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <select
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 max-w-xs"
          >
            {docs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.filename} ({d.pending_count} pending)
              </option>
            ))}
          </select>

          {doc && txns.some((t) => t.approval_status === 'pending') && (
            <button
              onClick={() => handleApproveAllDoc(doc.id)}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Approve & Post All Pending
            </button>
          )}
        </div>
      </div>

      {doc && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 grid grid-cols-2 md:grid-cols-5 gap-4 text-xs">
          <div>
            <p className="text-slate-500">Category</p>
            <p className="font-semibold text-slate-900 dark:text-white mt-1 capitalize">
              {String(doc.doc_category).replace(/_/g, ' ')}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Period</p>
            <p className="font-mono font-semibold text-slate-900 dark:text-white mt-1">
              {doc.period_start || '—'} to {doc.period_end || '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Opening Balance</p>
            <p className="font-mono font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">
              {doc.opening_balance !== null && doc.opening_balance !== undefined
                ? formatMoney(doc.opening_balance, org.currency)
                : '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Closing Balance</p>
            <p className="font-mono font-semibold text-slate-900 dark:text-white mt-1 tabular-nums">
              {doc.closing_balance !== null && doc.closing_balance !== undefined
                ? formatMoney(doc.closing_balance, org.currency)
                : '—'}
            </p>
          </div>
          <div>
            <p className="text-slate-500">Balance Equation Check</p>
            <p
              className={`font-semibold mt-1 ${
                doc.balance_validated ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {doc.balance_validated
                ? 'Verified (Open + Cr - Dr = Close)'
                : validation?.issues?.[0] || 'Check Extracted Totals'}
            </p>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        {txns.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No transactions extracted for this document yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 text-left">
                  <th className="py-3 px-3">Date & Ref</th>
                  <th className="py-3 px-3">Description</th>
                  <th className="py-3 px-3">Debit Account</th>
                  <th className="py-3 px-3">Credit Account</th>
                  <th className="py-3 px-3 text-right">Debit</th>
                  <th className="py-3 px-3 text-right">Credit</th>
                  <th className="py-3 px-3 text-right">Conf.</th>
                  <th className="py-3 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {txns.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      <div>{t.txn_date}</div>
                      <div className="text-[10px] text-slate-400">{t.source_ref}</div>
                    </td>
                    <td className="py-2.5 px-3 max-w-[240px]">
                      <div className="font-medium text-slate-900 dark:text-white truncate">{t.description}</div>
                      <div className="text-[11px] text-slate-500">
                        {t.txn_type} · {t.category}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        disabled={t.approval_status === 'approved'}
                        value={t.debit_account_id || ''}
                        onChange={(e) => handleUpdateTxnAccount(t.id, 'debitAccountId', e.target.value)}
                        className="px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 max-w-[165px]"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        disabled={t.approval_status === 'approved'}
                        value={t.credit_account_id || ''}
                        onChange={(e) => handleUpdateTxnAccount(t.id, 'creditAccountId', e.target.value)}
                        className="px-2 py-1 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 max-w-[165px]"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {t.debit_amount > 0 ? t.debit_amount.toFixed(2) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {t.credit_amount > 0 ? t.credit_amount.toFixed(2) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {Math.round((t.confidence_score || 0) * 100)}%
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {t.approval_status === 'approved' ? (
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Posted</span>
                      ) : (
                        <button
                          onClick={() => handleApproveTransaction(t.id)}
                          className="px-2.5 py-1 rounded bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Approve & Post
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
