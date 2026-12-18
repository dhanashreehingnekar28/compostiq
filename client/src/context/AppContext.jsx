import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, get, post, patch, del } from '../lib/api.js';
import { useAuth } from './AuthContext.jsx';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const { user } = useAuth();
  const [theme, setTheme] = useState(() => (typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
  const [toasts, setToasts] = useState([]);
  const [publicConfig, setPublicConfig] = useState({ demoMode: false, simulatorEnabled: false, loaded: false });
  const [notifications, setNotifications] = useState({ items: [], unread: 0 });
  const [cart, setCart] = useState({ items: [], subtotal: 0, itemCount: 0 });
  const [wishlist, setWishlist] = useState({ listings: [], wishlistIds: [] });
  const toastTimers = useRef(new Map());

  const canShop = user && ['resident', 'buyer'].includes(user.role);

  /* Theme */
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try { localStorage.setItem('ciq_theme', theme); } catch { /* ignore */ }
  }, [theme]);
  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);

  /* Toasts */
  const dismissToast = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
    const timer = toastTimers.current.get(id);
    if (timer) { clearTimeout(timer); toastTimers.current.delete(id); }
  }, []);
  const toast = useCallback((message, tone = 'info', title = '') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((list) => [...list.slice(-4), { id, message, tone, title }]);
    const timer = setTimeout(() => {
      setToasts((list) => list.filter((t) => t.id !== id));
      toastTimers.current.delete(id);
    }, tone === 'error' ? 6500 : 4200);
    toastTimers.current.set(id, timer);
    return id;
  }, []);

  /* Public config */
  useEffect(() => {
    let cancelled = false;
    api('/config', { auth: false })
      .then((data) => { if (!cancelled) setPublicConfig({ ...data, loaded: true }); })
      .catch(() => { if (!cancelled) setPublicConfig((c) => ({ ...c, loaded: true })); });
    return () => { cancelled = true; };
  }, []);

  /* Notifications */
  const refreshNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const data = await get('/notifications');
      setNotifications({ items: data.notifications || [], unread: data.unread || 0 });
    } catch { /* non-critical */ }
  }, [user]);

  const markNotificationRead = useCallback(async (id) => {
    try {
      const data = await post(`/notifications/${id}/read`, {});
      setNotifications((n) => ({ items: n.items.map((x) => (x.id === id ? { ...x, read: true } : x)), unread: data.unread }));
    } catch { /* ignore */ }
  }, []);

  const markAllNotificationsRead = useCallback(async () => {
    try {
      await post('/notifications/read-all', {});
      setNotifications((n) => ({ items: n.items.map((x) => ({ ...x, read: true })), unread: 0 }));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    setNotifications({ items: [], unread: 0 });
    if (!user) return undefined;
    refreshNotifications();
    const timer = setInterval(refreshNotifications, 20000);
    return () => clearInterval(timer);
  }, [user, refreshNotifications]);

  /* Cart + wishlist (resident & buyer only) */
  const refreshCart = useCallback(async () => {
    if (!canShop) { setCart({ items: [], subtotal: 0, itemCount: 0 }); return; }
    try {
      const data = await get('/cart');
      setCart(data);
    } catch { /* ignore */ }
  }, [canShop]);

  const addToCart = useCallback(async (listingId, quantityKg) => {
    const data = await post('/cart/items', { listingId, quantityKg });
    setCart(data);
    return data;
  }, []);

  const updateCartItem = useCallback(async (listingId, quantityKg) => {
    const data = await patch(`/cart/items/${listingId}`, { quantityKg });
    setCart(data);
    return data;
  }, []);

  const removeCartItem = useCallback(async (listingId) => {
    const data = await del(`/cart/items/${listingId}`);
    setCart(data);
    return data;
  }, []);

  const clearCart = useCallback(async () => {
    try {
      const data = await del('/cart');
      setCart(data);
    } catch { setCart({ items: [], subtotal: 0, itemCount: 0 }); }
  }, []);

  const refreshWishlist = useCallback(async () => {
    if (!canShop) { setWishlist({ listings: [], wishlistIds: [] }); return; }
    try {
      const data = await get('/wishlist');
      setWishlist(data);
    } catch { /* ignore */ }
  }, [canShop]);

  const toggleWishlist = useCallback(async (listingId) => {
    const exists = wishlist.wishlistIds.includes(String(listingId));
    const data = exists ? await del(`/wishlist/${listingId}`) : await post(`/wishlist/${listingId}`, {});
    setWishlist((w) => ({ ...w, wishlistIds: data.wishlistIds || [] }));
    await refreshWishlist();
    return !exists;
  }, [wishlist.wishlistIds, refreshWishlist]);

  useEffect(() => {
    if (!user) {
      setCart({ items: [], subtotal: 0, itemCount: 0 });
      setWishlist({ listings: [], wishlistIds: [] });
      return;
    }
    if (canShop) {
      refreshCart();
      refreshWishlist();
    }
  }, [user, canShop, refreshCart, refreshWishlist]);

  const value = useMemo(() => ({
    theme, toggleTheme,
    toasts, toast, dismissToast,
    publicConfig,
    notifications, refreshNotifications, markNotificationRead, markAllNotificationsRead,
    cart, refreshCart, addToCart, updateCartItem, removeCartItem, clearCart,
    wishlist, refreshWishlist, toggleWishlist,
  }), [
    theme, toggleTheme, toasts, toast, dismissToast, publicConfig,
    notifications, refreshNotifications, markNotificationRead, markAllNotificationsRead,
    cart, refreshCart, addToCart, updateCartItem, removeCartItem, clearCart,
    wishlist, refreshWishlist, toggleWishlist,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
