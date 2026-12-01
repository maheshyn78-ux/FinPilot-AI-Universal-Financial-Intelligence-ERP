import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'finpilot.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      profile_type TEXT NOT NULL DEFAULT 'business',
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      workspace_type TEXT NOT NULL DEFAULT 'business',
      gstin TEXT,
      pan TEXT,
      country TEXT NOT NULL DEFAULT 'India',
      currency TEXT NOT NULL DEFAULT 'INR',
      fiscal_year_start TEXT NOT NULL DEFAULT '04-01',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS org_members (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(org_id, user_id),
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bank_accounts (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      bank_name TEXT NOT NULL,
      account_holder TEXT,
      masked_number TEXT NOT NULL,
      ifsc_or_swift TEXT,
      account_type TEXT NOT NULL DEFAULT 'current',
      currency TEXT NOT NULL DEFAULT 'INR',
      opening_balance REAL NOT NULL DEFAULT 0,
      current_balance REAL NOT NULL DEFAULT 0,
      last_validated_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      bank_account_id TEXT,
      filename TEXT NOT NULL,
      original_extension TEXT,
      detected_mime TEXT,
      detected_format TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      sha256_hash TEXT NOT NULL,
      doc_category TEXT NOT NULL DEFAULT 'other',
      status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      conversion_suggestion TEXT,
      extracted_summary_json TEXT,
      period_start TEXT,
      period_end TEXT,
      opening_balance REAL,
      closing_balance REAL,
      balance_validated INTEGER DEFAULT 0,
      balance_discrepancy REAL DEFAULT 0,
      page_count INTEGER DEFAULT 1,
      parent_archive_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS document_jobs (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      org_id TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued',
      message TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chart_of_accounts (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      account_type TEXT NOT NULL,
      sub_type TEXT NOT NULL,
      normal_balance TEXT NOT NULL,
      opening_balance REAL NOT NULL DEFAULT 0,
      is_system INTEGER NOT NULL DEFAULT 1,
      UNIQUE(org_id, code),
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS journal_entries (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      entry_number TEXT NOT NULL,
      entry_date TEXT NOT NULL,
      narration TEXT NOT NULL,
      source_document_id TEXT,
      source_transaction_id TEXT,
      entry_type TEXT NOT NULL DEFAULT 'standard',
      status TEXT NOT NULL DEFAULT 'posted',
      reversed_by_id TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS journal_lines (
      id TEXT PRIMARY KEY,
      journal_entry_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      debit_amount REAL NOT NULL DEFAULT 0,
      credit_amount REAL NOT NULL DEFAULT 0,
      description TEXT,
      FOREIGN KEY (journal_entry_id) REFERENCES journal_entries(id) ON DELETE CASCADE,
      FOREIGN KEY (account_id) REFERENCES chart_of_accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      bank_account_id TEXT,
      source_ref TEXT,
      txn_date TEXT NOT NULL,
      value_date TEXT,
      description TEXT NOT NULL,
      original_description TEXT NOT NULL,
      reference_no TEXT,
      txn_type TEXT NOT NULL DEFAULT 'UNKNOWN',
      debit_amount REAL NOT NULL DEFAULT 0,
      credit_amount REAL NOT NULL DEFAULT 0,
      running_balance REAL,
      currency TEXT NOT NULL DEFAULT 'INR',
      category TEXT NOT NULL DEFAULT 'Uncategorized',
      counterparty TEXT,
      counterparty_gstin TEXT,
      debit_account_id TEXT,
      credit_account_id TEXT,
      gst_rate REAL DEFAULT 0,
      cgst_amount REAL DEFAULT 0,
      sgst_amount REAL DEFAULT 0,
      igst_amount REAL DEFAULT 0,
      tds_section TEXT,
      tds_amount REAL DEFAULT 0,
      confidence_score REAL NOT NULL DEFAULT 0.5,
      validation_status TEXT NOT NULL DEFAULT 'valid',
      validation_notes TEXT,
      approval_status TEXT NOT NULL DEFAULT 'pending',
      journal_entry_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tax_records (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      document_id TEXT,
      transaction_id TEXT,
      tax_regime TEXT NOT NULL,
      sub_type TEXT NOT NULL,
      party_name TEXT,
      party_gstin_pan TEXT,
      invoice_no TEXT,
      invoice_date TEXT,
      taxable_value REAL NOT NULL DEFAULT 0,
      gst_rate REAL DEFAULT 0,
      cgst REAL DEFAULT 0,
      sgst REAL DEFAULT 0,
      igst REAL DEFAULT 0,
      tds_section TEXT,
      tds_amount REAL DEFAULT 0,
      verification_status TEXT NOT NULL DEFAULT 'estimated',
      financial_year TEXT NOT NULL DEFAULT '2026-27',
      period_month TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reconciliation_items (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      bank_transaction_id TEXT,
      book_journal_id TEXT,
      match_status TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0,
      difference_amount REAL NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      org_id TEXT,
      user_id TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_conversations (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      structured_data_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (org_id) REFERENCES organizations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS otp_codes (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_txns_org_date ON transactions(org_id, txn_date);
    CREATE INDEX IF NOT EXISTS idx_txns_doc ON transactions(document_id);
    CREATE INDEX IF NOT EXISTS idx_docs_org ON documents(org_id);
    CREATE INDEX IF NOT EXISTS idx_je_org_date ON journal_entries(org_id, entry_date);
    CREATE INDEX IF NOT EXISTS idx_jl_account ON journal_lines(account_id);
    CREATE INDEX IF NOT EXISTS idx_tax_org ON tax_records(org_id, tax_regime);
    CREATE INDEX IF NOT EXISTS idx_otp_email ON otp_codes(email);
  `);
}

export interface DefaultAccountSeed {
  code: string;
  name: string;
  account_type: 'asset' | 'liability' | 'equity' | 'revenue' | 'direct_expense' | 'indirect_expense';
  sub_type: string;
  normal_balance: 'debit' | 'credit';
}

export const DEFAULT_CHART_OF_ACCOUNTS: DefaultAccountSeed[] = [
  // Assets (1000-1999)
  { code: '1010', name: 'Cash in Hand', account_type: 'asset', sub_type: 'cash', normal_balance: 'debit' },
  { code: '1020', name: 'Bank Accounts (Primary)', account_type: 'asset', sub_type: 'bank', normal_balance: 'debit' },
  { code: '1030', name: 'Bank Clearing / Internal Transfers', account_type: 'asset', sub_type: 'bank', normal_balance: 'debit' },
  { code: '1100', name: 'Accounts Receivable (Debtors)', account_type: 'asset', sub_type: 'receivable', normal_balance: 'debit' },
  { code: '1200', name: 'Inventory / Stock-in-Trade', account_type: 'asset', sub_type: 'inventory', normal_balance: 'debit' },
  { code: '1310', name: 'Input GST Credit - CGST', account_type: 'asset', sub_type: 'tax_credit', normal_balance: 'debit' },
  { code: '1320', name: 'Input GST Credit - SGST', account_type: 'asset', sub_type: 'tax_credit', normal_balance: 'debit' },
  { code: '1330', name: 'Input GST Credit - IGST', account_type: 'asset', sub_type: 'tax_credit', normal_balance: 'debit' },
  { code: '1340', name: 'TDS Receivable', account_type: 'asset', sub_type: 'tax_credit', normal_balance: 'debit' },
  { code: '1500', name: 'Fixed Assets (Plant & Equipment)', account_type: 'asset', sub_type: 'fixed_asset', normal_balance: 'debit' },
  { code: '1600', name: 'Investments & Mutual Funds', account_type: 'asset', sub_type: 'investment', normal_balance: 'debit' },

  // Liabilities (2000-2999)
  { code: '2010', name: 'Accounts Payable (Creditors)', account_type: 'liability', sub_type: 'payable', normal_balance: 'credit' },
  { code: '2110', name: 'Output GST Payable - CGST', account_type: 'liability', sub_type: 'tax_liability', normal_balance: 'credit' },
  { code: '2120', name: 'Output GST Payable - SGST', account_type: 'liability', sub_type: 'tax_liability', normal_balance: 'credit' },
  { code: '2130', name: 'Output GST Payable - IGST', account_type: 'liability', sub_type: 'tax_liability', normal_balance: 'credit' },
  { code: '2140', name: 'TDS Payable', account_type: 'liability', sub_type: 'tax_liability', normal_balance: 'credit' },
  { code: '2200', name: 'Credit Card Payable', account_type: 'liability', sub_type: 'current_liability', normal_balance: 'credit' },
  { code: '2300', name: 'Term Loans & Borrowings', account_type: 'liability', sub_type: 'loan', normal_balance: 'credit' },
  { code: '2400', name: 'Accrued Expenses & Provisions', account_type: 'liability', sub_type: 'current_liability', normal_balance: 'credit' },

  // Equity (3000-3999)
  { code: '3010', name: 'Owner / Share Capital', account_type: 'equity', sub_type: 'capital', normal_balance: 'credit' },
  { code: '3020', name: 'Retained Earnings', account_type: 'equity', sub_type: 'retained_earnings', normal_balance: 'credit' },
  { code: '3030', name: 'Owner Drawings / Personal Transfers', account_type: 'equity', sub_type: 'capital', normal_balance: 'debit' },

  // Revenue (4000-4999)
  { code: '4010', name: 'Sales Revenue', account_type: 'revenue', sub_type: 'sales', normal_balance: 'credit' },
  { code: '4020', name: 'Service & Consulting Revenue', account_type: 'revenue', sub_type: 'sales', normal_balance: 'credit' },
  { code: '4030', name: 'Salary Income', account_type: 'revenue', sub_type: 'other_income', normal_balance: 'credit' },
  { code: '4100', name: 'Interest Income', account_type: 'revenue', sub_type: 'other_income', normal_balance: 'credit' },
  { code: '4200', name: 'Other Operating Income & Refunds', account_type: 'revenue', sub_type: 'other_income', normal_balance: 'credit' },

  // Direct Expenses (5000-5999)
  { code: '5010', name: 'Purchases / Cost of Goods Sold', account_type: 'direct_expense', sub_type: 'cogs', normal_balance: 'debit' },
  { code: '5020', name: 'Direct Freight & Subcontractor Costs', account_type: 'direct_expense', sub_type: 'cogs', normal_balance: 'debit' },

  // Indirect / Operating Expenses (6000-6999)
  { code: '6010', name: 'Salaries & Employee Benefits', account_type: 'indirect_expense', sub_type: 'operating_expense', normal_balance: 'debit' },
  { code: '6020', name: 'Rent & Facility Lease', account_type: 'indirect_expense', sub_type: 'operating_expense', normal_balance: 'debit' },
  { code: '6030', name: 'Utilities & Telecom', account_type: 'indirect_expense', sub_type: 'operating_expense', normal_balance: 'debit' },
  { code: '6040', name: 'Software, Cloud & Subscriptions', account_type: 'indirect_expense', sub_type: 'operating_expense', normal_balance: 'debit' },
  { code: '6050', name: 'Marketing & Advertising', account_type: 'indirect_expense', sub_type: 'operating_expense', normal_balance: 'debit' },
  { code: '6060', name: 'Travel & Conveyance', account_type: 'indirect_expense', sub_type: 'operating_expense', normal_balance: 'debit' },
  { code: '6070', name: 'Professional & Legal Fees', account_type: 'indirect_expense', sub_type: 'operating_expense', normal_balance: 'debit' },
  { code: '6080', name: 'Bank Charges & Payment Gateway Fees', account_type: 'indirect_expense', sub_type: 'finance_cost', normal_balance: 'debit' },
  { code: '6090', name: 'Interest & Finance Costs', account_type: 'indirect_expense', sub_type: 'finance_cost', normal_balance: 'debit' },
  { code: '6100', name: 'Depreciation & Amortization', account_type: 'indirect_expense', sub_type: 'depreciation', normal_balance: 'debit' },
  { code: '6110', name: 'Office & Administrative Expenses', account_type: 'indirect_expense', sub_type: 'operating_expense', normal_balance: 'debit' },
  { code: '6200', name: 'Income Tax Expense', account_type: 'indirect_expense', sub_type: 'tax_expense', normal_balance: 'debit' },
  { code: '6990', name: 'Suspense / Unclassified Expense', account_type: 'indirect_expense', sub_type: 'operating_expense', normal_balance: 'debit' },
];

export function seedChartOfAccounts(orgId: string): void {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO chart_of_accounts (id, org_id, code, name, account_type, sub_type, normal_balance, opening_balance, is_system)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1)
  `);
  const tx = db.transaction(() => {
    for (const acc of DEFAULT_CHART_OF_ACCOUNTS) {
      insert.run(`${orgId}_${acc.code}`, orgId, acc.code, acc.name, acc.account_type, acc.sub_type, acc.normal_balance);
    }
  });
  tx();
}

export function logAudit(
  orgId: string | null,
  userId: string,
  action: string,
  entityType: string,
  entityId: string | null,
  details?: Record<string, unknown>
): void {
  const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  db.prepare(`
    INSERT INTO audit_logs (id, org_id, user_id, action, entity_type, entity_id, details_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, orgId, userId, action, entityType, entityId, details ? JSON.stringify(details) : null);
}
