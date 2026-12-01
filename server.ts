import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { db, initDatabase, seedChartOfAccounts, logAudit } from './server/db.ts';
import {
  hashPassword,
  verifyPassword,
  signToken,
  requireAuth,
  requireOrgAccess,
  rateLimit,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { detectActualFileType } from './server/fileDetector.ts';
import { parseSpreadsheetBuffer, parseMt940, parseOfx, parseCamtXml, parseQif } from './server/parsers.ts';
import { processUploadedFile } from './server/ingestionPipeline.ts';
import {
  approveAndPostTransaction,
  postJournalEntry,
  reverseJournalEntry,
  generateFinancialStatements,
  getGstAndTaxSummary,
  buildReconciliationReport,
  buildDeterministicQueryContext,
} from './server/accountingEngine.ts';
import { answerFinancialQuestionWithAI } from './server/aiEngine.ts';
import {
  generatePdfReport,
  generateExcelWorkbook,
  generateCsvReport,
  generateTallyXml,
  generateJsonExport,
  generateFullReportZipBundle,
  type ReportType,
} from './server/reportGenerator.ts';
import {
  buildSampleBankCsv,
  buildSampleMt940,
  buildSampleCamt053,
  seedRealisticSampleWorkspace,
} from './server/sampleGenerator.ts';

initDatabase();

const app = express();
app.use(express.json({ limit: '5mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 15 },
});

// ---------------- PUBLIC DEMO & HEALTH ----------------
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'FinPilot AI ERP' });
});

app.post('/api/public/demo-analyze', rateLimit(20, 60_000), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Please select a file to analyze.' });
      return;
    }
    const detected = await detectActualFileType(req.file.buffer, req.file.originalname);
    if (!detected.supported) {
      res.json({
        filename: req.file.originalname,
        detectedFormat: detected.format,
        detectedMime: detected.mime,
        supported: false,
        reason: detected.reasonIfUnsupported,
        suggestion: detected.conversionSuggestion,
      });
      return;
    }

    let preview: any = null;
    if (['CSV', 'XLS', 'XLSX', 'ODS'].includes(detected.format)) {
      preview = parseSpreadsheetBuffer(req.file.buffer, req.file.originalname).extracted;
    } else if (detected.format === 'MT940') {
      preview = parseMt940(req.file.buffer.toString('utf8'));
    } else if (detected.format === 'OFX' || detected.format === 'QFX') {
      preview = parseOfx(req.file.buffer.toString('utf8'));
    } else if (detected.format === 'CAMT.053' || detected.format === 'CAMT.054') {
      preview = parseCamtXml(req.file.buffer.toString('utf8'));
    } else if (detected.format === 'QIF') {
      preview = parseQif(req.file.buffer.toString('utf8'));
    }

    res.json({
      filename: req.file.originalname,
      detectedFormat: detected.format,
      detectedMime: detected.mime,
      sha256: detected.sha256.slice(0, 16),
      supported: true,
      isPasswordProtected: detected.isPasswordProtected,
      preview: preview
        ? {
            category: preview.category,
            bankName: preview.bankName,
            currency: preview.currency,
            openingBalance: preview.openingBalance,
            closingBalance: preview.closingBalance,
            transactionCount: preview.transactions.length,
            sampleRows: preview.transactions.slice(0, 5),
          }
        : {
            category: 'ready_for_ai_extraction',
            message: `Verified ${detected.format} signature. Sign in to run full AI extraction and post double-entry ledger records.`,
          },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Demo analysis failed' });
  }
});

// ---------------- AUTHENTICATION ----------------
app.post('/api/auth/register', rateLimit(20, 60_000), (req, res) => {
  try {
    const { email, password, name, profileType, orgName, workspaceType } = req.body || {};
    if (!email || !password || !name) {
      res.status(400).json({ error: 'Name, email, and password are required.' });
      return;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (String(password).length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const userId = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const businessOrgId = `org_${Date.now()}_biz`;
    const personalOrgId = `org_${Date.now()}_per`;

    const tx = db.transaction(() => {
      db.prepare(`
        INSERT INTO users (id, email, name, password_hash, role, profile_type, onboarding_completed)
        VALUES (?, ?, ?, ?, 'admin', ?, 0)
      `).run(userId, cleanEmail, String(name).trim(), hashPassword(String(password)), profileType || 'business');

      db.prepare(`
        INSERT INTO organizations (id, owner_id, name, workspace_type, currency)
        VALUES (?, ?, ?, ?, 'INR')
      `).run(businessOrgId, userId, orgName || `${String(name).trim()} Enterprises`, workspaceType || 'business');

      db.prepare(`
        INSERT INTO organizations (id, owner_id, name, workspace_type, currency)
        VALUES (?, ?, ?, 'personal', 'INR')
      `).run(personalOrgId, userId, `${String(name).trim()} (Personal)`);

      db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run(
        `mem_${Date.now()}_1`,
        businessOrgId,
        userId
      );
      db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run(
        `mem_${Date.now()}_2`,
        personalOrgId,
        userId
      );
    });
    tx();

    seedChartOfAccounts(businessOrgId);
    seedChartOfAccounts(personalOrgId);
    logAudit(businessOrgId, userId, 'USER_REGISTERED', 'user', userId, { email: cleanEmail });

    const token = signToken({ userId, email: cleanEmail, role: 'admin' });
    const user = db.prepare('SELECT id, email, name, role, profile_type, onboarding_completed FROM users WHERE id = ?').get(userId);
    const organizations = db
      .prepare(`SELECT o.* FROM organizations o JOIN org_members m ON o.id = m.org_id WHERE m.user_id = ?`)
      .all(userId);

    res.status(201).json({ token, user, organizations });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Registration failed' });
  }
});

app.post('/api/auth/login', rateLimit(30, 60_000), (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as any;
    if (!user || !verifyPassword(String(password), user.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = signToken({ userId: user.id, email: user.email, role: user.role });
    const organizations = db
      .prepare(`SELECT o.* FROM organizations o JOIN org_members m ON o.id = m.org_id WHERE m.user_id = ?`)
      .all(user.id);

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        profile_type: user.profile_type,
        onboarding_completed: user.onboarding_completed,
      },
      organizations,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Login failed' });
  }
});

// ---------------- OTP PASSWORDLESS SIGN IN / SIGN UP ----------------
app.post('/api/auth/request-otp', rateLimit(15, 60_000), (req, res) => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = hashPassword(code);
    const expiresAt = Math.floor(Date.now() / 1000) + 600; // 10 minutes
    const otpId = `otp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    db.prepare(`UPDATE otp_codes SET used = 1 WHERE email = ? AND used = 0`).run(cleanEmail);
    db.prepare(`
      INSERT INTO otp_codes (id, email, code_hash, expires_at)
      VALUES (?, ?, ?, ?)
    `).run(otpId, cleanEmail, codeHash, expiresAt);

    const existingUser = db.prepare('SELECT id, name FROM users WHERE email = ?').get(cleanEmail) as
      | { id: string; name: string }
      | undefined;

    res.json({
      sent: true,
      isExistingUser: Boolean(existingUser),
      expiresInSeconds: 600,
      // In preview/sandbox mode without an external SMTP relay, return the verification code directly
      // so users can complete 2-step OTP sign-in cleanly.
      verificationCode: code,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Could not generate OTP.' });
  }
});

app.post('/api/auth/verify-otp', rateLimit(20, 60_000), (req, res) => {
  try {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const name = String(req.body?.name || '').trim();
    const profileType = String(req.body?.profileType || 'individual');

    if (!cleanEmail || !/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Please enter a valid email and 6-digit OTP code.' });
      return;
    }

    const record = db
      .prepare(`SELECT * FROM otp_codes WHERE email = ? AND used = 0 ORDER BY created_at DESC LIMIT 1`)
      .get(cleanEmail) as any;

    if (!record) {
      res.status(400).json({ error: 'No active OTP found. Request a new code.' });
      return;
    }
    if (record.expires_at < Math.floor(Date.now() / 1000)) {
      db.prepare(`UPDATE otp_codes SET used = 1 WHERE id = ?`).run(record.id);
      res.status(400).json({ error: 'OTP has expired. Request a new code.' });
      return;
    }
    if (record.attempts >= 5) {
      db.prepare(`UPDATE otp_codes SET used = 1 WHERE id = ?`).run(record.id);
      res.status(429).json({ error: 'Too many invalid attempts. Request a new OTP.' });
      return;
    }

    if (!verifyPassword(code, record.code_hash)) {
      db.prepare(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?`).run(record.id);
      res.status(401).json({ error: 'Incorrect 6-digit OTP code.' });
      return;
    }

    db.prepare(`UPDATE otp_codes SET used = 1 WHERE id = ?`).run(record.id);

    let user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail) as any;
    if (!user) {
      const displayName = name || cleanEmail.split('@')[0];
      const userId = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const personalOrgId = `org_${Date.now()}_per`;
      const businessOrgId = `org_${Date.now()}_biz`;
      const randomPass = hashPassword(crypto.randomBytes(16).toString('hex'));

      db.transaction(() => {
        db.prepare(`
          INSERT INTO users (id, email, name, password_hash, role, profile_type, onboarding_completed)
          VALUES (?, ?, ?, ?, 'admin', ?, 1)
        `).run(userId, cleanEmail, displayName, randomPass, profileType);

        db.prepare(`
          INSERT INTO organizations (id, owner_id, name, workspace_type, currency)
          VALUES (?, ?, ?, 'personal', 'INR')
        `).run(personalOrgId, userId, `${displayName} (Personal)`);

        db.prepare(`
          INSERT INTO organizations (id, owner_id, name, workspace_type, currency)
          VALUES (?, ?, ?, 'business', 'INR')
        `).run(businessOrgId, userId, `${displayName} Business`);

        db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run(
          `mem_${Date.now()}_1`,
          personalOrgId,
          userId
        );
        db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run(
          `mem_${Date.now()}_2`,
          businessOrgId,
          userId
        );
      })();

      seedChartOfAccounts(personalOrgId);
      seedChartOfAccounts(businessOrgId);
      logAudit(personalOrgId, userId, 'OTP_ACCOUNT_CREATED', 'user', userId, { email: cleanEmail });
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    } else {
      if (user.onboarding_completed === 0) {
        db.prepare(`UPDATE users SET onboarding_completed = 1 WHERE id = ?`).run(user.id);
        user.onboarding_completed = 1;
      }
      logAudit(null, user.id, 'OTP_LOGIN', 'user', user.id, { email: cleanEmail });
    }

    const token = signToken({ userId: user.id, email: user.email, role: user.role });
    const organizations = db
      .prepare(`SELECT o.* FROM organizations o JOIN org_members m ON o.id = m.org_id WHERE m.user_id = ?`)
      .all(user.id);

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        profile_type: user.profile_type,
        onboarding_completed: 1,
      },
      organizations,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'OTP verification failed.' });
  }
});

// One-click Interactive Workspace Launcher (creates or logs into a real persisted sandbox user with real parsed sample documents)
app.post('/api/auth/launch-workspace', rateLimit(20, 60_000), (_req, res) => {
  try {
    const demoEmail = 'ca.workspace@finpilot.local';
    let user = db.prepare('SELECT * FROM users WHERE email = ?').get(demoEmail) as any;
    if (!user) {
      const userId = 'usr_finpilot_sandbox';
      const bizId = 'org_apex_horizon_biz';
      const perId = 'org_personal_wealth';
      const tx = db.transaction(() => {
        db.prepare(`
          INSERT INTO users (id, email, name, password_hash, role, profile_type, onboarding_completed)
          VALUES (?, ?, 'Arjun Mehta, CA', ?, 'admin', 'business', 1)
        `).run(userId, demoEmail, hashPassword('FinPilotDemo#2026'));

        db.prepare(`
          INSERT INTO organizations (id, owner_id, name, workspace_type, gstin, pan, currency)
          VALUES (?, ?, 'Apex Horizon Trading Pvt Ltd', 'business', '29AABCA7842M1Z5', 'AABCA7842M', 'INR')
        `).run(bizId, userId);

        db.prepare(`
          INSERT INTO organizations (id, owner_id, name, workspace_type, pan, currency)
          VALUES (?, ?, 'Arjun Mehta (Personal)', 'personal', 'ABCPM9021K', 'INR')
        `).run(perId, userId);

        db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run('mem_sb_1', bizId, userId);
        db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run('mem_sb_2', perId, userId);
      });
      tx();
      seedChartOfAccounts(bizId);
      seedChartOfAccounts(perId);
      seedRealisticSampleWorkspace(bizId, userId);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    }

    const token = signToken({ userId: user.id, email: user.email, role: user.role });
    const organizations = db
      .prepare(`SELECT o.* FROM organizations o JOIN org_members m ON o.id = m.org_id WHERE m.user_id = ?`)
      .all(user.id);

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        profile_type: user.profile_type,
        onboarding_completed: user.onboarding_completed,
      },
      organizations,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Workspace launch failed' });
  }
});

// Instant Direct Workspace Session (no login wall, creates a clean isolated workspace with zero sample data)
app.post('/api/auth/instant-session', rateLimit(30, 60_000), (_req, res) => {
  try {
    const suffix = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const userId = `usr_ws_${suffix}`;
    const bizOrgId = `org_biz_${suffix}`;
    const perOrgId = `org_per_${suffix}`;
    const sessionEmail = `workspace_${suffix}@finpilot.local`;
    const randomPass = hashPassword(crypto.randomBytes(24).toString('hex'));

    db.transaction(() => {
      db.prepare(`
        INSERT INTO users (id, email, name, password_hash, role, profile_type, onboarding_completed)
        VALUES (?, ?, 'FinPilot Studio', ?, 'admin', 'business', 1)
      `).run(userId, sessionEmail, randomPass);

      db.prepare(`
        INSERT INTO organizations (id, owner_id, name, workspace_type, currency)
        VALUES (?, ?, 'Business Workspace', 'business', 'INR')
      `).run(bizOrgId, userId);

      db.prepare(`
        INSERT INTO organizations (id, owner_id, name, workspace_type, currency)
        VALUES (?, ?, 'Personal Workspace', 'personal', 'INR')
      `).run(perOrgId, userId);

      db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run(
        `mem_biz_${suffix}`,
        bizOrgId,
        userId
      );
      db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run(
        `mem_per_${suffix}`,
        perOrgId,
        userId
      );
    })();

    seedChartOfAccounts(bizOrgId);
    seedChartOfAccounts(perOrgId);
    logAudit(bizOrgId, userId, 'INSTANT_WORKSPACE_CREATED', 'user', userId, {});

    const token = signToken({ userId, email: sessionEmail, role: 'admin' });
    const user = db
      .prepare('SELECT id, email, name, role, profile_type, onboarding_completed FROM users WHERE id = ?')
      .get(userId);
    const organizations = db
      .prepare(`SELECT o.* FROM organizations o JOIN org_members m ON o.id = m.org_id WHERE m.user_id = ?`)
      .all(userId);

    res.status(201).json({ token, user, organizations });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Could not initialize workspace session.' });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = db
    .prepare('SELECT id, email, name, role, profile_type, onboarding_completed FROM users WHERE id = ?')
    .get(req.auth!.userId);
  const organizations = db
    .prepare(`SELECT o.* FROM organizations o JOIN org_members m ON o.id = m.org_id WHERE m.user_id = ?`)
    .all(req.auth!.userId);
  res.json({ user, organizations });
});

app.post('/api/auth/onboarding', requireAuth, (req: AuthenticatedRequest, res) => {
  const { profileType, orgId, orgName, gstin, pan, currency, workspaceType } = req.body || {};
  db.prepare(`UPDATE users SET profile_type = ?, onboarding_completed = 1 WHERE id = ?`).run(
    profileType || 'business',
    req.auth!.userId
  );

  if (orgId) {
    const member = db
      .prepare('SELECT role FROM org_members WHERE org_id = ? AND user_id = ?')
      .get(orgId, req.auth!.userId);
    if (member) {
      db.prepare(`
        UPDATE organizations SET name = COALESCE(?, name), gstin = COALESCE(?, gstin), pan = COALESCE(?, pan), currency = COALESCE(?, currency), workspace_type = COALESCE(?, workspace_type)
        WHERE id = ?
      `).run(orgName || null, gstin || null, pan || null, currency || null, workspaceType || null, orgId);
    }
  }

  const user = db
    .prepare('SELECT id, email, name, role, profile_type, onboarding_completed FROM users WHERE id = ?')
    .get(req.auth!.userId);
  const organizations = db
    .prepare(`SELECT o.* FROM organizations o JOIN org_members m ON o.id = m.org_id WHERE m.user_id = ?`)
    .all(req.auth!.userId);

  res.json({ user, organizations });
});

// ---------------- WORKSPACES / ORGANIZATIONS ----------------
app.post('/api/workspaces', requireAuth, (req: AuthenticatedRequest, res) => {
  const { name, workspaceType, gstin, pan, currency } = req.body || {};
  if (!name) {
    res.status(400).json({ error: 'Workspace name is required' });
    return;
  }
  const orgId = `org_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  db.transaction(() => {
    db.prepare(`
      INSERT INTO organizations (id, owner_id, name, workspace_type, gstin, pan, currency)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(orgId, req.auth!.userId, String(name).trim(), workspaceType || 'business', gstin || null, pan || null, currency || 'INR');
    db.prepare(`INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`).run(
      `mem_${Date.now()}`,
      orgId,
      req.auth!.userId
    );
  })();
  seedChartOfAccounts(orgId);
  logAudit(orgId, req.auth!.userId, 'CREATE_WORKSPACE', 'organization', orgId, { name, workspaceType });
  const org = db.prepare('SELECT * FROM organizations WHERE id = ?').get(orgId);
  res.status(201).json(org);
});

app.put('/api/workspaces/:orgId', requireAuth, requireOrgAccess, (req: AuthenticatedRequest, res) => {
  const { name, gstin, pan, currency, fiscal_year_start, workspace_type } = req.body || {};
  db.prepare(`
    UPDATE organizations
    SET name = COALESCE(?, name), gstin = ?, pan = ?, currency = COALESCE(?, currency), fiscal_year_start = COALESCE(?, fiscal_year_start), workspace_type = COALESCE(?, workspace_type)
    WHERE id = ?
  `).run(name || null, gstin || null, pan || null, currency || null, fiscal_year_start || null, workspace_type || null, req.params.orgId);
  logAudit(req.params.orgId, req.auth!.userId, 'UPDATE_WORKSPACE', 'organization', req.params.orgId);
  res.json(db.prepare('SELECT * FROM organizations WHERE id = ?').get(req.params.orgId));
});

app.post('/api/workspaces/:orgId/seed-sample', requireAuth, requireOrgAccess, (req: AuthenticatedRequest, res) => {
  const result = seedRealisticSampleWorkspace(req.params.orgId, req.auth!.userId);
  res.json(result);
});

// Downloadable sample test files for user testing
app.get('/api/samples/:type', (req, res) => {
  const type = req.params.type;
  if (type === 'hdfc-csv') {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="HDFC_Bank_Statement_Sample.csv"');
    res.send(buildSampleBankCsv());
    return;
  }
  if (type === 'mt940') {
    res.setHeader('Content-Type', 'text/plain');
    res.setHeader('Content-Disposition', 'attachment; filename="SWIFT_Sample.mt940"');
    res.send(buildSampleMt940());
    return;
  }
  if (type === 'camt053') {
    res.setHeader('Content-Type', 'application/xml');
    res.setHeader('Content-Disposition', 'attachment; filename="ISO20022_CAMT053_Sample.xml"');
    res.send(buildSampleCamt053());
    return;
  }
  res.status(404).json({ error: 'Sample not found' });
});

// ---------------- DOCUMENTS & UPLOAD ENGINE ----------------
app.post('/api/workspaces/:orgId/documents/upload', requireAuth, requireOrgAccess, upload.array('files', 15), async (req: AuthenticatedRequest, res) => {
  try {
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      res.status(400).json({ error: 'No files uploaded.' });
      return;
    }

    const password = req.body?.password ? String(req.body.password) : undefined;
    const autoPost = req.body?.autoPost !== 'false';
    const results: any[] = [];
    for (const file of files) {
      const result = await processUploadedFile({
        orgId: req.params.orgId,
        userId: req.auth!.userId,
        filename: file.originalname,
        buffer: file.buffer,
        password,
        autoPost,
      });
      results.push(...result.summary);
    }

    const statements = generateFinancialStatements(req.params.orgId);
    const monthlySeries = db
      .prepare(
        `SELECT substr(txn_date, 1, 7) as month,
                ROUND(SUM(credit_amount), 2) as inflows,
                ROUND(SUM(debit_amount), 2) as outflows
         FROM transactions
         WHERE org_id = ? AND txn_type NOT IN ('INTERNAL_TRANSFER', 'ATM_WITHDRAWAL', 'CASH_DEPOSIT')
         GROUP BY substr(txn_date, 1, 7)
         ORDER BY month ASC`
      )
      .all(req.params.orgId);

    const expenseBreakdown = db
      .prepare(
        `SELECT category as name, ROUND(SUM(debit_amount), 2) as value
         FROM transactions
         WHERE org_id = ? AND debit_amount > 0 AND txn_type NOT IN ('INTERNAL_TRANSFER', 'ATM_WITHDRAWAL', 'CASH_DEPOSIT')
         GROUP BY category
         ORDER BY value DESC
         LIMIT 8`
      )
      .all(req.params.orgId);

    const contraSummary = db
      .prepare(
        `SELECT txn_type, COUNT(*) as count, ROUND(SUM(debit_amount + credit_amount), 2) as total
         FROM transactions
         WHERE org_id = ? AND txn_type IN ('INTERNAL_TRANSFER', 'ATM_WITHDRAWAL', 'CASH_DEPOSIT')
         GROUP BY txn_type`
      )
      .all(req.params.orgId);

    const gstTax = getGstAndTaxSummary(req.params.orgId);
    const recon = buildReconciliationReport(req.params.orgId);
    const org = db.prepare('SELECT name, currency FROM organizations WHERE id = ?').get(req.params.orgId) as any;
    const context = buildDeterministicQueryContext(req.params.orgId);

    let aiInsight: any = null;
    if (process.env.GEMINI_API_KEY && results.some((r) => (r.transactionCount || 0) > 0)) {
      try {
        aiInsight = await answerFinancialQuestionWithAI({
          question:
            'Give a clear, complete Chartered Accountant summary of the newly uploaded financial statement(s) and updated books: total inflows, total outflows, net profit/surplus, top expense categories, contra/ATM/transfer exclusions, balance validation status, and any GST/TDS or missing-document advisories.',
          orgName: org?.name || 'Workspace',
          currency: org?.currency || 'INR',
          deterministicContext: context,
        });
      } catch {
        aiInsight = null;
      }
    }

    res.status(201).json({
      processed: results,
      autoReport: {
        statements: { ...statements, monthlySeries, expenseBreakdown },
        gstTax,
        recon,
        contraSummary,
        aiInsight,
        contextSnapshot: context,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Upload processing failed.' });
  }
});

app.get('/api/workspaces/:orgId/documents', requireAuth, requireOrgAccess, (req, res) => {
  const docs = db
    .prepare(
      `SELECT d.*, j.stage as job_stage, j.message as job_message,
              (SELECT COUNT(*) FROM transactions t WHERE t.document_id = d.id) as transaction_count,
              (SELECT COUNT(*) FROM transactions t WHERE t.document_id = d.id AND t.approval_status = 'pending') as pending_count
       FROM documents d
       LEFT JOIN document_jobs j ON j.document_id = d.id
       WHERE d.org_id = ?
       ORDER BY d.created_at DESC`
    )
    .all(req.params.orgId);
  res.json({ documents: docs });
});

app.get('/api/workspaces/:orgId/documents/:docId', requireAuth, requireOrgAccess, (req, res) => {
  const doc = db.prepare('SELECT * FROM documents WHERE id = ? AND org_id = ?').get(req.params.docId, req.params.orgId);
  if (!doc) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }
  const transactions = db
    .prepare('SELECT * FROM transactions WHERE document_id = ? AND org_id = ? ORDER BY txn_date ASC')
    .all(req.params.docId, req.params.orgId);
  res.json({ document: doc, transactions });
});

app.post('/api/workspaces/:orgId/documents/:docId/approve-all', requireAuth, requireOrgAccess, (req: AuthenticatedRequest, res) => {
  const txns = db
    .prepare(`SELECT id FROM transactions WHERE document_id = ? AND org_id = ? AND approval_status = 'pending'`)
    .all(req.params.docId, req.params.orgId) as Array<{ id: string }>;

  let posted = 0;
  for (const t of txns) {
    approveAndPostTransaction(req.params.orgId, req.auth!.userId, t.id);
    posted++;
  }
  db.prepare(`UPDATE documents SET status = 'approved' WHERE id = ? AND org_id = ?`).run(req.params.docId, req.params.orgId);
  res.json({ posted });
});

app.delete('/api/workspaces/:orgId/documents/:docId', requireAuth, requireOrgAccess, (req: AuthenticatedRequest, res) => {
  const doc = db.prepare('SELECT id, filename FROM documents WHERE id = ? AND org_id = ?').get(req.params.docId, req.params.orgId) as any;
  if (!doc) {
    res.status(404).json({ error: 'Document not found' });
    return;
  }
  // Check if any posted journal entries exist
  const posted = db
    .prepare(`SELECT COUNT(*) as cnt FROM journal_entries WHERE source_document_id = ? AND org_id = ? AND status = 'posted'`)
    .get(req.params.docId, req.params.orgId) as { cnt: number };
  if (posted.cnt > 0) {
    res.status(409).json({
      error: `Cannot delete "${doc.filename}" because ${posted.cnt} posted accounting journal entry(s) reference it. Reverse those journal entries first to preserve accounting audit integrity.`,
    });
    return;
  }
  db.prepare('DELETE FROM documents WHERE id = ? AND org_id = ?').run(req.params.docId, req.params.orgId);
  logAudit(req.params.orgId, req.auth!.userId, 'DELETE_DOCUMENT', 'document', req.params.docId, { filename: doc.filename });
  res.json({ deleted: true });
});

// ---------------- TRANSACTIONS ----------------
app.get('/api/workspaces/:orgId/transactions', requireAuth, requireOrgAccess, (req, res) => {
  const { status, docId, search } = req.query;
  let sql = `
    SELECT t.*, d.filename as document_filename, d.doc_category,
           da.name as debit_account_name, da.code as debit_account_code,
           ca.name as credit_account_name, ca.code as credit_account_code
    FROM transactions t
    JOIN documents d ON t.document_id = d.id
    LEFT JOIN chart_of_accounts da ON t.debit_account_id = da.id
    LEFT JOIN chart_of_accounts ca ON t.credit_account_id = ca.id
    WHERE t.org_id = ?`;
  const params: any[] = [req.params.orgId];

  if (status && status !== 'all') {
    sql += ` AND t.approval_status = ?`;
    params.push(status);
  }
  if (docId) {
    sql += ` AND t.document_id = ?`;
    params.push(docId);
  }
  if (search) {
    sql += ` AND (lower(t.description) LIKE ? OR lower(COALESCE(t.counterparty, '')) LIKE ? OR lower(COALESCE(t.category, '')) LIKE ?)`;
    const q = `%${String(search).toLowerCase()}%`;
    params.push(q, q, q);
  }
  sql += ` ORDER BY t.txn_date DESC, t.created_at DESC`;

  const transactions = db.prepare(sql).all(...params);
  res.json({ transactions });
});

app.put('/api/workspaces/:orgId/transactions/:txnId', requireAuth, requireOrgAccess, (req: AuthenticatedRequest, res) => {
  const { category, txnType, debitAccountId, creditAccountId, counterparty } = req.body || {};
  db.prepare(`
    UPDATE transactions
    SET category = COALESCE(?, category),
        txn_type = COALESCE(?, txn_type),
        debit_account_id = COALESCE(?, debit_account_id),
        credit_account_id = COALESCE(?, credit_account_id),
        counterparty = COALESCE(?, counterparty)
    WHERE id = ? AND org_id = ?
  `).run(category || null, txnType || null, debitAccountId || null, creditAccountId || null, counterparty || null, req.params.txnId, req.params.orgId);

  logAudit(req.params.orgId, req.auth!.userId, 'UPDATE_TRANSACTION', 'transaction', req.params.txnId, { category, txnType });
  res.json({ updated: true });
});

app.post('/api/workspaces/:orgId/transactions/:txnId/approve', requireAuth, requireOrgAccess, (req: AuthenticatedRequest, res) => {
  try {
    const journalEntryId = approveAndPostTransaction(req.params.orgId, req.auth!.userId, req.params.txnId);
    res.json({ approved: true, journalEntryId });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Approval failed' });
  }
});

// ---------------- BANK ACCOUNTS ----------------
app.get('/api/workspaces/:orgId/bank-accounts', requireAuth, requireOrgAccess, (req, res) => {
  const accounts = db
    .prepare('SELECT * FROM bank_accounts WHERE org_id = ? ORDER BY created_at DESC')
    .all(req.params.orgId);
  res.json({ bankAccounts: accounts });
});

// ---------------- ACCOUNTING & FINANCIAL STATEMENTS ----------------
app.get('/api/workspaces/:orgId/chart-of-accounts', requireAuth, requireOrgAccess, (req, res) => {
  const accounts = db
    .prepare('SELECT * FROM chart_of_accounts WHERE org_id = ? ORDER BY code ASC')
    .all(req.params.orgId);
  res.json({ accounts });
});

app.post('/api/workspaces/:orgId/chart-of-accounts', requireAuth, requireOrgAccess, (req: AuthenticatedRequest, res) => {
  const { code, name, accountType, subType, openingBalance } = req.body || {};
  if (!code || !name || !accountType) {
    res.status(400).json({ error: 'Account code, name, and type are required.' });
    return;
  }
  const normalBalance = ['asset', 'direct_expense', 'indirect_expense'].includes(accountType) ? 'debit' : 'credit';
  const id = `${req.params.orgId}_${code}`;
  try {
    db.prepare(`
      INSERT INTO chart_of_accounts (id, org_id, code, name, account_type, sub_type, normal_balance, opening_balance, is_system)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(id, req.params.orgId, String(code), String(name), accountType, subType || 'operating_expense', normalBalance, Number(openingBalance || 0));
    logAudit(req.params.orgId, req.auth!.userId, 'CREATE_LEDGER_ACCOUNT', 'chart_of_accounts', id, { code, name });
    res.status(201).json(db.prepare('SELECT * FROM chart_of_accounts WHERE id = ?').get(id));
  } catch (err: any) {
    res.status(409).json({ error: 'Ledger code already exists in this workspace.' });
  }
});

app.get('/api/workspaces/:orgId/journal-entries', requireAuth, requireOrgAccess, (req, res) => {
  const entries = db
    .prepare('SELECT * FROM journal_entries WHERE org_id = ? ORDER BY entry_date DESC, created_at DESC')
    .all(req.params.orgId) as any[];

  const lineStmt = db.prepare(`
    SELECT jl.*, coa.code, coa.name as account_name, coa.account_type
    FROM journal_lines jl
    JOIN chart_of_accounts coa ON jl.account_id = coa.id
    WHERE jl.journal_entry_id = ?
  `);

  const enriched = entries.map((e) => ({
    ...e,
    lines: lineStmt.all(e.id),
  }));
  res.json({ journalEntries: enriched });
});

app.post('/api/workspaces/:orgId/journal-entries', requireAuth, requireOrgAccess, (req: AuthenticatedRequest, res) => {
  try {
    const { entryDate, narration, entryType, lines } = req.body || {};
    const id = postJournalEntry({
      orgId: req.params.orgId,
      userId: req.auth!.userId,
      entryDate: entryDate || new Date().toISOString().slice(0, 10),
      narration: narration || 'Manual Journal Entry',
      entryType: entryType || 'adjustment',
      lines,
    });
    res.status(201).json({ id });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/workspaces/:orgId/journal-entries/:entryId/reverse', requireAuth, requireOrgAccess, (req: AuthenticatedRequest, res) => {
  try {
    const reversalId = reverseJournalEntry(
      req.params.orgId,
      req.auth!.userId,
      req.params.entryId,
      req.body?.reason || 'Controlled accounting reversal'
    );
    res.json({ reversalId });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/workspaces/:orgId/general-ledger', requireAuth, requireOrgAccess, (req, res) => {
  const { accountId } = req.query;
  let sql = `
    SELECT jl.*, je.entry_number, je.entry_date, je.narration, je.status, coa.code, coa.name as account_name
    FROM journal_lines jl
    JOIN journal_entries je ON jl.journal_entry_id = je.id
    JOIN chart_of_accounts coa ON jl.account_id = coa.id
    WHERE je.org_id = ? AND je.status != 'reversed'`;
  const params: any[] = [req.params.orgId];
  if (accountId && accountId !== 'all') {
    sql += ` AND jl.account_id = ?`;
    params.push(accountId);
  }
  sql += ` ORDER BY je.entry_date ASC, je.created_at ASC`;
  const lines = db.prepare(sql).all(...params);
  res.json({ lines });
});

app.get('/api/workspaces/:orgId/statements', requireAuth, requireOrgAccess, (req, res) => {
  const { startDate, endDate } = req.query;
  const statements = generateFinancialStatements(
    req.params.orgId,
    startDate ? String(startDate) : undefined,
    endDate ? String(endDate) : undefined
  );
  const monthlySeries = db
    .prepare(
      `SELECT substr(txn_date, 1, 7) as month,
              ROUND(SUM(credit_amount), 2) as inflows,
              ROUND(SUM(debit_amount), 2) as outflows
       FROM transactions
       WHERE org_id = ? AND txn_type NOT IN ('INTERNAL_TRANSFER', 'ATM_WITHDRAWAL', 'CASH_DEPOSIT')
       GROUP BY substr(txn_date, 1, 7)
       ORDER BY month ASC`
    )
    .all(req.params.orgId);

  const expenseBreakdown = db
    .prepare(
      `SELECT category as name, ROUND(SUM(debit_amount), 2) as value
       FROM transactions
       WHERE org_id = ? AND debit_amount > 0 AND txn_type NOT IN ('INTERNAL_TRANSFER', 'ATM_WITHDRAWAL', 'CASH_DEPOSIT')
       GROUP BY category
       ORDER BY value DESC
       LIMIT 8`
    )
    .all(req.params.orgId);

  const contraSummary = db
    .prepare(
      `SELECT txn_type, COUNT(*) as count, ROUND(SUM(debit_amount + credit_amount), 2) as total
       FROM transactions
       WHERE org_id = ? AND txn_type IN ('INTERNAL_TRANSFER', 'ATM_WITHDRAWAL', 'CASH_DEPOSIT')
       GROUP BY txn_type`
    )
    .all(req.params.orgId);

  const bankAccounts = db
    .prepare('SELECT id, bank_name, masked_number, account_type, currency, opening_balance, current_balance, last_validated_at FROM bank_accounts WHERE org_id = ?')
    .all(req.params.orgId);

  res.json({ ...statements, monthlySeries, expenseBreakdown, contraSummary, bankAccounts });
});

app.get('/api/workspaces/:orgId/reconciliation', requireAuth, requireOrgAccess, (req, res) => {
  res.json(buildReconciliationReport(req.params.orgId));
});

app.get('/api/workspaces/:orgId/gst-tax', requireAuth, requireOrgAccess, (req, res) => {
  res.json(getGstAndTaxSummary(req.params.orgId));
});

// ---------------- AI FINANCIAL INTELLIGENCE ASSISTANT ----------------
app.get('/api/workspaces/:orgId/ai/history', requireAuth, requireOrgAccess, (req, res) => {
  const history = db
    .prepare('SELECT id, role, content, structured_data_json, created_at FROM ai_conversations WHERE org_id = ? ORDER BY created_at ASC LIMIT 50')
    .all(req.params.orgId);
  res.json({ history });
});

app.post('/api/workspaces/:orgId/ai/ask', requireAuth, requireOrgAccess, rateLimit(30, 60_000), async (req: AuthenticatedRequest, res) => {
  try {
    const question = String(req.body?.question || '').trim();
    if (!question) {
      res.status(400).json({ error: 'Please enter a financial question.' });
      return;
    }

    const org = db.prepare('SELECT name, currency FROM organizations WHERE id = ?').get(req.params.orgId) as any;
    const context = buildDeterministicQueryContext(req.params.orgId);

    const userMsgId = `msg_${Date.now()}_u`;
    db.prepare(`INSERT INTO ai_conversations (id, org_id, user_id, role, content) VALUES (?, ?, ?, 'user', ?)`).run(
      userMsgId,
      req.params.orgId,
      req.auth!.userId,
      question
    );

    const aiReply = await answerFinancialQuestionWithAI({
      question,
      orgName: org?.name || 'Workspace',
      currency: org?.currency || 'INR',
      deterministicContext: context,
    });

    const assistantMsgId = `msg_${Date.now()}_a`;
    db.prepare(
      `INSERT INTO ai_conversations (id, org_id, user_id, role, content, structured_data_json) VALUES (?, ?, ?, 'assistant', ?, ?)`
    ).run(assistantMsgId, req.params.orgId, req.auth!.userId, aiReply.answer, JSON.stringify(aiReply));

    res.json({ reply: aiReply, contextSnapshot: context });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'AI Assistant could not complete the request.' });
  }
});

// ---------------- REPORT DOWNLOAD CENTER ----------------
app.get('/api/workspaces/:orgId/reports/download', requireAuth, requireOrgAccess, async (req: AuthenticatedRequest, res) => {
  try {
    const format = String(req.query.format || 'pdf').toLowerCase();
    const reportType = String(req.query.reportType || 'full_suite') as ReportType;
    const startDate = req.query.startDate ? String(req.query.startDate) : undefined;
    const endDate = req.query.endDate ? String(req.query.endDate) : undefined;

    logAudit(req.params.orgId, req.auth!.userId, 'DOWNLOAD_REPORT', 'report', reportType, { format, startDate, endDate });

    if (format === 'pdf') {
      const buf = await generatePdfReport(req.params.orgId, reportType, startDate, endDate);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="FinPilot_${reportType}.pdf"`);
      res.send(buf);
      return;
    }

    if (format === 'xlsx') {
      const buf = generateExcelWorkbook(req.params.orgId, startDate, endDate);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="FinPilot_${reportType}.xlsx"`);
      res.send(buf);
      return;
    }

    if (format === 'csv') {
      const csv = generateCsvReport(req.params.orgId, reportType);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="FinPilot_${reportType}.csv"`);
      res.send(csv);
      return;
    }

    if (format === 'tally_xml' || format === 'xml') {
      const xml = generateTallyXml(req.params.orgId);
      res.setHeader('Content-Type', 'application/xml');
      res.setHeader('Content-Disposition', `attachment; filename="FinPilot_Tally_${reportType}.xml"`);
      res.send(xml);
      return;
    }

    if (format === 'json') {
      const json = generateJsonExport(req.params.orgId, startDate, endDate);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="FinPilot_${reportType}.json"`);
      res.send(JSON.stringify(json, null, 2));
      return;
    }

    if (format === 'zip') {
      const zipBuf = await generateFullReportZipBundle(req.params.orgId, startDate, endDate);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="FinPilot_Complete_Report_Suite.zip"`);
      res.send(zipBuf);
      return;
    }

    res.status(400).json({ error: `Unsupported export format: ${format}` });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Report generation failed' });
  }
});

// ---------------- AUDIT LOGS ----------------
app.get('/api/workspaces/:orgId/audit-logs', requireAuth, requireOrgAccess, (req, res) => {
  const logs = db
    .prepare(
      `SELECT a.*, u.name as user_name, u.email as user_email
       FROM audit_logs a
       LEFT JOIN users u ON a.user_id = u.id
       WHERE a.org_id = ?
       ORDER BY a.created_at DESC
       LIMIT 150`
    )
    .all(req.params.orgId);
  res.json({ logs });
});

// ---------------- VITE / STATIC SERVING ----------------
async function startServer() {
  const port = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`FinPilot AI ERP server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
