import { useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, AppWindow, Bell, ChevronDown, Gamepad2, LayoutDashboard, LogOut, Menu, Moon, Settings, Shield, Sun, Users, X, ScrollText, Boxes } from 'lucide-react';
import { api } from '../../services/api';

const links = [
  { label: 'Overview', path: '/', icon: LayoutDashboard }, { label: 'Applications', path: '/applications', icon: AppWindow },
  { label: 'Arrows', path: '/arrows/overview', icon: Gamepad2, app: true }, { label: 'Analytics', path: '/analytics', icon: Activity },
  { label: 'Administrators', path: '/administrators', icon: Users }, { label: 'Security', path: '/security', icon: Shield },
  { label: 'Audit logs', path: '/audit-logs', icon: ScrollText }, { label: 'Settings', path: '/settings', icon: Settings },
];
type Admin = { id: string; displayName: string; email: string; role: string; permissions: string[] };

export function AdminLayout({ admin, theme, onTheme, children }: { admin: Admin; theme: string; onTheme: () => void; children: ReactNode }) {
  const location = useLocation(); const navigate = useNavigate(); const queryClient = useQueryClient();
  const [collapsed, setCollapsed] = useState(false); const [profileOpen, setProfileOpen] = useState(false); const [notificationsOpen, setNotificationsOpen] = useState(false);
  const current = links.find((link) => location.pathname === link.path || (link.path !== '/' && location.pathname.startsWith(link.path.split('/').slice(0,2).join('/'))));
  const initials = useMemo(() => admin.displayName.split(' ').map((part) => part[0]).join('').slice(0,2).toUpperCase(), [admin.displayName]);
  const canSeeActivity = admin.role === 'super_admin' || admin.permissions.includes('audit_logs.read');
  const notifications = useQuery({ queryKey: ['notifications', admin.id], queryFn: () => api<{ data: { items: Array<{ _id: string; action: string; target: string; createdAt: string }> } }>('/audit-logs?limit=6'), enabled: notificationsOpen && canSeeActivity, staleTime: 30_000 });
  async function signOut() { await api('/auth/logout', { method: 'POST', body: '{}' }).catch(() => undefined); await queryClient.clear(); navigate('/login'); }
  return <div className={`shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
    <aside className="sidebar">
      <Link to="/" className="brand"><span className="brand-mark">K</span>{!collapsed && <span><b>KenoraTech</b><small>CONTROL CENTER</small></span>}</Link>
      <div className="workspace-switch"><span className="workspace-icon"><Boxes size={16} /></span>{!collapsed && <><span className="workspace-name">Apps & Games</span><ChevronDown size={14} className="muted-icon" /></>}</div>
      {!collapsed && <div className="nav-label">PLATFORM</div>}
      <nav className="side-nav">{links.map((link) => <Link key={link.path} to={link.path} className={`nav-link ${current?.path === link.path ? 'active' : ''}`} title={collapsed ? link.label : undefined}><link.icon size={17} /><span>{link.label}</span>{link.app && <i className="nav-pulse" />}</Link>)}</nav>
      {!collapsed && <div className="sidebar-bottom"><div className="connection-label"><span className="live-dot" />Central API <small>session active</small></div><div className="sidebar-version">KenoraTech Admin <span>v1.0</span></div></div>}
      <button className="collapse-button" onClick={() => setCollapsed(!collapsed)} aria-label="Toggle sidebar"><Menu size={16} /></button>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="breadcrumbs"><span>KenoraTech</span><span className="crumb-slash">/</span><b>{current?.label || 'Search'}</b></div><div className="topbar-tools">
        <div className="notification-wrap"><button className="icon-button" aria-label="Recent activity" aria-expanded={notificationsOpen} onClick={() => setNotificationsOpen(!notificationsOpen)}><Bell size={17} /></button>{notificationsOpen && <div className="notification-panel"><b>Recent admin activity</b>{!canSeeActivity ? <span>Your role does not have access to audit records.</span> : notifications.isLoading ? <small>Loading activity…</small> : notifications.isError ? <span>{notifications.error.message}</span> : notifications.data?.data.items.length ? <>{notifications.data.data.items.map((entry) => <div className="notification-entry" key={entry._id}><b>{entry.action.replaceAll('.', ' · ')}</b><span>{entry.target}</span><small>{new Date(entry.createdAt).toLocaleString()}</small></div>)}<Link to="/audit-logs" onClick={() => setNotificationsOpen(false)}>Open audit logs</Link></> : <span>No recent admin activity has been recorded.</span>}</div>}</div>
        <button className="icon-button" onClick={onTheme} aria-label="Toggle theme">{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
        <div className="profile-wrap"><button className="profile-button" onClick={() => setProfileOpen(!profileOpen)}><span className="avatar">{initials}</span><span className="profile-name">{admin.displayName}</span><ChevronDown size={14} /></button>{profileOpen && <div className="profile-menu"><div className="profile-menu-info"><b>{admin.displayName}</b><small>{admin.email}</small><small className="role-text">{admin.role.replaceAll('_',' ')}</small></div><button onClick={() => void signOut()}><LogOut size={15} /> Sign out</button></div>}</div>
        <button className="mobile-menu" onClick={() => setCollapsed(!collapsed)} aria-label="Toggle navigation">{collapsed ? <Menu size={19} /> : <X size={19} />}</button>
      </div></header>
      <div className="content-area">{children}</div>
      <footer className="page-footer"><span>KenoraTech Admin <b>•</b> Apps & Games Control Center</span><span>Independent platform · admin.kenoratech.com</span></footer>
    </main>
  </div>;
}
