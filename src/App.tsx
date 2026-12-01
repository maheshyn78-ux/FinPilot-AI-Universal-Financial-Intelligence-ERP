import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { WorkspaceShell } from './components/WorkspaceShell.tsx';
import { DashboardView } from './views/DashboardViews.tsx';
import { DocumentViews } from './views/DocumentViews.tsx';
import { BankingViews } from './views/BankingViews.tsx';
import { AccountingViews } from './views/AccountingViews.tsx';
import { TaxAndAiViews } from './views/TaxAndAiViews.tsx';
import { ReportsAndGovernanceViews } from './views/ReportsAndGovernanceViews.tsx';
import { apiRequest, setAuthToken } from './lib/api.ts';
import type { AppView, Organization, User } from './types.ts';

export default function App() {
  const [darkMode, setDarkMode] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string>('');
  const [activeView, setActiveView] = useState<AppView>('dashboard');
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [initializing, setInitializing] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  const startInstantSession = useCallback(async () => {
    setInitializing(true);
    setInitError(null);
    try {
      const data = await apiRequest<{
        token: string;
        user: User;
        organizations: Organization[];
      }>('/api/auth/instant-session', {
        method: 'POST',
      });
      setAuthToken(data.token);
      setUser(data.user);
      setOrganizations(data.organizations || []);
      setActiveOrgId(data.organizations?.[0]?.id || '');
      setActiveView('dashboard');
      setRefreshTrigger((n) => n + 1);
    } catch (err: any) {
      setInitError(err.message || 'Unable to start workspace session.');
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    startInstantSession();
  }, [startInstantSession]);

  const activeOrg = organizations.find((o) => o.id === activeOrgId) || organizations[0];

  if (initializing || !user || !activeOrg) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] flex items-center justify-center p-6">
        <div className="max-w-sm w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-7 text-center space-y-4">
          <div className="mx-auto w-10 h-10 rounded-xl bg-blue-700/10 dark:bg-blue-500/15 flex items-center justify-center">
            <RefreshCw className={`w-5 h-5 text-blue-700 dark:text-blue-400 ${initializing ? 'animate-spin' : ''}`} />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">FinPilot AI</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {initError || 'Preparing your clean financial upload & reporting workspace...'}
            </p>
          </div>
          {initError && (
            <button
              type="button"
              onClick={startInstantSession}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
            >
              Retry Initialization
            </button>
          )}
        </div>
      </div>
    );
  }

  const bumpRefresh = () => setRefreshTrigger((n) => n + 1);

  return (
    <WorkspaceShell
      user={user}
      organizations={organizations}
      activeOrg={activeOrg}
      activeView={activeView}
      darkMode={darkMode}
      onSelectOrg={(id) => {
        setActiveOrgId(id);
        bumpRefresh();
      }}
      onSelectView={setActiveView}
      onToggleTheme={() => setDarkMode((d) => !d)}
      onLogout={startInstantSession}
    >
      {(activeView === 'dashboard' || activeView === 'financial_overview') && (
        <DashboardView
          org={activeOrg}
          user={user}
          darkMode={darkMode}
          mode={activeView === 'financial_overview' ? 'overview' : 'dashboard'}
          onNavigate={setActiveView}
          refreshTrigger={refreshTrigger}
        />
      )}

      {(activeView === 'upload_center' ||
        activeView === 'processing_center' ||
        activeView === 'document_library' ||
        activeView === 'extracted_review') && (
        <DocumentViews
          org={activeOrg}
          view={activeView}
          onNavigate={setActiveView}
          onDataChanged={bumpRefresh}
        />
      )}

      {(activeView === 'transactions' ||
        activeView === 'bank_accounts' ||
        activeView === 'reconciliation') && (
        <BankingViews
          org={activeOrg}
          view={activeView}
          onDataChanged={bumpRefresh}
        />
      )}

      {(activeView === 'accounting' ||
        activeView === 'chart_of_accounts' ||
        activeView === 'general_ledger' ||
        activeView === 'trial_balance' ||
        activeView === 'profit_loss' ||
        activeView === 'balance_sheet' ||
        activeView === 'cash_flow') && (
        <AccountingViews
          org={activeOrg}
          view={activeView}
          onDataChanged={bumpRefresh}
        />
      )}

      {(activeView === 'gst' || activeView === 'tds' || activeView === 'ai_accountant') && (
        <TaxAndAiViews org={activeOrg} view={activeView} />
      )}

      {(activeView === 'financial_reports' ||
        activeView === 'download_center' ||
        activeView === 'audit_logs' ||
        activeView === 'settings') && (
        <ReportsAndGovernanceViews
          org={activeOrg}
          user={user}
          view={activeView}
          onNavigate={setActiveView}
          onOrganizationsChanged={(newOrgs, selectId) => {
            if (newOrgs) setOrganizations(newOrgs);
            if (selectId) setActiveOrgId(selectId);
            bumpRefresh();
          }}
        />
      )}
    </WorkspaceShell>
  );
}
