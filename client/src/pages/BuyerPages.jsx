import { useState } from 'react';
import {
  Building2, CheckCircle2, Mail, MapPin, Pencil, Phone, Plus, RefreshCw, Save, ShieldCheck, Star, Trash2, User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useApp } from '../context/AppContext.jsx';
import { get, post, put, del, errorMessage } from '../lib/api.js';
import { useAsync, useDocumentTitle } from '../lib/hooks.js';
import {
  Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, InlineAlert, KeyValue, LoadingBlock, Modal,
  PageHeader, SectionHeader,
} from '../components/ui/index.jsx';
import { ShopBrowse } from '../components/ShopParts.jsx';
import { OrdersView } from '../components/OrdersView.jsx';

/* ================================== Shop ================================= */
export function BuyerShop() {
  useDocumentTitle('Shop');
  return (
    <div className="space-y-4">
      <PageHeader
        title="Shop"
        subtitle="Cured compost from verified housing societies, each listing tied to an inspected, operator-approved batch with a public compost passport. Add compost to your cart from any listing; the cart is in the top bar."
      />
      <ShopBrowse />
    </div>
  );
}

/* ================================= Orders ================================ */
export function BuyerOrders() {
  useDocumentTitle('Orders');
  return (
    <div className="space-y-4">
      <PageHeader
        title="Orders"
        subtitle="Track your purchases, confirm delivery when Cash on Delivery is paid, reorder favourites and review delivered compost. Totals and stock are calculated on the server."
      />
      <OrdersView heading={false} />
    </div>
  );
}

/* ================================ Profile ================================ */
const EMPTY_ADDRESS = { label: 'Delivery address', line1: '', line2: '', city: '', state: '', pincode: '', isDefault: false };

export function BuyerProfile() {
  useDocumentTitle('Profile');
  const { user, setUser, refreshMe } = useAuth();
  const { toast } = useApp();
  const { data, loading, error, reload, setData } = useAsync(() => get('/buyer/profile'), []);
  const profile = data?.user;

  const [form, setForm] = useState(null);
  const [formErr, setFormErr] = useState({});
  const [profileErr, setProfileErr] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Sync the editable form once the profile arrives.
  const [syncedFor, setSyncedFor] = useState(null);
  if (profile && syncedFor !== profile.id) {
    setSyncedFor(profile.id);
    setForm({ name: profile.name || '', organisation: profile.organisation || '', email: profile.email || '' });
  }

  const [addrOpen, setAddrOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [addrForm, setAddrForm] = useState(EMPTY_ADDRESS);
  const [addrErr, setAddrErr] = useState({});
  const [addrBusy, setAddrBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [rowBusy, setRowBusy] = useState(null);

  const setField = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const saveProfile = async (e) => {
    e.preventDefault();
    setProfileErr('');
    const fe = {};
    if (form.name.trim().length < 2) fe.name = 'Name is required.';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) fe.email = 'Enter a valid email or leave it blank.';
    setFormErr(fe);
    if (Object.keys(fe).length) return;
    setSavingProfile(true);
    try {
      const res = await put('/buyer/profile', { name: form.name.trim(), organisation: form.organisation.trim(), email: form.email.trim() || null });
      setData({ user: res.user });
      setForm({ name: res.user.name || '', organisation: res.user.organisation || '', email: res.user.email || '' });
      if (user) setUser({ ...user, name: res.user.name, organisation: res.user.organisation, email: res.user.email });
      refreshMe?.();
      toast('Profile saved.', 'success');
    } catch (err) { setProfileErr(errorMessage(err)); }
    finally { setSavingProfile(false); }
  };

  const openAdd = () => {
    setEditing(null);
    setAddrForm({ ...EMPTY_ADDRESS, isDefault: !(profile?.addresses || []).length });
    setAddrErr({});
    setAddrOpen(true);
  };
  const openEdit = (a) => {
    setEditing(a);
    setAddrForm({ label: a.label || 'Delivery address', line1: a.line1 || '', line2: a.line2 || '', city: a.city || '', state: a.state || '', pincode: a.pincode || '', isDefault: Boolean(a.isDefault) });
    setAddrErr({});
    setAddrOpen(true);
  };

  const saveAddress = async () => {
    const fe = {};
    if (addrForm.line1.trim().length < 3) fe.line1 = 'Address line is required.';
    if (addrForm.city.trim().length < 2) fe.city = 'City is required.';
    setAddrErr(fe);
    if (Object.keys(fe).length) return;
    const payload = { label: addrForm.label.trim() || 'Delivery address', line1: addrForm.line1.trim(), line2: addrForm.line2.trim(), city: addrForm.city.trim(), state: addrForm.state.trim(), pincode: addrForm.pincode.trim() };
    setAddrBusy(true);
    try {
      const res = editing
        ? await put(`/buyer/addresses/${editing.id}`, { ...payload, isDefault: addrForm.isDefault })
        : await post('/buyer/addresses', { ...payload, isDefault: addrForm.isDefault });
      setData({ user: res.user });
      setAddrOpen(false);
      toast(editing ? 'Address updated.' : 'Address added.', 'success');
    } catch (err) { setAddrErr({ _form: errorMessage(err) }); }
    finally { setAddrBusy(false); }
  };

  const makeDefault = async (a) => {
    setRowBusy(`def-${a.id}`);
    try {
      const res = await post(`/buyer/addresses/${a.id}/default`, {});
      setData({ user: res.user });
      toast(`“${a.label}” is now your default delivery address.`, 'success');
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { setRowBusy(null); }
  };

  const doDelete = async () => {
    if (!deleteTarget) return;
    setRowBusy(`del-${deleteTarget.id}`);
    try {
      const res = await del(`/buyer/addresses/${deleteTarget.id}`);
      setData({ user: res.user });
      toast('Address removed.', 'success');
      setDeleteTarget(null);
    } catch (err) { toast(errorMessage(err), 'error'); setDeleteTarget(null); }
    finally { setRowBusy(null); }
  };

  if (loading && !data) return <LoadingBlock rows={5} label="Loading profile" />;
  if (error && !data) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!profile || !form) return null;

  const addresses = profile.addresses || [];
  const initials = String(profile.name || 'B').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div className="space-y-5">
      <PageHeader
        title="Profile"
        subtitle="Your buyer account, organisation and delivery addresses. Orders use the delivery address you choose at checkout."
        actions={<Button variant="secondary" icon={RefreshCw} onClick={reload} loading={loading}>Refresh</Button>}
      />

      <div className="grid gap-5 xl:grid-cols-[1fr_1.25fr]">
        {/* Identity + edit */}
        <div className="space-y-5">
          <Card className="card-pad">
            <div className="flex items-center gap-4">
              <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl font-heading text-xl font-bold" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }} aria-hidden="true">{initials}</span>
              <div className="min-w-0">
                <p className="truncate font-heading text-lg font-semibold">{profile.name}</p>
                <p className="truncate text-sm" style={{ color: 'var(--muted)' }}>{profile.organisation || 'Buyer account'}</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Badge tone="brand">Buyer</Badge>
                  <Badge tone="outline">Sign in with phone or email</Badge>
                </div>
              </div>
            </div>
            <div className="mt-4 border-t pt-4" style={{ borderColor: 'var(--border)' }}>
              <KeyValue
                cols={2}
                items={[
                  { label: 'Phone', value: profile.phone || '—' },
                  { label: 'Email', value: profile.email || 'Not added' },
                  { label: 'Organisation', value: profile.organisation || '—' },
                  { label: 'Delivery addresses', value: `${addresses.length} saved` },
                ]}
              />
            </div>
            <p className="mt-3 flex items-start gap-1.5 text-[11px]" style={{ color: 'var(--muted)' }}>
              <ShieldCheck size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              Your phone number is your sign-in identifier and is not shown to other users. Sellers see only the organisation name and delivery address on an order.
            </p>
          </Card>

          <Card className="card-pad">
            <SectionHeader title="Edit profile" subtitle="Keep your organisation and contact email up to date" icon={Pencil} />
            <form onSubmit={saveProfile} noValidate className="mt-4 space-y-3">
              <Field label="Name" htmlFor="bp-name" error={formErr.name}>
                <input id="bp-name" className="input" value={form.name} onChange={setField('name')} autoComplete="name" placeholder="Your name or buyer display name" />
              </Field>
              <Field label="Organisation" htmlFor="bp-org" hint="Shown to sellers on your orders.">
                <input id="bp-org" className="input" value={form.organisation} onChange={setField('organisation')} autoComplete="organization" placeholder="Nursery, landscaper, business or household" />
              </Field>
              <Field label="Email" htmlFor="bp-email" error={formErr.email} hint="Optional. You can sign in with this email instead of your phone number.">
                <input id="bp-email" type="email" className="input" value={form.email} onChange={setField('email')} autoComplete="email" placeholder="name@example.com" />
              </Field>
              {profileErr ? <InlineAlert tone="danger" role="alert">{profileErr}</InlineAlert> : null}
              <Button type="submit" icon={Save} loading={savingProfile}>Save profile</Button>
            </form>
          </Card>
        </div>

        {/* Addresses */}
        <Card className="card-pad">
          <SectionHeader
            title="Delivery addresses"
            subtitle="Save up to 6 addresses. The default address is pre-selected in checkout."
            icon={MapPin}
            action={<Button size="sm" icon={Plus} onClick={openAdd} disabled={addresses.length >= 6}>Add address</Button>}
          />
          {addresses.length ? (
            <div className="mt-4 space-y-3">
              {addresses.map((a) => (
                <div key={a.id} className="card-soft p-4" style={a.isDefault ? { borderColor: 'var(--brand)' } : undefined}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                        <MapPin size={15} style={{ color: 'var(--brand)' }} aria-hidden="true" /> {a.label || 'Address'}
                        {a.isDefault ? <Badge tone="green"><CheckCircle2 size={11} aria-hidden="true" /> Default</Badge> : null}
                      </p>
                      <p className="mt-1.5 text-sm" style={{ color: 'var(--text-2)' }}>
                        {a.line1}{a.line2 ? `, ${a.line2}` : ''}<br />
                        {a.city}{a.state ? `, ${a.state}` : ''}{a.pincode ? ` – ${a.pincode}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                      {!a.isDefault ? <Button size="sm" variant="secondary" loading={rowBusy === `def-${a.id}`} onClick={() => makeDefault(a)}>Set default</Button> : null}
                      <Button size="sm" variant="ghost" icon={Pencil} onClick={() => openEdit(a)}>Edit</Button>
                      <Button size="sm" variant="ghost" icon={Trash2} loading={rowBusy === `del-${a.id}`} onClick={() => setDeleteTarget(a)}>Remove</Button>
                    </div>
                  </div>
                </div>
              ))}
              {addresses.length >= 6 ? <p className="text-[11px]" style={{ color: 'var(--muted)' }}>You have reached the limit of 6 saved addresses. Remove one to add another.</p> : null}
            </div>
          ) : (
            <div className="mt-4">
              <EmptyState icon={MapPin} title="No delivery address saved" message="Add the address where you want compost delivered. Checkout needs a delivery address." action={<Button icon={Plus} onClick={openAdd}>Add address</Button>} />
            </div>
          )}
          <p className="mt-3 text-[11px]" style={{ color: 'var(--muted)' }}>Addresses are only used on your orders and are never shown publicly or on compost passports.</p>
        </Card>
      </div>

      {/* Address modal */}
      <Modal
        open={addrOpen}
        onClose={() => { if (!addrBusy) setAddrOpen(false); }}
        title={editing ? 'Edit address' : 'Add delivery address'}
        subtitle="Used on orders you place from the shop."
        footer={<><Button variant="secondary" onClick={() => setAddrOpen(false)} disabled={addrBusy}>Cancel</Button><Button icon={Save} loading={addrBusy} onClick={saveAddress}>{editing ? 'Save address' : 'Add address'}</Button></>}
      >
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Label (optional)" htmlFor="addr-label" className="sm:col-span-2">
              <input id="addr-label" className="input" value={addrForm.label} onChange={(e) => setAddrForm((f) => ({ ...f, label: e.target.value }))} placeholder="e.g. Nursery, Site office, Home" maxLength={40} />
            </Field>
            <Field label="Address line 1" htmlFor="addr-l1" error={addrErr.line1} className="sm:col-span-2">
              <input id="addr-l1" className="input" value={addrForm.line1} onChange={(e) => setAddrForm((f) => ({ ...f, line1: e.target.value }))} autoComplete="address-line1" placeholder="Flat / building / plot / street" />
            </Field>
            <Field label="Address line 2 (optional)" htmlFor="addr-l2" className="sm:col-span-2">
              <input id="addr-l2" className="input" value={addrForm.line2} onChange={(e) => setAddrForm((f) => ({ ...f, line2: e.target.value }))} autoComplete="address-line2" placeholder="Area or landmark" />
            </Field>
            <Field label="City" htmlFor="addr-city" error={addrErr.city}>
              <input id="addr-city" className="input" value={addrForm.city} onChange={(e) => setAddrForm((f) => ({ ...f, city: e.target.value }))} autoComplete="address-level2" />
            </Field>
            <Field label="State" htmlFor="addr-state">
              <input id="addr-state" className="input" value={addrForm.state} onChange={(e) => setAddrForm((f) => ({ ...f, state: e.target.value }))} autoComplete="address-level1" />
            </Field>
            <Field label="PIN code" htmlFor="addr-pin">
              <input id="addr-pin" className="input" value={addrForm.pincode} onChange={(e) => setAddrForm((f) => ({ ...f, pincode: e.target.value }))} autoComplete="postal-code" inputMode="numeric" />
            </Field>
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={addrForm.isDefault} onChange={(e) => setAddrForm((f) => ({ ...f, isDefault: e.target.checked }))} />
            Use this as my default delivery address
          </label>
          {addrErr._form ? <InlineAlert tone="danger" role="alert">{addrErr._form}</InlineAlert> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={doDelete}
        loading={Boolean(deleteTarget && rowBusy === `del-${deleteTarget.id}`)}
        tone="danger"
        title="Remove this address?"
        message={deleteTarget ? `“${deleteTarget.label || 'Address'}” (${deleteTarget.line1}, ${deleteTarget.city}) will be removed from your saved addresses. Past orders keep the address they were placed with.${deleteTarget.isDefault && addresses.length > 1 ? ' Another saved address will become the default.' : ''}` : ''}
        confirmLabel="Remove address"
      />
    </div>
  );
}
