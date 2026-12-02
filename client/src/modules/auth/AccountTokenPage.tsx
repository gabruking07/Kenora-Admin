import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, KeyRound, LockKeyhole, Shield } from 'lucide-react';
import { api, ApiError } from '../../services/api';
import { Button, Field } from '../../components/common/Primitives';

type Mode = 'invitation' | 'password_reset';

export function AccountTokenPage({ mode }: { mode: Mode }) {
  const [params] = useSearchParams();
  const token = params.get('token') || new URLSearchParams(window.location.hash.slice(1)).get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [message, setMessage] = useState('');
  const endpoint = mode === 'invitation' ? '/auth/invitation/accept' : '/auth/password-reset/complete';
  const mutation = useMutation({ mutationFn: () => api(endpoint, { method: 'POST', body: JSON.stringify({ token, password }) }), onSuccess: () => window.history.replaceState(null, '', window.location.pathname) });
  const complete = mutation.isSuccess;
  const title = mode === 'invitation' ? 'Set up your admin account' : 'Choose a new password';

  return <div className="account-token-screen"><div className="account-token-card">
    <div className="login-form-icon">{complete ? <Check size={20} /> : mode === 'invitation' ? <Shield size={20} /> : <LockKeyhole size={20} />}</div>
    <div className="eyebrow">KENORATECH ADMIN</div><h1>{complete ? 'All set' : title}</h1>
    {complete ? <><p>{mode === 'invitation' ? 'Your administrator account is ready.' : 'Your password has been changed. Sign in with the new password.'}</p><Link className="button button-primary full-button" to="/login">Continue to sign in <KeyRound size={15} /></Link></>
      : !token ? <><p>This link is missing its secure token. Ask a Super Admin to issue a new link.</p><Link className="button button-secondary full-button" to="/login">Back to sign in</Link></>
      : <form onSubmit={(event) => { event.preventDefault(); setMessage(''); if (password !== confirm) { setMessage('The passwords do not match.'); return; } mutation.mutate(); }}>
        <p>Choose a password with at least 16 characters. This one-use link expires automatically.</p>
        <label className="field"><span>Password</span><input type={show ? 'text' : 'password'} autoComplete="new-password" minLength={16} maxLength={256} value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
        <Field label="Confirm password" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={16} maxLength={256} value={confirm} onChange={(event) => setConfirm(event.target.value)} required />
        <label className="check-field"><input type="checkbox" checked={show} onChange={(event) => setShow(event.target.checked)} />Show passwords</label>
        {(message || mutation.isError) && <div className="login-error">{message || (mutation.error as ApiError).message}</div>}
        <Button type="submit" className="login-submit" disabled={mutation.isPending}>{mutation.isPending ? 'Saving…' : mode === 'invitation' ? 'Create account' : 'Change password'} <KeyRound size={15} /></Button>
      </form>}
    <div className="login-security"><Shield size={15} /><span>Protected with one-use account links</span></div>
  </div></div>;
}
