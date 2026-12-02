import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services/api';
import { LoginPage } from '../modules/auth/LoginPage';
import { AdminLayout } from '../components/navigation/AdminLayout';
import { OverviewPage } from '../modules/dashboard/OverviewPage';
import { ApplicationsPage } from '../modules/applications/ApplicationsPage';
import { ArrowsPage } from '../modules/arrows/ArrowsPage';
import { AdministrationPage } from '../modules/administration/AdministrationPage';
import { SystemPage } from '../modules/administration/SystemPage';
import { SearchPage } from '../modules/dashboard/SearchPage';
import { AccountTokenPage } from '../modules/auth/AccountTokenPage';

type MeResponse = { data: { admin: { id: string; displayName: string; email: string; role: string; permissions: string[]; appScopes: string[]; mfaEnabled: boolean } } };

export default function App() {
  const { pathname } = useLocation();
  const [theme, setTheme] = useState(localStorage.getItem('kt-theme') || 'dark');
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<MeResponse>('/auth/me'), retry: false });
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('kt-theme', theme); }, [theme]);
  useEffect(() => { if (pathname === '/login') return; void me.refetch(); }, [pathname]);

  if (pathname === '/invite') return <AccountTokenPage mode="invitation" />;
  if (pathname === '/reset-password') return <AccountTokenPage mode="password_reset" />;

  if (pathname === '/login') {
    if (me.data?.data?.admin) return <Navigate to="/" replace />;
    return <LoginPage onSignedIn={() => void me.refetch()} />;
  }
  if (me.isLoading) return <div className="boot-screen"><span className="brand-mark">K</span><div className="boot-line" /></div>;
  if (me.isError || !me.data?.data?.admin) return <Navigate to="/login" replace />;
  const admin = me.data.data.admin;
  return <AdminLayout admin={admin} theme={theme} onTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
    <Routes>
      <Route path="/" element={<OverviewPage />} />
      <Route path="/applications" element={<ApplicationsPage />} />
      <Route path="/applications/:id" element={<ApplicationsPage />} />
      <Route path="/arrows/*" element={<ArrowsPage />} />
      <Route path="/analytics" element={<SystemPage page="analytics" />} />
      <Route path="/search" element={<SearchPage />} />
      <Route path="/administrators" element={<AdministrationPage page="administrators" adminId={admin.id} isSuperAdmin={admin.role === 'super_admin'} />} />
      <Route path="/security" element={<SystemPage page="security" />} />
      <Route path="/audit-logs" element={<AdministrationPage page="audit" adminId={admin.id} isSuperAdmin={admin.role === 'super_admin'} />} />
      <Route path="/settings" element={<SystemPage page="settings" isSuperAdmin={admin.role === 'super_admin'} />} />
      <Route path="*" element={<SystemPage page="not-found" />} />
    </Routes>
  </AdminLayout>;
}
