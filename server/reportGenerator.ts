import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import AdmZip from 'adm-zip';
import { db } from './db.ts';
import {
  generateFinancialStatements,
  getGstAndTaxSummary,
  buildReconciliationReport,
} from './accountingEngine.ts';

export type ReportType =
  | 'full_suite'
  | 'profit_loss'
  | 'balance_sheet'
  | 'trial_balance'
  | 'cash_flow'
  | 'general_ledger'
  | 'bank_reconciliation'
  | 'gst_summary'
  | 'tds_summary'
  | 'transactions'
  | 'day_book'
  | 'sales_register'
  | 'purchase_register';

function fmtMoney(n: number, currency = 'INR'): string {
  const sym = currency === 'USD' ? '$' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : 'INR ';
  return `${sym}${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export async function generatePdfReport(
  orgId: string,
  reportType: ReportType,
  startDate?: string,
  endDate?: string
): Promise<Buffer> {
  const statements = generateFinancialStatements(orgId, startDate, endDate);
  const gst = getGstAndTaxSummary(orgId);
  const recon = buildReconciliationReport(orgId);
  const org = statements.organization || { name: 'FinPilot Workspace', currency: 'INR', gstin: '' };
  const currency = org.currency || 'INR';

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 42, size: 'A4', bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const drawHeader = (title: string) => {
      doc.rect(42, 36, 511, 56).fill('#0F172A');
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14).text('FINPILOT AI', 56, 48);
      doc.font('Helvetica').fontSize(9).fillColor('#94A3B8').text('Universal Financial Intelligence & Accounting ERP', 56, 67);
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#FFFFFF').text(org.name, 310, 48, { align: 'right', width: 228 });
      doc.font('Helvetica').fontSize(8.5).fillColor('#CBD5E1').text(
        `${org.gstin ? `GSTIN: ${org.gstin}  |  ` : ''}Currency: ${currency}`,
        310,
        65,
        { align: 'right', width: 228 }
      );

      doc.moveDown(2.6);
      doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(15).text(title, 42);
      doc.font('Helvetica').fontSize(9).fillColor('#475569').text(
        `Period: ${statements.period.startDate} to ${statements.period.endDate}  |  Generated: ${new Date().toISOString().slice(0, 10)}  |  Status: ${
          statements.isProvisional ? 'PROVISIONAL (Pending Full Accrual / Approvals)' : 'VERIFIED LEDGER'
        }`
      );
      doc.moveTo(42, doc.y + 6).lineTo(553, doc.y + 6).strokeColor('#CBD5E1').stroke();
      doc.moveDown(1.1);
    };

    const drawRow = (label: string, value: string, bold = false, indent = 0) => {
      if (doc.y > 750) {
        doc.addPage();
        doc.y = 50;
      }
      const y = doc.y;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor('#0F172A');
      doc.text(label, 46 + indent, y, { width: 340 });
      doc.text(value, 390, y, { width: 158, align: 'right' });
      doc.moveDown(0.55);
    };

    const drawSectionHeading = (label: string) => {
      if (doc.y > 720) doc.addPage();
      doc.moveDown(0.4);
      doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#1E40AF').text(label, 42);
      doc.moveTo(42, doc.y + 2).lineTo(553, doc.y + 2).strokeColor('#E2E8F0').stroke();
      doc.moveDown(0.5);
    };

    if (reportType === 'profit_loss' || reportType === 'full_suite') {
      drawHeader('PROFIT & LOSS STATEMENT');
      const pnl = statements.profitAndLoss;
      drawSectionHeading('Revenue & Operating Income');
      drawRow('Sales & Service Revenue', fmtMoney(pnl.salesRevenue, currency));
      drawRow('Other Operating & Interest Income', fmtMoney(pnl.otherIncome, currency));
      drawRow('Gross Revenue', fmtMoney(pnl.grossRevenue, currency), true);

      drawSectionHeading('Direct Expenses & Cost of Goods Sold');
      if (pnl.directExpenses.length === 0) drawRow('No direct expenses posted', fmtMoney(0, currency), false, 10);
      for (const item of pnl.directExpenses) drawRow(`${item.code} - ${item.name}`, fmtMoney(item.amount, currency), false, 10);
      drawRow('Total Direct Expenses', fmtMoney(pnl.totalDirectExpenses, currency), true);
      drawRow('GROSS PROFIT', fmtMoney(pnl.grossProfit, currency), true);

      drawSectionHeading('Operating, Depreciation & Finance Expenses');
      for (const item of pnl.operatingExpenses) drawRow(`${item.code} - ${item.name}`, fmtMoney(item.amount, currency), false, 10);
      drawRow('Depreciation & Amortization', fmtMoney(pnl.depreciation, currency), false, 10);
      drawRow('Finance Costs', fmtMoney(pnl.financeCosts, currency), false, 10);
      drawRow('Profit Before Tax (PBT)', fmtMoney(pnl.profitBeforeTax, currency), true);
      drawRow('Tax Expense', fmtMoney(pnl.taxExpense, currency));
      drawRow('NET PROFIT / (LOSS)', fmtMoney(pnl.netProfit, currency), true);
    }

    if (reportType === 'balance_sheet' || reportType === 'full_suite') {
      if (reportType === 'full_suite') doc.addPage();
      drawHeader('BALANCE SHEET');
      const bs = statements.balanceSheet;
      drawSectionHeading('Assets');
      for (const a of bs.assets) drawRow(`${a.code} - ${a.name}`, fmtMoney(a.amount, currency), false, 10);
      drawRow('Total Current Assets', fmtMoney(bs.currentAssets, currency), true);
      drawRow('Total Non-Current Assets', fmtMoney(bs.nonCurrentAssets, currency), true);
      drawRow('TOTAL ASSETS', fmtMoney(bs.totalAssets, currency), true);

      drawSectionHeading('Liabilities & Equity');
      for (const l of bs.liabilities) drawRow(`${l.code} - ${l.name}`, fmtMoney(l.amount, currency), false, 10);
      drawRow('Total Liabilities', fmtMoney(bs.totalLiabilities, currency), true);
      for (const e of bs.equity) drawRow(`${e.code} - ${e.name}`, fmtMoney(e.amount, currency), false, 10);
      drawRow('Current Period Retained Earnings (Net Profit)', fmtMoney(bs.retainedEarningsCurrentPeriod, currency), false, 10);
      drawRow('Total Equity', fmtMoney(bs.totalEquity, currency), true);
      drawRow('TOTAL LIABILITIES & EQUITY', fmtMoney(bs.totalLiabilitiesAndEquity, currency), true);
      doc.moveDown(0.5);
      doc.font('Helvetica-Bold').fontSize(9).fillColor(bs.isBalanced ? '#16A34A' : '#DC2626').text(
        bs.isBalanced
          ? 'Validation Passed: Assets = Liabilities + Equity'
          : 'Validation Alert: Balance Sheet imbalance detected — review pending or unposted entries.'
      );
    }

    if (reportType === 'trial_balance' || reportType === 'full_suite') {
      if (reportType === 'full_suite') doc.addPage();
      drawHeader('TRIAL BALANCE');
      const tb = statements.trialBalance;
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
      const y0 = doc.y;
      doc.text('Account', 42, y0, { width: 200 });
      doc.text('Period Dr', 245, y0, { width: 72, align: 'right' });
      doc.text('Period Cr', 320, y0, { width: 72, align: 'right' });
      doc.text('Closing Dr', 396, y0, { width: 74, align: 'right' });
      doc.text('Closing Cr', 474, y0, { width: 74, align: 'right' });
      doc.moveDown(0.8);
      for (const row of tb.rows) {
        if (doc.y > 750) { doc.addPage(); doc.y = 50; }
        const y = doc.y;
        doc.font('Helvetica').fontSize(8.5).fillColor('#0F172A');
        doc.text(`${row.code} ${row.name}`, 42, y, { width: 200 });
        doc.text(row.periodDebit.toFixed(2), 245, y, { width: 72, align: 'right' });
        doc.text(row.periodCredit.toFixed(2), 320, y, { width: 72, align: 'right' });
        doc.text(row.closingDebit.toFixed(2), 396, y, { width: 74, align: 'right' });
        doc.text(row.closingCredit.toFixed(2), 474, y, { width: 74, align: 'right' });
        doc.moveDown(0.6);
      }
      doc.moveDown(0.4);
      const yt = doc.y;
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#0F172A');
      doc.text('TOTAL', 42, yt, { width: 200 });
      doc.text(tb.totals.periodDebit.toFixed(2), 245, yt, { width: 72, align: 'right' });
      doc.text(tb.totals.periodCredit.toFixed(2), 320, yt, { width: 72, align: 'right' });
      doc.text(tb.totals.closingDebit.toFixed(2), 396, yt, { width: 74, align: 'right' });
      doc.text(tb.totals.closingCredit.toFixed(2), 474, yt, { width: 74, align: 'right' });
    }

    if (reportType === 'cash_flow' || reportType === 'full_suite') {
      if (reportType === 'full_suite') doc.addPage();
      drawHeader('CASH FLOW STATEMENT');
      const cf = statements.cashFlow;
      drawSectionHeading('Operating, Investing & Financing Cash Flows');
      drawRow('Operating Cash Inflows', fmtMoney(cf.operatingInflows, currency));
      drawRow('Operating Cash Outflows', fmtMoney(-cf.operatingOutflows, currency));
      drawRow('Net Cash from Operating Activities', fmtMoney(cf.operatingInflows - cf.operatingOutflows, currency), true);
      drawRow('Net Cash from Investing Activities', fmtMoney(cf.investingNet, currency));
      drawRow('Net Cash from Financing Activities', fmtMoney(cf.financingNet, currency));
      drawRow('Net Cash Movement', fmtMoney(cf.netCashMovement, currency), true);
      drawRow('Opening Cash & Bank Balance', fmtMoney(cf.openingCash, currency));
      drawRow('Closing Cash & Bank Balance', fmtMoney(cf.closingCash, currency), true);
    }

    if (reportType === 'gst_summary' || reportType === 'tds_summary' || reportType === 'full_suite') {
      if (reportType === 'full_suite') doc.addPage();
      drawHeader('INDIAN GST & TDS TAX INTELLIGENCE SUMMARY');
      drawSectionHeading(`GSTR-3B Summary (${gst.gstr3b.status})`);
      drawRow('Output Tax Liability (GSTR-1)', fmtMoney(gst.gstr3b.outputTax, currency));
      drawRow('Eligible Input Tax Credit (GSTR-2B)', fmtMoney(gst.gstr3b.eligibleItc, currency));
      drawRow('Net GST Payable', fmtMoney(gst.gstr3b.netGstPayable, currency), true);
      drawRow('ITC Carry Forward', fmtMoney(gst.gstr3b.itcCarryForward, currency));

      drawSectionHeading('TDS Deductions Summary');
      for (const s of gst.tds.bySection) {
        drawRow(`Section ${s.section} (${s.count} entries, Base ${fmtMoney(s.baseAmount, currency)})`, fmtMoney(s.tdsAmount, currency));
      }
      drawRow('Total TDS Tracked', fmtMoney(gst.tds.totalTds, currency), true);
      doc.moveDown(0.5);
      doc.font('Helvetica-Oblique').fontSize(8.5).fillColor('#475569').text(gst.filingDisclaimer);
    }

    if (reportType === 'bank_reconciliation') {
      drawHeader('BANK RECONCILIATION REPORT');
      drawSectionHeading('Reconciliation Summary');
      drawRow('Total Bank Statement Entries', String(recon.summary.totalBankTransactions));
      drawRow('Matched Entries', String(recon.summary.matchedCount));
      drawRow('Potential Matches', String(recon.summary.potentialMatchesCount));
      drawRow('Bank-Only (Unposted) Entries', String(recon.summary.bankOnlyCount));
      drawRow('Book-Only Entries', String(recon.summary.bookOnlyCount));
      drawRow('Potential Duplicates Flagged', String(recon.summary.duplicatesCount));
      drawRow('Unreconciled Net Difference', fmtMoney(recon.summary.unreconciledDifference, currency), true);
    }

    if (
      ['transactions', 'day_book', 'sales_register', 'purchase_register', 'general_ledger'].includes(reportType)
    ) {
      drawHeader(reportType.replace(/_/g, ' ').toUpperCase());
      const txns = db
        .prepare('SELECT txn_date, description, txn_type, category, debit_amount, credit_amount, approval_status FROM transactions WHERE org_id = ? ORDER BY txn_date DESC LIMIT 200')
        .all(orgId) as any[];
      for (const t of txns) {
        drawRow(
          `${t.txn_date} · ${t.description.slice(0, 46)} (${t.approval_status})`,
          t.credit_amount > 0 ? `+${fmtMoney(t.credit_amount, currency)}` : `-${fmtMoney(t.debit_amount, currency)}`
        );
      }
    }

    // Explanatory notes + page numbers
    if (statements.missingPrerequisites.length > 0) {
      doc.moveDown(1);
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#B45309').text('Data Completeness & Accounting Notes:');
      for (const note of statements.missingPrerequisites) {
        doc.font('Helvetica').fontSize(8.5).fillColor('#475569').text(`• ${note}`);
      }
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(8).fillColor('#94A3B8').text(
        `FinPilot AI Verified Financial Report · Page ${i + 1} of ${range.count}`,
        42,
        795,
        { align: 'center', width: 511 }
      );
    }

    doc.end();
  });
}

export function generateExcelWorkbook(orgId: string, startDate?: string, endDate?: string): Buffer {
  const statements = generateFinancialStatements(orgId, startDate, endDate);
  const gst = getGstAndTaxSummary(orgId);
  const recon = buildReconciliationReport(orgId);
  const wb = XLSX.utils.book_new();

  // 1. Summary Sheet
  const summaryRows = [
    ['FINPILOT AI — FINANCIAL REPORT SUITE'],
    ['Organization', statements.organization?.name || 'Workspace'],
    ['GSTIN', statements.organization?.gstin || 'N/A'],
    ['Period', `${statements.period.startDate} to ${statements.period.endDate}`],
    ['Currency', statements.organization?.currency || 'INR'],
    ['Verification Status', statements.isProvisional ? 'PROVISIONAL' : 'VERIFIED LEDGER'],
    [],
    ['Key Metric', 'Amount'],
    ['Gross Revenue', statements.profitAndLoss.grossRevenue],
    ['Gross Profit', statements.profitAndLoss.grossProfit],
    ['Net Profit / (Loss)', statements.profitAndLoss.netProfit],
    ['Total Assets', statements.balanceSheet.totalAssets],
    ['Total Liabilities', statements.balanceSheet.totalLiabilities],
    ['Total Equity', statements.balanceSheet.totalEquity],
    ['Net GST Payable (GSTR-3B)', gst.gstr3b.netGstPayable],
    ['Unreconciled Bank Difference', recon.summary.unreconciledDifference],
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 34 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Summary');

  // 2. Profit & Loss Sheet
  const pnl = statements.profitAndLoss;
  const pnlRows: any[][] = [
    ['PROFIT & LOSS STATEMENT', 'Amount'],
    ['Sales & Service Revenue', pnl.salesRevenue],
    ['Other Operating Income', pnl.otherIncome],
    ['Gross Revenue', pnl.grossRevenue],
    [],
    ['Direct Expenses', ''],
    ...pnl.directExpenses.map((d) => [`${d.code} - ${d.name}`, d.amount]),
    ['Total Direct Expenses', pnl.totalDirectExpenses],
    ['Gross Profit', pnl.grossProfit],
    [],
    ['Operating Expenses', ''],
    ...pnl.operatingExpenses.map((o) => [`${o.code} - ${o.name}`, o.amount]),
    ['Depreciation', pnl.depreciation],
    ['Finance Costs', pnl.financeCosts],
    ['Profit Before Tax', pnl.profitBeforeTax],
    ['Tax Expense', pnl.taxExpense],
    ['Net Profit', pnl.netProfit],
  ];
  const wsPnl = XLSX.utils.aoa_to_sheet(pnlRows);
  wsPnl['!cols'] = [{ wch: 42 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, wsPnl, 'Profit & Loss');

  // 3. Balance Sheet
  const bs = statements.balanceSheet;
  const bsRows: any[][] = [
    ['BALANCE SHEET', 'Amount'],
    ['ASSETS', ''],
    ...bs.assets.map((a) => [`${a.code} - ${a.name}`, a.amount]),
    ['Total Assets', bs.totalAssets],
    [],
    ['LIABILITIES & EQUITY', ''],
    ...bs.liabilities.map((l) => [`${l.code} - ${l.name}`, l.amount]),
    ['Total Liabilities', bs.totalLiabilities],
    ...bs.equity.map((e) => [`${e.code} - ${e.name}`, e.amount]),
    ['Current Period Retained Earnings', bs.retainedEarningsCurrentPeriod],
    ['Total Equity', bs.totalEquity],
    ['Total Liabilities & Equity', bs.totalLiabilitiesAndEquity],
  ];
  const wsBs = XLSX.utils.aoa_to_sheet(bsRows);
  wsBs['!cols'] = [{ wch: 42 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, wsBs, 'Balance Sheet');

  // 4. Trial Balance
  const tbHeader = ['Code', 'Ledger Name', 'Type', 'Opening Dr', 'Opening Cr', 'Period Dr', 'Period Cr', 'Closing Dr', 'Closing Cr'];
  const tbData = statements.trialBalance.rows.map((r) => [
    r.code, r.name, r.accountType, r.openingDebit, r.openingCredit, r.periodDebit, r.periodCredit, r.closingDebit, r.closingCredit,
  ]);
  tbData.push([
    '', 'TOTAL', '',
    statements.trialBalance.totals.openingDebit,
    statements.trialBalance.totals.openingCredit,
    statements.trialBalance.totals.periodDebit,
    statements.trialBalance.totals.periodCredit,
    statements.trialBalance.totals.closingDebit,
    statements.trialBalance.totals.closingCredit,
  ]);
  const wsTb = XLSX.utils.aoa_to_sheet([tbHeader, ...tbData]);
  wsTb['!cols'] = [{ wch: 10 }, { wch: 34 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsTb, 'Trial Balance');

  // 5. GST Summary
  const gstRows = [
    ['GST SUMMARY (GSTR-3B)'],
    ['Output Tax (GSTR-1)', gst.gstr3b.outputTax],
    ['Input Tax Credit (GSTR-2B)', gst.gstr3b.eligibleItc],
    ['Net GST Payable', gst.gstr3b.netGstPayable],
    ['Excess ITC Carry Forward', gst.gstr3b.itcCarryForward],
    [],
    ['Invoice Date', 'Regime Subtype', 'Party', 'GSTIN', 'Invoice No', 'Taxable Value', 'CGST', 'SGST', 'IGST'],
    ...[...gst.gstr1.entries, ...gst.gstr2b.entries].map((g: any) => [
      g.invoice_date, g.sub_type, g.party_name, g.party_gstin_pan || '', g.invoice_no || '', g.taxable_value, g.cgst, g.sgst, g.igst,
    ]),
  ];
  const wsGst = XLSX.utils.aoa_to_sheet(gstRows);
  wsGst['!cols'] = [{ wch: 14 }, { wch: 18 }, { wch: 28 }, { wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, wsGst, 'GST Intelligence');

  // 6. Transactions
  const txns = db
    .prepare(
      `SELECT t.txn_date, t.description, t.txn_type, t.category, t.counterparty, t.debit_amount, t.credit_amount, t.running_balance, t.confidence_score, t.approval_status, d.filename
       FROM transactions t
       JOIN documents d ON t.document_id = d.id
       WHERE t.org_id = ?
       ORDER BY t.txn_date DESC`
    )
    .all(orgId) as any[];
  const txnHeader = ['Date', 'Description', 'Type', 'Category', 'Counterparty', 'Debit', 'Credit', 'Balance', 'Confidence', 'Status', 'Source Document'];
  const txnData = txns.map((t) => [
    t.txn_date, t.description, t.txn_type, t.category, t.counterparty || '', t.debit_amount, t.credit_amount, t.running_balance ?? '', t.confidence_score, t.approval_status, t.filename,
  ]);
  const wsTxn = XLSX.utils.aoa_to_sheet([txnHeader, ...txnData]);
  wsTxn['!cols'] = [{ wch: 12 }, { wch: 40 }, { wch: 18 }, { wch: 24 }, { wch: 22 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsTxn, 'Transactions');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function generateCsvReport(orgId: string, reportType: ReportType): string {
  if (reportType === 'trial_balance') {
    const tb = generateFinancialStatements(orgId).trialBalance;
    const rows = [
      ['Code', 'Account', 'Type', 'Opening Dr', 'Opening Cr', 'Period Dr', 'Period Cr', 'Closing Dr', 'Closing Cr'],
      ...tb.rows.map((r) => [r.code, r.name, r.accountType, r.openingDebit, r.openingCredit, r.periodDebit, r.periodCredit, r.closingDebit, r.closingCredit]),
    ];
    return XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(rows));
  }

  const txns = db
    .prepare('SELECT txn_date, description, txn_type, category, counterparty, debit_amount, credit_amount, approval_status FROM transactions WHERE org_id = ? ORDER BY txn_date DESC')
    .all(orgId) as any[];
  const rows = [
    ['Date', 'Description', 'Type', 'Category', 'Counterparty', 'Debit', 'Credit', 'Status'],
    ...txns.map((t) => [t.txn_date, t.description, t.txn_type, t.category, t.counterparty || '', t.debit_amount, t.credit_amount, t.approval_status]),
  ];
  return XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(rows));
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateTallyXml(orgId: string): string {
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId) as any;
  const entries = db
    .prepare(`SELECT * FROM journal_entries WHERE org_id = ? AND status = 'posted' ORDER BY entry_date ASC`)
    .all(orgId) as any[];

  const voucherBlocks = entries
    .map((je) => {
      const lines = db
        .prepare(
          `SELECT jl.*, coa.name as account_name
           FROM journal_lines jl
           JOIN chart_of_accounts coa ON jl.account_id = coa.id
           WHERE jl.journal_entry_id = ?`
        )
        .all(je.id) as any[];

      const ledgerEntries = lines
        .map((l) => {
          const isDeemedPositive = l.debit_amount > 0 ? 'Yes' : 'No';
          const amount = l.debit_amount > 0 ? -l.debit_amount : l.credit_amount;
          return `        <ALLLEDGERENTRIES.LIST>
          <LEDGERNAME>${escapeXml(l.account_name)}</LEDGERNAME>
          <ISDEEMEDPOSITIVE>${isDeemedPositive}</ISDEEMEDPOSITIVE>
          <AMOUNT>${amount.toFixed(2)}</AMOUNT>
        </ALLLEDGERENTRIES.LIST>`;
        })
        .join('\n');

      return `      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="Journal" ACTION="Create">
          <DATE>${escapeXml(je.entry_date.replace(/-/g, ''))}</DATE>
          <VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>
          <VOUCHERNUMBER>${escapeXml(je.entry_number)}</VOUCHERNUMBER>
          <NARRATION>${escapeXml(je.narration)}</NARRATION>
${ledgerEntries}
        </VOUCHER>
      </TALLYMESSAGE>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(org?.name || 'FinPilot Workspace')}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
${voucherBlocks}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

export function generateJsonExport(orgId: string, startDate?: string, endDate?: string) {
  const statements = generateFinancialStatements(orgId, startDate, endDate);
  const gst = getGstAndTaxSummary(orgId);
  const recon = buildReconciliationReport(orgId);
  const journalEntries = db
    .prepare('SELECT * FROM journal_entries WHERE org_id = ? ORDER BY entry_date DESC')
    .all(orgId);
  const transactions = db
    .prepare('SELECT * FROM transactions WHERE org_id = ? ORDER BY txn_date DESC')
    .all(orgId);

  return {
    exportedAt: new Date().toISOString(),
    platform: 'FinPilot AI Universal Financial Intelligence ERP',
    statements,
    gstAndTax: gst,
    bankReconciliation: recon.summary,
    journalEntries,
    transactions,
  };
}

export async function generateFullReportZipBundle(
  orgId: string,
  startDate?: string,
  endDate?: string
): Promise<Buffer> {
  const zip = new AdmZip();
  const pdfFull = await generatePdfReport(orgId, 'full_suite', startDate, endDate);
  const pdfRecon = await generatePdfReport(orgId, 'bank_reconciliation', startDate, endDate);
  const xlsxBuf = generateExcelWorkbook(orgId, startDate, endDate);
  const csvTxns = generateCsvReport(orgId, 'transactions');
  const csvTb = generateCsvReport(orgId, 'trial_balance');
  const tallyXml = generateTallyXml(orgId);
  const jsonFull = JSON.stringify(generateJsonExport(orgId, startDate, endDate), null, 2);

  zip.addFile('FinPilot_Financial_Statements.pdf', pdfFull);
  zip.addFile('FinPilot_Bank_Reconciliation.pdf', pdfRecon);
  zip.addFile('FinPilot_Accounting_Workbook.xlsx', xlsxBuf);
  zip.addFile('FinPilot_Transactions.csv', Buffer.from(csvTxns, 'utf8'));
  zip.addFile('FinPilot_Trial_Balance.csv', Buffer.from(csvTb, 'utf8'));
  zip.addFile('FinPilot_Tally_Vouchers.xml', Buffer.from(tallyXml, 'utf8'));
  zip.addFile('FinPilot_Complete_Accounting_Data.json', Buffer.from(jsonFull, 'utf8'));

  return zip.toBuffer();
}
