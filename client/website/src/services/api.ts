const base = import.meta.env.VITE_API_BASE || '/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  missing: string[];
  constructor(status: number, code: string, message: string, missing: string[] = []) { super(message); this.status = status; this.code = code; this.missing = missing; }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${base}${path}`, { ...init, credentials: 'include', headers: { 'content-type': 'application/json', ...init.headers } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, payload?.error?.code || 'REQUEST_FAILED', payload?.error?.message || `Request failed (${response.status}).`, Array.isArray(payload?.error?.missing) ? payload.error.missing : []);
  return payload as T;
}

export async function health() {
  const response = await fetch('/health', { credentials: 'include' });
  return response.json() as Promise<{ status: string; database: string }>;
}
