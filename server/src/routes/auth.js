import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config } from '../config.js';
import {
  Household,
  PasswordResetToken,
  RefreshSession,
  Society,
  User,
} from '../models.js';
import {
  CSRF_COOKIE,
  REFRESH_COOKIE,
  authRequired,
  randomToken,
  sha256,
  signAccessToken,
  validate,
  verifyCsrf,
} from '../middleware.js';
import { HttpError, asyncHandler, normalizeEmail, normalizePhone, safeUser } from '../utils.js';
import { nextSequence, writeAudit } from '../services/core.js';

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.authRateLimitMax,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

const phoneSchema = z
  .string()
  .trim()
  .min(8, 'Enter a valid phone number')
  .transform(normalizePhone)
  .refine((v) => /^\+?\d{10,15}$/.test(v), 'Enter a valid phone number (10–15 digits)');

const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password is too long')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password must include at least one letter and one number');

const emailSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().email('Enter a valid email').optional()
);

const addressInput = z.object({
  label: z.string().trim().max(40).optional(),
  line1: z.string().trim().min(3, 'Address line is required').max(160),
  line2: z.string().trim().max(160).optional().default(''),
  city: z.string().trim().min(2, 'City is required').max(80),
  state: z.string().trim().max(80).optional().default(''),
  pincode: z.string().trim().max(12).optional().default(''),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});

const registerSchema = z.object({
  role: z.string().optional(), // deliberately ignored except for choosing resident/buyer
  name: z.string().trim().min(2, 'Name is required').max(80),
  phone: phoneSchema,
  email: emailSchema,
  password: passwordSchema,
  societyCode: z.string().trim().optional(),
  organisation: z.string().trim().max(120).optional(),
  address: addressInput.optional(),
});

function setAuthCookies(res, refreshToken, csrfToken) {
  const maxAge = config.refreshTokenDays * 24 * 60 * 60 * 1000;
  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge,
  });
  // Readable by the SPA so it can echo the token in x-csrf-token (double submit).
  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: '/',
    maxAge,
  });
}

export function clearAuthCookies(res) {
  const base = { sameSite: 'lax', secure: config.cookieSecure, path: '/' };
  res.clearCookie(REFRESH_COOKIE, { ...base, httpOnly: true });
  res.clearCookie(CSRF_COOKIE, { ...base, httpOnly: false });
}

async function buildMe(user) {
  const society = user.societyId ? await Society.findById(user.societyId).lean() : null;
  let household = null;
  if (user.role === 'resident') household = await Household.findOne({ userId: user._id }).lean();
  return safeUser(user, society, household);
}

export async function issueSession(user, req, res) {
  const refreshToken = randomToken(48);
  const csrfToken = randomToken(24);
  const expiresAt = new Date(Date.now() + config.refreshTokenDays * 86400000);
  await RefreshSession.create({
    userId: user._id,
    tokenHash: sha256(refreshToken),
    csrfHash: sha256(csrfToken),
    tokenVersion: user.tokenVersion || 0,
    expiresAt,
    ip: req.ip || '',
    userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
  });
  setAuthCookies(res, refreshToken, csrfToken);
  return { accessToken: signAccessToken(user), csrfToken };
}

/* ------------------------------ Register ------------------------------- */
router.post('/register', authLimiter, validate(registerSchema), asyncHandler(async (req, res) => {
  const body = req.body;
  // Public registration can ONLY create resident or buyer accounts. Any other client role is ignored.
  const requested = String(body.role || '').toLowerCase();
  const role = requested === 'buyer' ? 'buyer' : 'resident';

  const existing = await User.findOne({ phone: body.phone }).lean();
  if (existing) throw new HttpError(409, 'An account already exists for this phone number');
  const email = normalizeEmail(body.email) || undefined;
  if (email) {
    const emailExists = await User.findOne({ email }).lean();
    if (emailExists) throw new HttpError(409, 'An account already exists for this email');
  }

  const passwordHash = await bcrypt.hash(body.password, 10);
  let user;
  let society = null;

  if (role === 'resident') {
    const code = String(body.societyCode || '').trim().toUpperCase();
    if (!code) throw new HttpError(422, 'Society code is required for a resident account');
    society = await Society.findOne({ code });
    if (!society) throw new HttpError(422, 'Society code not found. Check the code with your society administrator.');
    if (society.status === 'Inactive') throw new HttpError(422, 'This society is not accepting registrations right now');
    user = await User.create({
      name: body.name,
      phone: body.phone,
      email,
      passwordHash,
      role: 'resident',
      societyId: society._id,
    });
    const seq = await nextSequence(`household:${society._id}`);
    await Household.create({
      societyId: society._id,
      code: `HH-${String(seq).padStart(3, '0')}`,
      residentName: body.name,
      phone: body.phone,
      userId: user._id,
    });
  } else {
    if (!body.organisation || body.organisation.length < 2) throw new HttpError(422, 'Organisation is required for a buyer account');
    if (!body.address) throw new HttpError(422, 'A delivery address is required for a buyer account');
    const addr = { ...body.address, label: body.address.label || 'Delivery address', isDefault: true };
    user = await User.create({
      name: body.name,
      phone: body.phone,
      email,
      passwordHash,
      role: 'buyer',
      organisation: body.organisation,
      addresses: [addr],
    });
  }

  await writeAudit({
    req,
    actor: user,
    action: 'auth.register',
    targetType: 'User',
    targetId: user._id,
    societyId: user.societyId,
    details: { role: user.role, requestedRoleIgnored: requested && requested !== role ? requested : undefined },
  });

  const tokens = await issueSession(user, req, res);
  res.status(201).json({ user: await buildMe(user), ...tokens });
}));

/* -------------------------------- Login -------------------------------- */
const loginSchema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email or phone'),
  password: z.string().min(1, 'Password is required'),
});

router.post('/login', authLimiter, validate(loginSchema), asyncHandler(async (req, res) => {
  const rawId = req.body.identifier.trim();
  const phone = normalizePhone(rawId);
  const email = normalizeEmail(rawId);
  const query = phone.length >= 8 ? { $or: [{ phone }, { email }] } : { email };
  const user = await User.findOne(query);

  if (!user || !(await bcrypt.compare(req.body.password, user.passwordHash))) {
    await writeAudit({
      req,
      action: 'auth.login_failed',
      targetType: 'User',
      targetId: user?._id || '',
      details: { identifier: rawId.slice(0, 80) },
    });
    throw new HttpError(401, 'Invalid email/phone or password');
  }
  if (!user.active) {
    await writeAudit({ req, action: 'auth.login_failed', targetType: 'User', targetId: user._id, details: { reason: 'inactive' } });
    throw new HttpError(403, 'This account has been deactivated. Contact your administrator.');
  }

  const tokens = await issueSession(user, req, res);
  await writeAudit({ req, actor: user, action: 'auth.login', targetType: 'User', targetId: user._id });
  res.json({ user: await buildMe(user), ...tokens });
}));

/* ----------------------------- Demo logins ----------------------------- */
const DEMO_ACCOUNTS = [
  { role: 'resident', label: 'Resident', name: 'Asha Rao', identifier: '9876500001', hint: 'Household HH-001' },
  { role: 'operator', label: 'Processing Operator', name: 'Rahul Patil', identifier: '9876500010', hint: 'Runs the smart bins' },
  { role: 'society_admin', label: 'Society Administrator', name: 'Meera Kulkarni', identifier: '9876500020', hint: 'Green Meadows Residency' },
  { role: 'buyer', label: 'Buyer', name: 'Kisan Nursery', identifier: '9876500030', hint: 'Buys cured compost' },
  { role: 'platform_admin', label: 'Platform Administrator', name: 'CompostIQ Admin', identifier: '9876500040', hint: 'Network & moderation' },
];

router.get('/demo-accounts', (req, res) => {
  if (!config.demoMode) throw new HttpError(404, 'Not found');
  res.json({
    demoMode: true,
    password: config.seedDemoPassword,
    accounts: DEMO_ACCOUNTS,
  });
});

router.post('/demo-login', authLimiter, asyncHandler(async (req, res) => {
  if (!config.demoMode) throw new HttpError(404, 'Not found');
  const account = DEMO_ACCOUNTS.find((a) => a.role === req.body?.role);
  if (!account) throw new HttpError(422, 'Unknown demo role');
  const user = await User.findOne({ phone: account.identifier, active: true });
  if (!user) throw new HttpError(404, 'Demo data has not been seeded yet. Run npm run seed.');
  const tokens = await issueSession(user, req, res);
  await writeAudit({ req, actor: user, action: 'auth.login', targetType: 'User', targetId: user._id, details: { demo: true } });
  res.json({ user: await buildMe(user), ...tokens });
}));

/* ------------------------------- Refresh ------------------------------- */
router.post('/refresh', verifyCsrf, asyncHandler(async (req, res) => {
  const session = req.refreshSession;
  if (!session || session.expiresAt.getTime() < Date.now()) {
    clearAuthCookies(res);
    throw new HttpError(401, 'Session expired. Please sign in again.');
  }
  const user = await User.findById(session.userId);
  if (!user || !user.active || (user.tokenVersion || 0) !== session.tokenVersion) {
    await RefreshSession.deleteOne({ _id: session._id });
    clearAuthCookies(res);
    throw new HttpError(401, 'Session revoked. Please sign in again.');
  }
  // Rotate both tokens on every refresh.
  const refreshToken = randomToken(48);
  const csrfToken = randomToken(24);
  session.tokenHash = sha256(refreshToken);
  session.csrfHash = sha256(csrfToken);
  session.expiresAt = new Date(Date.now() + config.refreshTokenDays * 86400000);
  await session.save();
  setAuthCookies(res, refreshToken, csrfToken);
  res.json({ user: await buildMe(user), accessToken: signAccessToken(user), csrfToken });
}));

/* ------------------------------- Logout -------------------------------- */
router.post('/logout', verifyCsrf, asyncHandler(async (req, res) => {
  await RefreshSession.deleteOne({ _id: req.refreshSession._id });
  clearAuthCookies(res);
  res.json({ ok: true });
}));

/* --------------------------------- Me ---------------------------------- */
router.get('/me', authRequired, asyncHandler(async (req, res) => {
  res.json({ user: await buildMe(req.user) });
}));

/* --------------------------- Change password --------------------------- */
router.post('/change-password', authRequired, asyncHandler(async (req, res) => {
  const schema = z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid input');
  const user = await User.findById(req.user._id);
  if (!(await bcrypt.compare(parsed.data.currentPassword, user.passwordHash))) {
    throw new HttpError(401, 'Current password is incorrect');
  }
  user.passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  // Revoke every session on password change.
  await RefreshSession.deleteMany({ userId: user._id });
  clearAuthCookies(res);
  await writeAudit({ req, actor: user, action: 'auth.password_change', targetType: 'User', targetId: user._id });
  res.json({ ok: true, message: 'Password changed. All sessions were signed out.' });
}));

/* ---------------------------- Forgot password -------------------------- */
router.post('/forgot-password', authLimiter, asyncHandler(async (req, res) => {
  const rawId = String(req.body?.identifier || '').trim();
  const generic = { ok: true, message: 'If an account matches, a single-use reset link has been created.' };
  if (!rawId) return res.json(generic);
  const phone = normalizePhone(rawId);
  const email = normalizeEmail(rawId);
  const query = phone.length >= 8 ? { $or: [{ phone }, { email }] } : { email };
  const user = await User.findOne({ ...query, active: true });
  if (!user) return res.json(generic);

  const token = randomToken(32);
  await PasswordResetToken.create({
    userId: user._id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });
  const resetUrl = `${config.clientUrl}/reset-password?token=${token}`;
  if (config.nodeEnv !== 'production') {
    console.log(`[password-reset] link for ${user.role} account: ${resetUrl}`);
  }
  await writeAudit({ req, action: 'auth.password_reset_requested', targetType: 'User', targetId: user._id });
  if (config.demoMode) return res.json({ ...generic, devResetUrl: resetUrl });
  return res.json(generic);
}));

/* ----------------------------- Reset password -------------------------- */
router.post('/reset-password', authLimiter, asyncHandler(async (req, res) => {
  const schema = z.object({ token: z.string().min(10), password: passwordSchema });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(422, parsed.error.issues[0]?.message || 'Invalid input');
  const record = await PasswordResetToken.findOne({ tokenHash: sha256(parsed.data.token) });
  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.');
  }
  const user = await User.findById(record.userId);
  if (!user || !user.active) throw new HttpError(400, 'This reset link is no longer valid');
  user.passwordHash = await bcrypt.hash(parsed.data.password, 10);
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  record.usedAt = new Date();
  await record.save();
  await PasswordResetToken.deleteMany({ userId: user._id, _id: { $ne: record._id } });
  await RefreshSession.deleteMany({ userId: user._id });
  await writeAudit({ req, actor: user, action: 'auth.password_reset_complete', targetType: 'User', targetId: user._id });
  res.json({ ok: true, message: 'Password reset. You can sign in with your new password.' });
}));

export default router;
