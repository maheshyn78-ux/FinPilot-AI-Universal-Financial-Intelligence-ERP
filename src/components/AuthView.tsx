import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, ArrowRight, KeyRound, Mail, UserCheck } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import type { Organization, User } from '../types.ts';

interface AuthViewProps {
  initialMode: 'login' | 'register';
  onBack: () => void;
  onAuthenticated: (user: User, organizations: Organization[]) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  initialMode,
  onBack,
  onAuthenticated,
}) => {
  const [authTab, setAuthTab] = useState<'otp' | 'password'>('otp');
  const [otpStep, setOtpStep] = useState<'email' | 'code'>('email');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [profileType, setProfileType] = useState('individual');
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [isExistingUser, setIsExistingUser] = useState(false);

  // Fallback password tab state
  const [passwordMode, setPasswordMode] = useState<'login' | 'register'>(initialMode);
  const [password, setPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        sent: boolean;
        isExistingUser: boolean;
        verificationCode?: string;
      }>('/api/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setIsExistingUser(res.isExistingUser);
      setPreviewOtp(res.verificationCode || null);
      setOtpStep('code');
    } catch (err: any) {
      setError(err.message || 'Could not send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ token: string; user: User; organizations: Organization[] }>(
        '/api/auth/verify-otp',
        {
          method: 'POST',
          body: JSON.stringify({ email, code: otpCode, name, profileType }),
        }
      );
      setAuthToken(data.token);
      onAuthenticated(data.user, data.organizations);
    } catch (err: any) {
      setError(err.message || 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint = passwordMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        passwordMode === 'login'
          ? { email, password }
          : { name: name || email.split('@')[0], email, password, profileType };
      const data = await apiRequest<{ token: string; user: User; organizations: Organization[] }>(
        endpoint,
        { method: 'POST', body: JSON.stringify(payload) }
      );
      setAuthToken(data.token);
      onAuthenticated(data.user, data.organizations);
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] flex flex-col justify-center py-12 px-6">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="max-w-md w-full mx-auto"
      >
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to FinPilot AI</span>
        </button>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8">
          <div className="mb-6">
            <p className="text-xs font-mono text-blue-700 dark:text-blue-400 mb-1">0% Commission · Free Account</p>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Sign In or Create Account
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Verify quickly with a 6-digit OTP to open your financial dashboard.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg mb-6">
            <button
              type="button"
              onClick={() => {
                setAuthTab('otp');
                setError(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                authTab === 'otp'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              OTP Login / Sign Up
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('password');
                setError(null);
              }}
              className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                authTab === 'password'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Password Login
            </button>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <AnimatePresence mode="wait">
            {authTab === 'otp' ? (
              otpStep === 'email' ? (
                <motion.form
                  key="otp-email"
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 10 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleRequestOtp}
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@domain.com"
                        className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Full Name (for new accounts)
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name or business name"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Account Type
                    </label>
                    <select
                      value={profileType}
                      onChange={(e) => setProfileType(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                    >
                      <option value="individual">Individual / Salaried</option>
                      <option value="freelancer">Freelancer</option>
                      <option value="shop_owner">Shop / Retail Owner</option>
                      <option value="startup">Startup / SME</option>
                      <option value="business">Company / Enterprise</option>
                      <option value="ca_firm">Chartered Accountant</option>
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <span>{loading ? 'Sending OTP...' : 'Send 6-Digit OTP'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </motion.form>
              ) : (
                <motion.form
                  key="otp-verify"
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleVerifyOtp}
                  className="space-y-4"
                >
                  <div className="p-3 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-slate-700 dark:text-slate-300">
                    <p>
                      {isExistingUser ? 'Welcome back!' : 'Creating your free 0% commission account for'}{' '}
                      <strong className="text-slate-900 dark:text-white">{email}</strong>
                    </p>
                    {previewOtp && (
                      <p className="mt-1.5 font-mono font-bold text-blue-700 dark:text-blue-300">
                        Verification OTP: {previewOtp}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Enter 6-Digit OTP Code
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        required
                        maxLength={6}
                        pattern="\d{6}"
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="000000"
                        className="w-full pl-9 pr-3 py-2 text-base font-mono tracking-widest rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOtpStep('email');
                        setOtpCode('');
                        setError(null);
                      }}
                      className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      Change Email
                    </button>
                    <button
                      type="submit"
                      disabled={loading || otpCode.length !== 6}
                      className="flex-1 py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <span>{loading ? 'Verifying...' : 'Verify OTP & Enter'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </motion.form>
              )
            ) : (
              <motion.form
                key="password-form"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                onSubmit={handlePasswordSubmit}
                className="space-y-4"
              >
                <div className="flex gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setPasswordMode('login')}
                    className={`font-semibold cursor-pointer ${passwordMode === 'login' ? 'text-blue-700 dark:text-blue-400 underline' : 'text-slate-500'}`}
                  >
                    Existing Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setPasswordMode('register')}
                    className={`font-semibold cursor-pointer ${passwordMode === 'register' ? 'text-blue-700 dark:text-blue-400 underline' : 'text-slate-500'}`}
                  >
                    New Password Account
                  </button>
                </div>

                {passwordMode === 'register' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Priya Sharma"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@domain.com"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{loading ? 'Please wait...' : passwordMode === 'login' ? 'Sign In' : 'Create Account'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </motion.form>
            )}
          </AnimatePresence>

        </div>
      </motion.div>
    </div>
  );
};

interface OnboardingModalProps {
  user: User;
  activeOrg: Organization;
  onComplete: (user: User, organizations: Organization[]) => void;
}

export const OnboardingView: React.FC<OnboardingModalProps> = ({ user, activeOrg, onComplete }) => {
  const [profileType, setProfileType] = useState(user.profile_type || 'business');
  const [orgName, setOrgName] = useState(activeOrg.name);
  const [gstin, setGstin] = useState(activeOrg.gstin || '');
  const [pan, setPan] = useState(activeOrg.pan || '');
  const [currency, setCurrency] = useState(activeOrg.currency || 'INR');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const data = await apiRequest<{ user: User; organizations: Organization[] }>('/api/auth/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          profileType,
          orgId: activeOrg.id,
          orgName,
          gstin: gstin || null,
          pan: pan || null,
          currency,
        }),
      });
      onComplete(data.user, data.organizations);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8">
        <div className="flex items-center gap-2.5 mb-2">
          <UserCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" />
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Configure Your Financial Profile
          </h1>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400 mb-6">
          Personalize dashboards and tax defaults for {user.name}.
        </p>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Workspace Name</label>
            <input
              type="text"
              required
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Currency</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">GSTIN</label>
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">PAN</label>
              <input
                type="text"
                value={pan}
                onChange={(e) => setPan(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold cursor-pointer"
          >
            {saving ? 'Saving...' : 'Open Dashboard'}
          </button>
        </form>
      </div>
    </div>
  );
};
