import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { ZodError } from 'zod';
import { config } from './config.js';
import { User, RefreshSession } from './models.js';
import { HttpError, asyncHandler } from './utils.js';

export const REFRESH_COOKIE = 'ciq_refresh';
export const CSRF_COOKIE = 'ciq_csrf';

export const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      societyId: user.societyId ? String(user.societyId) : null,
      tv: user.tokenVersion || 0,
    },
    config.jwtAccessSecret,
    { expiresIn: config.accessTokenTtl, issuer: 'compostiq' }
  );
}

export const authRequired = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) throw new HttpError(401, 'Sign in required');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtAccessSecret, { issuer: 'compostiq' });
  } catch {
    throw new HttpError(401, 'Session expired. Please sign in again.');
  }
  const user = await User.findById(payload.sub);
  if (!user || !user.active) throw new HttpError(401, 'Account is inactive');
  if ((user.tokenVersion || 0) !== (payload.tv || 0)) throw new HttpError(401, 'Session revoked');
  req.user = user;
  next();
});

export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Sign in required'));
    if (!roles.includes(req.user.role)) {
      return next(new HttpError(403, 'Your role does not have access to this action'));
    }
    return next();
  };

export const requireSociety = (req, _res, next) => {
  if (!req.user?.societyId) return next(new HttpError(403, 'No society is assigned to this account'));
  return next();
};

/** Double-submit CSRF + server-side session hash check for refresh/logout. */
export const verifyCsrf = asyncHandler(async (req, _res, next) => {
  const cookieToken = req.cookies?.[CSRF_COOKIE] || '';
  const headerToken = req.headers['x-csrf-token'] || '';
  const refreshToken = req.cookies?.[REFRESH_COOKIE] || '';
  if (!cookieToken || !headerToken || cookieToken !== headerToken || !refreshToken) {
    throw new HttpError(403, 'Invalid CSRF token');
  }
  const session = await RefreshSession.findOne({ tokenHash: sha256(refreshToken) });
  if (!session || session.csrfHash !== sha256(headerToken)) {
    throw new HttpError(403, 'Invalid CSRF token');
  }
  req.refreshSession = session;
  next();
});

export const validate = (schema) => (req, _res, next) => {
  try {
    req.body = schema.parse(req.body ?? {});
    next();
  } catch (err) {
    next(err);
  }
};

export const notFound = (req, _res, next) => next(new HttpError(404, `Route not found: ${req.method} ${req.originalUrl}`));

export const errorHandler = (err, req, res, _next) => {
  if (res.headersSent) return;
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return res.status(422).json({
      error: first ? `${first.path.join('.') || 'Input'}: ${first.message}` : 'Invalid input',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  if (err?.code === 11000) {
    return res.status(409).json({ error: 'That record already exists' });
  }
  if (err?.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid identifier' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  if (config.nodeEnv !== 'test') {
    console.error('[error]', req.method, req.originalUrl, err?.stack || err?.message || err);
  }
  return res.status(500).json({ error: 'Something went wrong on the server' });
};
