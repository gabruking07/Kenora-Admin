import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import rateLimit from 'express-rate-limit';
import pino from 'pino';
import { env } from './config/env.js';
import { originGuard } from './middleware/http.js';
import { apiRouter } from './routes/index.js';

const logger = pino({ redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers.set-cookie'] });
export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.NODE_ENV === 'production' ? 1 : false);
app.use((req, res, next) => { req.requestId = req.get('x-request-id')?.slice(0, 100) || randomUUID(); res.setHeader('x-request-id', req.requestId); next(); });
app.use((req, res, next) => {
  const started = Date.now();
  res.on('finish', () => logger.info({ requestId: req.requestId, method: req.method, path: req.path, statusCode: res.statusCode, durationMs: Date.now() - started }, 'request complete'));
  next();
});
app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], baseUri: ["'self'"], frameAncestors: ["'none'"], objectSrc: ["'none'"], upgradeInsecureRequests: env.NODE_ENV === 'production' ? [] : null } } }));
app.use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true, methods: ['GET','POST','PATCH','OPTIONS'], allowedHeaders: ['Content-Type','X-Request-Id'] }));
app.use(express.json({ limit: '256kb', strict: true }));
app.use(originGuard);
app.use('/api/v1/auth/login', rateLimit({ windowMs: 15 * 60_000, limit: 8, standardHeaders: true, legacyHeaders: false }));
app.use('/api/v1/auth/mfa/verify', rateLimit({ windowMs: 5 * 60_000, limit: 10, standardHeaders: true, legacyHeaders: false }));
app.use('/api/v1/auth/invitation/accept', rateLimit({ windowMs: 15 * 60_000, limit: 8, standardHeaders: true, legacyHeaders: false }));
app.use('/api/v1/auth/password-reset/complete', rateLimit({ windowMs: 15 * 60_000, limit: 8, standardHeaders: true, legacyHeaders: false }));
app.use(session({
  name: 'kt_admin.sid', secret: env.SESSION_SECRET,
  store: MongoStore.create({ mongoUrl: env.MONGODB_URI, collectionName: 'admin_sessions', ttl: env.SESSION_TTL_HOURS * 3600, autoRemove: 'native' }),
  resave: false, saveUninitialized: false, rolling: true,
  cookie: { httpOnly: true, sameSite: 'strict', secure: env.NODE_ENV === 'production', maxAge: env.SESSION_TTL_HOURS * 3600_000, path: '/' },
}));

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'kenoratech-admin-api', database: 'connected', timestamp: new Date().toISOString() }));
app.get('/api/v1/openapi.json', (_req, res) => res.json({ openapi: '3.1.0', info: { title: 'KenoraTech Admin API', version: '1.0.0' }, servers: [{ url: '/api/v1' }], paths: Object.fromEntries(['/auth/login','/auth/me','/auth/logout','/auth/invitation/accept','/auth/password-reset/complete','/applications','/overview','/analytics/summary','/administrators','/administrators/invitations','/administrators/{id}','/administrators/{id}/password-reset','/audit-logs','/arrows/admin/{resource}'].map((path) => [path, {}])) }));
app.use('/api/v1', rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }));
app.use('/api/v1', apiRouter);
app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API route not found.' } }));
app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const err = error as Error & { status?: number; code?: number };
  logger.error({ err, requestId: req.requestId }, 'Request failed');
  if (err.code === 11000) return res.status(409).json({ error: { code: 'DUPLICATE', message: 'A record with that identifier already exists.' }, requestId: req.requestId });
  res.status(err.status && err.status < 500 ? err.status : 500).json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' }, requestId: req.requestId });
});
