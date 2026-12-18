import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Minus, Plus, ShoppingBag, Trash2, Truck, Store } from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { post, errorMessage } from '../lib/api.js';
import { money, kg } from '../lib/format.js';
import { Button, Drawer, EmptyState, Field, InlineAlert, Spinner } from './ui/index.jsx';

const EMPTY_ADDRESS = { label: 'Delivery address', line1: '', line2: '', city: '', state: '', pincode: '' };

/** Top-bar cart + checkout. A cart splits into one order per seller on the server. */
export function CartDrawer({ open, onClose }) {
  const { cart, updateCartItem, removeCartItem, refreshCart, clearCart, toast } = useApp();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState('cart');
  const [busyId, setBusyId] = useState(null);
  const [deliveryMethod, setDeliveryMethod] = useState('delivery');
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState('');
  const [placed, setPlaced] = useState([]);

  useEffect(() => {
    if (!open) return;
    refreshCart();
    setError('');
    if (step === 'done') { setStep('cart'); setPlaced([]); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const def = (user?.addresses || []).find((a) => a.isDefault) || (user?.addresses || [])[0];
    if (def) setAddress({ label: def.label || 'Delivery address', line1: def.line1 || '', line2: def.line2 || '', city: def.city || '', state: def.state || '', pincode: def.pincode || '' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user?.id]);

  const hasIssue = cart.items.some((i) => i.issue);

  const changeQty = async (item, next) => {
    const clamped = Math.max(0.05, Math.min(item.availableKg, Math.round(next * 100) / 100));
    if (clamped === item.quantityKg) return;
    setBusyId(item.listingId);
    setError('');
    try {
      await updateCartItem(item.listingId, clamped);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const removeItem = async (item) => {
    setBusyId(item.listingId);
    try {
      await removeCartItem(item.listingId);
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const placeOrder = async () => {
    setError('');
    if (deliveryMethod === 'delivery' && (!address.line1.trim() || !address.city.trim())) {
      setError('Enter at least the address line and city, or choose pickup.');
      return;
    }
    setPlacing(true);
    try {
      const data = await post('/orders/checkout', {
        deliveryMethod,
        deliveryAddress: deliveryMethod === 'delivery' ? address : undefined,
      });
      setPlaced(data.orders || []);
      await clearCart();
      setStep('done');
      toast('Order placed. Stock is reserved when the seller confirms.', 'success');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPlacing(false);
    }
  };

  const goOrders = () => {
    onClose();
    navigate(user?.role === 'resident' ? '/app/shop?view=orders' : '/app/orders');
  };

  const footer = step === 'cart' && cart.items.length ? (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-sm">
        <span style={{ color: 'var(--muted)' }}>{cart.itemCount} item{cart.itemCount === 1 ? '' : 's'} · Subtotal</span>
        <span className="font-heading text-lg font-semibold">{money(cart.subtotal)}</span>
      </div>
      {hasIssue ? <InlineAlert tone="warn">One or more items changed since you added them. Update the quantity or remove the item to continue.</InlineAlert> : null}
      <Button className="w-full" size="lg" disabled={hasIssue} onClick={() => { setError(''); setStep('checkout'); }}>Proceed to checkout</Button>
      <p className="text-center text-[11px]" style={{ color: 'var(--muted)' }}>No real money is taken. Payment is cash on delivery, recorded by the seller only.</p>
    </div>
  ) : step === 'checkout' ? (
    <div className="space-y-2">
      <Button variant="secondary" size="sm" onClick={() => setStep('cart')}>Back to cart</Button>
    </div>
  ) : null;

  return (
    <Drawer open={open} onClose={onClose} title={step === 'checkout' ? 'Checkout' : step === 'done' ? 'Order placed' : 'Your cart'} subtitle={user?.role === 'resident' ? 'Compost from your society store and verified resident sellers' : 'Cured compost from verified societies'} footer={footer}>
      {step === 'cart' ? (
        cart.items.length ? (
          <div className="space-y-3">
            {cart.items.map((item) => (
              <div key={item.listingId} className="card-soft p-3">
                <div className="flex items-start gap-3">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl" style={{ background: 'var(--compost-soft)' }}>
                    {item.photo ? <img src={item.photo} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full w-full place-items-center"><ShoppingBag size={20} style={{ color: 'var(--compost)' }} aria-hidden="true" /></span>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold leading-snug">{item.title}</p>
                    <p className="text-xs" style={{ color: 'var(--muted)' }}>{item.sellerName} · {money(item.pricePerKg)}/kg · batch {item.batchId}</p>
                    {item.issue ? <p className="mt-1 text-xs" style={{ color: 'var(--danger)' }}>{item.issue}</p> : null}
                  </div>
                  <button type="button" onClick={() => removeItem(item)} disabled={busyId === item.listingId} className="rounded-lg p-1.5 hover:bg-black/5" aria-label={`Remove ${item.title} from cart`} style={{ color: 'var(--danger)' }}>
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button type="button" className="btn btn-secondary btn-icon !p-1.5" aria-label="Decrease quantity" disabled={busyId === item.listingId || item.quantityKg <= 0.05} onClick={() => changeQty(item, item.quantityKg - 0.25)}><Minus size={14} aria-hidden="true" /></button>
                    <input
                      type="number"
                      aria-label={`Quantity for ${item.title} in kilograms`}
                      className="input !w-20 !px-2 !py-1 text-center"
                      min="0.05"
                      max={item.availableKg}
                      step="0.05"
                      defaultValue={item.quantityKg}
                      key={`${item.listingId}-${item.quantityKg}`}
                      onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0) changeQty(item, v); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    />
                    <button type="button" className="btn btn-secondary btn-icon !p-1.5" aria-label="Increase quantity" disabled={busyId === item.listingId || item.quantityKg >= item.availableKg} onClick={() => changeQty(item, item.quantityKg + 0.25)}><Plus size={14} aria-hidden="true" /></button>
                    <span className="ml-1 text-xs" style={{ color: 'var(--muted)' }}>kg · {kg(item.availableKg)} available</span>
                  </div>
                  <span className="text-sm font-semibold">{money(item.lineTotal)}</span>
                </div>
              </div>
            ))}
            <button type="button" onClick={async () => { try { await clearCart(); } catch { /* ignore */ } }} className="text-xs font-medium underline-offset-2 hover:underline" style={{ color: 'var(--muted)' }}>Clear cart</button>
          </div>
        ) : (
          <EmptyState icon={ShoppingBag} title="Your cart is empty" message="Browse the shop and add cured compost from approved batches." action={<Button variant="secondary" onClick={() => { onClose(); navigate('/app/shop'); }}>Browse shop</Button>} />
        )
      ) : null}

      {step === 'checkout' ? (
        <div className="space-y-4">
          <div className="card-soft p-3">
            {cart.items.map((i) => (
              <div key={i.listingId} className="flex items-start justify-between gap-3 py-1.5 text-sm">
                <span className="min-w-0"><span className="font-medium">{i.title}</span><span className="block text-xs" style={{ color: 'var(--muted)' }}>{i.quantityKg} kg × {money(i.pricePerKg)}/kg · {i.sellerName}</span></span>
                <span className="font-semibold">{money(i.lineTotal)}</span>
              </div>
            ))}
            <div className="divider my-2" />
            <div className="flex items-center justify-between text-sm font-semibold"><span>Total (cash on delivery)</span><span>{money(cart.subtotal)}</span></div>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>Items from different sellers become separate orders. Stock is reserved only when each seller confirms.</p>
          </div>

          <fieldset>
            <legend className="label">Fulfilment</legend>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setDeliveryMethod('delivery')} aria-pressed={deliveryMethod === 'delivery'} className="card-soft flex items-center gap-2 p-3 text-left text-sm font-medium" style={deliveryMethod === 'delivery' ? { borderColor: 'var(--brand)', boxShadow: '0 0 0 1px var(--brand)' } : undefined}>
                <Truck size={17} aria-hidden="true" /> Delivery
              </button>
              <button type="button" onClick={() => setDeliveryMethod('pickup')} aria-pressed={deliveryMethod === 'pickup'} className="card-soft flex items-center gap-2 p-3 text-left text-sm font-medium" style={deliveryMethod === 'pickup' ? { borderColor: 'var(--brand)', boxShadow: '0 0 0 1px var(--brand)' } : undefined}>
                <Store size={17} aria-hidden="true" /> Pickup
              </button>
            </div>
          </fieldset>

          {deliveryMethod === 'delivery' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Address line 1" htmlFor="chk-line1" className="sm:col-span-2">
                <input id="chk-line1" className="input" value={address.line1} onChange={(e) => setAddress((a) => ({ ...a, line1: e.target.value }))} placeholder="Flat / building / street" autoComplete="address-line1" />
              </Field>
              <Field label="Address line 2" htmlFor="chk-line2" className="sm:col-span-2">
                <input id="chk-line2" className="input" value={address.line2} onChange={(e) => setAddress((a) => ({ ...a, line2: e.target.value }))} placeholder="Landmark or area (optional)" autoComplete="address-line2" />
              </Field>
              <Field label="City" htmlFor="chk-city">
                <input id="chk-city" className="input" value={address.city} onChange={(e) => setAddress((a) => ({ ...a, city: e.target.value }))} autoComplete="address-level2" />
              </Field>
              <Field label="State" htmlFor="chk-state">
                <input id="chk-state" className="input" value={address.state} onChange={(e) => setAddress((a) => ({ ...a, state: e.target.value }))} autoComplete="address-level1" />
              </Field>
              <Field label="PIN code" htmlFor="chk-pin">
                <input id="chk-pin" className="input" value={address.pincode} onChange={(e) => setAddress((a) => ({ ...a, pincode: e.target.value }))} autoComplete="postal-code" inputMode="numeric" />
              </Field>
            </div>
          ) : (
            <InlineAlert tone="info">Pickup is arranged directly with the seller after they confirm your order. No pickup point is assumed.</InlineAlert>
          )}

          {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
          <Button className="w-full" size="lg" loading={placing} onClick={placeOrder} disabled={!cart.items.length || hasIssue}>Place order · {money(cart.subtotal)}</Button>
          <p className="text-center text-[11px]" style={{ color: 'var(--muted)' }}>No online payment. Cash on delivery; the seller records payment after delivery.</p>
        </div>
      ) : null}

      {step === 'done' ? (
        <div className="space-y-4 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl" style={{ background: 'var(--ok-soft)', color: 'var(--ok)' }}>
            <CheckCircle2 size={28} aria-hidden="true" />
          </span>
          <div>
            <h3 className="h2">Order request{placed.length > 1 ? 's' : ''} sent</h3>
            <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
              {placed.length > 1 ? `Your cart was split into ${placed.length} orders, one per seller.` : 'Your order was sent to the seller.'} Stock is reserved once the seller confirms.
            </p>
          </div>
          <div className="space-y-2 text-left">
            {placed.map((o) => (
              <div key={o.id} className="card-soft flex items-center justify-between gap-2 p-3 text-sm">
                <div>
                  <p className="font-semibold">{o.orderNo}</p>
                  <p className="text-xs" style={{ color: 'var(--muted)' }}>{o.sellerName} · {o.items.map((i) => `${i.quantityKg} kg ${i.title}`).join(', ')}</p>
                </div>
                <span className="font-semibold">{money(o.totalAmount)}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button onClick={goOrders}>View orders</Button>
            <Button variant="secondary" onClick={onClose}>Keep shopping</Button>
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}
