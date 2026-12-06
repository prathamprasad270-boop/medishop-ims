import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { HttpError } from '../lib/core.js';
import { permissionsFor } from '../lib/settings.js';

export const COOKIE = 'msims_session';

export function issueSession(res, user) {
  const token = jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: `${config.sessionHours}h` });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.isProd && process.env.COOKIE_SECURE !== 'false',
    maxAge: config.sessionHours * 3600 * 1000,
    path: '/',
  });
}

export function clearSession(res) {
  res.clearCookie(COOKIE, { path: '/' });
}

// Loads the user on every request so deactivation / role changes take effect immediately.
export async function authenticate(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE];
    if (!token) throw new HttpError(401, 'Please sign in');
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      throw new HttpError(401, 'Your session has expired. Please sign in again.');
    }
    const user = await db.one(
      'SELECT id, name, username, role, is_active, must_change_password FROM users WHERE id = $1',
      [payload.sub]
    );
    if (!user || !user.is_active) throw new HttpError(401, 'Account is disabled');
    user.permissions = await permissionsFor(user.role);
    req.user = user;
    next();
  } catch (e) {
    if (e.status === 401) clearSession(res);
    next(e);
  }
}

// CSRF defence in depth: state-changing requests must come from our own frontend (custom header).
export function requireAppHeader(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('X-Requested-With') !== 'MediShop') return next(new HttpError(403, 'Missing request header'));
  next();
}

export const can = (user, perm) => user?.permissions?.includes(perm);

export function requirePerm(...perms) {
  return (req, res, next) => {
    if (perms.some((p) => can(req.user, p))) return next();
    next(new HttpError(403, 'You do not have permission for this action'));
  };
}

// Simple in-memory login throttle: 5 failed attempts per username+IP per 15 minutes.
const attempts = new Map();
export function loginThrottle(key) {
  const now = Date.now();
  const rec = attempts.get(key);
  if (rec && now - rec.first > 15 * 60 * 1000) attempts.delete(key);
  const cur = attempts.get(key);
  const record = () => {
    const r = attempts.get(key) || { count: 0, first: now };
    r.count += 1;
    attempts.set(key, r);
  };
  return {
    blocked: !!cur && cur.count >= 5,
    fail: record,
    record,
    reset() { attempts.delete(key); },
  };
}
