import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2, ExternalLink, Heart, Leaf, MapPin, Pencil, Plus, QrCode, Search, ShoppingBag, ShoppingCart, Star, Trash2, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { get, post, put, del, errorMessage } from '../lib/api.js';
import { useAsync, useDebounced } from '../lib/hooks.js';
import { money, kg, fmtDate, statusTone, titleCase } from '../lib/format.js';
import {
  Badge, Button, Card, ConfirmDialog, DataList, DemoBadge, EmptyState, ErrorState, EstimateBadge, Field, InlineAlert,
  LoadingBlock, Modal, SectionHeader, Spinner, Stars, ToggleChip, DataTable,
} from './ui/index.jsx';
import { PassportView } from './PassportView.jsx';

/* ------------------------------ Photo box ------------------------------ */
export function PhotoBox({ src, className = 'h-36 w-full', rounded = 'rounded-xl', alt = '' }) {
  return (
    <div className={`${className} ${rounded} relative overflow-hidden`} style={{ background: 'linear-gradient(135deg, var(--compost-soft), var(--brand-soft))' }}>
      {src ? <img src={src} alt={alt} className="h-full w-full object-cover" loading="lazy" /> : (
        <span className="grid h-full w-full place-items-center" aria-hidden="true">
          <Leaf size={30} style={{ color: 'var(--compost)', opacity: 0.75 }} />
        </span>
      )}
    </div>
  );
}

/* ----------------------------- Listing card ---------------------------- */
export function ListingCard({ listing, onView, onAdd, onToggleWish, wishlisted, onToggleWishBusy }) {
  const available = Number(listing.availableKg || 0);
  const rating = listing.sellerRating || { avg: 0, count: 0 };
  return (
    <Card className="card-hover flex h-full flex-col overflow-hidden">
      <div className="relative">
        <PhotoBox src={listing.photo} className="h-36 w-full" rounded="rounded-none" alt="" />
        <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
          <Badge tone="brand">{listing.maturityLabel}</Badge>
          {listing.seededDemo ? <DemoBadge /> : null}
        </div>
        {onToggleWish ? (
          <button
            type="button"
            onClick={() => onToggleWish(listing)}
            disabled={onToggleWishBusy}
            aria-label={wishlisted ? `Remove ${listing.title} from wishlist` : `Add ${listing.title} to wishlist`}
            aria-pressed={wishlisted}
            className="absolute right-2.5 top-2.5 grid h-8 w-8 place-items-center rounded-full transition-colors"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', color: wishlisted ? '#d6336c' : 'var(--muted)' }}
          >
            <Heart size={15} fill={wishlisted ? '#d6336c' : 'none'} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h2 className="font-heading text-base font-semibold leading-snug">{listing.title}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" style={{ color: 'var(--muted)' }}>
          <span className="truncate">{listing.sellerName}</span>
          {rating.count > 0 ? <Stars value={rating.avg} count={rating.count} size={12} /> : <span>No reviews yet</span>}
        </div>
        <p className="mt-2 line-clamp-2 text-xs" style={{ color: 'var(--text-2)' }}>{listing.qualitySummary}</p>
        <div className="mt-3 flex items-end justify-between gap-2">
          <div>
            <p className="font-heading text-xl font-semibold leading-none">{money(listing.pricePerKg)}<span className="text-xs font-medium" style={{ color: 'var(--muted)' }}>/kg</span></p>
            <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>{kg(available)} available · batch {listing.batchId}</p>
          </div>
          <Badge tone={listing.qualityScore >= 90 ? 'green' : 'lime'}>{listing.qualityScore}/100 quality</Badge>
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]" style={{ color: 'var(--muted)' }}>
          <span className="inline-flex items-center gap-1"><MapPin size={11} aria-hidden="true" /> {listing.society?.name}{listing.society?.area ? `, ${listing.society.area}` : ''}</span>
          {listing.distanceKm != null ? <span>· ~{listing.distanceKm} km</span> : null}
        </p>
        <div className="mt-3 flex flex-1 items-end gap-2 pt-1">
          <Button variant="secondary" size="sm" className="flex-1" onClick={() => onView?.(listing)}>Details</Button>
          {listing.isOwner ? <Badge tone="outline">Your listing</Badge> : (
            <Button size="sm" className="flex-1" icon={ShoppingCart} disabled={!listing.canBuy || available <= 0} onClick={() => onAdd?.(listing)}>
              {available <= 0 ? 'Sold out' : 'Add to cart'}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

/* --------------------------- Add to cart modal ------------------------- */
export function AddToCartModal({ listing, open, onClose }) {
  const { addToCart, toast } = useApp();
  const [qty, setQty] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open && listing) {
      const def = Math.min(Math.max(0.25, Math.min(1, listing.availableKg)), listing.availableKg);
      setQty(String(Number(def.toFixed(2))));
      setError('');
    }
  }, [open, listing]);

  if (!listing) return null;
  const value = Number(qty);
  const valid = Number.isFinite(value) && value > 0 && value <= listing.availableKg + 0.0001;
  const total = valid ? Math.round(value * listing.pricePerKg * 100) / 100 : 0;

  const submit = async () => {
    setError('');
    if (!valid) { setError(`Enter a quantity between 0.05 and ${listing.availableKg} kg.`); return; }
    setBusy(true);
    try {
      await addToCart(listing.id, Math.round(value * 100) / 100);
      toast(`${Number(value.toFixed(2))} kg of “${listing.title}” added to your cart.`, 'success');
      onClose();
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
      title="Add to cart"
      subtitle={listing.title}
      size="sm"
      footer={(
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button icon={ShoppingCart} loading={busy} onClick={submit} disabled={!valid}>Add {valid ? `${Number(value.toFixed(2))} kg` : 'to cart'}</Button>
        </>
      )}
    >
      <div className="space-y-3">
        <div className="card-soft flex items-center justify-between gap-3 p-3 text-sm">
          <span>{money(listing.pricePerKg)} / kg</span>
          <span style={{ color: 'var(--muted)' }}>{kg(listing.availableKg)} unreserved stock</span>
        </div>
        <Field label="Quantity (kg)" htmlFor="atc-qty" hint={`Between 0.05 and ${listing.availableKg} kg.`}>
          <input id="atc-qty" type="number" className="input" min="0.05" max={listing.availableKg} step="0.05" value={qty} onChange={(e) => setQty(e.target.value)} inputMode="decimal" />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {[0.5, 1, 2, 5].filter((n) => n <= listing.availableKg).map((n) => (
            <ToggleChip key={n} active={Number(qty) === n} onClick={() => setQty(String(n))}>{n} kg</ToggleChip>
          ))}
          <ToggleChip active={Number(qty) === listing.availableKg} onClick={() => setQty(String(listing.availableKg))}>All ({kg(listing.availableKg)})</ToggleChip>
        </div>
        <div className="flex items-center justify-between rounded-xl px-3 py-2.5 text-sm" style={{ background: 'var(--surface-2)' }}>
          <span style={{ color: 'var(--muted)' }}>Estimated line total</span>
          <span className="font-heading text-lg font-semibold">{money(total)}</span>
        </div>
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
        <p className="text-[11px]" style={{ color: 'var(--muted)' }}>Prices, stock and totals are calculated on the server at checkout. Stock is reserved only when the seller confirms your order.</p>
      </div>
    </Modal>
  );
}

/* ---------------------------- Passport modal --------------------------- */
export function PassportModal({ token, open, onClose }) {
  const { data, loading, error, reload } = useAsync(() => (token ? get(`/public/passport/${token}`, { auth: false }) : Promise.resolve(null)), [token, open]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Compost passport"
      subtitle="Public, read-only batch record. No personal data."
      size="lg"
      footer={token ? <Link to={`/passport/${token}`} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm"><ExternalLink size={14} aria-hidden="true" /> Open public passport page</Link> : null}
    >
      {loading ? <Spinner label="Loading passport" /> : error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : data?.passport ? <PassportView passport={data.passport} compact /> : <p className="text-sm" style={{ color: 'var(--muted)' }}>No passport is attached to this listing.</p>}
    </Modal>
  );
}

/* -------------------------- Listing detail modal ----------------------- */
export function ListingDetailModal({ listingId, open, onClose, onAdd, onToggleWish, wishlisted, onRequireCart }) {
  const { data, loading, error, reload } = useAsync(() => (listingId ? get(`/shop/listings/${listingId}`) : Promise.resolve(null)), [listingId, open]);
  const [passportOpen, setPassportOpen] = useState(false);
  const listing = data?.listing;
  const [photoIdx, setPhotoIdx] = useState(0);
  useEffect(() => setPhotoIdx(0), [listingId, open]);

  return (
    <>
      <Modal open={open} onClose={onClose} title={listing?.title || 'Listing'} subtitle={listing ? `${listing.sellerName} · batch ${listing.batchId}` : 'Loading listing'} size="lg">
        {loading ? <Spinner label="Loading listing" /> : error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : listing ? (
          <div className="space-y-4">
            {(listing.photos || []).length ? (
              <div>
                <PhotoBox src={listing.photos[photoIdx]} className="h-52 w-full sm:h-64" alt={`Photo of ${listing.title}`} />
                {listing.photos.length > 1 ? (
                  <div className="mt-2 flex gap-2">
                    {listing.photos.map((p, i) => (
                      <button key={i} type="button" onClick={() => setPhotoIdx(i)} className="h-12 w-12 overflow-hidden rounded-lg" style={{ border: i === photoIdx ? '2px solid var(--brand)' : '1px solid var(--border)' }} aria-label={`Show photo ${i + 1}`}>
                        <img src={p} alt="" className="h-full w-full object-cover" />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand">{listing.maturityLabel}</Badge>
              <Badge tone={listing.qualityScore >= 90 ? 'green' : 'lime'}>Quality score {listing.qualityScore}/100</Badge>
              {listing.seededDemo ? <DemoBadge /> : null}
              {listing.isOwner ? <Badge tone="outline">Your listing</Badge> : null}
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="font-heading text-2xl font-semibold leading-none">{money(listing.pricePerKg)}<span className="text-sm font-medium" style={{ color: 'var(--muted)' }}>/kg</span></p>
                <p className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>{kg(listing.availableKg)} available · {kg(listing.quantityKg)} listed · {kg(listing.soldKg)} sold</p>
              </div>
              {listing.canBuy ? (
                <div className="flex gap-2">
                  <Button variant="secondary" icon={Heart} onClick={() => onToggleWish?.(listing)}>{wishlisted ? 'Wishlisted' : 'Wishlist'}</Button>
                  <Button icon={ShoppingCart} disabled={listing.availableKg <= 0} onClick={() => { onClose(); (onAdd || onRequireCart)?.(listing); }}>Add to cart</Button>
                </div>
              ) : null}
            </div>

            {listing.description ? <p className="text-sm" style={{ color: 'var(--text-2)' }}>{listing.description}</p> : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="card-soft p-4">
                <h3 className="h3">Quality and intended use</h3>
                <p className="mt-2 text-sm" style={{ color: 'var(--text-2)' }}>{listing.qualitySummary}</p>
                <div className="mt-3">
                  <p className="eyebrow mb-1">Intended use (generated from batch records)</p>
                  <p className="text-sm font-semibold">{listing.intendedUse}</p>
                  <p className="mt-1 text-[11px]" style={{ color: 'var(--muted)' }}>Generated only from stage, curing days, peak temperature, final moisture and inspection result. No nutrient, organic or edible-crop claim is made. Sellers cannot edit this label.</p>
                </div>
              </div>
              <div className="card-soft p-4">
                <h3 className="h3">Batch record</h3>
                <div className="mt-3">
                  <DataList
                    items={[
                      { label: 'Batch', value: listing.batchId },
                      { label: 'Stage', value: listing.batch?.stage || '—' },
                      { label: 'Curing days', value: listing.batch?.curingDays != null ? `${listing.batch.curingDays} days` : '—' },
                      { label: 'Peak temperature', value: listing.batch?.peakTemperature != null ? `${listing.batch.peakTemperature} °C` : '—' },
                      { label: 'Final moisture', value: listing.batch?.finalMoisture != null ? `${listing.batch.finalMoisture}%` : '—' },
                      { label: 'Inspection', value: titleCase(listing.batch?.inspectionResult || 'pending') },
                    ]}
                  />
                </div>
                {listing.passportToken ? (
                  <Button variant="secondary" size="sm" className="mt-3" icon={QrCode} onClick={() => setPassportOpen(true)}>View compost passport</Button>
                ) : null}
              </div>
            </div>

            <div className="card-soft p-4">
              <h3 className="h3">Seller</h3>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <p className="font-semibold">{listing.sellerName}</p>
                  <p className="text-xs" style={{ color: 'var(--muted)' }}>
                    {listing.sellerType === 'resident' ? 'Verified resident seller (share-back)' : 'Society store'} · {listing.society?.name}{listing.society?.area ? `, ${listing.society.area}` : ''}
                    {listing.distanceKm != null ? ` · ~${listing.distanceKm} km from your address` : ''}
                  </p>
                </div>
                {listing.sellerRating?.count > 0 ? <Stars value={listing.sellerRating.avg} count={listing.sellerRating.count} /> : <span className="text-xs" style={{ color: 'var(--muted)' }}>No reviews yet</span>}
              </div>
            </div>

            <div className="card-soft p-4">
              <h3 className="h3">Reviews for this listing</h3>
              {(listing.reviews || []).length ? (
                <ul className="mt-3 space-y-3">
                  {listing.reviews.map((r) => (
                    <li key={r.id} className="rounded-xl p-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Stars value={r.rating} size={13} />
                        <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{fmtDate(r.createdAt)}</span>
                      </div>
                      {r.comment ? <p className="mt-1.5 text-sm" style={{ color: 'var(--text-2)' }}>{r.comment}</p> : null}
                      <p className="mt-1.5 flex items-center gap-2 text-[11px]" style={{ color: 'var(--muted)' }}>
                        {r.buyerDisplay || 'Verified buyer'}{r.seededDemo ? <DemoBadge /> : null}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>No reviews yet. Only buyers with a delivered order can review.</p>}
            </div>
          </div>
        ) : null}
      </Modal>
      <PassportModal token={listing?.passportToken || ''} open={passportOpen} onClose={() => setPassportOpen(false)} />
    </>
  );
}

/* ------------------------------ Shop browse ---------------------------- */
export function ShopBrowse({ onRequireCart }) {
  const { wishlist, toggleWishlist, toast } = useApp();
  const [search, setSearch] = useState('');
  const [maturity, setMaturity] = useState('');
  const [societyId, setSocietyId] = useState('');
  const [minQuantity, setMinQuantity] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [maxDistance, setMaxDistance] = useState('');
  const [sort, setSort] = useState('newest');
  const [wishOnly, setWishOnly] = useState(false);
  const [detailId, setDetailId] = useState(null);
  const [addListing, setAddListing] = useState(null);
  const [wishBusy, setWishBusy] = useState(null);
  const debouncedSearch = useDebounced(search, 300);

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (debouncedSearch.trim()) p.set('search', debouncedSearch.trim());
    if (maturity) p.set('maturity', maturity);
    if (societyId) p.set('societyId', societyId);
    if (minQuantity) p.set('minQuantity', minQuantity);
    if (minPrice) p.set('minPrice', minPrice);
    if (maxPrice) p.set('maxPrice', maxPrice);
    if (maxDistance) p.set('maxDistance', maxDistance);
    if (sort) p.set('sort', sort);
    return p.toString();
  }, [debouncedSearch, maturity, societyId, minQuantity, minPrice, maxPrice, maxDistance, sort]);

  const { data, loading, error, reload } = useAsync(() => get(`/shop/listings?${qs}`), [qs]);
  const listings = data?.listings || [];
  const wishIds = wishlist.wishlistIds || [];
  const shown = wishOnly ? listings.filter((l) => wishIds.includes(String(l.id))) : listings;
  const maturityOptions = useMemo(() => [...new Set([...(data?.listings || []).map((l) => l.maturityLabel), 'Extra cured', 'Fully cured'])].filter(Boolean), [data]);
  const hasFilters = Boolean(search || maturity || societyId || minQuantity || minPrice || maxPrice || maxDistance || sort !== 'newest' || wishOnly);

  const clearFilters = () => { setSearch(''); setMaturity(''); setSocietyId(''); setMinQuantity(''); setMinPrice(''); setMaxPrice(''); setMaxDistance(''); setSort('newest'); setWishOnly(false); };

  const onWish = async (listing) => {
    setWishBusy(listing.id);
    try {
      const added = await toggleWishlist(listing.id);
      toast(added ? 'Added to your wishlist.' : 'Removed from your wishlist.', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setWishBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="card-pad">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
          <div className="relative sm:col-span-2">
            <label htmlFor="shop-search" className="label">Search</label>
            <Search size={15} className="pointer-events-none absolute left-3 top-[34px]" style={{ color: 'var(--muted)' }} aria-hidden="true" />
            <input id="shop-search" type="search" className="input !pl-9" placeholder="Title, batch, seller, society…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Field label="Maturity" htmlFor="shop-maturity">
            <select id="shop-maturity" className="select" value={maturity} onChange={(e) => setMaturity(e.target.value)}>
              <option value="">Any maturity</option>
              {maturityOptions.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="Society" htmlFor="shop-society">
            <select id="shop-society" className="select" value={societyId} onChange={(e) => setSocietyId(e.target.value)}>
              <option value="">All societies</option>
              {(data?.societies || []).map((s) => <option key={s.id} value={s.id}>{s.name}{s.area ? ` · ${s.area}` : ''}</option>)}
            </select>
          </Field>
          <Field label="Min quantity (kg)" htmlFor="shop-minq">
            <input id="shop-minq" type="number" min="0" step="0.5" className="input" placeholder="Any" value={minQuantity} onChange={(e) => setMinQuantity(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Min price (₹/kg)" htmlFor="shop-minp">
            <input id="shop-minp" type="number" min="0" step="1" className="input" placeholder="Any" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Max price (₹/kg)" htmlFor="shop-maxp">
            <input id="shop-maxp" type="number" min="0" step="1" className="input" placeholder="Any" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} inputMode="decimal" />
          </Field>
          {data?.buyerLocationKnown ? (
            <Field label="Max distance (km)" htmlFor="shop-dist">
              <input id="shop-dist" type="number" min="0" step="1" className="input" placeholder="Any" value={maxDistance} onChange={(e) => setMaxDistance(e.target.value)} inputMode="decimal" />
            </Field>
          ) : null}
          <Field label="Sort by" htmlFor="shop-sort">
            <select id="shop-sort" className="select" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="newest">Newest first</option>
              <option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option>
              <option value="rating">Seller rating</option>
              <option value="available">Available quantity</option>
              {data?.buyerLocationKnown ? <option value="distance">Nearest first</option> : null}
            </select>
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <ToggleChip active={wishOnly} onClick={() => setWishOnly((w) => !w)}><Heart size={12} className="mr-1 inline" aria-hidden="true" /> Wishlisted only{wishIds.length ? ` (${wishIds.length})` : ''}</ToggleChip>
            {!data?.buyerLocationKnown && data ? <span className="text-[11px]" style={{ color: 'var(--muted)' }}>Distance is hidden until your delivery address has map coordinates.</span> : null}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs" style={{ color: 'var(--muted)' }}>{loading ? 'Loading…' : `${shown.length} listing${shown.length === 1 ? '' : 's'}`}</span>
            {hasFilters ? <Button size="sm" variant="ghost" onClick={clearFilters}>Clear filters</Button> : null}
          </div>
        </div>
      </Card>

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3].map((i) => <div key={i} className="skeleton h-80 w-full !rounded-2xl" />)}</div> : null}

      {data && !error ? (
        shown.length ? (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((l) => (
              <ListingCard key={l.id} listing={l} onView={(x) => setDetailId(x.id)} onAdd={(x) => setAddListing(x)} onToggleWish={onWish} wishlisted={wishIds.includes(String(l.id))} onToggleWishBusy={wishBusy === l.id} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={ShoppingBag}
            title={wishOnly ? 'No wishlisted listings match' : 'No listings match these filters'}
            message={wishOnly ? 'Add listings to your wishlist or turn off the wishlisted-only filter.' : 'Only harvested, inspection-approved batches appear here. Try widening your filters.'}
            action={hasFilters ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : null}
          />
        )
      ) : null}

      <InlineAlert tone="info">
        Every listing comes from a harvested batch that passed the operator's inspection. Quality labels, intended use and suggested prices are generated from recorded batch data. Compost claims come only from recorded data — no nutrient, organic or edible-crop claim is made.
      </InlineAlert>

      <AddToCartModal listing={addListing} open={Boolean(addListing)} onClose={() => setAddListing(null)} />
      <ListingDetailModal listingId={detailId} open={Boolean(detailId)} onClose={() => setDetailId(null)} onAdd={(l) => setAddListing(l)} onToggleWish={onWish} wishlisted={detailId ? wishIds.includes(String(detailId)) : false} onRequireCart={onRequireCart} />
    </div>
  );
}

/* ----------------------------- My listings ----------------------------- */
const EMPTY_FORM = { batchId: '', title: '', description: '', quantityKg: '', pricePerKg: '' };

export function MyListingsView({ role }) {
  const { toast } = useApp();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErr, setFormErr] = useState({});
  const [serverErr, setServerErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);

  const { data, loading, error, reload } = useAsync(async () => {
    const [m, src] = await Promise.all([
      get('/shop/listings/manage'),
      role === 'resident' ? get('/resident/home') : get('/society/inventory'),
    ]);
    let sources = [];
    if (role === 'resident') {
      if (src.shareBack?.enabled) {
        sources = (src.shareBack.batches || []).filter((b) => b.availableKg > 0.0001).map((b) => ({
          batchId: b.batchId, availableKg: b.availableKg, suggested: null,
          label: `${b.batchId} · share-back ${kg(b.availableKg)} left (of ${kg(b.allocationKg)})`,
        }));
      }
    } else {
      sources = (src.batches || []).filter((b) => b.listable && b.unlistedKg > 0.0001).map((b) => ({
        batchId: b.batchId, availableKg: b.unlistedKg, suggested: b.priceSuggestion?.suggestedPricePerKg ?? null,
        label: `${b.batchId} · ${kg(b.unlistedKg)} unlisted packaged stock`,
        maturityLabel: b.maturityLabel, qualityScore: b.qualityScore,
      }));
    }
    return { listings: m.listings || [], sources };
  }, [role]);

  const sources = data?.sources || [];
  const listings = data?.listings || [];

  const openNew = () => {
    setEditing(null);
    setForm({ ...EMPTY_FORM, batchId: sources[0]?.batchId || '' });
    setFormErr({}); setServerErr(''); setFormOpen(true);
  };
  const openEdit = (l) => {
    setEditing(l);
    setForm({ batchId: l.batchId, title: l.title, description: l.description || '', quantityKg: String(l.quantityKg), pricePerKg: String(l.pricePerKg) });
    setFormErr({}); setServerErr(''); setFormOpen(true);
  };

  const save = async () => {
    setServerErr('');
    const fe = {};
    const qty = Number(form.quantityKg);
    const price = Number(form.pricePerKg);
    if (!editing && !form.batchId) fe.batchId = 'Choose a batch.';
    if (form.title.trim().length < 3) fe.title = 'Title must be at least 3 characters.';
    if (!Number.isFinite(qty) || qty <= 0) fe.quantityKg = 'Enter a quantity greater than 0.';
    if (!Number.isFinite(price) || price < 1 || price > 500) fe.pricePerKg = 'Price must be between ₹1 and ₹500 per kg.';
    setFormErr(fe);
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      if (editing) {
        const payload = { title: form.title.trim(), description: form.description.trim(), pricePerKg: price };
        if (editing.status !== 'paused') payload.quantityKg = qty;
        await put(`/shop/listings/${editing.id}`, payload);
        toast('Listing updated.', 'success');
      } else {
        const created = await post('/shop/listings', { batchId: form.batchId, title: form.title.trim(), description: form.description.trim(), quantityKg: qty, pricePerKg: price });
        toast(created.listing?.status === 'pending_approval' ? 'Listing submitted. It goes live after the Society Administrator approves it.' : 'Listing published.', 'success');
      }
      setFormOpen(false);
      reload();
    } catch (err) {
      setServerErr(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const doAction = async (listing, action) => {
    setRowBusy(listing.id);
    try {
      if (action === 'pause') { const r = await post(`/shop/listings/${listing.id}/pause`, {}); toast(`Listing paused. ${kg(r.listing?.availableKg || 0)} available stock returned to batch inventory.`, 'success'); }
      if (action === 'resume') { await post(`/shop/listings/${listing.id}/resume`, {}); toast('Listing resumed and live again.', 'success'); }
      if (action === 'remove') { const r = await del(`/shop/listings/${listing.id}`, { reason: 'Removed by seller' }); toast(`Listing removed. ${kg(r.releasedKg || 0)} returned to batch inventory.`, 'success'); setRemoveTarget(null); }
      reload();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRowBusy(null);
    }
  };

  const formSource = sources.find((s) => s.batchId === form.batchId);
  const editBatch = editing ? { batchId: editing.batchId, availableKg: editing.availableKg + editing.reservedKg + editing.soldKg } : null;

  return (
    <div className="space-y-4">
      <SectionHeader
        title={role === 'resident' ? 'My share-back listings' : 'Store listings'}
        subtitle={role === 'resident'
          ? 'Residents may list surplus share-back compost. A listing goes live only after the Society Administrator approves it, with the batch passport attached.'
          : 'Publish compost from harvested, operator-approved batches. Listings pause and release stock safely when needed.'}
        action={<Button icon={Plus} onClick={openNew}>New listing</Button>}
      />

      {error ? <ErrorState message={errorMessage(error)} onRetry={reload} /> : null}
      {loading && !data ? <LoadingBlock rows={3} label="Loading your listings" /> : null}

      {data ? (
        listings.length ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {listings.map((l) => (
              <Card key={l.id} className="card-pad flex flex-col gap-3 sm:flex-row">
                <PhotoBox src={l.photo} className="h-28 w-full shrink-0 sm:h-28 sm:w-28" alt="" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={statusTone(l.status)}>{titleCase(l.status)}</Badge>
                    <Badge tone="gray">{l.batchId}</Badge>
                    {l.seededDemo ? <DemoBadge /> : null}
                  </div>
                  <h3 className="mt-1.5 font-heading text-base font-semibold leading-snug">{l.title}</h3>
                  <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>{money(l.pricePerKg)}/kg · {kg(l.quantityKg)} listed · {kg(l.availableKg)} available · {kg(l.reservedKg)} reserved · {kg(l.soldKg)} sold</p>
                  {l.status === 'pending_approval' ? <p className="mt-1.5 text-xs" style={{ color: 'var(--warn)' }}>Waiting for Society Administrator approval. Not visible in the shop yet.</p> : null}
                  {l.status === 'rejected' && l.rejectionReason ? <p className="mt-1.5 text-xs" style={{ color: 'var(--danger)' }}>Rejected: {l.rejectionReason}</p> : null}
                  {l.status === 'paused' ? <p className="mt-1.5 text-xs" style={{ color: 'var(--muted)' }}>Paused — available stock is back in batch inventory. Resume to relist it.</p> : null}
                  {l.status === 'removed' && l.removedReason ? <p className="mt-1.5 text-xs" style={{ color: 'var(--muted)' }}>Removed: {l.removedReason}</p> : null}
                  {!['removed', 'rejected'].includes(l.status) ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" icon={Pencil} onClick={() => openEdit(l)} disabled={rowBusy === l.id}>Edit</Button>
                      {l.status === 'active' ? <Button size="sm" variant="secondary" onClick={() => doAction(l, 'pause')} loading={rowBusy === l.id}>Pause</Button> : null}
                      {l.status === 'paused' ? <Button size="sm" variant="secondary" onClick={() => doAction(l, 'resume')} loading={rowBusy === l.id}>Resume</Button> : null}
                      <Button size="sm" variant="dangerOutline" icon={Trash2} onClick={() => setRemoveTarget(l)} disabled={rowBusy === l.id}>Remove</Button>
                    </div>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={Leaf}
            title="No listings yet"
            message={sources.length ? (role === 'resident' ? 'You have share-back compost available. Create a listing to offer it to neighbours and local buyers.' : 'You have packaged stock ready to sell. Publish your first listing.') : (role === 'resident' ? 'Share-back must be enabled by your Society Administrator and come from a harvested, approved batch before you can list compost.' : 'No unlisted packaged stock is available. Pack a harvested, approved batch in the operator workflow first.')}
            action={sources.length ? <Button icon={Plus} onClick={openNew}>New listing</Button> : null}
          />
        )
      ) : null}

      <Modal
        open={formOpen}
        onClose={busy ? () => {} : () => setFormOpen(false)}
        title={editing ? 'Edit listing' : 'New listing'}
        subtitle={editing ? `Batch ${editing.batchId}` : 'Only harvested, inspection-approved batches can be listed.'}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={busy}>Cancel</Button>
            <Button onClick={save} loading={busy}>{editing ? 'Save changes' : role === 'resident' ? 'Submit for approval' : 'Publish listing'}</Button>
          </>
        )}
      >
        <div className="space-y-3">
          {!editing ? (
            <Field label="Batch" htmlFor="ml-batch" error={formErr.batchId} hint={sources.length ? undefined : 'No batch currently has stock available to list.'}>
              <select id="ml-batch" className="select" value={form.batchId} onChange={(e) => setForm({ ...form, batchId: e.target.value })}>
                <option value="">Choose a batch…</option>
                {sources.map((s) => <option key={s.batchId} value={s.batchId}>{s.label}</option>)}
              </select>
            </Field>
          ) : null}
          {formSource?.suggested != null ? (
            <div className="callout callout-info flex flex-wrap items-center gap-2 text-xs">
              <EstimateBadge /> Indicative quality-based price suggestion for batch {formSource.batchId}: <strong>₹{formSource.suggested}/kg</strong> ({formSource.maturityLabel}, score {formSource.qualityScore}/100). You choose the final price.
            </div>
          ) : null}
          <Field label="Title" htmlFor="ml-title" error={formErr.title}>
            <input id="ml-title" className="input" maxLength={100} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Cured compost from batch B-2026-012" />
          </Field>
          <Field label="Description" htmlFor="ml-desc" hint="Mention storage and pickup details. Do not add nutrient, organic or edible-crop claims.">
            <textarea id="ml-desc" className="textarea" maxLength={1000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Quantity (kg)"
              htmlFor="ml-qty"
              error={formErr.quantityKg}
              hint={editing?.status === 'paused' ? 'Resume the listing before changing quantity.' : formSource ? `Up to ${kg(formSource.availableKg)} available.` : editBatch ? `Currently listed: ${kg(editBatch.availableKg)} total.` : undefined}
            >
              <input id="ml-qty" type="number" min="0.05" step="0.05" className="input" value={form.quantityKg} onChange={(e) => setForm({ ...form, quantityKg: e.target.value })} disabled={editing?.status === 'paused'} inputMode="decimal" />
            </Field>
            <Field label="Price (₹ per kg)" htmlFor="ml-price" error={formErr.pricePerKg} hint="Between ₹1 and ₹500 per kg.">
              <input id="ml-price" type="number" min="1" max="500" step="1" className="input" value={form.pricePerKg} onChange={(e) => setForm({ ...form, pricePerKg: e.target.value })} inputMode="decimal" />
            </Field>
          </div>
          {role === 'resident' && !editing ? <InlineAlert tone="info">Your listing stays hidden until the Society Administrator approves it. Stock is moved out of the batch's unlisted pool while it waits.</InlineAlert> : null}
          {serverErr ? <InlineAlert tone="danger">{serverErr}</InlineAlert> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => doAction(removeTarget, 'remove')}
        title="Remove this listing?"
        message={removeTarget ? `“${removeTarget.title}” will be removed from the shop. ${kg(removeTarget.availableKg)} of unreserved stock returns to batch inventory. Reserved and sold stock stays with their orders.` : ''}
        confirmLabel="Remove listing"
        tone="danger"
        loading={rowBusy === removeTarget?.id}
      />
    </div>
  );
}

export { X, CheckCircle2, Star };
