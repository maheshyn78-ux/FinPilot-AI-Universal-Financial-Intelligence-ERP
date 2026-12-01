import test from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import * as XLSX from 'xlsx';
import { initDatabase, db, seedChartOfAccounts } from '../server/db.ts';
import { detectActualFileType, extractZipSafely } from '../server/fileDetector.ts';
import {
  parseSpreadsheetBuffer,
  parseMt940,
  parseOfx,
  parseCamtXml,
  parseQif,
  parseBankStatementText,
} from '../server/parsers.ts';
import { formatGeminiError } from '../server/aiEngine.ts';
import {
  validateBankStatementBalances,
  postJournalEntry,
  reverseJournalEntry,
  approveAndPostTransaction,
  generateFinancialStatements,
  getGstAndTaxSummary,
} from '../server/accountingEngine.ts';
import {
  generatePdfReport,
  generateExcelWorkbook,
  generateCsvReport,
  generateTallyXml,
  generateFullReportZipBundle,
} from '../server/reportGenerator.ts';
import {
  buildSampleBankCsv,
  buildSampleMt940,
  buildSampleCamt053,
  seedRealisticSampleWorkspace,
} from '../server/sampleGenerator.ts';
import { hashPassword, verifyPassword, signToken, verifyToken } from '../server/auth.ts';
import { processUploadedFile } from '../server/ingestionPipeline.ts';

initDatabase();

test('File Detector: detects disguised executable renamed as .pdf and empty files', async () => {
  const exeBuf = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]); // MZ header
  const exeRes = await detectActualFileType(exeBuf, 'fake_statement.pdf');
  assert.equal(exeRes.supported, false);
  assert.equal(exeRes.format, 'EXECUTABLE_BINARY');
  assert.ok(exeRes.conversionSuggestion);

  const emptyRes = await detectActualFileType(Buffer.alloc(0), 'empty.csv');
  assert.equal(emptyRes.supported, false);
  assert.equal(emptyRes.format, 'EMPTY');
});

test('File Detector: detects encrypted PDF, CSV, MT940, OFX, CAMT.053, and safe ZIP', async () => {
  const encPdf = Buffer.from('%PDF-1.7\n1 0 obj << /Encrypt 2 0 R >> endobj', 'latin1');
  const pdfRes = await detectActualFileType(encPdf, 'protected.pdf');
  assert.equal(pdfRes.format, 'PDF');
  assert.equal(pdfRes.isPasswordProtected, true);

  const mtRes = await detectActualFileType(Buffer.from(buildSampleMt940(), 'utf8'), 'stmt.txt');
  assert.equal(mtRes.format, 'MT940');
  assert.equal(mtRes.supported, true);

  const camtRes = await detectActualFileType(Buffer.from(buildSampleCamt053(), 'utf8'), 'bank.xml');
  assert.equal(camtRes.format, 'CAMT.053');
  assert.equal(camtRes.supported, true);

  const zip = new AdmZip();
  zip.addFile('statement.csv', Buffer.from(buildSampleBankCsv(), 'utf8'));
  const zipRes = await detectActualFileType(zip.toBuffer(), 'bundle.zip');
  assert.equal(zipRes.isArchive, true);
  const extracted = extractZipSafely(zip.toBuffer());
  assert.equal(extracted.length, 1);
  assert.equal(extracted[0].filename, 'statement.csv');
});

test('Parsers & Balance Validator: CSV, XLSX, MT940, OFX, CAMT.053, QIF', () => {
  const csvBuf = Buffer.from(buildSampleBankCsv(), 'utf8');
  const csvParsed = parseSpreadsheetBuffer(csvBuf, 'HDFC_Oct_2026_Statement.csv').extracted;
  assert.equal(csvParsed.transactions.length, 13);
  const valOk = validateBankStatementBalances({
    openingBalance: csvParsed.openingBalance,
    closingBalance: csvParsed.closingBalance,
    transactions: csvParsed.transactions,
  });
  assert.equal(valOk.isValid, true);
  assert.equal(valOk.discrepancy, 0);

  // Balance mismatch detection
  const valBad = validateBankStatementBalances({
    openingBalance: 1000,
    closingBalance: 99999,
    transactions: csvParsed.transactions,
  });
  assert.equal(valBad.isValid, false);
  assert.ok(Math.abs(valBad.discrepancy) > 0);

  // Excel XLSX roundtrip
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Date', 'Narration', 'Debit', 'Credit', 'Balance'],
    ['2026-10-01', 'Customer Receipt', '', '50000', '50000'],
    ['2026-10-02', 'ATM Cash Withdrawal', '5000', '', '45000'],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const xlsxParsed = parseSpreadsheetBuffer(xlsxBuf, 'bank.xlsx').extracted;
  assert.equal(xlsxParsed.transactions.length, 2);
  assert.equal(xlsxParsed.transactions[1].txnType, 'ATM_WITHDRAWAL');

  // MT940
  const mt = parseMt940(buildSampleMt940());
  assert.equal(mt.transactions.length, 3);
  assert.equal(mt.openingBalance, 50000);
  assert.equal(mt.closingBalance, 58265);

  // CAMT.053
  const camt = parseCamtXml(buildSampleCamt053());
  assert.equal(camt.transactions.length, 2);
  assert.equal(camt.openingBalance, 18000);
  assert.equal(camt.closingBalance, 24150);

  // OFX
  const ofx = parseOfx(`OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261005<TRNAMT>1200.00<FITID>F1<NAME>Acme</STMTTRN></BANKMSGSRSV1><LEDGERBAL><BALAMT>5200.00</LEDGERBAL></OFX>`);
  assert.equal(ofx.transactions.length, 1);
  assert.equal(ofx.transactions[0].creditAmount, 1200);

  // QIF
  const qif = parseQif(`!Type:Bank\nD10/05/2026\nT-250.00\nPOffice Depot\n^`);
  assert.equal(qif.transactions.length, 1);
  assert.equal(qif.transactions[0].debitAmount, 250);
});

test('Double-Entry Accounting Engine, GST, Reversals & Report Generators (PDF/XLSX/Tally XML/ZIP)', async () => {
  const uid = `usr_test_${Date.now()}`;
  const oid = `org_test_${Date.now()}`;

  db.prepare(`INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, 'Test CA', ?)`).run(
    uid,
    `${uid}@test.local`,
    hashPassword('Secret#123')
  );
  db.prepare(`INSERT INTO organizations (id, owner_id, name, workspace_type, gstin, currency) VALUES (?, ?, 'Test Org Pvt Ltd', 'business', '29AABCT1111F1Z1', 'INR')`).run(
    oid,
    uid
  );
  db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run(`m_${oid}`, oid, uid);
  seedChartOfAccounts(oid);

  // Verify imbalanced journal entry is rejected
  assert.throws(() => {
    postJournalEntry({
      orgId: oid,
      userId: uid,
      entryDate: '2026-10-10',
      narration: 'Bad unbalanced test',
      lines: [
        { accountId: `${oid}_1020`, debitAmount: 1000, creditAmount: 0 },
        { accountId: `${oid}_4010`, debitAmount: 0, creditAmount: 900 },
      ],
    });
  }, /imbalance/i);

  // Seed realistic sample workspace and verify Trial Balance & Balance Sheet
  const seeded = seedRealisticSampleWorkspace(oid, uid);
  assert.ok(seeded.transactionsCreated > 0);
  assert.ok(seeded.journalEntriesPosted > 0);

  // Approve remaining pending txns
  const pending = db.prepare(`SELECT id FROM transactions WHERE org_id = ? AND approval_status = 'pending'`).all(oid) as Array<{ id: string }>;
  for (const p of pending) {
    approveAndPostTransaction(oid, uid, p.id);
  }

  const stmts = generateFinancialStatements(oid);
  assert.equal(stmts.trialBalance.isBalanced, true);
  assert.equal(stmts.balanceSheet.isBalanced, true);
  assert.ok(stmts.profitAndLoss.grossRevenue > 0);

  // Reversal test
  const anyJe = db.prepare(`SELECT id FROM journal_entries WHERE org_id = ? AND status = 'posted' LIMIT 1`).get(oid) as { id: string };
  const revId = reverseJournalEntry(oid, uid, anyJe.id, 'Audit correction');
  assert.ok(revId);
  const afterRev = generateFinancialStatements(oid);
  assert.equal(afterRev.trialBalance.isBalanced, true);
  assert.equal(afterRev.balanceSheet.isBalanced, true);

  // GST check
  const gst = getGstAndTaxSummary(oid);
  assert.ok(gst.gstr3b.outputTax > 0);
  assert.ok(gst.gstr3b.eligibleItc > 0);
  assert.ok(gst.tds.totalTds > 0);

  // Report Generation checks
  const pdfBuf = await generatePdfReport(oid, 'full_suite');
  assert.equal(pdfBuf.subarray(0, 5).toString('ascii'), '%PDF-');

  const xlsxBuf = generateExcelWorkbook(oid);
  const wbRead = XLSX.read(xlsxBuf, { type: 'buffer' });
  assert.ok(wbRead.SheetNames.includes('Profit & Loss'));
  assert.ok(wbRead.SheetNames.includes('Balance Sheet'));
  assert.ok(wbRead.SheetNames.includes('Trial Balance'));

  const csvOut = generateCsvReport(oid, 'transactions');
  assert.ok(csvOut.includes('Date,Description'));

  const tallyXml = generateTallyXml(oid);
  assert.ok(tallyXml.includes('<TALLYMESSAGE'));
  assert.ok(tallyXml.includes('<VOUCHER'));

  const zipBuf = await generateFullReportZipBundle(oid);
  const zip = new AdmZip(zipBuf);
  assert.ok(zip.getEntries().length >= 6);

  // Auth password & token roundtrip
  assert.equal(verifyPassword('Secret#123', hashPassword('Secret#123')), true);
  const tok = signToken({ userId: uid, email: `${uid}@test.local`, role: 'admin' });
  const verified = verifyToken(tok);
  assert.equal(verified?.userId, uid);

  // Cleanup test org
  db.prepare('DELETE FROM users WHERE id = ?').run(uid);
});

test('Real Bank Statement Upload Auto-Posting: computes P&L, Balance Sheet, Trial Balance immediately', async () => {
  const uid = `usr_auto_${Date.now()}`;
  const oid = `org_auto_${Date.now()}`;

  db.prepare(`INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, 'Auto Test', ?)`).run(
    uid,
    `${uid}@test.local`,
    hashPassword('Secret#123')
  );
  db.prepare(`INSERT INTO organizations (id, owner_id, name, workspace_type, currency) VALUES (?, ?, 'Auto Biz', 'business', 'INR')`).run(
    oid,
    uid
  );
  db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run(`m_${oid}`, oid, uid);
  seedChartOfAccounts(oid);

  // Real-world bank statement with 10 metadata rows and Withdrawal Amt. / Deposit Amt. headers
  const realCsv = [
    'ICICI Bank Corporate Statement',
    'Account Number: XXXX8812',
    'Currency: INR',
    'Opening Balance: 100000.00',
    '',
    '',
    'Txn Date,Value Dt,Particulars,Chq./Ref.No.,Withdrawal Amt.,Deposit Amt.,Closing Balance',
    '01/11/2026,01/11/2026,NEFT-CR-ACME CLIENT PAYMENT,UTR1001,,75000.00,175000.00',
    '03/11/2026,03/11/2026,RENT OFFICE NOVEMBER,CHQ221,20000.00,,155000.00',
    '05/11/2026,05/11/2026,ATM CASH WITHDRAWAL,ATM88,5000.00,,150000.00',
    '10/11/2026,10/11/2026,AWS CLOUD SERVICES,CARD90,4500.00,,145500.00',
  ].join('\n');

  const res = await processUploadedFile({
    orgId: oid,
    userId: uid,
    filename: 'real_icici_nov.csv',
    buffer: Buffer.from(realCsv, 'utf8'),
    autoPost: true,
  });

  assert.equal(res.summary[0].status, 'approved');
  assert.equal(res.summary[0].transactionCount, 4);
  assert.equal(res.summary[0].postedCount, 4);
  assert.equal(res.summary[0].balanceValidated, true);

  const stmts = generateFinancialStatements(oid);
  assert.equal(stmts.trialBalance.isBalanced, true);
  assert.equal(stmts.balanceSheet.isBalanced, true);
  assert.equal(stmts.profitAndLoss.grossRevenue, 75000);
  // ATM withdrawal (5000) is contra, so only Rent (20000) + AWS (4500) = 24500 expense
  assert.equal(stmts.profitAndLoss.totalOperatingExpenses, 24500);
  assert.equal(stmts.profitAndLoss.netProfit, 50500);

  db.prepare('DELETE FROM users WHERE id = ?').run(uid);
});

test('Resilience: formats 503 UNAVAILABLE cleanly and parses digital PDF bank statement text', () => {
  const raw503 = new Error(
    '{"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}'
  );
  const formatted = formatGeminiError(raw503);
  assert.ok(!formatted.includes('{"error"'));
  assert.match(formatted, /503|high demand|retry/i);

  const pdfSampleText = [
    'HDFC BANK LIMITED',
    'Account No: XXXX9910',
    'Opening Balance: 10,000.00',
    '01/11/2026 NEFT-CR-SALARY NOV 25,000.00 35,000.00',
    '04/11/2026 UPI/RENT PAYMENT 12,000.00 23,000.00',
    '06/11/2026 ATM CASH WDL 2,000.00 21,000.00',
  ].join('\n');

  const parsed = parseBankStatementText(pdfSampleText, 'BS.pdf');
  assert.ok(parsed);
  assert.equal(parsed!.transactions.length, 3);
  assert.equal(parsed!.transactions[0].creditAmount, 25000);
  assert.equal(parsed!.transactions[1].debitAmount, 12000);
  assert.equal(parsed!.transactions[2].txnType, 'ATM_WITHDRAWAL');
  assert.equal(parsed!.closingBalance, 21000);
});
