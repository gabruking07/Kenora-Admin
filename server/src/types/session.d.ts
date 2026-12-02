import 'express-session';

declare module 'express-session' {
  interface SessionData {
    adminId?: string;
    adminSessionVersion?: number;
    mfaAdminId?: string;
    mfaAdminSessionVersion?: number;
    mfaExpiresAt?: number;
  }
}
