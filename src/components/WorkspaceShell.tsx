import React, { useState } from 'react';
import {
  LayoutDashboard,
  TrendingUp,
  UploadCloud,
  Cpu,
  FolderOpen,
  CheckSquare,
  ArrowLeftRight,
  Landmark,
  GitCompare,
  BookOpen,
  ListTree,
  Library,
  Scale,
  FileBarChart,
  Layers,
  Wallet,
  Receipt,
  Percent,
  Bot,
  FileSpreadsheet,
  Download,
  History,
  Settings,
  Sun,
  Moon,
  RefreshCw,
  Menu,
  X,
} from 'lucide-react';
import type { AppView, Organization, User } from '../types.ts';

interface WorkspaceShellProps {
  user: User;
  organizations: Organization[];
  activeOrg: Organization;
  activeView: AppView;
  darkMode: boolean;
  onSelectOrg: (orgId: string) => void;
  onSelectView: (view: AppView) => void;
  onToggleTheme: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    group: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'financial_overview', label: 'Financial Overview', icon: TrendingUp },
    ],
  },
  {
    group: 'Document Engine',
    items: [
      { id: 'upload_center', label: 'Universal Upload', icon: UploadCloud },
      { id: 'processing_center', label: 'Processing Center', icon: Cpu },
      { id: 'document_library', label: 'Document Library', icon: FolderOpen },
      { id: 'extracted_review', label: 'Extracted Review', icon: CheckSquare },
    ],
  },
  {
    group: 'Banking & Books',
    items: [
      { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
      { id: 'bank_accounts', label: 'Bank Accounts', icon: Landmark },
      { id: 'reconciliation', label: 'Reconciliation', icon: GitCompare },
    ],
  },
  {
    group: 'Accounting',
    items: [
      { id: 'accounting', label: 'Journal Entries', icon: BookOpen },
      { id: 'chart_of_accounts', label: 'Chart of Accounts', icon: ListTree },
      { id: 'general_ledger', label: 'General Ledger', icon: Library },
      { id: 'trial_balance', label: 'Trial Balance', icon: Scale },
      { id: 'profit_loss', label: 'Profit & Loss', icon: FileBarChart },
      { id: 'balance_sheet', label: 'Balance Sheet', icon: Layers },
      { id: 'cash_flow', label: 'Cash Flow', icon: Wallet },
    ],
  },
  {
    group: 'Tax & Compliance',
    items: [
      { id: 'gst', label: 'GST Intelligence', icon: Receipt },
      { id: 'tds', label: 'TDS Tracking', icon: Percent },
    ],
  },
  {
    group: 'Intelligence & Exports',
    items: [
      { id: 'ai_accountant', label: 'AI Accountant', icon: Bot },
      { id: 'financial_reports', label: 'Financial Reports', icon: FileSpreadsheet },
      { id: 'download_center', label: 'Download Center', icon: Download },
    ],
  },
  {
    group: 'Governance',
    items: [
      { id: 'audit_logs', label: 'Audit Logs', icon: History },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  user,
  organizations,
  activeOrg,
  activeView,
  darkMode,
  onSelectOrg,
  onSelectView,
  onToggleTheme,
  onLogout,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentNavItem = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeView);

  const sidebarContent = (
    <div className="h-full flex flex-col bg-white dark:bg-[#0B101B] border-r border-slate-200 dark:border-slate-800/80">
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 shrink-0">
        <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
          FinPilot AI
        </span>
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Workspace Selector (Personal vs Business Isolation) */}
      <div className="p-3 border-b border-slate-200 dark:border-slate-800/80">
        <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1 px-1">
          Active Workspace
        </label>
        <select
          value={activeOrg.id}
          onChange={(e) => onSelectOrg(e.target.value)}
          className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
        >
          {organizations.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} ({o.workspace_type === 'personal' ? 'Personal' : 'Business'})
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.group}>
            <p className="px-2.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500 mb-1.5">
              {group.group}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-blue-700 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <p className="font-medium text-slate-900 dark:text-white truncate">{user.name}</p>
          <p className="text-[11px] text-slate-500 truncate">
            {user.name === 'FinPilot Studio' ? '0% Fee · Direct Studio' : user.profile_type.replace('_', ' ')}
          </p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          title="Start New Clean Workspace"
          className="p-2 rounded-lg text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 px-6 border-b border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B101B] flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="font-medium text-slate-700 dark:text-slate-200 truncate">{activeOrg.name}</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-900 dark:text-white font-semibold truncate">
                {currentNavItem?.label || 'Dashboard'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onSelectView('upload_center')}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UploadCloud className="w-3.5 h-3.5" />
              <span>Upload Documents</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
