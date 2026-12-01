import 'express-session';

declare module 'express-session' {
  interface SessionData {
    adminId?: string;
    mfaAdminId?: string;
    mfaExpiresAt?: number;
  }
}
