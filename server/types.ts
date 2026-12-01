export type UserRole = 'admin' | 'accountant' | 'viewer';
export type UserProfileType =
  | 'individual'
  | 'salaried'
  | 'freelancer'
  | 'shop_owner'
  | 'startup'
  | 'sme'
  | 'ca_firm'
  | 'enterprise';

export type WorkspaceType = 'personal' | 'business';

export type DocumentCategory =
  | 'bank_statement'
  | 'savings_statement'
  | 'current_statement'
  | 'credit_card_statement'
  | 'loan_statement'
  | 'salary_slip'
  | 'purchase_invoice'
  | 'sales_invoice'
  | 'receipt'
  | 'payment_receipt'
  | 'expense_bill'
  | 'tax_invoice'
  | 'gst_document'
  | 'tds_certificate'
  | 'financial_report'
  | 'balance_sheet'
  | 'profit_and_loss'
  | 'trial_balance'
  | 'ledger_export'
  | 'payroll_record'
  | 'investment_statement'
  | 'unsupported'
  | 'other';

export type DocumentStatus =
  | 'queued'
  | 'processing'
  | 'extracted'
  | 'needs_review'
  | 'approved'
  | 'failed'
  | 'unsupported'
  | 'password_required';

export type TransactionType =
  | 'UPI'
  | 'NEFT'
  | 'RTGS'
  | 'IMPS'
  | 'CASH_DEPOSIT'
  | 'ATM_WITHDRAWAL'
  | 'BANK_CHARGE'
  | 'INTEREST'
  | 'LOAN_PAYMENT'
  | 'SALARY'
  | 'CUSTOMER_RECEIPT'
  | 'SUPPLIER_PAYMENT'
  | 'INTERNAL_TRANSFER'
  | 'REFUND'
  | 'INVESTMENT'
  | 'INVOICE_ITEM'
  | 'TAX_PAYMENT'
  | 'UNKNOWN';

export type AccountType =
  | 'asset'
  | 'liability'
  | 'equity'
  | 'revenue'
  | 'direct_expense'
  | 'indirect_expense';

export interface ParsedTransactionDraft {
  sourceRef: string;
  txnDate: string;
  valueDate?: string;
  description: string;
  originalDescription: string;
  referenceNo?: string;
  debitAmount: number;
  creditAmount: number;
  runningBalance?: number | null;
  currency?: string;
  txnType?: TransactionType;
  category?: string;
  counterparty?: string;
  counterpartyGstin?: string;
  gstRate?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  tdsSection?: string;
  tdsAmount?: number;
  confidenceScore?: number;
  suggestedDebitAccountCode?: string;
  suggestedCreditAccountCode?: string;
}

export interface ExtractedDocumentData {
  category: DocumentCategory;
  confidence: number;
  bankName?: string;
  accountHolder?: string;
  maskedAccountNumber?: string;
  ifscOrSwift?: string;
  accountType?: 'savings' | 'current' | 'credit_card' | 'loan';
  currency: string;
  periodStart?: string;
  periodEnd?: string;
  openingBalance?: number | null;
  closingBalance?: number | null;
  invoiceNumber?: string;
  partyName?: string;
  partyGstin?: string;
  subtotal?: number;
  taxTotal?: number;
  grandTotal?: number;
  summaryNotes?: string;
  transactions: ParsedTransactionDraft[];
}
