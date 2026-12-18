import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Database, Eye, EyeOff, KeyRound, ShieldAlert, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { post, get, errorMessage } from '../lib/api.js';
import { Badge, Button, ConfirmDialog, DataList, Drawer, Field, InlineAlert, Modal, Spinner } from './ui/index.jsx';

/** Change password. A successful change revokes every session, so the user is signed out. */
export function PasswordModal({ open, onClose }) {
  const { logout } = useAuth();
  const { toast } = useApp();
  const navigate = useNavigate();
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErr, setFieldErr] = useState({});

  useEffect(() => { if (open) { setForm({ current: '', next: '', confirm: '' }); setError(''); setFieldErr({}); setShow(false); } }, [open]);

  const submit = async () => {
    setError('');
    const fe = {};
    if (!form.current) fe.current = 'Enter your current password.';
    if (form.next.length < 8 || !/[A-Za-z]/.test(form.next) || !/\d/.test(form.next)) fe.next = 'At least 8 characters with a letter and a number.';
    if (form.confirm !== form.next) fe.confirm = 'Passwords do not match.';
    setFieldErr(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      await post('/auth/change-password', { currentPassword: form.current, newPassword: form.next });
      toast('Password changed. All sessions were signed out — please sign in again.', 'success');
      onClose();
      await logout();
      navigate('/login');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title="Change password"
      subtitle="Changing your password signs out every session, including this one."
      size="sm"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={submit} loading={busy} icon={KeyRound}>Change password</Button>
        </>
      )}
    >
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Current password" htmlFor="pw-current" error={fieldErr.current}>
          <input id="pw-current" className="input" type={show ? 'text' : 'password'} value={form.current} onChange={(e) => setForm((f) => ({ ...f, current: e.target.value }))} autoComplete="current-password" />
        </Field>
        <Field label="New password" htmlFor="pw-next" error={fieldErr.next} hint="8+ characters with at least one letter and one number.">
          <input id="pw-next" className="input" type={show ? 'text' : 'password'} value={form.next} onChange={(e) => setForm((f) => ({ ...f, next: e.target.value }))} autoComplete="new-password" />
        </Field>
        <Field label="Confirm new password" htmlFor="pw-confirm" error={fieldErr.confirm}>
          <input id="pw-confirm" className="input" type={show ? 'text' : 'password'} value={form.confirm} onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value }))} autoComplete="new-password" />
        </Field>
        <button type="button" className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--brand)' }} onClick={() => setShow((s) => !s)}>
          {show ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />} {show ? 'Hide passwords' : 'Show passwords'}
        </button>
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
        <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

/** Resident privacy panel: what is stored, and request deletion (anonymise personal fields). */
export function PrivacyDrawer({ open, onClose }) {
  const { logout } = useAuth();
  const { toast } = useApp();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setConfirmOpen(false);
    setAck(false);
    setError('');
    setLoading(true);
    get('/resident/privacy')
      .then(setData)
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [open]);

  const requestDeletion = async () => {
    setBusy(true);
    setError('');
    try {
      await post('/resident/privacy/delete', { confirm: true });
      toast('Personal fields were anonymised. Non-identifying weight totals were kept.', 'success');
      setConfirmOpen(false);
      onClose();
      await logout();
      navigate('/');
    } catch (err) {
      setConfirmOpen(false);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const s = data?.stored;
  return (
    <>
      <Drawer open={open} onClose={onClose} title="Privacy and your data" subtitle={data ? `${data.householdCode} · ${data.societyName}` : 'What CompostIQ stores about your household'}>
        {loading ? <Spinner label="Loading your data summary" /> : null}
        {error ? <InlineAlert tone="danger" className="mb-3">{error}</InlineAlert> : null}
        {s ? (
          <div className="space-y-4">
            <div className="card-soft p-4">
              <h3 className="h3 flex items-center gap-2"><Database size={16} aria-hidden="true" /> What is stored</h3>
              <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>Data is kept minimal. Deposits and passports use a pseudonymous household code rather than your name.</p>
              <div className="mt-3 space-y-3">
                <div>
                  <p className="eyebrow mb-1">Household record</p>
                  <DataList
                    cols={2}
                    items={[
                      { label: 'Household code', value: s.household.householdCode },
                      { label: 'Resident name', value: s.household.residentName || 'Not stored' },
                      { label: 'Phone', value: s.household.phone || 'Not stored' },
                      { label: 'Active', value: s.household.active ? 'Yes' : 'No' },
                    ]}
                  />
                </div>
                <div>
                  <p className="eyebrow mb-1">Account</p>
                  <DataList
                    cols={2}
                    items={[
                      { label: 'Name', value: s.account.name },
                      { label: 'Phone', value: s.account.phone },
                      { label: 'Email', value: s.account.email || 'Not stored' },
                      { label: 'Role', value: 'Resident' },
                    ]}
                  />
                </div>
                <div>
                  <p className="eyebrow mb-1">Activity</p>
                  <DataList
                    cols={2}
                    items={[
                      { label: 'Deposits', value: `${s.deposits.count} records · ${s.deposits.totalKg} kg total` },
                      { label: 'Deposit fields', value: s.deposits.fields },
                      { label: 'Marketplace listings', value: String(s.listingsCount) },
                      { label: 'Buy and sell orders', value: String(s.ordersCount) },
                    ]}
                  />
                </div>
              </div>
            </div>

            <div className="card-soft p-4">
              <h3 className="h3 flex items-center gap-2"><ShieldAlert size={16} aria-hidden="true" /> If you request deletion</h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm" style={{ color: 'var(--text-2)' }}>
                {(data.onDeletion || []).map((t, i) => <li key={i}>{t}</li>)}
              </ul>
            </div>

            <div className="rounded-2xl p-4" style={{ background: 'var(--danger-soft)', border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)' }}>
              <h3 className="h3" style={{ color: 'var(--danger)' }}>Delete personal data</h3>
              <p className="mt-1 text-sm" style={{ color: 'var(--text-2)' }}>This cannot be undone. Your login is disabled immediately and you are signed out.</p>
              <Button variant="danger" className="mt-3" icon={Trash2} onClick={() => { setAck(false); setConfirmOpen(true); }}>Request deletion…</Button>
            </div>
          </div>
        ) : null}
      </Drawer>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={requestDeletion}
        title="Delete your personal data?"
        confirmLabel="Anonymise and sign out"
        cancelLabel="Keep my account"
        tone="danger"
        loading={busy}
        confirmDisabled={!ack}
        message="Your name, phone, email and household contact details will be overwritten, open listings removed and your login disabled. Deposit weight totals stay under your household code."
      >
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>I understand that this cannot be undone and my personal details will be anonymised.</span>
        </label>
        {!ack ? <p className="mt-2 text-xs" style={{ color: 'var(--danger)' }}>Tick the box to enable the confirmation button.</p> : null}
        <div className="mt-2">
          <Badge tone="amber">Pseudonymous totals are kept for traceability</Badge>
        </div>
      </ConfirmDialog>
    </>
  );
}
