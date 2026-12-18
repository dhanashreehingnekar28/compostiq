import { useMemo, useState } from 'react';
import {
  Ban, CheckCircle2, ClipboardList, Eye, PackageCheck, RotateCcw, Search, ShoppingBag, Star, Truck, Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useApp } from '../context/AppContext.jsx';
import { get, post, errorMessage } from '../lib/api.js';
import { useAsync } from '../lib/hooks.js';
import { money, fmtDateTime, statusTone, titleCase, kg, relativeTime } from '../lib/format.js';
import {
  Badge, Button, Card, ConfirmDialog, DataList, DemoBadge, EmptyState, ErrorState, Field, InlineAlert, LoadingBlock,
  Modal, Stars, Timeline,
} from './ui/index.jsx';

const TABS = [
  { value: 'all', label: 'All' },
  { value: 'open', label: 'Open' },
  { value: 'Delivered', label: 'Delivered' },
  { value: 'Cancelled', label: 'Cancelled' },
];

const TIMELINE_TONE = { Requested: 'amber', Confirmed: 'blue', Dispatched: 'blue', Delivered: 'green', Cancelled: 'red' };

export function OrderStatusBadge({ status }) {
  return <Badge tone={statusTone(status)}>{status}</Badge>;
}

/** Unified Orders page: purchases, sales, status timeline and history. */
export function OrdersView({ heading = true }) {
  const { user, refreshMe } = useAuth();
  const { refreshCart, toast, refreshNotifications } = useApp();
  const [tab, setTab] = useState('all');
  const [trade, setTrade] = useState('all');
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [reviewTarget, setReviewTarget] = useState(null);
  const [review, setReview] = useState({ rating: 0, comment: '' });
  const [reviewErr, setReviewErr] = useState('');

  const { data, loading, error, reload } = useAsync(() => get('/orders'), []);
  const orders = data?.orders || [];
  const counts = data?.counts || {};
  const isResident = user.role === 'resident';
  const isBuyerRole = ['resident', 'buyer'].includes(user.role);

  const filtered = useMemo(() => {
    let out = orders;
    if (tab === 'open') out = out.filter((o) => ['Requested', 'Confirmed', 'Dispatched'].includes(o.status));
    else if (tab !== 'all') out = out.filter((o) => o.status === tab);
    if (isResident && trade === 'purchases') out = out.filter((o) => o.buyerId === user.id);
    if (isResident && trade === 'sales') out = out.filter((o) => o.sellerId === user.id);
    const q = search.trim().toLowerCase();
    if (q) {
      out = out.filter((o) => [o.orderNo, o.buyerName, o.sellerName, ...(o.items || []).map((i) => i.title)].some((v) => String(v || '').toLowerCase().includes(q)));
    }
    return out;
  }, [orders, tab, trade, search, isResident, user.id]);

  const act = async (order, action, body = {}, successMsg = '') => {
    setBusyId(order.id);
    try {
      const result = await post(`/orders/${order.id}/${action}`, body);
      if (action === 'reorder') {
        await refreshCart();
        const added = result.added || [];
        const skipped = result.skipped || [];
        if (added.length) toast(`Added to cart: ${added.map((a) => `${a.quantityKg} kg ${a.title}`).join(', ')}.${skipped.length ? ` Skipped: ${skipped.map((s) => `${s.title} (${s.reason})`).join('; ')}.` : ''}`, 'success');
        else toast(`Nothing could be added to your cart. ${skipped.map((s) => `${s.title}: ${s.reason}`).join('; ')}`, 'warn');
        return;
      }
      if (result.order) setDetail((d) => (d && d.id === order.id ? result.order : d));
      toast(successMsg || `Order ${order.orderNo} updated.`, 'success');
      setCancelTarget(null);
      refreshNotifications();
      if (action === 'payment') refreshMe();
      reload();
    } catch (err) {
      toast(errorMessage(err), 'error');
      reload();
    } finally {
      setBusyId(null);
    }
  };

  const openReview = (order) => {
    setReviewTarget(order);
    setReview({ rating: 0, comment: '' });
    setReviewErr('');
  };

  const submitReview = async () => {
    if (!Number.isInteger(review.rating) || review.rating < 1 || review.rating > 5) { setReviewErr('Choose a star rating from 1 to 5.'); return; }
    setBusyId(reviewTarget.id);
    setReviewErr('');
    try {
      await post(`/orders/${reviewTarget.id}/review`, { rating: review.rating, comment: review.comment.trim() });
      toast('Thanks — your review is now attached to the seller.', 'success');
      setReviewTarget(null);
      reload();
    } catch (err) {
      setReviewErr(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {heading ? (
        <div>
          <h2 className="h2">Orders</h2>
          <p className="page-sub">
            {isResident ? 'Your purchases and sales in one place. ' : user.role === 'buyer' ? 'Track purchases, cancel while requested, reorder and review delivered orders. ' : 'Confirm, dispatch, deliver or cancel orders for your society store. '}
            Stock reserves on Confirmed, deducts on Dispatched and releases on Cancelled. Payment is cash on delivery, recorded separately.
          </p>
        </div>
      ) : null}

      <Card className="card-pad">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div role="tablist" aria-label="Order status filter" className="segmented max-w-full overflow-x-auto scrollbar-thin">
            {TABS.map((t) => (
              <button key={t.value} type="button" role="tab" aria-selected={tab === t.value} onClick={() => setTab(t.value)} className="whitespace-nowrap">
                {t.label}
                {t.value === 'all' ? <span className="ml-1 opacity-70">({orders.length})</span> : null}
                {t.value === 'open' ? <span className="ml-1 opacity-70">({counts.open ?? 0})</span> : null}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isResident ? (
              <div role="group" aria-label="Purchase or sale" className="segmented">
                {[['all', 'All activity'], ['purchases', `Purchases (${counts.purchases ?? 0})`], ['sales', `Sales (${counts.sales ?? 0})`]].map(([v, l]) => (
                  <button key={v} type="button" aria-pressed={trade === v} className={trade === v ? 'active' : ''} onClick={() => setTrade(v)}>{l}</button>
                ))}
              </div>
            ) : null}
            <div className="relative min-w-[180px] flex-1">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted)' }} aria-hidden="true" />
              <input type="search" className="input !py-2 !pl-9" placeholder="Search order no, buyer, seller, item…" aria-label="Search orders" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          </div>
        </div>
      </Card>

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock rows={3} label="Loading orders" /> : null}

      {data ? (
        filtered.length ? (
          <div className="space-y-3">
            {filtered.map((o) => {
              const isBuyer = o.buyerId === user.id;
              const isSeller = o.sellerId === user.id;
              const busy = busyId === o.id;
              return (
                <Card key={o.id} className="card-pad">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-heading text-base font-semibold">{o.orderNo}</h3>
                        <OrderStatusBadge status={o.status} />
                        <Badge tone={o.paymentStatus === 'collected' ? 'green' : 'gray'}>Payment: {o.paymentStatus === 'collected' ? 'Collected' : 'Pending (COD)'}</Badge>
                        {o.disputed ? <Badge tone="red">Flagged for review</Badge> : null}
                        {o.seededDemo ? <DemoBadge /> : null}
                        {isBuyer ? <Badge tone="outline">Purchase</Badge> : isSeller ? <Badge tone="outline">Sale</Badge> : null}
                      </div>
                      <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
                        Placed {fmtDateTime(o.createdAt)} ({relativeTime(o.createdAt)}) · Seller: {o.sellerName} · Buyer: {o.buyerName}
                      </p>
                      <ul className="mt-2.5 space-y-1.5">
                        {(o.items || []).map((it, idx) => (
                          <li key={idx} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                            <span className="min-w-0"><span className="font-medium">{it.title}</span><span className="block text-xs" style={{ color: 'var(--muted)' }}>{it.quantityKg} kg × {money(it.pricePerKg)}/kg · batch {it.batchId}</span></span>
                            <span className="font-semibold">{money(it.lineTotal)}</span>
                          </li>
                        ))}
                      </ul>
                      {o.cancelReason ? <p className="mt-2 text-xs" style={{ color: 'var(--danger)' }}>Cancellation reason: {o.cancelReason}</p> : null}
                      {o.review ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-2)' }}>
                          <Stars value={o.review.rating} size={12} /> <span>{o.review.comment || 'No comment'}</span>{o.review.seededDemo ? <DemoBadge /> : null}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-col items-stretch gap-2 lg:w-56">
                      <p className="text-right font-heading text-lg font-semibold">{money(o.totalAmount)}</p>
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button size="sm" variant="secondary" icon={Eye} onClick={() => setDetail(o)}>Details</Button>
                        {o.canManage && o.status === 'Requested' ? <Button size="sm" icon={CheckCircle2} loading={busy} onClick={() => act(o, 'confirm', { note: 'Stock reserved for this order.' }, `Order ${o.orderNo} confirmed. Stock is now reserved.`)}>Confirm</Button> : null}
                        {o.canManage && o.status === 'Confirmed' ? <Button size="sm" icon={Truck} loading={busy} onClick={() => act(o, 'dispatch', {}, `Order ${o.orderNo} dispatched. Stock deducted from inventory.`)}>Mark dispatched</Button> : null}
                        {o.canManage && o.status === 'Dispatched' ? <Button size="sm" icon={PackageCheck} loading={busy} onClick={() => act(o, 'deliver', {}, `Order ${o.orderNo} marked delivered.`)}>Mark delivered</Button> : null}
                        {o.canManage && o.status === 'Delivered' && o.paymentStatus !== 'collected' ? <Button size="sm" icon={Wallet} loading={busy} onClick={() => act(o, 'payment', {}, 'Cash on delivery recorded as collected.')}>Record payment</Button> : null}
                        {o.canManage && ['Requested', 'Confirmed'].includes(o.status) ? <Button size="sm" variant="dangerOutline" icon={Ban} disabled={busy} onClick={() => { setCancelTarget(o); setCancelReason(''); }}>Cancel</Button> : null}
                        {!o.canManage && isBuyer && o.status === 'Requested' ? <Button size="sm" variant="dangerOutline" icon={Ban} disabled={busy} onClick={() => { setCancelTarget(o); setCancelReason(''); }}>Cancel</Button> : null}
                        {isBuyer && o.canReview ? <Button size="sm" icon={Star} onClick={() => openReview(o)}>Rate &amp; review</Button> : null}
                        {isBuyer && ['Delivered', 'Cancelled'].includes(o.status) ? <Button size="sm" variant="secondary" icon={RotateCcw} loading={busy} onClick={() => act(o, 'reorder')}>Reorder</Button> : null}
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={ClipboardList}
            title={orders.length ? 'No orders match these filters' : 'No orders yet'}
            message={orders.length ? 'Try another status tab or clear the search.' : isBuyerRole ? 'Orders you place or receive will appear here with their full status timeline.' : 'Orders placed by buyers for your society store will appear here.'}
          />
        )
      ) : null}

      {/* Detail modal */}
      <Modal open={Boolean(detail)} onClose={() => setDetail(null)} title={detail ? `Order ${detail.orderNo}` : ''} subtitle={detail ? `${detail.sellerName} → ${detail.buyerName}` : ''} size="lg">
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <OrderStatusBadge status={detail.status} />
              <Badge tone={detail.paymentStatus === 'collected' ? 'green' : 'gray'}>Payment: {detail.paymentStatus === 'collected' ? 'Collected' : 'Pending (cash on delivery)'}</Badge>
              <Badge tone="outline">{detail.deliveryMethod === 'pickup' ? 'Pickup' : 'Delivery'}</Badge>
              {detail.disputed ? <Badge tone="red">Flagged for review</Badge> : null}
              {detail.seededDemo ? <DemoBadge /> : null}
            </div>
            {detail.disputeNote ? <InlineAlert tone="warn" title="Dispute note from Platform Administrator">{detail.disputeNote}</InlineAlert> : null}

            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Item</th><th>Quantity</th><th>Price</th><th>Line total</th></tr></thead>
                <tbody>
                  {(detail.items || []).map((it, i) => (
                    <tr key={i}><td><span className="font-medium" style={{ color: 'var(--text)' }}>{it.title}</span><span className="block text-xs" style={{ color: 'var(--muted)' }}>Batch {it.batchId}</span></td><td>{it.quantityKg} kg</td><td>{money(it.pricePerKg)}/kg</td><td className="font-semibold">{money(it.lineTotal)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between rounded-xl px-4 py-3" style={{ background: 'var(--surface-2)' }}>
              <span className="text-sm" style={{ color: 'var(--muted)' }}>Total (cash on delivery, no online payment)</span>
              <span className="font-heading text-xl font-semibold">{money(detail.totalAmount)}</span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="card-soft p-4">
                <h3 className="h3">Parties</h3>
                <div className="mt-3">
                  <DataList
                    cols={1}
                    items={[
                      { label: 'Seller', value: `${detail.sellerName} (${detail.sellerType === 'resident' ? 'verified resident seller' : 'society store'})` },
                      { label: 'Buyer', value: detail.buyerName },
                      detail.buyerPhone ? { label: 'Buyer phone', value: detail.buyerPhone } : null,
                      { label: 'Placed on', value: fmtDateTime(detail.createdAt) },
                    ]}
                  />
                </div>
              </div>
              <div className="card-soft p-4">
                <h3 className="h3">{detail.deliveryMethod === 'pickup' ? 'Pickup' : 'Delivery address'}</h3>
                {detail.deliveryAddress ? (
                  <address className="mt-2 text-sm not-italic" style={{ color: 'var(--text-2)' }}>
                    {detail.deliveryAddress.label ? <span className="block font-semibold" style={{ color: 'var(--text)' }}>{detail.deliveryAddress.label}</span> : null}
                    {detail.deliveryAddress.line1}<br />
                    {detail.deliveryAddress.line2 ? <>{detail.deliveryAddress.line2}<br /></> : null}
                    {detail.deliveryAddress.city}{detail.deliveryAddress.state ? `, ${detail.deliveryAddress.state}` : ''} {detail.deliveryAddress.pincode}
                  </address>
                ) : <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>Pickup — arrange directly with the seller after confirmation.</p>}
              </div>
            </div>

            <div className="card-soft p-4">
              <h3 className="h3">Status timeline</h3>
              <div className="mt-3">
                <Timeline
                  items={(detail.timeline || []).map((t) => ({
                    title: t.status, time: fmtDateTime(t.at), by: t.byName || '', note: t.note || '', tone: TIMELINE_TONE[t.status] || 'gray',
                  }))}
                />
              </div>
            </div>

            {detail.review ? (
              <div className="card-soft p-4">
                <h3 className="h3">Review</h3>
                <div className="mt-2 flex flex-wrap items-center gap-2"><Stars value={detail.review.rating} />{detail.review.hidden ? <Badge tone="amber">Hidden by moderator</Badge> : null}{detail.review.seededDemo ? <DemoBadge /> : null}</div>
                <p className="mt-1.5 text-sm" style={{ color: 'var(--text-2)' }}>{detail.review.comment || 'No comment.'}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Cancel dialog */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => act(cancelTarget, 'cancel', { reason: cancelReason.trim() }, cancelTarget.status === 'Confirmed' ? `Order ${cancelTarget.orderNo} cancelled. Reserved stock was released.` : `Order ${cancelTarget.orderNo} cancelled.`)}
        title="Cancel this order?"
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        tone="danger"
        loading={busyId === cancelTarget?.id}
        message={cancelTarget ? (cancelTarget.status === 'Confirmed' ? 'This order is Confirmed. Cancelling releases its reserved stock back to the listing immediately.' : 'This order is still Requested, so no stock has been reserved yet.') : ''}
      >
        <Field label="Reason (optional)" htmlFor="cancel-reason">
          <textarea id="cancel-reason" className="textarea !min-h-[70px]" maxLength={300} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Why is this order being cancelled?" />
        </Field>
      </ConfirmDialog>

      {/* Review modal */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="Rate and review"
        subtitle={reviewTarget ? `Order ${reviewTarget.orderNo} · ${reviewTarget.items.map((i) => i.title).join(', ')}` : ''}
        size="sm"
        footer={(
          <>
            <Button variant="secondary" onClick={() => setReviewTarget(null)} disabled={busyId === reviewTarget?.id}>Cancel</Button>
            <Button icon={Star} onClick={submitReview} loading={busyId === reviewTarget?.id}>Submit review</Button>
          </>
        )}
      >
        <div className="space-y-3">
          <fieldset>
            <legend className="label">Rating</legend>
            <div className="flex flex-wrap items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setReview((r) => ({ ...r, rating: n }))} aria-label={`${n} star${n > 1 ? 's' : ''}`} aria-pressed={review.rating === n} className="rounded-lg p-1.5 transition-transform hover:scale-110" style={{ background: review.rating >= n ? 'var(--warn-soft)' : 'transparent' }}>
                  <Star size={26} fill={review.rating >= n ? '#e0a21a' : 'none'} stroke="#c98f12" strokeWidth="1.6" aria-hidden="true" />
                </button>
              ))}
              <span className="ml-1 text-sm font-semibold">{review.rating ? `${review.rating}/5` : 'Pick a rating'}</span>
            </div>
          </fieldset>
          <Field label="Comment (optional)" htmlFor="review-comment" hint="One review per delivered order. Reviews about product quality should stick to what you observed.">
            <textarea id="review-comment" className="textarea" maxLength={800} value={review.comment} onChange={(e) => setReview((r) => ({ ...r, comment: e.target.value }))} placeholder="How was the compost and the handover?" />
          </Field>
          {reviewErr ? <InlineAlert tone="danger">{reviewErr}</InlineAlert> : null}
        </div>
      </Modal>
    </div>
  );
}

export { ShoppingBag, kg, titleCase };
