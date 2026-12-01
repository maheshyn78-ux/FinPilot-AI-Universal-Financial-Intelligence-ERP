import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import { XMLParser } from 'fast-xml-parser';
import type { ExtractedDocumentData, ParsedTransactionDraft, TransactionType } from './types.ts';

export function normalizeNumber(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (raw === null || raw === undefined) return 0;
  let str = String(raw).trim();
  if (!str || str === '-' || str === '--') return 0;

  // Handle accounting parentheses (1,234.56) -> -1234.56
  let negative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    negative = true;
    str = str.slice(1, -1);
  }
  if (str.startsWith('-')) {
    negative = true;
    str = str.slice(1);
  }

  // Strip currency symbols, commas, Dr/Cr markers, spaces
  str = str.replace(/[₹$€£,\s]/g, '').replace(/(dr|cr)\.?$/i, '');
  const val = parseFloat(str);
  if (!Number.isFinite(val)) return 0;
  return negative ? -Math.abs(val) : val;
}

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

export function normalizeDate(raw: unknown): string {
  if (typeof raw === 'number' && raw > 25000 && raw < 80000) {
    // Excel serial date
    const utcDays = Math.floor(raw - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    return d.toISOString().slice(0, 10);
  }
  const str = String(raw || '').trim();
  if (!str) return new Date().toISOString().slice(0, 10);

  // YYYY-MM-DD or YYYY/MM/DD
  let m = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;

  // YYYYMMDD (OFX / CAMT)
  m = str.match(/^(\d{4})(\d{2})(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  m = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const day = m[1].padStart(2, '0');
    const month = m[2].padStart(2, '0');
    let year = m[3];
    if (year.length === 2) year = Number(year) > 50 ? `19${year}` : `20${year}`;
    if (Number(month) <= 12) return `${year}-${month}-${day}`;
    // Swap if MM/DD/YYYY
    return `${year}-${day}-${month}`;
  }

  // DD-MMM-YYYY or DD MMM YYYY
  m = str.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2,4})/);
  if (m) {
    const day = m[1].padStart(2, '0');
    const mon = MONTHS[m[2].toLowerCase()] || '01';
    let year = m[3];
    if (year.length === 2) year = `20${year}`;
    return `${year}-${mon}-${day}`;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

export function inferTransactionClassification(
  description: string,
  debit: number,
  credit: number
): {
  txnType: TransactionType;
  category: string;
  debitAccountCode: string;
  creditAccountCode: string;
  confidence: number;
  counterparty?: string;
} {
  const upper = description.toUpperCase();

  // Internal transfers
  if (/INTERNAL\s*TRANSFER|OWN\s*ACCOUNT|SELF\s*TRANSFER|SWEEP\s*TRANSFER|TO\s*SAVINGS|FROM\s*CURRENT/.test(upper)) {
    return {
      txnType: 'INTERNAL_TRANSFER',
      category: 'Internal Account Transfer',
      debitAccountCode: credit > 0 ? '1020' : '1030',
      creditAccountCode: credit > 0 ? '1030' : '1020',
      confidence: 0.92,
    };
  }

  // ATM / Cash withdrawal (NOT an expense!)
  if (/ATM|CASH\s*WDL|CASH\s*WITHDRAWAL|NWD-/.test(upper)) {
    return {
      txnType: 'ATM_WITHDRAWAL',
      category: 'Cash Withdrawal (Contra)',
      debitAccountCode: '1010',
      creditAccountCode: '1020',
      confidence: 0.95,
    };
  }

  // Cash Deposit
  if (/CASH\s*DEP|CDM\s*DEPOSIT|BY\s*CASH/.test(upper)) {
    return {
      txnType: 'CASH_DEPOSIT',
      category: 'Cash Deposit (Contra)',
      debitAccountCode: '1020',
      creditAccountCode: '1010',
      confidence: 0.94,
    };
  }

  // Bank Interest
  if (/INT\.?\s*PD|INTEREST\s*CR|CREDIT\s*INTEREST|SB\s*INT|FD\s*INT/.test(upper) && credit > 0) {
    return {
      txnType: 'INTEREST',
      category: 'Interest Income',
      debitAccountCode: '1020',
      creditAccountCode: '4100',
      confidence: 0.96,
    };
  }

  // Bank Charges
  if (/BANK\s*CHARG|SMS\s*CHARG|IMPS\s*CHG|NEFT\s*CHG|MIN\s*BAL|SERVICE\s*CHG|DEBIT\s*CARD\s*FEE|AMC/.test(upper) && debit > 0) {
    return {
      txnType: 'BANK_CHARGE',
      category: 'Bank Charges & Fees',
      debitAccountCode: '6080',
      creditAccountCode: '1020',
      confidence: 0.94,
    };
  }

  // Loan EMI / Repayment
  if (/EMI|LOAN\s*REPAY|LOAN\s*RECOVERY|TERM\s*LOAN/.test(upper) && debit > 0) {
    return {
      txnType: 'LOAN_PAYMENT',
      category: 'Loan Repayment',
      debitAccountCode: '2300',
      creditAccountCode: '1020',
      confidence: 0.88,
    };
  }

  // Salary Credit vs Salary Paid
  if (/SALARY|PAYROLL|STIPEND/.test(upper)) {
    if (credit > 0) {
      return {
        txnType: 'SALARY',
        category: 'Salary Income',
        debitAccountCode: '1020',
        creditAccountCode: '4030',
        confidence: 0.92,
      };
    }
    return {
      txnType: 'SALARY',
      category: 'Salaries & Employee Benefits',
      debitAccountCode: '6010',
      creditAccountCode: '1020',
      confidence: 0.9,
    };
  }

  // Taxes / GST / TDS
  if (/GST\s*PMT|GST\s*CHALLAN|CHALLAN|TDS\s*PMT|ADVANCE\s*TAX|INCOME\s*TAX/.test(upper) && debit > 0) {
    return {
      txnType: 'TAX_PAYMENT',
      category: 'Tax Payment',
      debitAccountCode: /GST/.test(upper) ? '2110' : /TDS/.test(upper) ? '2140' : '6200',
      creditAccountCode: '1020',
      confidence: 0.9,
    };
  }

  // Rent
  if (/RENT|LEASE|LANDLORD/.test(upper) && debit > 0) {
    return {
      txnType: 'SUPPLIER_PAYMENT',
      category: 'Rent & Facility Lease',
      debitAccountCode: '6020',
      creditAccountCode: '1020',
      confidence: 0.88,
    };
  }

  // Software / Cloud
  if (/AWS|GOOGLE\s*CLOUD|AZURE|OPENAI|GITHUB|SLACK|ZOHO|TALLY|ADOBE|MICROSOFT|FIGMA|VERCEL|STRIPE/.test(upper) && debit > 0) {
    return {
      txnType: 'SUPPLIER_PAYMENT',
      category: 'Software, Cloud & Subscriptions',
      debitAccountCode: '6040',
      creditAccountCode: '1020',
      confidence: 0.9,
    };
  }

  // Utilities
  if (/ELECTRICITY|BESCOM|TATA\s*POWER|AIRTEL|JIO|VODAFONE|INTERNET|BROADBAND|WATER\s*BILL|GAS/.test(upper) && debit > 0) {
    return {
      txnType: 'SUPPLIER_PAYMENT',
      category: 'Utilities & Telecom',
      debitAccountCode: '6030',
      creditAccountCode: '1020',
      confidence: 0.89,
    };
  }

  // Payment rail extraction (UPI / NEFT / RTGS / IMPS)
  let rail: TransactionType = 'UNKNOWN';
  if (/UPI/.test(upper)) rail = 'UPI';
  else if (/NEFT/.test(upper)) rail = 'NEFT';
  else if (/RTGS/.test(upper)) rail = 'RTGS';
  else if (/IMPS/.test(upper)) rail = 'IMPS';
  else if (/REFUND|REVERSAL/.test(upper)) rail = 'REFUND';

  // Extract probable counterparty from UPI/NEFT slash segments
  const parts = description.split(/[/-]/).map((s) => s.trim()).filter((s) => s.length > 2 && !/^(UPI|NEFT|RTGS|IMPS|CR|DR|\d+)$/i.test(s));
  const counterparty = parts[0] ? parts[0].slice(0, 48) : undefined;

  if (credit > 0) {
    return {
      txnType: rail === 'UNKNOWN' ? 'CUSTOMER_RECEIPT' : rail,
      category: 'Customer Receipt / Sales',
      debitAccountCode: '1020',
      creditAccountCode: '4010',
      confidence: rail !== 'UNKNOWN' ? 0.78 : 0.62,
      counterparty,
    };
  }

  if (/SUPPLIER|VENDOR|TRADERS|ENTERPRISES|WHOLESALE|INV|BILL|PURCHASE/.test(upper)) {
    return {
      txnType: rail === 'UNKNOWN' ? 'SUPPLIER_PAYMENT' : rail,
      category: 'Purchases / Supplier Payment',
      debitAccountCode: '5010',
      creditAccountCode: '1020',
      confidence: 0.82,
      counterparty,
    };
  }

  return {
    txnType: rail,
    category: 'Operating Expense (Review)',
    debitAccountCode: '6110',
    creditAccountCode: '1020',
    confidence: 0.55,
    counterparty,
  };
}

export function parseSpreadsheetBuffer(buffer: Buffer, filename: string): {
  extracted: ExtractedDocumentData;
  rawTextPreview: string;
} {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

  // Scan top 25 rows for metadata (Bank name, Account No, Opening Balance, Closing Balance)
  let bankName: string | undefined;
  let maskedAccountNumber: string | undefined;
  let openingBalance: number | null = null;
  let closingBalance: number | null = null;
  let currency = 'INR';

  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const line = rows[i].map((c) => String(c || '').trim()).filter(Boolean).join(' ');
    if (!line) continue;
    if (/HDFC|ICICI|SBI|STATE BANK|AXIS|KOTAK|YES BANK|INDUSIND|PNB|BANK OF BARODA|CANARA|IDFC|CHASE|CITI|HSBC|BARCLAYS|WELLS FARGO|BANK OF AMERICA|REVOLUT|WISE|MERCURY/i.test(line) && !bankName) {
      bankName = line.match(/(HDFC|ICICI|SBI|State Bank of India|Axis Bank|Kotak|Yes Bank|IndusInd|PNB|Bank of Baroda|Canara Bank|IDFC|Chase|Citibank|HSBC|Barclays|Wells Fargo|Bank of America|Revolut|Wise|Mercury)/i)?.[0] || undefined;
    }
    const accMatch = line.match(/(?:account|a\/c|acct)[\s:#.-]*(?:no\.?|number)?[\s:#.-]*([X*\d]{4,20})/i);
    if (accMatch && !maskedAccountNumber) {
      const rawAcc = accMatch[1];
      maskedAccountNumber = rawAcc.length > 4 ? `XXXX${rawAcc.slice(-4)}` : rawAcc;
    }
    const openMatch = line.match(/opening\s*bal(?:ance)?[\s:=-]*([₹$€£\d,.-]+)/i);
    if (openMatch && openingBalance === null) openingBalance = normalizeNumber(openMatch[1]);
    const closeMatch = line.match(/closing\s*bal(?:ance)?[\s:=-]*([₹$€£\d,.-]+)/i);
    if (closeMatch && closingBalance === null) closingBalance = normalizeNumber(closeMatch[1]);
    if (/\bUSD\b|\$/.test(line)) currency = 'USD';
    else if (/\bEUR\b|€/.test(line)) currency = 'EUR';
    else if (/\bGBP\b|£/.test(line)) currency = 'GBP';
  }

  // Locate header row (scan up to 50 rows for real bank exports with long headers)
  let headerIdx = -1;
  let colMap = {
    date: -1,
    valueDate: -1,
    desc: -1,
    ref: -1,
    debit: -1,
    credit: -1,
    amount: -1,
    drCr: -1,
    balance: -1,
    gstin: -1,
    tax: -1,
  };

  for (let i = 0; i < Math.min(rows.length, 50); i++) {
    const cells = rows[i].map((c) => String(c || '').trim().toLowerCase());
    const hasDate = cells.findIndex((c) => /^(txn\s*date|transaction\s*date|posting\s*date|post\s*date|trans\s*date|date|invoice\s*date|dt|value\s*dt)$/.test(c) || c.includes('date'));
    const hasDesc = cells.findIndex((c) => /(description|narration|particulars|details|memo|remarks|payee|party|vendor|customer|merchant)/.test(c));
    const hasMoneyCol = cells.some((c) => /(debit|credit|amount|withdrawal|deposit|amt|dr|cr)/.test(c));
    if (hasDate !== -1 && (hasDesc !== -1 || hasMoneyCol)) {
      headerIdx = i;
      colMap.date = hasDate;
      colMap.valueDate = cells.findIndex((c, idx) => idx !== hasDate && /(value\s*date|val\s*dt|value\s*dt)/.test(c));
      colMap.desc = hasDesc !== -1 ? hasDesc : cells.findIndex((c, idx) => idx !== hasDate && c.length > 0);
      colMap.ref = cells.findIndex((c) => /(ref|chq|cheque|utr|voucher|invoice\s*no)/.test(c));
      colMap.debit = cells.findIndex((c) => /(debit|withdrawal|dr\s*amt|paid\s*out|outflow|^dr$)/.test(c));
      colMap.credit = cells.findIndex((c) => /(credit|deposit|cr\s*amt|paid\s*in|inflow|^cr$)/.test(c));
      colMap.amount = cells.findIndex((c) => /^(amount|txn\s*amount|transaction\s*amount|amt|total|net\s*amount)/.test(c) || c.includes('amount'));
      colMap.drCr = cells.findIndex((c) => /^(dr\/cr|cr\/dr|cr\s*\/\s*dr|type|d\/c|txn\s*type)$/.test(c));
      colMap.balance = cells.findIndex((c) => /(balance|running\s*bal|closing\s*bal|avail\s*bal)/.test(c));
      colMap.gstin = cells.findIndex((c) => /gstin/.test(c));
      colMap.tax = cells.findIndex((c) => /(gst|tax\s*amount|cgst|igst)/.test(c));
      break;
    }
  }

  const transactions: ParsedTransactionDraft[] = [];

  if (headerIdx !== -1) {
    for (let r = headerIdx + 1; r < rows.length; r++) {
      const row = rows[r];
      if (!row || row.every((c) => String(c || '').trim() === '')) continue;

      const rawDate = row[colMap.date];
      const rawDesc = colMap.desc >= 0 ? String(row[colMap.desc] || '').trim() : '';
      const rawLine = row.map((c) => String(c || '')).join(' ').toLowerCase();

      // Skip summary/total rows at bottom
      if (/^(total|grand total|opening balance|closing balance|summary)/.test(rawDesc.toLowerCase()) || (!rawDate && rawLine.includes('total'))) {
        if (rawLine.includes('closing') && colMap.balance >= 0) {
          const b = normalizeNumber(row[colMap.balance]);
          if (b !== 0) closingBalance = b;
        }
        continue;
      }

      if (!rawDate && !rawDesc) continue;

      let debit = colMap.debit >= 0 ? normalizeNumber(row[colMap.debit]) : 0;
      let credit = colMap.credit >= 0 ? normalizeNumber(row[colMap.credit]) : 0;

      // Support single Amount column with negative sign or Dr/Cr column
      if (debit === 0 && credit === 0 && colMap.amount >= 0) {
        const amt = normalizeNumber(row[colMap.amount]);
        const indicator = colMap.drCr >= 0 ? String(row[colMap.drCr] || '').trim().toUpperCase() : '';
        if (indicator === 'DR' || indicator === 'D' || indicator === 'DEBIT' || amt < 0) {
          debit = Math.abs(amt);
        } else if (indicator === 'CR' || indicator === 'C' || indicator === 'CREDIT' || amt > 0) {
          credit = Math.abs(amt);
        }
      }

      // Handle reversed sign inside debit/credit columns
      if (debit < 0) debit = Math.abs(debit);
      if (credit < 0) credit = Math.abs(credit);

      const runningBalance = colMap.balance >= 0 && String(row[colMap.balance] || '').trim() !== ''
        ? normalizeNumber(row[colMap.balance])
        : null;

      if (debit === 0 && credit === 0 && runningBalance === null) continue;

      const desc = rawDesc || 'Unspecified Transaction';
      const inferred = inferTransactionClassification(desc, debit, credit);
      const gstAmt = colMap.tax >= 0 ? normalizeNumber(row[colMap.tax]) : 0;

      transactions.push({
        sourceRef: `Sheet:${sheetName}:Row:${r + 1}`,
        txnDate: normalizeDate(rawDate),
        valueDate: colMap.valueDate >= 0 && row[colMap.valueDate] ? normalizeDate(row[colMap.valueDate]) : undefined,
        description: desc,
        originalDescription: desc,
        referenceNo: colMap.ref >= 0 ? String(row[colMap.ref] || '').trim() || undefined : undefined,
        debitAmount: Number(debit.toFixed(2)),
        creditAmount: Number(credit.toFixed(2)),
        runningBalance: runningBalance !== null ? Number(runningBalance.toFixed(2)) : null,
        currency,
        txnType: inferred.txnType,
        category: inferred.category,
        counterparty: inferred.counterparty,
        counterpartyGstin: colMap.gstin >= 0 ? String(row[colMap.gstin] || '').trim() || undefined : undefined,
        cgstAmount: gstAmt > 0 ? Number((gstAmt / 2).toFixed(2)) : 0,
        sgstAmount: gstAmt > 0 ? Number((gstAmt / 2).toFixed(2)) : 0,
        confidenceScore: rawDesc ? inferred.confidence : Math.min(inferred.confidence, 0.45),
        suggestedDebitAccountCode: inferred.debitAccountCode,
        suggestedCreditAccountCode: inferred.creditAccountCode,
      });
    }
  }

  // Infer opening/closing balance from running balance if missing in header
  if (transactions.length > 0) {
    const first = transactions[0];
    const last = transactions[transactions.length - 1];
    if (openingBalance === null && first.runningBalance !== null && first.runningBalance !== undefined) {
      openingBalance = Number((first.runningBalance - first.creditAmount + first.debitAmount).toFixed(2));
    }
    if (closingBalance === null && last.runningBalance !== null && last.runningBalance !== undefined) {
      closingBalance = last.runningBalance;
    }
  }

  const dates = transactions.map((t) => t.txnDate).sort();
  const isInvoiceSheet = /invoice|purchase|sales|gst|register/i.test(filename);
  const category = isInvoiceSheet
    ? /sales/i.test(filename)
      ? 'sales_invoice'
      : 'purchase_invoice'
    : 'bank_statement';

  const rawTextPreview = rows.slice(0, 80).map((r) => r.join(' | ')).join('\n');

  return {
    extracted: {
      category,
      confidence: headerIdx !== -1 && transactions.length > 0 ? 0.94 : 0.45,
      bankName: bankName || (category === 'bank_statement' ? 'Imported Bank Account' : undefined),
      maskedAccountNumber,
      currency,
      periodStart: dates[0],
      periodEnd: dates[dates.length - 1],
      openingBalance,
      closingBalance,
      summaryNotes: `Parsed ${transactions.length} rows deterministically from ${sheetName} in ${filename}.`,
      transactions,
    },
    rawTextPreview,
  };
}

export function parseMt940(text: string): ExtractedDocumentData {
  const accMatch = text.match(/:25:([^\r\n]+)/);
  const openMatch = text.match(/:60[FM]:([CD])(\d{6})([A-Z]{3})([\d,]+)/);
  const closeMatch = text.match(/:62[FM]:([CD])(\d{6})([A-Z]{3})([\d,]+)/);

  const parseMtAmt = (s: string) => parseFloat(s.replace(',', '.')) || 0;
  const parseMtDate = (yymmdd: string) => `20${yymmdd.slice(0, 2)}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;

  let currency = openMatch?.[3] || closeMatch?.[3] || 'EUR';
  let openingBalance = openMatch ? parseMtAmt(openMatch[4]) * (openMatch[1] === 'D' ? -1 : 1) : null;
  let closingBalance = closeMatch ? parseMtAmt(closeMatch[4]) * (closeMatch[1] === 'D' ? -1 : 1) : null;

  const transactions: ParsedTransactionDraft[] = [];
  const lineRegex = /:61:(\d{6})(?:\d{4})?(C|D|RC|RD)([\d,]+)[A-Z0-9]*([^\r\n]*)(?:\r?\n:86:([\s\S]*?))?(?=\r?\n:\d{2}[A-Z]?:|$)/g;
  let match: RegExpExecArray | null;
  let idx = 1;
  while ((match = lineRegex.exec(text)) !== null) {
    const txnDate = parseMtDate(match[1]);
    const dc = match[2];
    const amt = parseMtAmt(match[3]);
    const ref = match[4]?.trim();
    const narrative = (match[5] || ref || 'SWIFT MT940 Entry').replace(/\r?\n/g, ' ').trim();
    const isCredit = dc === 'C' || dc === 'RD';
    const debitAmount = isCredit ? 0 : amt;
    const creditAmount = isCredit ? amt : 0;
    const inferred = inferTransactionClassification(narrative, debitAmount, creditAmount);

    transactions.push({
      sourceRef: `MT940:Line:${idx++}`,
      txnDate,
      description: narrative,
      originalDescription: narrative,
      referenceNo: ref || undefined,
      debitAmount,
      creditAmount,
      currency,
      txnType: inferred.txnType,
      category: inferred.category,
      counterparty: inferred.counterparty,
      confidenceScore: inferred.confidence,
      suggestedDebitAccountCode: inferred.debitAccountCode,
      suggestedCreditAccountCode: inferred.creditAccountCode,
    });
  }

  const dates = transactions.map((t) => t.txnDate).sort();
  return {
    category: 'bank_statement',
    confidence: 0.96,
    bankName: 'SWIFT MT940 Statement',
    maskedAccountNumber: accMatch ? `XXXX${accMatch[1].trim().slice(-4)}` : undefined,
    currency,
    periodStart: dates[0],
    periodEnd: dates[dates.length - 1],
    openingBalance,
    closingBalance,
    summaryNotes: `Parsed ${transactions.length} SWIFT MT940 entries.`,
    transactions,
  };
}

export function parseOfx(text: string): ExtractedDocumentData {
  const curMatch = text.match(/<CURDEF>([^<\r\n]+)/i);
  const accMatch = text.match(/<ACCTID>([^<\r\n]+)/i);
  const balMatch = text.match(/<LEDGERBAL>[\s\S]*?<BALAMT>([^<\r\n]+)/i);
  const currency = curMatch?.[1]?.trim() || 'USD';
  const closingBalance = balMatch ? normalizeNumber(balMatch[1]) : null;

  const transactions: ParsedTransactionDraft[] = [];
  const trnRegex = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
  let m: RegExpExecArray | null;
  let idx = 1;
  while ((m = trnRegex.exec(text)) !== null) {
    const block = m[1];
    const dt = block.match(/<DTPOSTED>(\d{8})/i)?.[1] || '';
    const amt = normalizeNumber(block.match(/<TRNAMT>([^<\r\n]+)/i)?.[1] || '0');
    const name = block.match(/<NAME>([^<\r\n]+)/i)?.[1]?.trim() || '';
    const memo = block.match(/<MEMO>([^<\r\n]+)/i)?.[1]?.trim() || '';
    const fitid = block.match(/<FITID>([^<\r\n]+)/i)?.[1]?.trim() || undefined;
    const desc = [name, memo].filter(Boolean).join(' - ') || 'OFX Transaction';
    const debitAmount = amt < 0 ? Math.abs(amt) : 0;
    const creditAmount = amt > 0 ? amt : 0;
    const inferred = inferTransactionClassification(desc, debitAmount, creditAmount);

    transactions.push({
      sourceRef: `OFX:Trn:${idx++}`,
      txnDate: normalizeDate(dt),
      description: desc,
      originalDescription: desc,
      referenceNo: fitid,
      debitAmount,
      creditAmount,
      currency,
      txnType: inferred.txnType,
      category: inferred.category,
      counterparty: inferred.counterparty,
      confidenceScore: inferred.confidence,
      suggestedDebitAccountCode: inferred.debitAccountCode,
      suggestedCreditAccountCode: inferred.creditAccountCode,
    });
  }

  let openingBalance: number | null = null;
  if (closingBalance !== null && transactions.length > 0) {
    const net = transactions.reduce((acc, t) => acc + t.creditAmount - t.debitAmount, 0);
    openingBalance = Number((closingBalance - net).toFixed(2));
  }

  const dates = transactions.map((t) => t.txnDate).sort();
  return {
    category: 'bank_statement',
    confidence: 0.96,
    bankName: 'OFX / QFX Financial Institution',
    maskedAccountNumber: accMatch ? `XXXX${accMatch[1].trim().slice(-4)}` : undefined,
    currency,
    periodStart: dates[0],
    periodEnd: dates[dates.length - 1],
    openingBalance,
    closingBalance,
    summaryNotes: `Parsed ${transactions.length} OFX/QFX statement entries.`,
    transactions,
  };
}

export function parseCamtXml(xmlText: string): ExtractedDocumentData {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
  const obj = parser.parse(xmlText);
  const doc = obj?.Document || obj;
  const stmt =
    doc?.BkToCstmrStmt?.Stmt ||
    doc?.BkToCstmrDbtCdtNtfctn?.Ntfctn ||
    {};

  const stmtObj = Array.isArray(stmt) ? stmt[0] : stmt;
  const iban = stmtObj?.Acct?.Id?.IBAN || stmtObj?.Acct?.Id?.Othr?.Id;
  const currency = stmtObj?.Acct?.Ccy || 'EUR';

  let openingBalance: number | null = null;
  let closingBalance: number | null = null;
  const bals = Array.isArray(stmtObj?.Bal) ? stmtObj.Bal : stmtObj?.Bal ? [stmtObj.Bal] : [];
  for (const b of bals) {
    const code = b?.Tp?.CdOrPrtry?.Cd;
    const rawAmt = typeof b?.Amt === 'object' ? b.Amt['#text'] : b?.Amt;
    const amt = normalizeNumber(rawAmt) * (b?.CdtDbtInd === 'DBIT' ? -1 : 1);
    if (code === 'OPBD' || code === 'PRCD') openingBalance = amt;
    if (code === 'CLBD') closingBalance = amt;
  }

  const entries = Array.isArray(stmtObj?.Ntry) ? stmtObj.Ntry : stmtObj?.Ntry ? [stmtObj.Ntry] : [];
  const transactions: ParsedTransactionDraft[] = entries.map((e: any, idx: number) => {
    const rawAmt = typeof e?.Amt === 'object' ? e.Amt['#text'] : e?.Amt;
    const amt = Math.abs(normalizeNumber(rawAmt));
    const isCredit = e?.CdtDbtInd === 'CRDT';
    const dt = e?.BookgDt?.Dt || e?.BookgDt?.DtTm || e?.ValDt?.Dt || '';
    const rmt = e?.NtryDtls?.TxDtls?.RmtInf?.Ustrd || e?.AddtlNtryInf || 'ISO 20022 CAMT Entry';
    const desc = Array.isArray(rmt) ? rmt.join(' ') : String(rmt);
    const ref = e?.NtryRef || e?.AcctSvcrRef;
    const debitAmount = isCredit ? 0 : amt;
    const creditAmount = isCredit ? amt : 0;
    const inferred = inferTransactionClassification(desc, debitAmount, creditAmount);

    return {
      sourceRef: `CAMT:Ntry:${idx + 1}`,
      txnDate: normalizeDate(dt),
      description: desc,
      originalDescription: desc,
      referenceNo: ref ? String(ref) : undefined,
      debitAmount,
      creditAmount,
      currency: (typeof e?.Amt === 'object' ? e.Amt['@_Ccy'] : null) || currency,
      txnType: inferred.txnType,
      category: inferred.category,
      counterparty: inferred.counterparty,
      confidenceScore: inferred.confidence,
      suggestedDebitAccountCode: inferred.debitAccountCode,
      suggestedCreditAccountCode: inferred.creditAccountCode,
    };
  });

  const dates = transactions.map((t) => t.txnDate).sort();
  return {
    category: 'bank_statement',
    confidence: 0.97,
    bankName: 'ISO 20022 CAMT Statement',
    maskedAccountNumber: iban ? `XXXX${String(iban).slice(-4)}` : undefined,
    currency,
    periodStart: dates[0],
    periodEnd: dates[dates.length - 1],
    openingBalance,
    closingBalance,
    summaryNotes: `Parsed ${transactions.length} ISO 20022 CAMT entries.`,
    transactions,
  };
}

export function parseQif(text: string): ExtractedDocumentData {
  const blocks = text.split(/^\^/m).map((b) => b.trim()).filter(Boolean);
  const transactions: ParsedTransactionDraft[] = [];
  let idx = 1;
  for (const block of blocks) {
    if (block.startsWith('!Type:') && !block.includes('\nD')) continue;
    const lines = block.split(/\r?\n/);
    let date = '';
    let amt = 0;
    let payee = '';
    let memo = '';
    let ref = '';
    for (const line of lines) {
      if (line.startsWith('!')) continue;
      const code = line[0];
      const val = line.slice(1).trim();
      if (code === 'D') date = val;
      else if (code === 'T' || code === 'U') amt = normalizeNumber(val);
      else if (code === 'P') payee = val;
      else if (code === 'M') memo = val;
      else if (code === 'N') ref = val;
    }
    if (!date && amt === 0 && !payee) continue;
    const desc = [payee, memo].filter(Boolean).join(' - ') || 'QIF Entry';
    const debitAmount = amt < 0 ? Math.abs(amt) : 0;
    const creditAmount = amt > 0 ? amt : 0;
    const inferred = inferTransactionClassification(desc, debitAmount, creditAmount);

    transactions.push({
      sourceRef: `QIF:Record:${idx++}`,
      txnDate: normalizeDate(date),
      description: desc,
      originalDescription: desc,
      referenceNo: ref || undefined,
      debitAmount,
      creditAmount,
      currency: 'USD',
      txnType: inferred.txnType,
      category: inferred.category,
      counterparty: payee || inferred.counterparty,
      confidenceScore: inferred.confidence,
      suggestedDebitAccountCode: inferred.debitAccountCode,
      suggestedCreditAccountCode: inferred.creditAccountCode,
    });
  }

  const dates = transactions.map((t) => t.txnDate).sort();
  return {
    category: 'bank_statement',
    confidence: 0.92,
    bankName: 'QIF Ledger Import',
    currency: 'USD',
    periodStart: dates[0],
    periodEnd: dates[dates.length - 1],
    summaryNotes: `Parsed ${transactions.length} QIF transactions.`,
    transactions,
  };
}

export async function extractPlainTextFromDocument(
  buffer: Buffer,
  format: string
): Promise<string> {
  if (format === 'DOCX') {
    const res = await mammoth.extractRawText({ buffer });
    return res.value;
  }
  if (format === 'RTF') {
    const raw = buffer.toString('utf8');
    return raw
      .replace(/\\par[d]?/g, '\n')
      .replace(/\\tab/g, '\t')
      .replace(/\\[a-z]+\d*\s?/gi, '')
      .replace(/[{}]/g, '')
      .trim();
  }
  if (format === 'HTML') {
    const raw = buffer.toString('utf8');
    return raw
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<\/(tr|p|div|li|h[1-6])>/gi, '\n')
      .replace(/<\/(td|th)>/gi, ' | ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .trim();
  }
  if (format === 'ODT' || format === 'PPTX') {
    const AdmZip = (await import('adm-zip')).default;
    const zip = new AdmZip(buffer);
    const texts: string[] = [];
    for (const entry of zip.getEntries()) {
      if (entry.entryName.endsWith('.xml')) {
        const xml = entry.getData().toString('utf8');
        const stripped = xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (stripped) texts.push(stripped);
      }
    }
    return texts.join('\n');
  }
  return buffer.toString('utf8');
}

export async function extractPdfText(buffer: Buffer): Promise<string> {
  try {
    const { extractText } = await import('unpdf');
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    const rawText: unknown = result?.text;
    if (typeof rawText === 'string') return rawText;
    if (Array.isArray(rawText)) return rawText.join('\n');
    return '';
  } catch {
    return '';
  }
}

export function parseBankStatementText(text: string, filename: string): ExtractedDocumentData | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  if (lines.length === 0) return null;

  let bankName: string | undefined;
  let maskedAccountNumber: string | undefined;
  let openingBalance: number | null = null;
  let closingBalance: number | null = null;
  let currency = 'INR';

  for (const line of lines.slice(0, 40)) {
    if (
      /HDFC|ICICI|SBI|STATE BANK|AXIS|KOTAK|YES BANK|INDUSIND|PNB|BANK OF BARODA|CANARA|IDFC|CHASE|CITI|HSBC|BARCLAYS|WELLS FARGO|BANK OF AMERICA|REVOLUT|WISE|MERCURY/i.test(
        line
      ) &&
      !bankName
    ) {
      bankName =
        line.match(
          /(HDFC|ICICI|SBI|State Bank of India|Axis Bank|Kotak|Yes Bank|IndusInd|PNB|Bank of Baroda|Canara Bank|IDFC|Chase|Citibank|HSBC|Barclays|Wells Fargo|Bank of America|Revolut|Wise|Mercury)/i
        )?.[0] || undefined;
    }
    const accMatch = line.match(/(?:account|a\/c|acct)[\s:#.-]*(?:no\.?|number)?[\s:#.-]*([X*\d]{4,20})/i);
    if (accMatch && !maskedAccountNumber) {
      const rawAcc = accMatch[1];
      maskedAccountNumber = rawAcc.length > 4 ? `XXXX${rawAcc.slice(-4)}` : rawAcc;
    }
    const openMatch = line.match(/opening\s*bal(?:ance)?[\s:=-]*([₹$€£\d,.-]+)/i);
    if (openMatch && openingBalance === null) openingBalance = normalizeNumber(openMatch[1]);
    const closeMatch = line.match(/closing\s*bal(?:ance)?[\s:=-]*([₹$€£\d,.-]+)/i);
    if (closeMatch && closingBalance === null) closingBalance = normalizeNumber(closeMatch[1]);
    if (/\bUSD\b|\$/.test(line)) currency = 'USD';
    else if (/\bEUR\b|€/.test(line)) currency = 'EUR';
    else if (/\bGBP\b|£/.test(line)) currency = 'GBP';
  }

  const dateLineRegex =
    /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}|\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{2,4})\s+(.+)$/;
  const amtTokenRegex = /(?:[₹$€£]\s*)?-?\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})(?:\s*(?:Cr|Dr))?/gi;

  // Group multi-line bank narrations under the date-starting row
  const groupedRows: Array<{ dateStr: string; body: string }> = [];
  for (const line of lines) {
    const m = line.match(dateLineRegex);
    if (m) {
      groupedRows.push({ dateStr: m[1], body: m[2] });
    } else if (
      groupedRows.length > 0 &&
      !/^(page\s+\d+|statement\s+summary|opening\s+balance|closing\s+balance|date\s+)/i.test(line)
    ) {
      // Append continuation lines if previous row has no amounts yet
      const prev = groupedRows[groupedRows.length - 1];
      if (!amtTokenRegex.test(prev.body) && line.length < 140) {
        prev.body = `${prev.body} ${line}`;
      }
      amtTokenRegex.lastIndex = 0;
    }
  }

  const drafts: Array<{
    dateStr: string;
    desc: string;
    nums: number[];
    rawTokens: string[];
  }> = [];

  for (const row of groupedRows) {
    const tokens = row.body.match(amtTokenRegex) || [];
    const firstTok = tokens[0];
    if (!firstTok) continue;
    const nums = tokens.map((t) => normalizeNumber(t));
    // Strip trailing monetary tokens from description
    const firstAmtIdx = row.body.indexOf(firstTok);
    const desc = (firstAmtIdx > 0 ? row.body.slice(0, firstAmtIdx) : row.body).trim() || 'Bank Statement Entry';
    drafts.push({ dateStr: row.dateStr, desc, nums, rawTokens: tokens });
  }

  if (drafts.length === 0) return null;

  const transactions: ParsedTransactionDraft[] = [];
  let prevBalance = openingBalance;

  drafts.forEach((d, idx) => {
    let debit = 0;
    let credit = 0;
    let runningBalance: number | null = null;

    if (d.nums.length >= 3) {
      // [debit, credit, balance] or [withdrawal, deposit, balance]
      const a = Math.abs(d.nums[d.nums.length - 3]);
      const b = Math.abs(d.nums[d.nums.length - 2]);
      runningBalance = Number(d.nums[d.nums.length - 1].toFixed(2));
      if (prevBalance !== null) {
        const delta = Number((runningBalance - prevBalance).toFixed(2));
        if (delta >= 0) credit = Math.abs(delta) || b || a;
        else debit = Math.abs(delta) || a || b;
      } else {
        debit = a;
        credit = b;
      }
    } else if (d.nums.length === 2) {
      // Common format: [amount, runningBalance]
      const amt = Math.abs(d.nums[0]);
      const bal = Number(d.nums[1].toFixed(2));
      const lastTok = d.rawTokens[0].toUpperCase();
      runningBalance = bal;

      if (/\bCR\b/.test(lastTok)) {
        credit = amt;
      } else if (/\bDR\b/.test(lastTok)) {
        debit = amt;
      } else if (prevBalance !== null) {
        const delta = Number((bal - prevBalance).toFixed(2));
        if (delta > 0.01) credit = amt;
        else debit = amt;
      } else if (/CR|SALARY|DEPOSIT|INTEREST|REFUND|RECEIVED/i.test(d.desc)) {
        credit = amt;
      } else {
        debit = amt;
      }
    } else if (d.nums.length === 1) {
      const tok = d.rawTokens[0].toUpperCase();
      const amt = Math.abs(d.nums[0]);
      if (/\bCR\b/.test(tok) || d.nums[0] > 0 && /CR|SALARY|DEPOSIT|INTEREST|REFUND/i.test(d.desc)) {
        credit = amt;
      } else {
        debit = amt;
      }
    }

    if (runningBalance !== null) {
      prevBalance = runningBalance;
    }

    const inferred = inferTransactionClassification(d.desc, debit, credit);
    transactions.push({
      sourceRef: `PDF:Row:${idx + 1}`,
      txnDate: normalizeDate(d.dateStr),
      description: d.desc,
      originalDescription: d.desc,
      debitAmount: Number(debit.toFixed(2)),
      creditAmount: Number(credit.toFixed(2)),
      runningBalance,
      currency,
      txnType: inferred.txnType,
      category: inferred.category,
      counterparty: inferred.counterparty,
      confidenceScore: runningBalance !== null ? 0.88 : inferred.confidence,
      suggestedDebitAccountCode: inferred.debitAccountCode,
      suggestedCreditAccountCode: inferred.creditAccountCode,
    });
  });

  if (transactions.length === 0) return null;

  if (openingBalance === null && transactions[0].runningBalance !== null && transactions[0].runningBalance !== undefined) {
    openingBalance = Number(
      (transactions[0].runningBalance - transactions[0].creditAmount + transactions[0].debitAmount).toFixed(2)
    );
  }
  const last = transactions[transactions.length - 1];
  if (closingBalance === null && last.runningBalance !== null && last.runningBalance !== undefined) {
    closingBalance = last.runningBalance;
  }

  const dates = transactions.map((t) => t.txnDate).sort();
  return {
    category: 'bank_statement',
    confidence: 0.86,
    bankName: bankName || 'Imported PDF Bank Statement',
    maskedAccountNumber,
    currency,
    periodStart: dates[0],
    periodEnd: dates[dates.length - 1],
    openingBalance,
    closingBalance,
    summaryNotes: `Extracted ${transactions.length} transactions from digital PDF text (${filename}).`,
    transactions,
  };
}

