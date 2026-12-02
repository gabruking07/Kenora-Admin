import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { z } from 'zod';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Activity, AppWindow, ArrowUpRight, Check, Gamepad2, Plus, RefreshCw, X } from 'lucide-react';
import { api, ApiError } from '../../services/api';
import { Badge, Button, Card, EmptyState, ErrorState, Field, LoadingState, PageHeader, TableEmpty } from '../../components/common/Primitives';

type Application = { appId: string; name: string; slug: string; description: string; category: string; platforms: string[]; packageName: string; backendUrl: string; status: string; connectionStatus: string; currentVersion: string; integrationVersion: string; modules: string[]; createdAt: string; updatedAt: string };
type AppResponse = { data: { items: Application[]; total: number } };
const identifierSchema = z.string().trim().regex(/^[a-z0-9-]{2,64}$/, 'Use 2–64 lowercase letters, numbers, or hyphens.');
const schema = z.object({ appId: identifierSchema, name: z.string().trim().min(2).max(100), slug: identifierSchema, description: z.string().max(1000), category: z.enum(['games','productivity','utilities','finance','ai','entertainment','education','other']), platform: z.enum(['android','web','windows']), packageName: z.string().max(255), backendUrl: z.string().refine((value) => !value || (value.startsWith('https://') && !value.includes('@')), 'Use an HTTPS URL.'), status: z.enum(['development','testing','active','maintenance','disabled','archived']) });
type FormValues = z.infer<typeof schema>;
const defaults: FormValues = { appId: '', name: '', slug: '', description: '', category: 'games', platform: 'android', packageName: '', backendUrl: '', status: 'development' };

export function ApplicationsPage() {
  const { id } = useParams(); const client = useQueryClient(); const [open, setOpen] = useState(false); const [editing, setEditing] = useState(false); const [notice, setNotice] = useState('');
  const apps = useQuery({ queryKey: ['applications'], queryFn: () => api<AppResponse>('/applications') });
  const selected = useMemo(() => apps.data?.data.items.find((item) => item.appId === id), [apps.data, id]);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults });
  const create = useMutation({ mutationFn: ({ platform, ...body }: FormValues) => api('/applications', { method: 'POST', body: JSON.stringify({ ...body, platforms: [platform], modules: [] }) }), onSuccess: async () => { await client.invalidateQueries({ queryKey: ['applications'] }); setOpen(false); form.reset(defaults); } });
  const update = useMutation({ mutationFn: (values: FormValues) => api('/applications/' + encodeURIComponent(values.appId), { method: 'PATCH', body: JSON.stringify({ name: values.name, slug: values.slug, description: values.description, category: values.category, packageName: values.packageName, backendUrl: values.backendUrl, status: values.status }) }), onSuccess: async () => { await client.invalidateQueries({ queryKey: ['applications'] }); setEditing(false); setNotice('Application details saved.'); } });
  const check = useMutation({ mutationFn: (appId: string) => api<{ data: { status: string } }>(`/applications/${appId}/connection-check`, { method: 'POST', body: '{}' }), onSuccess: async (data) => { setNotice(`Arrows integration is ${data.data.status}.`); await client.invalidateQueries({ queryKey: ['applications'] }); } });
  if (id && selected) return <div className="page-stack">
    <PageHeader eyebrow="APPLICATION DETAILS" title={selected.name} description={selected.description || 'Application integration details.'} actions={<>
      <Button variant="secondary" onClick={() => { form.reset({ appId: selected.appId, name: selected.name, slug: selected.slug, description: selected.description || '', category: selected.category as FormValues['category'], platform: (selected.platforms[0] || 'android') as FormValues['platform'], packageName: selected.packageName || '', backendUrl: selected.backendUrl || '', status: selected.status as FormValues['status'] }); setEditing(!editing); }}>{editing ? 'Close editor' : 'Edit app'}</Button>
      {selected.appId === 'arrows' ? <Button variant="secondary" onClick={() => void check.mutateAsync(id)} disabled={check.isPending}><RefreshCw size={15} className={check.isPending ? 'spin' : ''} /> Check connection</Button> : <Badge tone="warn">Adapter pending</Badge>}
    </>} />
    <div className="detail-grid"><Card>{editing ? <><div className="section-heading"><h2>Edit application</h2><Badge>{selected.status}</Badge></div>
      <form className="form-grid" onSubmit={form.handleSubmit((value) => update.mutate(value))}>
        <Field label="Display name" {...form.register('name')} error={form.formState.errors.name?.message} />
        <Field label="Slug" {...form.register('slug')} error={form.formState.errors.slug?.message} />
        <label className="field"><span>Category</span><select {...form.register('category')}><option value="games">Games</option><option value="productivity">Productivity</option><option value="utilities">Utilities</option><option value="finance">Finance</option><option value="ai">Artificial Intelligence</option><option value="entertainment">Entertainment</option><option value="education">Education</option><option value="other">Other</option></select></label>
        <label className="field"><span>Status</span><select {...form.register('status')}><option value="development">Development</option><option value="testing">Testing</option><option value="active">Active</option><option value="maintenance">Maintenance</option><option value="disabled">Disabled</option><option value="archived">Archived</option></select></label>
        <Field label="Android package name" {...form.register('packageName')} error={form.formState.errors.packageName?.message} />
        <Field label="Backend URL" placeholder="https://api.example.com" hint="HTTPS URL. The URL is stored and not fetched directly." {...form.register('backendUrl')} error={form.formState.errors.backendUrl?.message} />
        <label className="field field-full"><span>Description</span><textarea rows={3} maxLength={1000} {...form.register('description')} /></label>
        {update.isError && <div className="form-error field-full">{(update.error as ApiError).message}</div>}
        <div className="modal-actions field-full"><Button type="button" variant="quiet" onClick={() => setEditing(false)}>Cancel</Button><Button type="submit" disabled={update.isPending}>{update.isPending ? 'Saving...' : 'Save changes'}</Button></div>
      </form></> : <><div className="section-heading"><h2>Application record</h2><Badge>{selected.status}</Badge></div><dl className="detail-list"><div><dt>Internal ID</dt><dd>{selected.appId}</dd></div><div><dt>Slug</dt><dd>{selected.slug}</dd></div><div><dt>Category</dt><dd>{selected.category}</dd></div><div><dt>Platforms</dt><dd>{selected.platforms.join(', ') || 'Not set'}</dd></div><div><dt>Android package</dt><dd>{selected.packageName || 'Not set'}</dd></div><div><dt>Current version</dt><dd>{selected.currentVersion || 'Not reported'}</dd></div><div><dt>Integration</dt><dd>{selected.integrationVersion || 'Not verified'}</dd></div><div><dt>Management modules</dt><dd>{selected.modules.join(', ') || 'No modules enabled'}</dd></div></dl></>}</Card>
      <Card><div className="section-heading"><h2>Backend connection</h2><Activity size={18} className="heading-icon" /></div><div className="connection-large"><i className={selected.connectionStatus === 'connected' ? 'dot-good' : 'dot-muted'} /><div><b>{selected.connectionStatus}</b><span>{selected.backendUrl || 'No backend endpoint is registered.'}</span></div></div><div className="notice-box">Connection checks only use the signed Arrows adapter. Other endpoint URLs are stored for review and are not fetched.</div>{check.isError && <div className="form-error">{(check.error as Error).message}</div>}{notice && <div className="success-note"><Check size={14} />{notice}</div>}</Card>
    </div>
  </div>;

