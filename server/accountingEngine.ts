import { db, logAudit } from './db.ts';
import type { ParsedTransactionDraft } from './types.ts';

export interface BalanceValidationResult {
  isValid: boolean;
  openingBalance: number | null;
  totalCredits: number;
  totalDebits: number;
  expectedClosing: number | null;
  actualClosing: number | null;
  discrepancy: number;
  issues: string[];
}

export function validateBankStatementBalances(params: {
  openingBalance: number | null | undefined;
  closingBalance: number | null | undefined;
  transactions: ParsedTransactionDraft[];
}): BalanceValidationResult {
  const issues: string[] = [];
  const totalCredits = Number(
    params.transactions.reduce((s, t) => s + (t.creditAmount || 0), 0).toFixed(2)
  );
  const totalDebits = Number(
    params.transactions.reduce((s, t) => s + (t.debitAmount || 0), 0).toFixed(2)
  );

  // Detect duplicate rows within the statement
  const seen = new Set<string>();
  let dupCount = 0;
  for (const t of params.transactions) {
    const key = `${t.txnDate}|${t.debitAmount}|${t.creditAmount}|${t.description.slice(0, 40).toLowerCase()}|${t.referenceNo || ''}`;
    if (seen.has(key)) dupCount++;
    seen.add(key);
    if (!t.description || t.description === 'Unspecified Transaction') {
      issues.push(`Row ${t.sourceRef} is missing a transaction description.`);
    }
    if (t.debitAmount === 0 && t.creditAmount === 0) {
      issues.push(`Row ${t.sourceRef} has zero debit and credit amounts.`);
    }
  }
  if (dupCount > 0) {
    issues.push(`Detected ${dupCount} potential duplicate transaction(s) inside statement.`);
  }

  const opening = params.openingBalance ?? null;
  const closing = params.closingBalance ?? null;

  if (opening === null || closing === null) {
    issues.push('Opening or closing balance not explicitly found in statement header; equation verification partial.');
    return {
      isValid: issues.length === 1 && dupCount === 0,
      openingBalance: opening,
      totalCredits,
      totalDebits,
      expectedClosing: opening !== null ? Number((opening + totalCredits - totalDebits).toFixed(2)) : null,
      actualClosing: closing,
      discrepancy: 0,
      issues,
    };
  }

  const expectedClosing = Number((opening + totalCredits - totalDebits).toFixed(2));
  const discrepancy = Number((closing - expectedClosing).toFixed(2));
  const isBalanced = Math.abs(discrepancy) <= 0.05;

  if (!isBalanced) {
    issues.push(
      `Bank balance mismatch: Opening (${opening.toFixed(2)}) + Credits (${totalCredits.toFixed(2)}) - Debits (${totalDebits.toFixed(2)}) = ${expectedClosing.toFixed(2)}, but statement Closing Balance is ${closing.toFixed(2)} (Discrepancy: ${discrepancy.toFixed(2)}). Possible missing or misread transactions.`
    );
  }

  return {
    isValid: isBalanced && dupCount === 0,
    openingBalance: opening,
    totalCredits,
    totalDebits,
    expectedClosing,
    actualClosing: closing,
    discrepancy,
    issues,
  };
}

export function postJournalEntry(params: {
  orgId: string;
  userId: string;
  entryDate: string;
  narration: string;
  sourceDocumentId?: string | null;
  sourceTransactionId?: string | null;
  entryType?: 'standard' | 'opening' | 'closing' | 'reversal' | 'adjustment';
  lines: Array<{ accountId: string; debitAmount: number; creditAmount: number; description?: string }>;
}): string {
  const totalDebit = Number(params.lines.reduce((s, l) => s + l.debitAmount, 0).toFixed(2));
  const totalCredit = Number(params.lines.reduce((s, l) => s + l.creditAmount, 0).toFixed(2));

  if (params.lines.length < 2) {
    throw new Error('Double-entry journal entry requires at least 2 lines.');
  }
  if (Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new Error(`Double-entry imbalance: Total Debit (${totalDebit}) != Total Credit (${totalCredit}).`);
  }
  if (totalDebit <= 0) {
    throw new Error('Journal entry amount must be greater than zero.');
  }

  const entryId = `je_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM journal_entries WHERE org_id = ?')
    .get(params.orgId) as { cnt: number };
  const entryNumber = `JV-${String((countRow?.cnt || 0) + 1).padStart(5, '0')}`;

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO journal_entries (id, org_id, entry_number, entry_date, narration, source_document_id, source_transaction_id, entry_type, status, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'posted', ?)
    `).run(
      entryId,
      params.orgId,
      entryNumber,
      params.entryDate,
      params.narration,
      params.sourceDocumentId || null,
      params.sourceTransactionId || null,
      params.entryType || 'standard',
      params.userId
    );

    const insertLine = db.prepare(`
      INSERT INTO journal_lines (id, journal_entry_id, account_id, debit_amount, credit_amount, description)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const line of params.lines) {
      if (line.debitAmount === 0 && line.creditAmount === 0) continue;
      const lineId = `jl_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      insertLine.run(
        lineId,
        entryId,
        line.accountId,
        Number(line.debitAmount.toFixed(2)),
        Number(line.creditAmount.toFixed(2)),
        line.description || params.narration
      );
    }
  });

  tx();
  logAudit(params.orgId, params.userId, 'POST_JOURNAL_ENTRY', 'journal_entry', entryId, {
    entryNumber,
    totalDebit,
    totalCredit,
  });

  return entryId;
}

export function reverseJournalEntry(orgId: string, userId: string, entryId: string, reason: string): string {
  const original = db
    .prepare('SELECT * FROM journal_entries WHERE id = ? AND org_id = ?')
    .get(entryId, orgId) as any;
  if (!original) throw new Error('Journal entry not found in this organization.');
  if (original.status === 'reversed') throw new Error('Journal entry has already been reversed.');

  const origLines = db
    .prepare('SELECT * FROM journal_lines WHERE journal_entry_id = ?')
    .all(entryId) as any[];

  const reversalLines = origLines.map((l) => ({
    accountId: l.account_id,
    debitAmount: l.credit_amount,
    creditAmount: l.debit_amount,
    description: `Reversal of ${original.entry_number}: ${reason}`,
  }));

  const reversalId = postJournalEntry({
    orgId,
    userId,
    entryDate: new Date().toISOString().slice(0, 10),
    narration: `Reversal of ${original.entry_number}: ${reason}`,
    sourceDocumentId: original.source_document_id,
    sourceTransactionId: original.source_transaction_id,
    entryType: 'reversal',
    lines: reversalLines,
  });

  db.prepare('UPDATE journal_entries SET status = ?, reversed_by_id = ? WHERE id = ?').run(
    'reversed',
    reversalId,
    entryId
  );

  logAudit(orgId, userId, 'REVERSE_JOURNAL_ENTRY', 'journal_entry', entryId, { reversalId, reason });
  return reversalId;
}

export function approveAndPostTransaction(orgId: string, userId: string, txnId: string): string {
  const txn = db
    .prepare('SELECT * FROM transactions WHERE id = ? AND org_id = ?')
    .get(txnId, orgId) as any;
  if (!txn) throw new Error('Transaction not found.');
  if (txn.approval_status === 'approved' && txn.journal_entry_id) {
    return txn.journal_entry_id;
  }

  const doc = db.prepare('SELECT doc_category FROM documents WHERE id = ?').get(txn.document_id) as
    | { doc_category: string }
    | undefined;

  const resolveAcc = (idOrCode: string | null, fallbackCode: string) => {
    if (idOrCode) {
      const byId = db.prepare('SELECT id FROM chart_of_accounts WHERE id = ? AND org_id = ?').get(idOrCode, orgId) as any;
      if (byId) return byId.id;
      const byCode = db.prepare('SELECT id FROM chart_of_accounts WHERE code = ? AND org_id = ?').get(idOrCode, orgId) as any;
      if (byCode) return byCode.id;
    }
    return `${orgId}_${fallbackCode}`;
  };

  const debitAccId = resolveAcc(txn.debit_account_id, txn.credit_amount > 0 ? '1020' : '6110');
  const creditAccId = resolveAcc(txn.credit_account_id, txn.credit_amount > 0 ? '4010' : '1020');

  const cgst = Number(txn.cgst_amount || 0);
  const sgst = Number(txn.sgst_amount || 0);
  const igst = Number(txn.igst_amount || 0);
  const tds = Number(txn.tds_amount || 0);
  const totalGst = Number((cgst + sgst + igst).toFixed(2));
  const grossAmt = Number((txn.credit_amount > 0 ? txn.credit_amount : txn.debit_amount).toFixed(2));

  if (grossAmt <= 0) {
    throw new Error('Cannot post zero-amount transaction.');
  }

  const lines: Array<{ accountId: string; debitAmount: number; creditAmount: number; description?: string }> = [];
  const isSalesDoc = doc?.doc_category === 'sales_invoice';
  const isPurchaseDoc = doc?.doc_category === 'purchase_invoice' || doc?.doc_category === 'expense_bill';

  if (txn.credit_amount > 0) {
    // Cash/Receivable inflow or Sales Invoice
    const netBase = isSalesDoc && totalGst > 0 ? Number((grossAmt - totalGst).toFixed(2)) : grossAmt;
    lines.push({
      accountId: debitAccId,
      debitAmount: Number((grossAmt - tds).toFixed(2)),
      creditAmount: 0,
      description: txn.description,
    });
    if (tds > 0) {
      lines.push({ accountId: `${orgId}_1340`, debitAmount: tds, creditAmount: 0, description: 'TDS Receivable' });
    }
    lines.push({
      accountId: creditAccId,
      debitAmount: 0,
      creditAmount: netBase,
      description: txn.description,
    });
    if (isSalesDoc && cgst > 0) lines.push({ accountId: `${orgId}_2110`, debitAmount: 0, creditAmount: cgst, description: 'Output CGST' });
    if (isSalesDoc && sgst > 0) lines.push({ accountId: `${orgId}_2120`, debitAmount: 0, creditAmount: sgst, description: 'Output SGST' });
    if (isSalesDoc && igst > 0) lines.push({ accountId: `${orgId}_2130`, debitAmount: 0, creditAmount: igst, description: 'Output IGST' });
  } else {
    // Outflow or Purchase Invoice
    const netBase = isPurchaseDoc && totalGst > 0 ? Number((grossAmt - totalGst).toFixed(2)) : grossAmt;
    lines.push({
      accountId: debitAccId,
      debitAmount: netBase,
      creditAmount: 0,
      description: txn.description,
    });
    if (isPurchaseDoc && cgst > 0) lines.push({ accountId: `${orgId}_1310`, debitAmount: cgst, creditAmount: 0, description: 'Input CGST Credit' });
    if (isPurchaseDoc && sgst > 0) lines.push({ accountId: `${orgId}_1320`, debitAmount: sgst, creditAmount: 0, description: 'Input SGST Credit' });
    if (isPurchaseDoc && igst > 0) lines.push({ accountId: `${orgId}_1330`, debitAmount: igst, creditAmount: 0, description: 'Input IGST Credit' });
    lines.push({
      accountId: creditAccId,
      debitAmount: 0,
      creditAmount: Number((grossAmt - tds).toFixed(2)),
      description: txn.description,
    });
    if (tds > 0) {
      lines.push({ accountId: `${orgId}_2140`, debitAmount: 0, creditAmount: tds, description: 'TDS Payable' });
    }
  }

  const jeId = postJournalEntry({
    orgId,
    userId,
    entryDate: txn.txn_date,
    narration: `${txn.description}${txn.counterparty ? ` (${txn.counterparty})` : ''}`,
    sourceDocumentId: txn.document_id,
    sourceTransactionId: txn.id,
    entryType: 'standard',
    lines,
  });

  db.prepare(`
    UPDATE transactions SET approval_status = 'approved', journal_entry_id = ? WHERE id = ?
  `).run(jeId, txn.id);

  // Sync tax_records if GST or TDS present
  if (totalGst > 0 || tds > 0) {
    const existingTax = db.prepare('SELECT id FROM tax_records WHERE transaction_id = ?').get(txn.id);
    if (!existingTax) {
      const taxableVal = Number((grossAmt - totalGst).toFixed(2));
      if (totalGst > 0) {
        db.prepare(`
          INSERT INTO tax_records (id, org_id, document_id, transaction_id, tax_regime, sub_type, party_name, party_gstin_pan, invoice_no, invoice_date, taxable_value, gst_rate, cgst, sgst, igst, verification_status, period_month)
          VALUES (?, ?, ?, ?, 'GST', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'prepared', ?)
        `).run(
          `tax_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          orgId,
          txn.document_id,
          txn.id,
          txn.credit_amount > 0 ? 'GSTR1_OUTWARD' : 'GSTR2B_INWARD',
          txn.counterparty || 'Unassigned Party',
          txn.counterparty_gstin || null,
          txn.reference_no || null,
          txn.txn_date,
          taxableVal,
          txn.gst_rate || (taxableVal > 0 ? Number(((totalGst / taxableVal) * 100).toFixed(1)) : 18),
          cgst,
          sgst,
          igst,
          txn.txn_date.slice(0, 7)
        );
      }
      if (tds > 0) {
        db.prepare(`
          INSERT INTO tax_records (id, org_id, document_id, transaction_id, tax_regime, sub_type, party_name, invoice_no, invoice_date, taxable_value, tds_section, tds_amount, verification_status, period_month)
          VALUES (?, ?, ?, ?, 'TDS', 'TDS_DEDUCTION', ?, ?, ?, ?, ?, ?, 'prepared', ?)
        `).run(
          `tds_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          orgId,
          txn.document_id,
          txn.id,
          txn.counterparty || 'Unassigned Party',
          txn.reference_no || null,
          txn.txn_date,
          grossAmt,
          txn.tds_section || '194J',
          tds,
          txn.txn_date.slice(0, 7)
        );
      }
    }
  }

  return jeId;
}

export function generateFinancialStatements(orgId: string, startDate?: string, endDate?: string) {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) as any;
  const accounts = db
    .prepare('SELECT * FROM chart_of_accounts WHERE org_id = ? ORDER BY code ASC')
    .all(orgId) as any[];

  const docCounts = db
    .prepare(`SELECT doc_category, COUNT(*) as cnt FROM documents WHERE org_id = ? AND status != 'unsupported' GROUP BY doc_category`)
    .all(orgId) as Array<{ doc_category: string; cnt: number }>;

  const pendingTxns = (
    db
      .prepare(`SELECT COUNT(*) as cnt FROM transactions WHERE org_id = ? AND approval_status = 'pending'`)
      .get(orgId) as { cnt: number }
  ).cnt;

  const postedJeCount = (
    db.prepare(`SELECT COUNT(*) as cnt FROM journal_entries WHERE org_id = ? AND status = 'posted'`).get(orgId) as {
      cnt: number;
    }
  ).cnt;

  const hasInvoices = docCounts.some((d) =>
    ['sales_invoice', 'purchase_invoice', 'tax_invoice', 'expense_bill'].includes(d.doc_category)
  );
  const onlyBankStatements =
    docCounts.length > 0 &&
    docCounts.every((d) => ['bank_statement', 'savings_statement', 'current_statement'].includes(d.doc_category));

  const missingPrerequisites: string[] = [];
  if (onlyBankStatements) {
    missingPrerequisites.push(
      'Only bank statements have been uploaded. Upload sales/purchase invoices, opening balances, inventory valuations, and loan schedules for full accrual accounting statements.'
    );
  }
  if (!hasInvoices && docCounts.length > 0) {
    missingPrerequisites.push('No tax invoices uploaded yet — GST liability and AR/AP aging may be incomplete.');
  }
  if (pendingTxns > 0) {
    missingPrerequisites.push(`${pendingTxns} extracted transaction(s) are awaiting review and have not yet been posted to the General Ledger.`);
  }

  // Date-filtered journal lines
  const dateFilter = [];
  const dateParams: any[] = [orgId];
  if (startDate) {
    dateFilter.push('je.entry_date >= ?');
    dateParams.push(startDate);
  }
  if (endDate) {
    dateFilter.push('je.entry_date <= ?');
    dateParams.push(endDate);
  }
  const whereDate = dateFilter.length > 0 ? `AND ${dateFilter.join(' AND ')}` : '';

  const lineAggs = db
    .prepare(
      `SELECT jl.account_id,
              SUM(jl.debit_amount) as period_debit,
              SUM(jl.credit_amount) as period_credit
       FROM journal_lines jl
       JOIN journal_entries je ON jl.journal_entry_id = je.id
       WHERE je.org_id = ? AND je.status != 'reversed' ${whereDate}
       GROUP BY jl.account_id`
    )
    .all(...dateParams) as Array<{ account_id: string; period_debit: number; period_credit: number }>;

  const aggMap = new Map(lineAggs.map((a) => [a.account_id, a]));

  // Trial Balance Rows
  const trialBalance = accounts.map((acc) => {
    const agg = aggMap.get(acc.id);
    const openingDr = acc.normal_balance === 'debit' && acc.opening_balance > 0 ? acc.opening_balance : 0;
    const openingCr = acc.normal_balance === 'credit' && acc.opening_balance > 0 ? acc.opening_balance : 0;
    const periodDr = Number((agg?.period_debit || 0).toFixed(2));
    const periodCr = Number((agg?.period_credit || 0).toFixed(2));
    const net = openingDr - openingCr + periodDr - periodCr;
    const closingDr = net > 0 ? Number(net.toFixed(2)) : 0;
    const closingCr = net < 0 ? Number(Math.abs(net).toFixed(2)) : 0;

    return {
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      accountType: acc.account_type,
      subType: acc.sub_type,
      normalBalance: acc.normal_balance,
      openingDebit: openingDr,
      openingCredit: openingCr,
      periodDebit: periodDr,
      periodCredit: periodCr,
      closingDebit: closingDr,
      closingCredit: closingCr,
      netBalance: Number(net.toFixed(2)),
    };
  }).filter((r) => r.openingDebit || r.openingCredit || r.periodDebit || r.periodCredit);

  const tbTotals = trialBalance.reduce(
    (acc, r) => ({
      openingDebit: Number((acc.openingDebit + r.openingDebit).toFixed(2)),
      openingCredit: Number((acc.openingCredit + r.openingCredit).toFixed(2)),
      periodDebit: Number((acc.periodDebit + r.periodDebit).toFixed(2)),
      periodCredit: Number((acc.periodCredit + r.periodCredit).toFixed(2)),
      closingDebit: Number((acc.closingDebit + r.closingDebit).toFixed(2)),
      closingCredit: Number((acc.closingCredit + r.closingCredit).toFixed(2)),
    }),
    { openingDebit: 0, openingCredit: 0, periodDebit: 0, periodCredit: 0, closingDebit: 0, closingCredit: 0 }
  );

  // Profit & Loss Statement
  const revenueItems = trialBalance
    .filter((r) => r.accountType === 'revenue')
    .map((r) => ({ code: r.code, name: r.name, subType: r.subType, amount: Number((r.closingCredit - r.closingDebit).toFixed(2)) }));

  const directExpenseItems = trialBalance
    .filter((r) => r.accountType === 'direct_expense')
    .map((r) => ({ code: r.code, name: r.name, subType: r.subType, amount: Number((r.closingDebit - r.closingCredit).toFixed(2)) }));

  const indirectExpenseItems = trialBalance
    .filter((r) => r.accountType === 'indirect_expense' && r.subType !== 'tax_expense')
    .map((r) => ({ code: r.code, name: r.name, subType: r.subType, amount: Number((r.closingDebit - r.closingCredit).toFixed(2)) }));

  const taxExpenseItems = trialBalance
    .filter((r) => r.accountType === 'indirect_expense' && r.subType === 'tax_expense')
    .map((r) => ({ code: r.code, name: r.name, subType: r.subType, amount: Number((r.closingDebit - r.closingCredit).toFixed(2)) }));

  const salesRevenue = revenueItems.filter((i) => i.subType === 'sales').reduce((s, i) => s + i.amount, 0);
  const otherIncome = revenueItems.filter((i) => i.subType !== 'sales').reduce((s, i) => s + i.amount, 0);
  const grossRevenue = Number((salesRevenue + otherIncome).toFixed(2));
  const totalDirectExpenses = Number(directExpenseItems.reduce((s, i) => s + i.amount, 0).toFixed(2));
  const grossProfit = Number((grossRevenue - totalDirectExpenses).toFixed(2));

  const depreciation = Number(
    indirectExpenseItems.filter((i) => i.subType === 'depreciation').reduce((s, i) => s + i.amount, 0).toFixed(2)
  );
  const financeCosts = Number(
    indirectExpenseItems.filter((i) => i.subType === 'finance_cost').reduce((s, i) => s + i.amount, 0).toFixed(2)
  );
  const operatingExpenses = Number(
    indirectExpenseItems.filter((i) => i.subType === 'operating_expense').reduce((s, i) => s + i.amount, 0).toFixed(2)
  );
  const totalIndirectExpenses = Number((operatingExpenses + depreciation + financeCosts).toFixed(2));
  const profitBeforeTax = Number((grossProfit - totalIndirectExpenses).toFixed(2));
  const taxExpense = Number(taxExpenseItems.reduce((s, i) => s + i.amount, 0).toFixed(2));
  const netProfit = Number((profitBeforeTax - taxExpense).toFixed(2));

  // Balance Sheet
  const assetItems = trialBalance
    .filter((r) => r.accountType === 'asset')
    .map((r) => ({ code: r.code, name: r.name, subType: r.subType, amount: Number((r.closingDebit - r.closingCredit).toFixed(2)) }));

  const liabilityItems = trialBalance
    .filter((r) => r.accountType === 'liability')
    .map((r) => ({ code: r.code, name: r.name, subType: r.subType, amount: Number((r.closingCredit - r.closingDebit).toFixed(2)) }));

  const equityItems = trialBalance
    .filter((r) => r.accountType === 'equity')
    .map((r) => ({ code: r.code, name: r.name, subType: r.subType, amount: Number((r.closingCredit - r.closingDebit).toFixed(2)) }));

  const currentAssets = Number(
    assetItems.filter((a) => !['fixed_asset', 'investment'].includes(a.subType)).reduce((s, a) => s + a.amount, 0).toFixed(2)
  );
  const nonCurrentAssets = Number(
    assetItems.filter((a) => ['fixed_asset', 'investment'].includes(a.subType)).reduce((s, a) => s + a.amount, 0).toFixed(2)
  );
  const totalAssets = Number((currentAssets + nonCurrentAssets).toFixed(2));

  const currentLiabilities = Number(
    liabilityItems.filter((l) => l.subType !== 'loan').reduce((s, l) => s + l.amount, 0).toFixed(2)
  );
  const longTermLiabilities = Number(
    liabilityItems.filter((l) => l.subType === 'loan').reduce((s, l) => s + l.amount, 0).toFixed(2)
  );
  const totalLiabilities = Number((currentLiabilities + longTermLiabilities).toFixed(2));

  const baseEquity = Number(equityItems.reduce((s, e) => s + e.amount, 0).toFixed(2));
  const totalEquity = Number((baseEquity + netProfit).toFixed(2));
  const balanceSheetBalanced = Math.abs(totalAssets - (totalLiabilities + totalEquity)) <= 0.05;

  // Cash Flow Statement (Direct Cash & Bank Movement from Cash/Bank Ledger lines)
  const cashBankIds = accounts
    .filter((a) => a.sub_type === 'cash' || a.sub_type === 'bank')
    .map((a) => a.id);

  const cashFlowData = {
    operatingInflows: 0,
    operatingOutflows: 0,
    investingNet: 0,
    financingNet: 0,
    openingCash: 0,
    closingCash: 0,
    netCashMovement: 0,
  };

  if (cashBankIds.length > 0) {
    const bankAccOpen = db
      .prepare('SELECT COALESCE(SUM(opening_balance), 0) as ob FROM bank_accounts WHERE org_id = ?')
      .get(orgId) as { ob: number };
    cashFlowData.openingCash = Number((bankAccOpen?.ob || 0).toFixed(2));

    const cashLines = db
      .prepare(
        `SELECT jl.journal_entry_id, jl.account_id, jl.debit_amount, jl.credit_amount
         FROM journal_lines jl
         JOIN journal_entries je ON jl.journal_entry_id = je.id
         WHERE je.org_id = ? AND je.status != 'reversed' ${whereDate}`
      )
      .all(...dateParams) as Array<{ journal_entry_id: string; account_id: string; debit_amount: number; credit_amount: number }>;

    const cashSet = new Set(cashBankIds);
    const byEntry = new Map<string, typeof cashLines>();
    for (const l of cashLines) {
      const arr = byEntry.get(l.journal_entry_id) || [];
      arr.push(l);
      byEntry.set(l.journal_entry_id, arr);
    }

    const accSubMap = new Map(accounts.map((a) => [a.id, a.sub_type]));
    for (const [, lines] of byEntry.entries()) {
      const cashDelta = lines
        .filter((l) => cashSet.has(l.account_id))
        .reduce((s, l) => s + l.debit_amount - l.credit_amount, 0);
      if (Math.abs(cashDelta) < 0.01) continue;

      const counterSubs = lines.filter((l) => !cashSet.has(l.account_id)).map((l) => accSubMap.get(l.account_id));
      if (counterSubs.some((s) => s === 'fixed_asset' || s === 'investment')) {
        cashFlowData.investingNet = Number((cashFlowData.investingNet + cashDelta).toFixed(2));
      } else if (counterSubs.some((s) => s === 'loan' || s === 'capital')) {
        cashFlowData.financingNet = Number((cashFlowData.financingNet + cashDelta).toFixed(2));
      } else if (cashDelta > 0) {
        cashFlowData.operatingInflows = Number((cashFlowData.operatingInflows + cashDelta).toFixed(2));
      } else {
        cashFlowData.operatingOutflows = Number((cashFlowData.operatingOutflows + Math.abs(cashDelta)).toFixed(2));
      }
    }

    cashFlowData.netCashMovement = Number(
      (cashFlowData.operatingInflows - cashFlowData.operatingOutflows + cashFlowData.investingNet + cashFlowData.financingNet).toFixed(2)
    );
    cashFlowData.closingCash = Number((cashFlowData.openingCash + cashFlowData.netCashMovement).toFixed(2));
  }

  // Provisional bank-based cashflow summary (when transactions exist even before ledger posting)
  const rawCashStats = db
    .prepare(
      `SELECT COALESCE(SUM(credit_amount), 0) as total_credits,
              COALESCE(SUM(debit_amount), 0) as total_debits,
              COUNT(*) as txn_count
       FROM transactions
       WHERE org_id = ? AND txn_type NOT IN ('INTERNAL_TRANSFER', 'ATM_WITHDRAWAL', 'CASH_DEPOSIT')`
    )
    .get(orgId) as { total_credits: number; total_debits: number; txn_count: number };

  // Financial Ratios
  const ratios = {
    grossMarginPct: grossRevenue > 0 ? Number(((grossProfit / grossRevenue) * 100).toFixed(2)) : 0,
    netMarginPct: grossRevenue > 0 ? Number(((netProfit / grossRevenue) * 100).toFixed(2)) : 0,
    currentRatio: currentLiabilities > 0 ? Number((currentAssets / currentLiabilities).toFixed(2)) : currentAssets > 0 ? 99 : 0,
    debtToEquity: totalEquity > 0 ? Number((totalLiabilities / totalEquity).toFixed(2)) : 0,
  };

  return {
    organization: org,
    period: { startDate: startDate || 'All Time', endDate: endDate || 'Present' },
    isProvisional: onlyBankStatements || postedJeCount === 0 || pendingTxns > 0,
    missingPrerequisites,
    postedJournalEntriesCount: postedJeCount,
    pendingTransactionsCount: pendingTxns,
    provisionalBankCashflow: {
      inflows: Number((rawCashStats.total_credits || 0).toFixed(2)),
      outflows: Number((rawCashStats.total_debits || 0).toFixed(2)),
      netCashflow: Number(((rawCashStats.total_credits || 0) - (rawCashStats.total_debits || 0)).toFixed(2)),
      transactionCount: rawCashStats.txn_count,
    },
    trialBalance: {
      rows: trialBalance,
      totals: tbTotals,
      isBalanced: Math.abs(tbTotals.closingDebit - tbTotals.closingCredit) <= 0.05,
    },
    profitAndLoss: {
      salesRevenue: Number(salesRevenue.toFixed(2)),
      otherIncome: Number(otherIncome.toFixed(2)),
      grossRevenue,
      directExpenses: directExpenseItems,
      totalDirectExpenses,
      grossProfit,
      operatingExpenses: indirectExpenseItems.filter((i) => i.subType === 'operating_expense'),
      totalOperatingExpenses: operatingExpenses,
      depreciation,
      financeCosts,
      profitBeforeTax,
      taxExpense,
      netProfit,
      revenueItems,
    },
    balanceSheet: {
      assets: assetItems,
      currentAssets,
      nonCurrentAssets,
      totalAssets,
      liabilities: liabilityItems,
      currentLiabilities,
      longTermLiabilities,
      totalLiabilities,
      equity: equityItems,
      retainedEarningsCurrentPeriod: netProfit,
      totalEquity,
      totalLiabilitiesAndEquity: Number((totalLiabilities + totalEquity).toFixed(2)),
      isBalanced: balanceSheetBalanced,
    },
    cashFlow: cashFlowData,
    ratios,
  };
}

export function getGstAndTaxSummary(orgId: string) {
  const gstRecords = db
    .prepare(`SELECT * FROM tax_records WHERE org_id = ? AND tax_regime = 'GST' ORDER BY invoice_date DESC`)
    .all(orgId) as any[];

  const tdsRecords = db
    .prepare(`SELECT * FROM tax_records WHERE org_id = ? AND tax_regime = 'TDS' ORDER BY invoice_date DESC`)
    .all(orgId) as any[];

  const outward = gstRecords.filter((r) => r.sub_type === 'GSTR1_OUTWARD');
  const inward = gstRecords.filter((r) => r.sub_type === 'GSTR2B_INWARD');

  const sumTax = (arr: any[]) =>
    arr.reduce(
      (acc, r) => ({
        taxableValue: Number((acc.taxableValue + (r.taxable_value || 0)).toFixed(2)),
        cgst: Number((acc.cgst + (r.cgst || 0)).toFixed(2)),
        sgst: Number((acc.sgst + (r.sgst || 0)).toFixed(2)),
        igst: Number((acc.igst + (r.igst || 0)).toFixed(2)),
      }),
      { taxableValue: 0, cgst: 0, sgst: 0, igst: 0 }
    );

  const outputTotals = sumTax(outward);
  const inputTotals = sumTax(inward);

  const outputTotal = Number((outputTotals.cgst + outputTotals.sgst + outputTotals.igst).toFixed(2));
  const inputTotal = Number((inputTotals.cgst + inputTotals.sgst + inputTotals.igst).toFixed(2));
  const netPayable = Number(Math.max(0, outputTotal - inputTotal).toFixed(2));
  const excessItc = Number(Math.max(0, inputTotal - outputTotal).toFixed(2));

  // Mismatch detection (missing GSTIN or tax math mismatch)
  const mismatches = gstRecords
    .filter((r) => !r.party_gstin_pan || (r.cgst === 0 && r.sgst === 0 && r.igst === 0))
    .map((r) => ({
      id: r.id,
      invoiceNo: r.invoice_no || 'N/A',
      partyName: r.party_name,
      issue: !r.party_gstin_pan ? 'Missing counterparty GSTIN for GSTR-2B/GSTR-1 matching' : 'Zero tax breakup recorded',
    }));

  // TDS section-wise aggregation
  const tdsBySection: Record<string, { section: string; count: number; baseAmount: number; tdsAmount: number }> = {};
  for (const t of tdsRecords) {
    const sec = t.tds_section || '194J';
    if (!tdsBySection[sec]) tdsBySection[sec] = { section: sec, count: 0, baseAmount: 0, tdsAmount: 0 };
    tdsBySection[sec].count += 1;
    tdsBySection[sec].baseAmount = Number((tdsBySection[sec].baseAmount + (t.taxable_value || 0)).toFixed(2));
    tdsBySection[sec].tdsAmount = Number((tdsBySection[sec].tdsAmount + (t.tds_amount || 0)).toFixed(2));
  }

  // Personal & Business Income Tax Estimate (India New Tax Regime FY 2026-27 reference slabs)
  const statements = generateFinancialStatements(orgId);
  const salaryIncome = statements.profitAndLoss.revenueItems
    .filter((r) => r.code === '4030')
    .reduce((s, r) => s + r.amount, 0);
  const businessNetProfit = statements.profitAndLoss.netProfit;
  const totalEstimatedIncome = Math.max(0, salaryIncome > 0 && statements.organization?.workspace_type === 'personal' ? salaryIncome : businessNetProfit);

  let estimatedIncomeTax = 0;
  if (statements.organization?.workspace_type === 'personal') {
    // India New Regime Individual Slabs (illustrative FY 26-27: 0-4L: 0%, 4-8L: 5%, 8-12L: 10%, 12-16L: 15%, 16-20L: 20%, 20-24L: 25%, >24L: 30%, 87A rebate up to 12L)
    const taxable = Math.max(0, totalEstimatedIncome - 75000); // Standard deduction 75,000
    if (taxable > 1200000) {
      const slabs: Array<[number, number, number]> = [
        [400000, 800000, 0.05],
        [800000, 1200000, 0.1],
        [1200000, 1600000, 0.15],
        [1600000, 2000000, 0.2],
        [2000000, 2400000, 0.25],
        [2400000, Infinity, 0.3],
      ];
      for (const [low, high, rate] of slabs) {
        if (taxable > low) {
          estimatedIncomeTax += (Math.min(taxable, high) - low) * rate;
        }
      }
      estimatedIncomeTax = Number((estimatedIncomeTax * 1.04).toFixed(2)); // 4% cess
    }
  } else {
    // Business / Corporate baseline estimate (25% domestic company / SME presumptive reference + 4% cess)
    estimatedIncomeTax = totalEstimatedIncome > 0 ? Number((totalEstimatedIncome * 0.25 * 1.04).toFixed(2)) : 0;
  }

  return {
    regime: 'India GST & Direct Tax (FY 2026-27 Rules)',
    filingDisclaimer: 'Prepared / Estimated calculations from uploaded records. Official government portal filing is not performed automatically.',
    gstr1: { status: outward.length > 0 ? 'Prepared' : 'Insufficient Data', entries: outward, totals: outputTotals },
    gstr2b: { status: inward.length > 0 ? 'Prepared' : 'Insufficient Data', entries: inward, totals: inputTotals },
    gstr3b: {
      status: gstRecords.length > 0 ? 'Prepared' : 'Estimated',
      outputTax: outputTotal,
      eligibleItc: inputTotal,
      netGstPayable: netPayable,
      itcCarryForward: excessItc,
    },
    mismatches,
    tds: {
      records: tdsRecords,
      bySection: Object.values(tdsBySection),
      totalTds: Number(tdsRecords.reduce((s, r) => s + (r.tds_amount || 0), 0).toFixed(2)),
    },
    incomeTaxEstimate: {
      status: 'Estimated',
      workspaceType: statements.organization?.workspace_type || 'business',
      estimatedTaxableIncome: Number(totalEstimatedIncome.toFixed(2)),
      estimatedTaxPayable: estimatedIncomeTax,
      tdsCredits: Number(tdsRecords.reduce((s, r) => s + (r.tds_amount || 0), 0).toFixed(2)),
    },
  };
}

export function buildReconciliationReport(orgId: string) {
  const bankTxns = db
    .prepare(
      `SELECT t.*, d.doc_category, d.filename
       FROM transactions t
       JOIN documents d ON t.document_id = d.id
       WHERE t.org_id = ? AND d.doc_category IN ('bank_statement', 'savings_statement', 'current_statement', 'credit_card_statement')
       ORDER BY t.txn_date DESC`
    )
    .all(orgId) as any[];

  const bookEntries = db
    .prepare(
      `SELECT je.*, COALESCE(SUM(jl.debit_amount), 0) as amount
       FROM journal_entries je
       JOIN journal_lines jl ON jl.journal_entry_id = je.id
       WHERE je.org_id = ? AND je.status = 'posted'
       GROUP BY je.id
       ORDER BY je.entry_date DESC`
    )
    .all(orgId) as any[];

  const matched: any[] = [];
  const potentialMatches: any[] = [];
  const bankOnly: any[] = [];
  const duplicates: any[] = [];

  const seenFingerprints = new Map<string, string>();
  const matchedBookIds = new Set<string>();

  for (const bt of bankTxns) {
    const amt = bt.credit_amount > 0 ? bt.credit_amount : bt.debit_amount;
    const fp = `${bt.txn_date}|${amt}|${bt.description.slice(0, 30).toLowerCase()}`;
    if (seenFingerprints.has(fp)) {
      duplicates.push({ bankTxn: bt, duplicateOfId: seenFingerprints.get(fp) });
    } else {
      seenFingerprints.set(fp, bt.id);
    }

    if (bt.journal_entry_id) {
      const je = bookEntries.find((b) => b.id === bt.journal_entry_id);
      if (je) {
        matchedBookIds.add(je.id);
        matched.push({ bankTxn: bt, journalEntry: je, difference: 0 });
        continue;
      }
    }

    // Search potential book match by exact amount & nearby date (+/- 5 days)
    const candidate = bookEntries.find(
      (b) =>
        !matchedBookIds.has(b.id) &&
        Math.abs(b.amount - amt) < 0.05 &&
        Math.abs(new Date(b.entry_date).getTime() - new Date(bt.txn_date).getTime()) <= 5 * 86400 * 1000
    );

    if (candidate) {
      potentialMatches.push({ bankTxn: bt, journalEntry: candidate, confidence: 0.84, difference: Number((amt - candidate.amount).toFixed(2)) });
    } else {
      bankOnly.push(bt);
    }
  }

  const bookOnly = bookEntries.filter((b) => !matchedBookIds.has(b.id) && !potentialMatches.some((p) => p.journalEntry.id === b.id));

  const bankNet = bankTxns.reduce((s, t) => s + t.credit_amount - t.debit_amount, 0);
  const matchedNet = matched.reduce((s, m) => s + m.bankTxn.credit_amount - m.bankTxn.debit_amount, 0);

  return {
    summary: {
      totalBankTransactions: bankTxns.length,
      matchedCount: matched.length,
      potentialMatchesCount: potentialMatches.length,
      bankOnlyCount: bankOnly.length,
      bookOnlyCount: bookOnly.length,
      duplicatesCount: duplicates.length,
      unreconciledDifference: Number((bankNet - matchedNet).toFixed(2)),
    },
    matched,
    potentialMatches,
    bankOnly,
    bookOnly,
    duplicates,
  };
}

export function buildDeterministicQueryContext(orgId: string) {
  const statements = generateFinancialStatements(orgId);
  const gst = getGstAndTaxSummary(orgId);
  const recon = buildReconciliationReport(orgId);

  const bankAccounts = db.prepare('SELECT bank_name, masked_number, account_type, currency, opening_balance, current_balance FROM bank_accounts WHERE org_id = ?').all(orgId);
  const recentTxns = db
    .prepare(
      `SELECT t.txn_date, t.description, t.txn_type, t.category, t.counterparty, t.debit_amount, t.credit_amount, t.approval_status, d.filename
       FROM transactions t
       JOIN documents d ON t.document_id = d.id
       WHERE t.org_id = ?
       ORDER BY t.txn_date DESC
       LIMIT 40`
    )
    .all(orgId);

  const topExpenseCategories = db
    .prepare(
      `SELECT category, ROUND(SUM(debit_amount), 2) as total_spent, COUNT(*) as count
       FROM transactions
       WHERE org_id = ? AND debit_amount > 0 AND txn_type NOT IN ('INTERNAL_TRANSFER', 'ATM_WITHDRAWAL', 'CASH_DEPOSIT')
       GROUP BY category
       ORDER BY total_spent DESC
       LIMIT 10`
    )
    .all(orgId);

  const monthlyComparison = db
    .prepare(
      `SELECT substr(txn_date, 1, 7) as month,
              ROUND(SUM(credit_amount), 2) as inflows,
              ROUND(SUM(debit_amount), 2) as outflows
       FROM transactions
       WHERE org_id = ? AND txn_type NOT IN ('INTERNAL_TRANSFER', 'ATM_WITHDRAWAL', 'CASH_DEPOSIT')
       GROUP BY substr(txn_date, 1, 7)
       ORDER BY month DESC
       LIMIT 6`
    )
    .all(orgId);

  const highValueTxns = db
    .prepare(
      `SELECT txn_date, description, debit_amount, credit_amount, category
       FROM transactions
       WHERE org_id = ? AND (debit_amount >= 10000 OR credit_amount >= 10000)
       ORDER BY txn_date DESC
       LIMIT 15`
    )
    .all(orgId);

  return {
    isProvisional: statements.isProvisional,
    missingPrerequisites: statements.missingPrerequisites,
    bankAccounts,
    provisionalBankCashflow: statements.provisionalBankCashflow,
    profitAndLossSummary: {
      grossRevenue: statements.profitAndLoss.grossRevenue,
      totalDirectExpenses: statements.profitAndLoss.totalDirectExpenses,
      grossProfit: statements.profitAndLoss.grossProfit,
      totalOperatingExpenses: statements.profitAndLoss.totalOperatingExpenses,
      netProfit: statements.profitAndLoss.netProfit,
    },
    balanceSheetSummary: {
      totalAssets: statements.balanceSheet.totalAssets,
      totalLiabilities: statements.balanceSheet.totalLiabilities,
      totalEquity: statements.balanceSheet.totalEquity,
      isBalanced: statements.balanceSheet.isBalanced,
    },
    gstSummary: gst.gstr3b,
    reconciliationSummary: recon.summary,
    topExpenseCategories,
    monthlyComparison,
    highValueTransactionsAbove10000: highValueTxns,
    recentTransactionsSample: recentTxns,
  };
}
