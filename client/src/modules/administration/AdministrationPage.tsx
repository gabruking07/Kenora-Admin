import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Ban, Check, Copy, KeyRound, Link2, MailPlus, ShieldCheck, UserRoundCheck } from 'lucide-react';
import { api, ApiError } from '../../services/api';
import { Badge, Button, Card, EmptyState, ErrorState, Field, LoadingState, PageHeader, TableEmpty } from '../../components/common/Primitives';

type Admin = { _id: string; email: string; displayName: string; role: string; appScopes: string[]; mfaEnabled: boolean; active: boolean; createdAt: string };
type AccountLink = { label: string; href: string; expiresAt: string };
type Role = 'application_admin' | 'game_manager' | 'developer' | 'finance_manager' | 'support_manager' | 'content_manager' | 'read_only';

const roles: Array<{ value: Role; label: string }> = [
  { value: 'application_admin', label: 'Application admin' }, { value: 'game_manager', label: 'Game manager' },
  { value: 'developer', label: 'Developer' }, { value: 'finance_manager', label: 'Finance manager' },
  { value: 'support_manager', label: 'Support manager' }, { value: 'content_manager', label: 'Content manager' }, { value: 'read_only', label: 'Read only' },
];

export function AdministrationPage({ adminId = '', isSuperAdmin = false }: { adminId?: string; isSuperAdmin?: boolean }) {
  const client = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteForm, setInviteForm] = useState({ email: '', displayName: '', role: 'read_only' as Role, arrows: true });
  const [issuedLink, setIssuedLink] = useState<AccountLink | null>(null);
  const [copyMessage, setCopyMessage] = useState('');
  const admins = useQuery({ queryKey: ['administrators'], queryFn: () => api<{ data: { items: Admin[]; total: number } }>('/administrators') });
  const invite = useMutation({
    mutationFn: () => api<{ data: { token: string; expiresAt: string } }>('/administrators/invitations', { method: 'POST', body: JSON.stringify({ email: inviteForm.email, displayName: inviteForm.displayName, role: inviteForm.role, appScopes: inviteForm.arrows ? ['arrows'] : [] }) }),
    onSuccess: async (result) => {
      setIssuedLink({ label: `Invitation for ${inviteForm.email}`, href: `${window.location.origin}/invite#token=${encodeURIComponent(result.data.token)}`, expiresAt: result.data.expiresAt });
      setCopyMessage(''); setInviteOpen(false); setInviteForm({ email: '', displayName: '', role: 'read_only', arrows: true });
      await client.invalidateQueries({ queryKey: ['administrators'] });
    },
  });
  const reset = useMutation({
    mutationFn: (target: Admin) => api<{ data: { token: string; expiresAt: string } }>(`/administrators/${encodeURIComponent(target._id)}/password-reset`, { method: 'POST', body: '{}' }),
    onSuccess: (result, target) => {
      setIssuedLink({ label: `Password reset for ${target.email}`, href: `${window.location.origin}/reset-password#token=${encodeURIComponent(result.data.token)}`, expiresAt: result.data.expiresAt });
      setCopyMessage('');
    },
  });
  const setActive = useMutation({
    mutationFn: ({ target, active }: { target: Admin; active: boolean }) => api(`/administrators/${encodeURIComponent(target._id)}`, { method: 'PATCH', body: JSON.stringify({ active }) }),
    onSuccess: async () => { await client.invalidateQueries({ queryKey: ['administrators'] }); },
  });
  const copyLink = async () => {
    if (!issuedLink) return;
    try { await navigator.clipboard.writeText(issuedLink.href); setCopyMessage('Link copied. Share it with the administrator securely.'); }
    catch { setCopyMessage('Copy was unavailable. Select and copy the link from the field above.'); }
  };

  if (admins.isLoading) return <LoadingState />;
  if (admins.isError) return <ErrorState detail={(admins.error as Error).message} />;

  return <div className="page-stack">
    <PageHeader eyebrow="ACCESS GOVERNANCE" title="Administrators" description="Manage the people and scoped roles that operate KenoraTech applications." actions={<Button disabled={!isSuperAdmin} onClick={() => { setIssuedLink(null); setInviteOpen(!inviteOpen); }}><MailPlus size={15} /> Invite administrator</Button>} />
    {isSuperAdmin ? <div className="notice-box"><ShieldCheck size={16} /><span>Invitation and password reset links are one-use and expire automatically. Mail delivery is not connected; share each link securely with its recipient.</span></div> : <div className="notice-box"><ShieldCheck size={16} /><span>Only Super Admins can issue invites, reset links, or change account status.</span></div>}
    {inviteOpen && <Card><div className="section-heading"><div><div className="eyebrow">NEW ACCOUNT</div><h2>Invite an administrator</h2></div><MailPlus size={18} /></div><form className="form-grid" onSubmit={(event) => { event.preventDefault(); invite.mutate(); }}>
      <Field label="Name" value={inviteForm.displayName} onChange={(event) => setInviteForm({ ...inviteForm, displayName: event.target.value })} minLength={2} maxLength={100} required />
      <Field label="Work email" type="email" value={inviteForm.email} onChange={(event) => setInviteForm({ ...inviteForm, email: event.target.value })} maxLength={255} required />
      <label className="field"><span>Role</span><select value={inviteForm.role} onChange={(event) => setInviteForm({ ...inviteForm, role: event.target.value as Role })}>{roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}</select></label>
      <label className="check-field"><input type="checkbox" checked={inviteForm.arrows} onChange={(event) => setInviteForm({ ...inviteForm, arrows: event.target.checked })} />Allow Arrows access</label>
      <p className="field-full panel-copy">The selected role sets the account’s permissions. The person will choose a password of at least 16 characters when accepting.</p>
      {invite.isError && <div className="form-error field-full">{(invite.error as ApiError).message}</div>}
      <div className="modal-actions field-full"><Button type="button" variant="quiet" onClick={() => setInviteOpen(false)}>Cancel</Button><Button type="submit" disabled={invite.isPending}>{invite.isPending ? 'Creating link…' : 'Create invitation link'}</Button></div>
    </form></Card>}
    {issuedLink && <Card className="issued-link-card"><div className="section-heading"><div><div className="eyebrow">ONE-TIME LINK</div><h2>{issuedLink.label}</h2></div><Link2 size={18} /></div><p className="panel-copy">Expires {new Date(issuedLink.expiresAt).toLocaleString()}. Anyone with the link can use it once before then.</p><div className="issued-link-row"><input aria-label="Account link" readOnly value={issuedLink.href} onFocus={(event) => event.currentTarget.select()} onClick={(event) => event.currentTarget.select()} /><Button variant="secondary" onClick={() => void copyLink()}><Copy size={14} /> Copy link</Button></div>{copyMessage && <div className="success-note"><Check size={14} />{copyMessage}</div>}</Card>}
    {(reset.isError || setActive.isError) && <div className="form-error">{((reset.error || setActive.error) as ApiError).message}</div>}
    <Card className="table-card"><div className="table-head"><div><h2>Administrator accounts</h2><p>Passwords and MFA secrets are never returned.</p></div><span className="table-count">{admins.data?.data.total ?? 0} accounts</span></div><div className="table-wrap"><table><thead><tr><th>ADMINISTRATOR</th><th>ROLE</th><th>APPLICATION SCOPE</th><th>MFA</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{admins.data?.data.items.length ? admins.data.data.items.map((item) => <tr key={item._id}>
      <td><div className="table-app-copy"><b>{item.displayName}</b><small>{item.email}</small></div></td><td><Badge>{item.role.replaceAll('_', ' ')}</Badge></td><td>{item.role === 'super_admin' ? 'All applications' : item.appScopes.join(', ') || 'No applications'}</td><td><Badge tone={item.mfaEnabled ? 'good' : 'warn'}>{item.mfaEnabled ? 'Enabled' : 'Not enabled'}</Badge></td><td><Badge tone={item.active ? 'good' : 'bad'}>{item.active ? 'active' : 'disabled'}</Badge></td>
      <td><div className="admin-row-actions"><Button variant="quiet" disabled={!isSuperAdmin || !item.active || reset.isPending} title="Create a 30-minute password reset link" onClick={() => { setIssuedLink(null); reset.mutate(item); }}><KeyRound size={14} />Reset</Button><Button variant="quiet" disabled={!isSuperAdmin || item._id === adminId || setActive.isPending} title={item._id === adminId ? 'You cannot disable your own account' : item.active ? 'Disable this account' : 'Enable this account'} onClick={() => { const active = !item.active; if (window.confirm(`${active ? 'Enable' : 'Disable'} ${item.displayName}'s account?`)) setActive.mutate({ target: item, active }); }}>{item.active ? <><Ban size={14} />Disable</> : <><UserRoundCheck size={14} />Enable</>}</Button></div></td>
    </tr>) : <TableEmpty colSpan={6}><EmptyState title="No administrator accounts" detail="Run the one-time bootstrap command to create the initial Super Admin." /></TableEmpty>}</tbody></table></div></Card>
  </div>;
}
