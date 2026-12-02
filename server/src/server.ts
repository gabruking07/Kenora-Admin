import mongoose from 'mongoose';
import { app } from './app.js';
import { env } from './config/env.js';
import { seedApplications } from './routes/platform.js';
import { Admin, AdminSession } from './database/models.js';

await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
await Promise.all([
  Admin.collection.updateMany({}, { $unset: { lastLoginAt: '' } }),
  Admin.collection.updateMany({ permissions: 'audit_logs.read' }, { $pull: { permissions: 'audit_logs.read' } }),
  AdminSession.collection.updateMany({}, { $unset: { createdAt: '' } }),
  mongoose.connection.collection('admin_audit_logs').deleteMany({}),
]);
await seedApplications();
const server = app.listen(env.PORT, '0.0.0.0', () => console.info(`KenoraTech Admin API listening on ${env.PORT}`));

async function shutdown(signal: string) {
  console.info(`${signal} received; closing KenoraTech Admin API`);
  server.close(async () => { await mongoose.disconnect(); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
