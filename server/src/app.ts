import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { authRouter } from './routes/auth.js';
import { platformRouter } from './routes/platform.js';
import { arrowsProxyRouter } from './routes/arrows-proxy.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.NODE_ENV === 'production' ? 1 : false);
app.use((req, res, next) => {
  req.requestId = req.get('x-request-id')?.slice(0, 100) || randomUUID();
  res.setHeader('x-request-id', req.requestId);
  next();
});
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: (origin, callback) => !origin || origin === env.FRONTEND_ORIGIN || origin === 'http://localhost:5173' ? callback(null, true) : callback(new Error('Origin not allowed')),
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Request-Id'],
  maxAge: 600,
}));
app.use(express.json({ limit: '128kb', strict: true }));
app.use((req, res, next) => {
  if (env.NODE_ENV === 'production' && req.path.startsWith('/api/') && !req.secure) return res.status(426).json({ error: { code: 'HTTPS_REQUIRED', message: 'Use the HTTPS API endpoint.' } });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin && origin !== env.FRONTEND_ORIGIN && origin !== 'http://localhost:5173') return res.status(403).json({ error: { code: 'ORIGIN_NOT_ALLOWED', message: 'Request origin is not allowed.' } });
  }
  next();
});
app.get('/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'degraded', service: 'kenoratech-admin-api', database: connected ? 'connected' : 'disconnected', timestamp: new Date().toISOString() });
});
app.use('/api/v1', rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: true, legacyHeaders: false }));
app.use('/api/v1/auth/login', rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true }));
app.use('/api/v1', authRouter);
app.use('/api/v1/arrows/admin', arrowsProxyRouter);
app.use('/api/v1', platformRouter);
app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found.' }, requestId: res.getHeader('x-request-id') }));
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const err = error as Error & { status?: number; code?: number };
  if (err.code === 11000) return res.status(409).json({ error: { code: 'DUPLICATE', message: 'A record with this value already exists.' } });
  const status = err.status && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('Admin API request failed', err.message);
  res.status(status).json({ error: { code: 'INTERNAL_ERROR', message: status === 500 ? 'Request could not be completed.' : err.message } });
});
