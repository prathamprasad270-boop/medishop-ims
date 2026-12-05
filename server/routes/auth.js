import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from '../db/index.js';
import { ah, parse, audit, HttpError } from '../lib/core.js';
import { authenticate, issueSession, clearSession, loginThrottle } from '../middleware/auth.js';
import { config } from '../config.js';
import { getSettings } from '../lib/settings.js';

const r = Router();

export const passwordRule = z.string()
  .min(8, 'Password must be at least 8 characters')
  .max(100)
  .regex(/[A-Za-z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');

r.post('/login', ah(async (req, res) => {
  const { email, password } = parse(z.object({ email: z.string().trim().min(1, 'Email is required'), password: z.string().min(1, 'Password is required') }), req.body);
  const throttle = loginThrottle(`${email.toLowerCase()}|${req.ip}`);
  if (throttle.blocked) throw new HttpError(429, 'Too many failed attempts. Try again in 15 minutes.');
  const user = await db.one('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  const ok = user && (await bcrypt.compare(password, user.password_hash));
  if (!ok) {
    throttle.fail();
    await audit(db.query, { ip: req.ip, user: { name: email } }, 'login_failed', 'auth', null);
    throw new HttpError(401, 'Incorrect email or password');
  }
  if (!user.is_active) throw new HttpError(403, 'This account has been deactivated. Contact the administrator.');
  throttle.reset();
  await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);
  issueSession(res, user);
  await audit(db.query, { ip: req.ip, user }, 'login', 'auth', user.id);
  res.json({ ok: true });
}));

r.post('/logout', ah(async (req, res) => {
  clearSession(res);
  res.json({ ok: true });
}));

r.get('/me', authenticate, ah(async (req, res) => {
  const s = await getSettings();
  res.json({
    user: req.user,
    app: {
      mode: config.mode,
      database: db.kind,
      shopName: s.shop.name,
      expiryWindows: s.expiry.windows,
    },
  });
}));

r.post('/change-password', authenticate, ah(async (req, res) => {
  const body = parse(z.object({ current_password: z.string().min(1, 'Required'), new_password: passwordRule }), req.body);
  const u = await db.one('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(body.current_password, u.password_hash))) throw new HttpError(400, 'Current password is incorrect');
  const hash = await bcrypt.hash(body.new_password, 11);
  await db.query('UPDATE users SET password_hash = $1, must_change_password = FALSE, updated_at = now() WHERE id = $2', [hash, req.user.id]);
  await audit(db.query, req, 'change_password', 'user', req.user.id);
  res.json({ ok: true });
}));

export default r;
