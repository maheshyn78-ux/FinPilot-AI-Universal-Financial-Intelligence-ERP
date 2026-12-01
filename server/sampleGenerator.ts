import { db, logAudit } from './db.ts';
import { parseSpreadsheetBuffer } from './parsers.ts';
import { validateBankStatementBalances, approveAndPostTransaction } from './accountingEngine.ts';
import crypto from 'crypto';

export function buildSampleBankCsv(): string {
  return [
    'Bank Name,HDFC Bank Ltd,,,',
    'Account Number,XXXX7842,,,',
    'Opening Balance,250000.00,,,',
    'Closing Balance,576620.00,,,',
    'Date,Narration,Reference No,Debit,Credit,Balance',
    '2026-10-02,NEFT/ACME RETAIL PVT LTD/INV-1041,UTR99182710,,185000.00,435000.00',
    '2026-10-05,UPI/RAJESH HARDWARE/SHOP PAYMENT,UPI66120981,,64500.00,499500.00',
    '2026-10-07,NEFT/SHARMA WHOLESALE SUPPLIERS,UTR99183455,92000.00,,407500.00',
    '2026-10-10,AWS CLOUD INDIA SERVICES,CARD881201,14800.00,,392700.00',
    '2026-10-12,ATM CASH WITHDRAWAL KORAMANGALA,ATM441902,15000.00,,377700.00',
    '2026-10-15,OFFICE RENT/PRESTIGE COMMERCIAL,NEFT771209,45000.00,,332700.00',
    '2026-10-18,SALARY PAYROLL OCTOBER BATCH,SAL102026,110000.00,,222700.00',
    '2026-10-21,RTGS/GLOBAL TECH CONSULTING/INV-1042,RTGS882910,,295000.00,517700.00',
    '2026-10-24,AIRTEL BUSINESS FIBER & TELECOM,UPI771290,4200.00,,513500.00',
    '2026-10-27,BANK CHARGES IMPS & SMS ALERT,CHG102026,380.00,,513120.00',
    '2026-10-29,INTERNAL TRANSFER TO SAVINGS ACCT,TRF990122,25000.00,,488120.00',
    '2026-10-30,BANK INTEREST CREDIT Q3,INTQ32026,,3500.00,491620.00',
    '2026-10-31,UPI/METRO DISTRIBUTORS/INV-1043,UPI889012,,85000.00,576620.00',
  ].join('\n');
}

export function buildSampleMt940(): string {
  return `:20:STMT20261031
:25:DE89370400440532013000
:28C:00042/001
:60F:C261001EUR50000,00
:61:2610051005C12500,00NTRFINV2041//REF9012
:86:PAYMENT RECEIVED FROM NORDIC LOGISTICS INV 2041
:61:2610121012D4200,00NTRFSUPP881//REF9044
:86:SUPPLIER SETTLEMENT CLOUD INFRASTRUCTURE GMBH
:61:2610201020D35,00NCHGBANKFEE//REF9088
:86:MONTHLY ACCOUNT MAINTENANCE FEE
:62F:C261031EUR58265,00
-`;
}

export function buildSampleCamt053(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <Stmt>
      <Id>STMT-2026-10</Id>
      <Acct>
        <Id><IBAN>DE89370400440532013000</IBAN></Id>
        <Ccy>EUR</Ccy>
      </Acct>
      <Bal>
        <Tp><CdOrPrtry><Cd>OPBD</Cd></CdOrPrtry></Tp>
        <Amt Ccy="EUR">18000.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
      </Bal>
      <Bal>
        <Tp><CdOrPrtry><Cd>CLBD</Cd></CdOrPrtry></Tp>
        <Amt Ccy="EUR">24150.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
      </Bal>
      <Ntry>
        <Amt Ccy="EUR">7500.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <BookgDt><Dt>2026-10-14</Dt></BookgDt>
        <NtryRef>CAMT-001</NtryRef>
        <NtryDtls><TxDtls><RmtInf><Ustrd>CLIENT RETAINER EUROTECH AG</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <Amt Ccy="EUR">1350.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <BookgDt><Dt>2026-10-19</Dt></BookgDt>
        <NtryRef>CAMT-002</NtryRef>
        <NtryDtls><TxDtls><RmtInf><Ustrd>LEGAL ADVISORY SERVICES BERLIN</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
}

export function seedRealisticSampleWorkspace(orgId: string, userId: string): {
  documentsCreated: number;
  transactionsCreated: number;
  journalEntriesPosted: number;
} {
  // Check if sample already seeded in this org
  const existingDocs = db.prepare('SELECT COUNT(*) as cnt FROM documents WHERE org_id = ?').get(orgId) as { cnt: number };
  if (existingDocs.cnt > 0) {
    return { documentsCreated: 0, transactionsCreated: 0, journalEntriesPosted: 0 };
  }

  // 1. Parse real HDFC-style Bank Statement CSV through our real parser
  const csvBuf = Buffer.from(buildSampleBankCsv(), 'utf8');
  const { extracted: bankParsed } = parseSpreadsheetBuffer(csvBuf, 'HDFC_Oct_2026_Statement.csv');
  const validation = validateBankStatementBalances({
    openingBalance: bankParsed.openingBalance,
    closingBalance: bankParsed.closingBalance,
    transactions: bankParsed.transactions,
  });

  const bankAccId = `ba_${Date.now()}_1`;
  db.prepare(`
    INSERT INTO bank_accounts (id, org_id, bank_name, account_holder, masked_number, ifsc_or_swift, account_type, currency, opening_balance, current_balance, last_validated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(
    bankAccId,
    orgId,
    'HDFC Bank Ltd',
    'Apex Horizon Trading Pvt Ltd',
    'XXXX7842',
    'HDFC0000240',
    'current',
    'INR',
    bankParsed.openingBalance || 250000,
    bankParsed.closingBalance || 576620
  );

  const docBankId = `doc_${Date.now()}_bank`;
  db.prepare(`
    INSERT INTO documents (id, org_id, user_id, bank_account_id, filename, original_extension, detected_mime, detected_format, file_size, sha256_hash, doc_category, status, progress, extracted_summary_json, period_start, period_end, opening_balance, closing_balance, balance_validated, balance_discrepancy, page_count)
    VALUES (?, ?, ?, ?, ?, 'csv', 'text/csv', 'CSV', ?, ?, 'bank_statement', 'approved', 100, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(
    docBankId,
    orgId,
    userId,
    bankAccId,
    'HDFC_Oct_2026_Statement.csv',
    csvBuf.length,
    crypto.createHash('sha256').update(csvBuf).digest('hex'),
    JSON.stringify({ bankName: 'HDFC Bank Ltd', validation }),
    bankParsed.periodStart || '2026-10-01',
    bankParsed.periodEnd || '2026-10-31',
    bankParsed.openingBalance,
    bankParsed.closingBalance,
    validation.isValid ? 1 : 0,
    validation.discrepancy
  );

  let txCount = 0;
  let jeCount = 0;
  const insertTxn = db.prepare(`
    INSERT INTO transactions (id, org_id, document_id, bank_account_id, source_ref, txn_date, description, original_description, reference_no, txn_type, debit_amount, credit_amount, running_balance, currency, category, counterparty, counterparty_gstin, debit_account_id, credit_account_id, gst_rate, cgst_amount, sgst_amount, igst_amount, tds_section, tds_amount, confidence_score, validation_status, approval_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'valid', 'pending')
  `);

  for (let i = 0; i < bankParsed.transactions.length; i++) {
    const t = bankParsed.transactions[i];
    const tid = `txn_${Date.now()}_b_${i}`;
    insertTxn.run(
      tid,
      orgId,
      docBankId,
      bankAccId,
      t.sourceRef,
      t.txnDate,
      t.description,
      t.originalDescription,
      t.referenceNo || null,
      t.txnType || 'UNKNOWN',
      t.debitAmount,
      t.creditAmount,
      t.runningBalance ?? null,
      'INR',
      t.category || 'Uncategorized',
      t.counterparty || null,
      null,
      `${orgId}_${t.suggestedDebitAccountCode || '6110'}`,
      `${orgId}_${t.suggestedCreditAccountCode || '1020'}`,
      0, 0, 0, 0, null, 0,
      t.confidenceScore || 0.85
    );
    txCount++;
    // Auto-approve high confidence entries and leave last 2 for user verification demo
    if (i < bankParsed.transactions.length - 2) {
      approveAndPostTransaction(orgId, userId, tid);
      jeCount++;
    }
  }

  // 2. Add GST Sales Invoices Document
  const docSalesId = `doc_${Date.now()}_sales`;
  db.prepare(`
    INSERT INTO documents (id, org_id, user_id, filename, original_extension, detected_mime, detected_format, file_size, sha256_hash, doc_category, status, progress, period_start, period_end, page_count)
    VALUES (?, ?, ?, 'Q3_Sales_Tax_Invoices.json', 'json', 'application/json', 'JSON', 2480, ?, 'sales_invoice', 'approved', 100, '2026-10-01', '2026-10-31', 3)
  `).run(docSalesId, orgId, userId, crypto.randomBytes(16).toString('hex'));

  const salesTxns = [
    { date: '2026-10-01', desc: 'Sales Invoice INV-1041 - Acme Retail Pvt Ltd (18% GST)', ref: 'INV-1041', party: 'Acme Retail Pvt Ltd', gstin: '29AABCA1234F1Z5', total: 185000, cgst: 14110.17, sgst: 14110.17, igst: 0, tds: 0 },
    { date: '2026-10-20', desc: 'Sales Invoice INV-1042 - Global Tech Consulting (18% IGST)', ref: 'INV-1042', party: 'Global Tech Consulting LLP', gstin: '27AADCG5678H1Z2', total: 295000, cgst: 0, sgst: 0, igst: 45000, tds: 25000 },
  ];
  for (let i = 0; i < salesTxns.length; i++) {
    const s = salesTxns[i];
    const tid = `txn_${Date.now()}_s_${i}`;
    insertTxn.run(
      tid, orgId, docSalesId, null, `Invoice:${s.ref}`, s.date, s.desc, s.desc, s.ref, 'INVOICE_ITEM',
      0, s.total, null, 'INR', 'Sales Revenue (GST)', s.party, s.gstin,
      `${orgId}_1100`, `${orgId}_4010`, 18, s.cgst, s.sgst, s.igst, s.tds > 0 ? '194J' : null, s.tds, 0.97
    );
    approveAndPostTransaction(orgId, userId, tid);
    txCount++;
    jeCount++;
  }

  // 3. Add GST Purchase Invoice Document
  const docPurchId = `doc_${Date.now()}_purch`;
  db.prepare(`
    INSERT INTO documents (id, org_id, user_id, filename, original_extension, detected_mime, detected_format, file_size, sha256_hash, doc_category, status, progress, period_start, period_end, page_count)
    VALUES (?, ?, ?, 'Vendor_GST_Purchase_Bills.pdf', 'pdf', 'application/pdf', 'PDF', 48120, ?, 'purchase_invoice', 'approved', 100, '2026-10-01', '2026-10-31', 2)
  `).run(docPurchId, orgId, userId, crypto.createHash('sha256').update('sample-purch').digest('hex'));

  const purchTid = `txn_${Date.now()}_p_0`;
  insertTxn.run(
    purchTid, orgId, docPurchId, null, 'Page:1:Bill:SW-882', '2026-10-06',
    'Purchase Invoice SW-882 - Sharma Wholesale Suppliers (18% GST)', 'Purchase Invoice SW-882 - Sharma Wholesale Suppliers',
    'SW-882', 'INVOICE_ITEM', 92000, 0, null, 'INR', 'Purchases / COGS (Input GST)',
    'Sharma Wholesale Suppliers', '29AADCS9921M1Z8', `${orgId}_5010`, `${orgId}_2010`,
    18, 7016.95, 7016.95, 0, '194C', 920, 0.96
  );
  approveAndPostTransaction(orgId, userId, purchTid);
  txCount++;
  jeCount++;

  logAudit(orgId, userId, 'SEED_SAMPLE_WORKSPACE', 'organization', orgId, {
    documentsCreated: 3,
    transactionsCreated: txCount,
    journalEntriesPosted: jeCount,
  });

  return { documentsCreated: 3, transactionsCreated: txCount, journalEntriesPosted: jeCount };
}
