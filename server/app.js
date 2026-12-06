import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { ROOT, config } from './config.js';
import { HttpError, sseHandler } from './lib/core.js';
import { authenticate, requireAppHeader } from './middleware/auth.js';
import { db } from './db/index.js';
import authRoutes from './routes/auth.js';
import medicineRoutes from './routes/medicines.js';
import stockRoutes from './routes/stock.js';
import expiryRoutes from './routes/expiry.js';
import salesRoutes from './routes/sales.js';
import purchaseRoutes from './routes/purchases.js';
import supplierRoutes from './routes/suppliers.js';
import { settings, auditLog, backup } from './routes/admin.js';
import { dashboard, notifications, search, reports } from './routes/overview.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
      },
    },
  }));
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use(requireAppHeader);
  api.get('/health', async (req, res, next) => {
    try {
      const setup = await db.one(`SELECT value FROM app_meta WHERE key = 'owner_setup'`);
      res.json({ ok: true, mode: config.mode, setupRequired: setup?.value === 'open' });
    } catch (error) {
      next(error);
    }
  });
  api.use('/auth', authRoutes);
  api.use(authenticate);
  api.get('/events', sseHandler);
  api.use('/dashboard', dashboard);
  api.use('/notifications', notifications);
  api.use('/search', search);
  api.use('/reports', reports);
  api.use('/medicines', medicineRoutes);
  api.use('/stock', stockRoutes);
  api.use('/expiry', expiryRoutes);
  api.use('/sales', salesRoutes);
  api.use('/purchases', purchaseRoutes);
  api.use('/suppliers', supplierRoutes);
  api.use('/settings', settings);
  api.use('/audit', auditLog);
  api.use('/backup', backup);
  api.use((req, res, next) => next(new HttpError(404, 'Not found')));
  app.use('/api', api);

  // Serve the built frontend in production (npm run build && npm start)
  const dist = path.join(ROOT, 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // Error handler: consistent JSON, never leaks stack traces
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = err.status || 500;
    let message = err.message;
    if (err.code === '23514') { status = 409; message = 'This change would make stock negative or break a data rule, so it was blocked.'; }
    else if (err.code === '23505') { status = 409; message = 'A record with these details already exists.'; }
    else if (err.code === '23503') { status = 409; message = 'This record is linked to other records and cannot be changed this way.'; }
    else if (err.type === 'entity.parse.failed') { status = 400; message = 'Invalid JSON body'; }
    if (status >= 500) {
      console.error('[error]', req.method, req.originalUrl, err);
      message = 'Something went wrong on the server. Please try again.';
    }
    res.status(status).json({ error: message, ...(err.details ? { details: err.details } : {}) });
  });
  return app;
}
