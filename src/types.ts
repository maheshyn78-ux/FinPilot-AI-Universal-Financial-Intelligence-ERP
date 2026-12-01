export type AppView =
  | 'dashboard'
  | 'financial_overview'
  | 'upload_center'
  | 'processing_center'
  | 'document_library'
  | 'extracted_review'
  | 'transactions'
  | 'bank_accounts'
  | 'reconciliation'
  | 'accounting'
  | 'chart_of_accounts'
  | 'general_ledger'
  | 'trial_balance'
  | 'profit_loss'
  | 'balance_sheet'
  | 'cash_flow'
  | 'gst'
  | 'tds'
  | 'ai_accountant'
  | 'financial_reports'
  | 'download_center'
  | 'audit_logs'
  | 'settings';

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  profile_type: string;
  onboarding_completed: number;
}

export interface Organization {
  id: string;
  owner_id: string;
  name: string;
  workspace_type: 'personal' | 'business';
  gstin?: string | null;
  pan?: string | null;
  country: string;
  currency: string;
  fiscal_year_start: string;
}

export function formatMoney(amount: number | null | undefined, currency = 'INR'): string {
  const num = Number(amount || 0);
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: currency || 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency} ${num.toFixed(2)}`;
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
