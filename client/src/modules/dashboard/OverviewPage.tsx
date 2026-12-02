import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, AppWindow, Activity, Gamepad2, ShieldCheck, Users, CircleDollarSign, Compass, Clock3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import { Badge, Card, EmptyState, ErrorState, LoadingState, Metric, PageHeader, ServiceState } from '../../components/common/Primitives';

type ActivityItem = { action: string; target: string; adminId: string; createdAt: string; result: string };
type Overview = { data: { applications: { total: number; active: number; development: number }; users: { value: number | null; availability: string }; revenue: { value: number | null; availability: string }; arrows: { status: string }; recentActivity: ActivityItem[] } };
type AppList = { data: { items: Array<{ appId: string; name: string; category: string; platforms: string[]; status: string; connectionStatus: string; packageName: string }> } };

export function OverviewPage() {
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/overview') });
  const apps = useQuery({ queryKey: ['applications'], queryFn: () => api<AppList>('/applications') });
  if (overview.isLoading) return <LoadingState label="Loading live platform data" />;
  if (overview.isError) return <ErrorState title="Central API unavailable" detail={overview.error.message} />;
  if (!overview.data) return <LoadingState label="Loading live platform data" />;
  const data = overview.data.data;
  return <div className="page-stack">
    <PageHeader eyebrow="PLATFORM OVERVIEW" title="Good to see you." description="A live view of connected KenoraTech applications and control plane health." actions={<span className="sync-label"><i className="live-dot" />Live API data</span>} />
    <div className="metrics-grid">
      <Metric label="Registered apps" value={data.applications.total} detail={`${data.applications.active} active`} icon={AppWindow} tone="blue" />
      <Metric label="In development" value={data.applications.development} detail="Development and testing" icon={Compass} tone="violet" />
      <Metric label="Players" value={data.users.value ?? '—'} detail={data.users.availability === 'not_collected' ? 'Not collected yet' : 'Connected sources'} icon={Users} tone="cyan" />
      <Metric label="Verified revenue" value={data.revenue.value === null ? '—' : data.revenue.value} detail={data.revenue.availability.replaceAll('_',' ')} icon={CircleDollarSign} tone="amber" />
    </div>
    <div className="overview-grid">
      <Card className="apps-panel"><div className="section-heading"><div><div className="eyebrow">YOUR ECOSYSTEM</div><h2>Applications</h2></div><Link to="/applications" className="text-link">View registry <ArrowUpRight size={14} /></Link></div>
        {apps.isLoading ? <LoadingState label="Loading registered applications" /> : apps.isError ? <ErrorState detail={apps.error.message} /> : apps.data!.data.items.length === 0 ? <EmptyState title="No applications registered" detail="Register Arrows or another existing product to begin." /> : <div className="app-card-list">{apps.data!.data.items.map((item) => <Link key={item.appId} className="app-card" to={item.appId === 'arrows' ? '/arrows/overview' : `/applications/${item.appId}`}><div className={`app-logo ${item.appId === 'arrows' ? 'arrows-logo' : ''}`}>{item.appId === 'arrows' ? <Gamepad2 size={19} /> : <AppWindow size={18} />}</div><div className="app-main"><b>{item.name}</b><span>{item.category} <i>·</i> {item.platforms.join(', ') || 'platforms not set'}</span></div><Badge tone={item.status === 'active' ? 'good' : 'neutral'}>{item.status}</Badge><span className="app-connection"><i className={item.connectionStatus === 'connected' ? 'dot-good' : 'dot-muted'} />{item.connectionStatus}</span><ArrowUpRight size={15} className="app-open" /></Link>)}</div>}
      </Card>
      <div className="stack-col">
        <Card><div className="section-heading"><div><div className="eyebrow">INTEGRATION</div><h2>Arrows backend</h2></div><Gamepad2 size={18} className="heading-icon" /></div><ServiceState title={data.arrows.status === 'connected' ? 'Connected' : 'Waiting for setup'} detail={data.arrows.status === 'connected' ? 'Signed service connection is responding.' : 'Set the Arrows API URL and shared server key to enable game management.'} configured={data.arrows.status === 'connected'} /><Link to="/arrows/overview" className="button button-secondary full-button">Open Arrows control <ArrowUpRight size={15} /></Link></Card>
        <Card className="activity-panel"><div className="section-heading"><div><div className="eyebrow">SECURITY TRAIL</div><h2>Recent activity</h2></div><Clock3 size={17} className="heading-icon" /></div>{data.recentActivity.length ? <div className="activity-list">{data.recentActivity.slice(0,5).map((entry, index) => <div className="activity-row" key={`${entry.action}-${entry.createdAt}-${index}`}><span className="activity-dot"><ShieldCheck size={13} /></span><div><b>{entry.action.replaceAll('.',' · ')}</b><span>{entry.target}</span></div><time>{new Date(entry.createdAt).toLocaleDateString()}</time></div>)}</div> : <EmptyState title="No recent activity" detail="Administrative actions will appear here." />}</Card>
      </div>
    </div>
    <div className="availability-strip"><Activity size={16} /><span><b>Metrics with no source stay unavailable.</b> Player totals, revenue and historical analytics appear after verified integrations collect data.</span><Link to="/analytics">Analytics details <ArrowUpRight size={13} /></Link></div>
  </div>;
}
