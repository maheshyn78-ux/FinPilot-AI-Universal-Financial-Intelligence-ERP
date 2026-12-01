import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { db, logAudit } from './db.ts';
import { detectActualFileType, extractZipSafely } from './fileDetector.ts';
import {
  parseSpreadsheetBuffer,
  parseMt940,
  parseOfx,
  parseCamtXml,
  parseQif,
  extractPlainTextFromDocument,
  extractPdfText,
  parseBankStatementText,
  inferTransactionClassification,
  normalizeDate,
  normalizeNumber,
} from './parsers.ts';
import {
  extractFinancialDocumentWithAI,
  enrichTransactionsBatchWithAI,
  formatGeminiError,
} from './aiEngine.ts';
import { validateBankStatementBalances, approveAndPostTransaction } from './accountingEngine.ts';
import type { ExtractedDocumentData } from './types.ts';

const uploadStorageDir = path.resolve(process.cwd(), 'data', 'uploads');
if (!fs.existsSync(uploadStorageDir)) {
  fs.mkdirSync(uploadStorageDir, { recursive: true });
}

function updateJob(docId: string, orgId: string, stage: string, progress: number, status: string, message: string) {
  db.prepare(`UPDATE documents SET status = ?, progress = ? WHERE id = ?`).run(status, progress, docId);
  const existing = db.prepare('SELECT id FROM document_jobs WHERE document_id = ?').get(docId) as { id: string } | undefined;
  if (existing) {
    db.prepare(`
      UPDATE document_jobs SET stage = ?, progress = ?, status = ?, message = ?, updated_at = datetime('now') WHERE document_id = ?
    `).run(stage, progress, status, message, docId);
  } else {
    db.prepare(`
      INSERT INTO document_jobs (id, document_id, org_id, stage, progress, status, message)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(`job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, docId, orgId, stage, progress, status, message);
  }
}

export async function processUploadedFile(params: {
  orgId: string;
  userId: string;
  filename: string;
  buffer: Buffer;
  parentArchiveId?: string;
  password?: string;
  autoPost?: boolean;
}): Promise<{
  documentIds: string[];
  summary: Array<{
    id: string;
    filename: string;
    format: string;
    status: string;
    message?: string;
    category?: string;
    bankName?: string;
    currency?: string;
    periodStart?: string;
    periodEnd?: string;
    openingBalance?: number | null;
    closingBalance?: number | null;
    totalCredits?: number;
    totalDebits?: number;
    transactionCount?: number;
    postedCount?: number;
    pendingCount?: number;
    balanceValidated?: boolean;
    validationIssues?: string[];
  }>;
}> {
  const detected = await detectActualFileType(params.buffer, params.filename);

  // Handle ZIP archive safely by unpacking and processing inner files
  if (detected.isArchive && detected.format === 'ZIP') {
    const archiveDocId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    db.prepare(`
      INSERT INTO documents (id, org_id, user_id, filename, original_extension, detected_mime, detected_format, file_size, sha256_hash, doc_category, status, progress, extracted_summary_json)
      VALUES (?, ?, ?, ?, 'zip', ?, 'ZIP', ?, ?, 'other', 'processing', 20, ?)
    `).run(
      archiveDocId,
      params.orgId,
      params.userId,
      params.filename,
      detected.mime,
      params.buffer.length,
      detected.sha256,
      JSON.stringify({ note: 'Archive container' })
    );

    try {
      const entries = extractZipSafely(params.buffer);
      const childIds: string[] = [];
      const summary: Array<any> = [];

      for (const entry of entries) {
        const res = await processUploadedFile({
          orgId: params.orgId,
          userId: params.userId,
          filename: entry.filename,
          buffer: entry.buffer,
          parentArchiveId: archiveDocId,
          autoPost: params.autoPost,
        });
        childIds.push(...res.documentIds);
        summary.push(...res.summary);
      }

      updateJob(archiveDocId, params.orgId, 'archive_unpacked', 100, 'approved', `Unpacked ${entries.length} file(s) from archive.`);
      logAudit(params.orgId, params.userId, 'PROCESS_ZIP_ARCHIVE', 'document', archiveDocId, {
        filename: params.filename,
        extractedCount: entries.length,
      });

      return { documentIds: [archiveDocId, ...childIds], summary };
    } catch (err: any) {
      db.prepare(`UPDATE documents SET status = 'failed', error_message = ?, progress = 100 WHERE id = ?`).run(
        err.message || 'Archive security validation failed.',
        archiveDocId
      );
      return {
        documentIds: [archiveDocId],
        summary: [{ id: archiveDocId, filename: params.filename, format: 'ZIP', status: 'failed', message: err.message }],
      };
    }
  }

  const docId = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const ext = path.extname(params.filename).toLowerCase().replace('.', '');

  // Persist raw file securely with confined path
  const safeStoredName = `${docId}_${crypto.randomBytes(4).toString('hex')}.${ext || 'bin'}`;
  const resolvedDest = path.resolve(uploadStorageDir, safeStoredName);
  if (!resolvedDest.startsWith(uploadStorageDir + path.sep)) {
    throw new Error('Unsafe storage path detected.');
  }
  fs.writeFileSync(resolvedDest, params.buffer);

  db.prepare(`
    INSERT INTO documents (id, org_id, user_id, filename, original_extension, detected_mime, detected_format, file_size, sha256_hash, doc_category, status, progress, parent_archive_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'other', 'queued', 10, ?)
  `).run(
    docId,
    params.orgId,
    params.userId,
    params.filename,
    ext,
    detected.mime,
    detected.format,
    params.buffer.length,
    detected.sha256,
    params.parentArchiveId || null
  );

  // Unsupported format handling (never silently ignore!)
  if (!detected.supported) {
    db.prepare(`
      UPDATE documents
      SET doc_category = 'unsupported', status = 'unsupported', progress = 100, error_message = ?, conversion_suggestion = ?
      WHERE id = ?
    `).run(detected.reasonIfUnsupported, detected.conversionSuggestion, docId);
    updateJob(docId, params.orgId, 'format_rejected', 100, 'unsupported', detected.reasonIfUnsupported || 'Unsupported format');
    return {
      documentIds: [docId],
      summary: [{ id: docId, filename: params.filename, format: detected.format, status: 'unsupported', message: detected.reasonIfUnsupported }],
    };
  }

  // Encrypted PDF handling
  if (detected.isPasswordProtected && !params.password) {
    db.prepare(`
      UPDATE documents
      SET status = 'password_required', progress = 25, error_message = 'Document is password-protected. Please supply the decryption password to extract records.'
      WHERE id = ?
    `).run(docId);
    updateJob(docId, params.orgId, 'password_required', 25, 'password_required', 'Awaiting document password');
    return {
      documentIds: [docId],
      summary: [{ id: docId, filename: params.filename, format: detected.format, status: 'password_required', message: 'Password required' }],
    };
  }

  // Run extraction pipeline
  try {
    updateJob(docId, params.orgId, 'extracting', 35, 'processing', `Extracting data from ${detected.format} file...`);
    let extracted: ExtractedDocumentData | null = null;

    if (['CSV', 'XLS', 'XLSX', 'ODS'].includes(detected.format)) {
      const parsed = parseSpreadsheetBuffer(params.buffer, params.filename);
      extracted = parsed.extracted;

      // Enrich low-confidence rows with Gemini if API key is present
      const lowConf = extracted.transactions
        .map((t, idx) => ({ id: String(idx), description: t.description, debitAmount: t.debitAmount, creditAmount: t.creditAmount, conf: t.confidenceScore || 0.5 }))
        .filter((r) => r.conf < 0.85);

      if (lowConf.length > 0 && process.env.GEMINI_API_KEY) {
        try {
          updateJob(docId, params.orgId, 'ai_classification', 65, 'processing', 'AI classifying uncertain transactions...');
          const org = db.prepare('SELECT workspace_type FROM organizations WHERE id = ?').get(params.orgId) as any;
          const aiRes = await enrichTransactionsBatchWithAI(lowConf, org?.workspace_type || 'business');
          const aiMap = new Map(aiRes.map((r) => [r.id, r]));
          extracted.transactions = extracted.transactions.map((t, idx) => {
            const match = aiMap.get(String(idx));
            if (!match) return t;
            return {
              ...t,
              txnType: (match.txnType as any) || t.txnType,
              category: match.category || t.category,
              counterparty: match.counterparty || t.counterparty,
              confidenceScore: match.confidenceScore,
              suggestedDebitAccountCode: match.suggestedDebitAccountCode,
              suggestedCreditAccountCode: match.suggestedCreditAccountCode,
            };
          });
        } catch {
          // Keep deterministic extraction if AI rate limit occurs
        }
      }
    } else if (detected.format === 'MT940') {
      extracted = parseMt940(params.buffer.toString('utf8'));
    } else if (detected.format === 'OFX' || detected.format === 'QFX') {
      extracted = parseOfx(params.buffer.toString('utf8'));
    } else if (detected.format === 'CAMT.053' || detected.format === 'CAMT.054') {
      extracted = parseCamtXml(params.buffer.toString('utf8'));
    } else if (detected.format === 'QIF') {
      extracted = parseQif(params.buffer.toString('utf8'));
    } else if (detected.format === 'PDF') {
      updateJob(docId, params.orgId, 'ai_multimodal_ocr', 50, 'processing', 'Inspecting PDF pages & running financial extraction...');
      const pdfText = await extractPdfText(params.buffer);
      try {
        extracted = await extractFinancialDocumentWithAI({
          filename: params.filename,
          mimeType: detected.mime,
          buffer: params.buffer,
          extractedText: pdfText.trim().length > 80 ? pdfText : undefined,
        });
      } catch (aiErr: any) {
        // If digital PDF has selectable bank statement rows, fall back to deterministic text-table parsing
        const deterministicPdf = pdfText.trim().length > 40 ? parseBankStatementText(pdfText, params.filename) : null;
        if (deterministicPdf && deterministicPdf.transactions.length > 0) {
          extracted = deterministicPdf;
        } else {
          throw new Error(formatGeminiError(aiErr));
        }
      }
    } else if (['JPG', 'JPEG', 'PNG', 'TIFF', 'BMP', 'WEBP'].includes(detected.format)) {
      updateJob(docId, params.orgId, 'ai_multimodal_ocr', 55, 'processing', 'Running Gemini multimodal OCR & financial extraction...');
      extracted = await extractFinancialDocumentWithAI({
        filename: params.filename,
        mimeType: detected.mime,
        buffer: params.buffer,
      });
    } else {
      // DOCX, DOC, RTF, HTML, ODT, PPTX, TXT, JSON, XML, TALLY_XML
      const text = await extractPlainTextFromDocument(params.buffer, detected.format);
      if (detected.format === 'JSON') {
        try {
          const jsonObj = JSON.parse(text);
          if (Array.isArray(jsonObj.transactions)) {
            extracted = {
              category: jsonObj.category || 'bank_statement',
              confidence: 0.94,
              bankName: jsonObj.bankName,
              currency: jsonObj.currency || 'INR',
              openingBalance: jsonObj.openingBalance ?? null,
              closingBalance: jsonObj.closingBalance ?? null,
              transactions: jsonObj.transactions.map((t: any, i: number) => {
                const debit = Math.abs(normalizeNumber(t.debitAmount ?? t.debit ?? 0));
                const credit = Math.abs(normalizeNumber(t.creditAmount ?? t.credit ?? 0));
                const desc = String(t.description || t.narration || 'JSON Entry');
                const inf = inferTransactionClassification(desc, debit, credit);
                return {
                  sourceRef: `JSON:Index:${i}`,
                  txnDate: normalizeDate(t.txnDate || t.date),
                  description: desc,
                  originalDescription: desc,
                  referenceNo: t.referenceNo || t.ref,
                  debitAmount: debit,
                  creditAmount: credit,
                  runningBalance: t.runningBalance ?? null,
                  currency: jsonObj.currency || 'INR',
                  txnType: t.txnType || inf.txnType,
                  category: t.category || inf.category,
                  counterparty: t.counterparty || inf.counterparty,
                  counterpartyGstin: t.gstin,
                  cgstAmount: normalizeNumber(t.cgst),
                  sgstAmount: normalizeNumber(t.sgst),
                  igstAmount: normalizeNumber(t.igst),
                  tdsAmount: normalizeNumber(t.tds),
                  confidenceScore: 0.92,
                  suggestedDebitAccountCode: inf.debitAccountCode,
                  suggestedCreditAccountCode: inf.creditAccountCode,
                };
              }),
            };
          }
        } catch {
          // Fall through to AI extraction
        }
      }

      if (!extracted) {
        updateJob(docId, params.orgId, 'ai_extraction', 60, 'processing', 'AI classifying and extracting financial records...');
        extracted = await extractFinancialDocumentWithAI({
          filename: params.filename,
          mimeType: detected.mime,
          extractedText: text,
        });
      }
    }

    updateJob(docId, params.orgId, 'validating', 85, 'processing', 'Running balance equations & duplicate checks...');

    // Bank Balance Equation Validation
    const isBankDoc = ['bank_statement', 'savings_statement', 'current_statement', 'credit_card_statement', 'loan_statement'].includes(
      extracted.category
    );
    const validation = isBankDoc
      ? validateBankStatementBalances({
          openingBalance: extracted.openingBalance,
          closingBalance: extracted.closingBalance,
          transactions: extracted.transactions,
        })
      : { isValid: true, discrepancy: 0, issues: [] as string[] };

    // Link or create Bank Account if bank statement
    let bankAccountId: string | null = null;
    if (isBankDoc && extracted.bankName) {
      const masked = extracted.maskedAccountNumber || 'XXXX0000';
      const existingAcc = db
        .prepare('SELECT id FROM bank_accounts WHERE org_id = ? AND bank_name = ? AND masked_number = ?')
        .get(params.orgId, extracted.bankName, masked) as { id: string } | undefined;
      if (existingAcc) {
        bankAccountId = existingAcc.id;
        if (extracted.closingBalance !== null && extracted.closingBalance !== undefined) {
          db.prepare(`UPDATE bank_accounts SET current_balance = ?, last_validated_at = datetime('now') WHERE id = ?`).run(
            extracted.closingBalance,
            bankAccountId
          );
        }
      } else {
        bankAccountId = `ba_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        db.prepare(`
          INSERT INTO bank_accounts (id, org_id, bank_name, account_holder, masked_number, ifsc_or_swift, account_type, currency, opening_balance, current_balance, last_validated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
        `).run(
          bankAccountId,
          params.orgId,
          extracted.bankName,
          extracted.accountHolder || null,
          masked,
          extracted.ifscOrSwift || null,
          extracted.accountType || 'current',
          extracted.currency || 'INR',
          extracted.openingBalance || 0,
          extracted.closingBalance || 0
        );
      }
    }

    // Persist extracted transactions
    const insertTxn = db.prepare(`
      INSERT INTO transactions (
        id, org_id, document_id, bank_account_id, source_ref, txn_date, value_date,
        description, original_description, reference_no, txn_type, debit_amount, credit_amount,
        running_balance, currency, category, counterparty, counterparty_gstin,
        debit_account_id, credit_account_id, gst_rate, cgst_amount, sgst_amount, igst_amount,
        tds_section, tds_amount, confidence_score, validation_status, validation_notes, approval_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `);

    const duplicateCheckStmt = db.prepare(`
      SELECT id FROM transactions
      WHERE org_id = ? AND txn_date = ? AND debit_amount = ? AND credit_amount = ? AND lower(substr(description, 1, 30)) = ?
      LIMIT 1
    `);

    const insertedTxns: Array<{ id: string; valStatus: string; hasAmount: boolean }> = [];

    const tx = db.transaction(() => {
      for (const t of extracted!.transactions) {
        const dup = duplicateCheckStmt.get(
          params.orgId,
          t.txnDate,
          t.debitAmount,
          t.creditAmount,
          t.description.slice(0, 30).toLowerCase()
        );
        const valStatus = dup
          ? 'duplicate'
          : !validation.isValid
          ? 'warning'
          : (t.confidenceScore || 0) < 0.7
          ? 'warning'
          : 'valid';
        const valNotes = dup
          ? 'Potential duplicate of an existing transaction in this workspace.'
          : validation.issues[0] || null;

        const tid = `txn_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        insertTxn.run(
          tid,
          params.orgId,
          docId,
          bankAccountId,
          t.sourceRef,
          t.txnDate,
          t.valueDate || null,
          t.description,
          t.originalDescription,
          t.referenceNo || null,
          t.txnType || 'UNKNOWN',
          t.debitAmount,
          t.creditAmount,
          t.runningBalance ?? null,
          t.currency || extracted!.currency || 'INR',
          t.category || 'Uncategorized',
          t.counterparty || null,
          t.counterpartyGstin || null,
          `${params.orgId}_${t.suggestedDebitAccountCode || '6110'}`,
          `${params.orgId}_${t.suggestedCreditAccountCode || '1020'}`,
          t.gstRate || 0,
          t.cgstAmount || 0,
          t.sgstAmount || 0,
          t.igstAmount || 0,
          t.tdsSection || null,
          t.tdsAmount || 0,
          t.confidenceScore ?? 0.75,
          valStatus,
          valNotes
        );
        insertedTxns.push({
          id: tid,
          valStatus,
          hasAmount: (t.debitAmount || 0) > 0 || (t.creditAmount || 0) > 0,
        });
      }

      db.prepare(`
        UPDATE documents
        SET bank_account_id = ?, doc_category = ?, status = 'needs_review', progress = 95,
            extracted_summary_json = ?, period_start = ?, period_end = ?,
            opening_balance = ?, closing_balance = ?, balance_validated = ?, balance_discrepancy = ?
        WHERE id = ?
      `).run(
        bankAccountId,
        extracted!.category,
        JSON.stringify({ ...extracted, transactions: undefined, validation, transactionCount: extracted!.transactions.length }),
        extracted!.periodStart || null,
        extracted!.periodEnd || null,
        extracted!.openingBalance ?? null,
        extracted!.closingBalance ?? null,
        validation.isValid ? 1 : 0,
        validation.discrepancy || 0,
        docId
      );
    });
    tx();

    // Auto-post non-duplicate, non-zero extracted transactions to Double-Entry General Ledger
    // so Profit & Loss, Balance Sheet, Trial Balance, Cash Flow & GST update immediately upon upload.
    const shouldAutoPost = params.autoPost !== false;
    let postedCount = 0;
    if (shouldAutoPost) {
      for (const item of insertedTxns) {
        if (item.valStatus !== 'duplicate' && item.hasAmount) {
          try {
            approveAndPostTransaction(params.orgId, params.userId, item.id);
            postedCount++;
          } catch {
            // Keep pending if posting fails for an edge row
          }
        }
      }
    }

    const pendingCount = insertedTxns.length - postedCount;
    const finalStatus = insertedTxns.length > 0 && pendingCount === 0 ? 'approved' : 'needs_review';
    db.prepare(`UPDATE documents SET status = ?, progress = 100 WHERE id = ?`).run(finalStatus, docId);

    const totalCredits = Number(
      extracted.transactions.reduce((s, t) => s + (t.creditAmount || 0), 0).toFixed(2)
    );
    const totalDebits = Number(
      extracted.transactions.reduce((s, t) => s + (t.debitAmount || 0), 0).toFixed(2)
    );

    updateJob(
      docId,
      params.orgId,
      'completed',
      100,
      finalStatus,
      postedCount > 0
        ? `Extracted ${extracted.transactions.length} record(s) and auto-posted ${postedCount} double-entry journal(s).`
        : `Extracted ${extracted.transactions.length} record(s) from ${detected.format}. Ready for review.`
    );
    logAudit(params.orgId, params.userId, 'EXTRACT_DOCUMENT', 'document', docId, {
      filename: params.filename,
      format: detected.format,
      category: extracted.category,
      transactionsExtracted: extracted.transactions.length,
      transactionsAutoPosted: postedCount,
      balanceValidated: validation.isValid,
    });

    return {
      documentIds: [docId],
      summary: [
        {
          id: docId,
          filename: params.filename,
          format: detected.format,
          status: finalStatus,
          category: extracted.category,
          bankName: extracted.bankName,
          currency: extracted.currency || 'INR',
          periodStart: extracted.periodStart,
          periodEnd: extracted.periodEnd,
          openingBalance: extracted.openingBalance ?? null,
          closingBalance: extracted.closingBalance ?? null,
          totalCredits,
          totalDebits,
          transactionCount: extracted.transactions.length,
          postedCount,
          pendingCount,
          balanceValidated: validation.isValid,
          validationIssues: validation.issues,
          message: `Extracted ${extracted.transactions.length} transactions (${extracted.category.replace(/_/g, ' ')})${postedCount > 0 ? ` · Auto-posted ${postedCount} entries` : ''}`,
        },
      ],
    };
  } catch (err: any) {
    const msg = formatGeminiError(err) || 'Document extraction failed.';
    db.prepare(`UPDATE documents SET status = 'failed', error_message = ?, progress = 100 WHERE id = ?`).run(msg, docId);
    updateJob(docId, params.orgId, 'failed', 100, 'failed', msg);
    return {
      documentIds: [docId],
      summary: [{ id: docId, filename: params.filename, format: detected.format, status: 'failed', message: msg }],
    };
  }
}
