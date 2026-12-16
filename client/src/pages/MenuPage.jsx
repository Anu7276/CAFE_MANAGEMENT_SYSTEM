import React, { useState, useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { Search, ShoppingBag, RotateCcw, QrCode, WifiOff, RefreshCw, X, Sparkles, Clock3 } from 'lucide-react';
import api from '../api/client';
import { useCart } from '../context/CartContext';
import { useI18n } from '../context/I18nContext';
import { useSocketState } from '../context/SocketContext';
import { useLenisGsap, prefersReducedMotion } from '../hooks/useLenisGsap';
import DishCard from '../components/DishCard';
import DetailModal from '../components/DetailModal';
import CartDrawer from '../components/CartDrawer';
import LiveTracker from '../components/LiveTracker';

gsap.registerPlugin(useGSAP);

export default function MenuPage() {
  const { tableNumber } = useParams();
  const { table, cartCount, addToCart, total } = useCart();
  const { lang, changeLanguage, t } = useI18n();
  const socketState = useSocketState();
  const socket = socketState?.socket;

  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [selectedCat, setSelectedCat] = useState('all');
  const [vegOnly, setVegOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [recentSearches, setRecentSearches] = useState(() => {
    try { return JSON.parse(localStorage.getItem('emerald_recent_searches') || '[]'); } catch { return []; }
  });
  const [modalItem, setModalItem] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState('');
  const [offlineMode, setOfflineMode] = useState(false);
  const [invalidQr, setInvalidQr] = useState(() => {
    if (tableNumber && (!/^\d+$/.test(tableNumber) || Number(tableNumber) < 1 || Number(tableNumber) > 100)) {
      return true;
    }
    return false;
  });
  const [reordering, setReordering] = useState(false);
  const [lastOrderToken, setLastOrderToken] = useState(() => {
    try {
      return localStorage.getItem('emerald_last_order_token') || '';
    } catch {
      return '';
    }
  });

  const [activeOrder, setActiveOrder] = useState(() => {
    try {
      const saved = sessionStorage.getItem('emerald_active_order');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [activeOrderId, setActiveOrderId] = useState(() => activeOrder?._id || null);
  const [activeOrderToken, setActiveOrderToken] = useState(() => activeOrder?.orderToken || null);

  const pageRef = useRef(null);
  const heroRef = useRef(null);
  const gridRef = useRef(null);

  useLenisGsap({ disabled: false, locked: cartOpen || Boolean(modalItem) });

  // Welcome intro animation
  useGSAP(
    () => {
      if (!heroRef.current || prefersReducedMotion()) return;
      gsap.fromTo(
        heroRef.current.querySelectorAll('.hero-stagger'),
        { y: 18, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.45, stagger: 0.08, ease: 'power3.out' }
      );
    },
    { scope: pageRef }
  );

  // Category transition animation
  useGSAP(
    () => {
      if (!gridRef.current || menuLoading || prefersReducedMotion()) return;
      const cards = gridRef.current.querySelectorAll('.dish-card');
      if (!cards.length) return;
      gsap.fromTo(
        cards,
        { y: 14, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.3, stagger: 0.03, ease: 'power2.out', clearProps: 'transform' }
      );
    },
    { dependencies: [selectedCat, vegOnly, menuLoading], scope: gridRef }
  );

  const fetchMenu = async () => {
    setMenuLoading(true);
    setMenuError('');
    try {
      const res = await api.get('/items', {
        params: { category: selectedCat, search, vegOnly }
      });
      const fetchedItems = Array.isArray(res.data?.data) ? res.data.data : [];
      const fetchedCats = Array.isArray(res.data?.categories) ? res.data.categories : [];
      setItems(fetchedItems);
      setCategories(fetchedCats);
      setOfflineMode(false);
      if (selectedCat === 'all' && !search && !vegOnly) {
        try {
          localStorage.setItem(
            'emerald_cached_menu',
            JSON.stringify({ items: fetchedItems, categories: fetchedCats, savedAt: Date.now() })
          );
        } catch {}
      }
    } catch (err) {
      try {
        const cachedRaw = localStorage.getItem('emerald_cached_menu');
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          setItems(Array.isArray(cached.items) ? cached.items : []);
          setCategories(Array.isArray(cached.categories) ? cached.categories : []);
          setOfflineMode(true);
          return;
        }
      } catch {}
      setMenuError(t('menuLoadError'));
    } finally {
      setMenuLoading(false);
    }
  };

  useEffect(() => {
    fetchMenu();
  }, [selectedCat, search, vegOnly]);

  const handleSearchChange = (value) => {
    setSearch(value);
    if (value.trim()) {
      const next = [value.trim(), ...recentSearches.filter((entry) => entry !== value.trim())].slice(0, 4);
      setRecentSearches(next);
      localStorage.setItem('emerald_recent_searches', JSON.stringify(next));
    }
  };

  // Listen for live menu updates from admin
  useEffect(() => {
    if (!socket) return;
    const handleMenuUpdate = () => fetchMenu();
    const handleAvailability = ({ itemId, isAvailable }) => {
      setItems((prev) => prev.map((it) => (it._id === itemId ? { ...it, isAvailable } : it)));
    };
    socket.on('menu:updated', handleMenuUpdate);
    socket.on('item:availability', handleAvailability);
    return () => {
      socket.off('menu:updated', handleMenuUpdate);
      socket.off('item:availability', handleAvailability);
    };
  }, [socket]);

  const handleOrderPlaced = (order) => {
    setActiveOrder(order);
    setActiveOrderId(order._id);
    setActiveOrderToken(order.orderToken);
    setLastOrderToken(order.orderToken);
    try {
      sessionStorage.setItem('emerald_active_order', JSON.stringify(order));
      localStorage.setItem('emerald_last_order_token', order.orderToken);
    } catch {}
  };

  const handleOrderMore = () => {
    setActiveOrder(null);
    setActiveOrderId(null);
    setActiveOrderToken(null);
    sessionStorage.removeItem('emerald_active_order');
  };

  const handleReorderLast = async () => {
    if (!lastOrderToken || reordering) return;
    setReordering(true);
    try {
      const res = await api.get(`/orders/track/${lastOrderToken}`);
      const prevItems = res.data?.data?.items || [];
      for (const ordItem of prevItems) {
        const matched = items.find((m) => m._id === ordItem.itemId || m.name === ordItem.name);
        if (matched && matched.isAvailable !== false) {
          addToCart(matched, ordItem.size || '', ordItem.qty || 1);
        }
      }
      setCartOpen(true);
    } catch {
      // Ignore if previous order expired
    } finally {
      setReordering(false);
    }
  };

  if (invalidQr) {
    return (
      <main className="min-h-screen bg-[#071a12] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#f6f8f5] text-[#071a12] rounded-3xl p-8 text-center shadow-2xl">
          <div className="w-16 h-16 rounded-2xl bg-[#071a12] text-mintGreen flex items-center justify-center mx-auto mb-4">
            <QrCode className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-extrabold mb-2">{t('invalidQrTitle')}</h1>
          <p className="text-sm text-[#071a12]/75 mb-4">{t('invalidQrDesc')}</p>
          <p className="text-xs font-semibold text-emerald-800 bg-emerald-100 rounded-xl py-2.5 px-4 mb-6">
            {t('rescanHint')}
          </p>
          <button
            type="button"
            onClick={() => setInvalidQr(false)}
            className="w-full min-h-[44px] rounded-full bg-[#071a12] text-white font-bold text-sm hover:bg-[#0d281e] transition"
          >
            Browse Menu Anyway
          </button>
        </div>
      </main>
    );
  }

  return (
    <div ref={pageRef} className="cafe-page min-h-screen text-white">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 bg-[#071a12]/80 backdrop-blur-xl border-b border-white/10 px-4 md:px-6 py-3">
        <div className="max-w-[1380px] mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <img src="/cafe-emerald-wordmark.svg" alt="Café Emerald" className="h-9 w-auto max-w-[150px] object-contain shrink-0" />
            <div className="border-l border-white/20 pl-3 min-w-0">
              <h1 className="text-sm md:text-lg font-extrabold tracking-tight leading-tight">{t('cafeTitle')}</h1>
              <span className="text-[11px] text-white/75 block -mt-0.5 truncate">
                {t('table')} {table} · {t('tableOrdering')}
              </span>
            </div>
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-mintGreen/25 bg-mintGreen/10 px-3 py-1.5 text-[10px] font-bold text-mintGreen">
              <span className="h-1.5 w-1.5 rounded-full bg-mintGreen shadow-[0_0_10px_rgba(56,211,159,.8)]" />
              Open now
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Language Switcher Pill */}
            <div
              role="group"
              aria-label="Language selector"
              className="flex items-center bg-black/40 rounded-full p-0.5 border border-white/15 text-[11px] font-bold"
            >
              <button
                type="button"
                onClick={() => changeLanguage('en')}
                className={`min-h-[36px] px-2.5 rounded-full transition ${
                  lang === 'en' ? 'bg-mintGreen text-[#071a12]' : 'text-white/75 hover:text-white'
                }`}
                aria-label="Switch to English"
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => changeLanguage('hi')}
                className={`min-h-[36px] px-2.5 rounded-full transition ${
                  lang === 'hi' ? 'bg-mintGreen text-[#071a12]' : 'text-white/75 hover:text-white'
                }`}
                aria-label="Switch to Hindi"
              >
                हिं
              </button>
              <button
                type="button"
                onClick={() => changeLanguage('gu')}
                className={`min-h-[36px] px-2.5 rounded-full transition ${
                  lang === 'gu' ? 'bg-mintGreen text-[#071a12]' : 'text-white/75 hover:text-white'
                }`}
                aria-label="Switch to Gujarati"
              >
                ગુજ
              </button>
            </div>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`${t('viewCart')} (${cartCount})`}
              className="flex items-center gap-2 bg-[#f6f8f5] text-[#071a12] px-4 min-h-[44px] rounded-full font-extrabold text-xs shadow-lg hover:bg-mintGreen hover:-translate-y-0.5 transition active:scale-95"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="hidden sm:inline">{t('viewCart')}</span>
              <span>({cartCount})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Cream Welcome Banner with Green Wave Divider */}
      <section ref={heroRef} className="relative bg-gradient-to-br from-[#123526] via-[#0d281e] to-[#071a12] border-b border-white/10 overflow-hidden">
        <div className="absolute -right-24 -top-28 h-72 w-72 rounded-full border border-mintGreen/10" />
        <div className="absolute right-10 top-12 h-36 w-36 rounded-full border border-[#d7b477]/10" />
        <div className="max-w-[1380px] mx-auto px-4 md:px-8 pt-7 pb-7 md:pt-12 md:pb-14 flex flex-col md:flex-row md:items-end md:justify-between gap-6 md:gap-4">
          <div className="hero-stagger">
            <div className="hero-stagger flex items-center gap-3 mb-5">
              <span className="cafe-kicker">Café Emerald · Pune</span>
              <span className="cafe-rule w-12" />
            </div>
            <h2 className="hero-stagger text-3xl md:text-6xl font-extrabold tracking-tight text-white leading-[.98] max-w-2xl">
              A slower sip for <span className="cafe-display text-mintGreen italic">better days.</span>
            </h2>
            <p className="hero-stagger text-xs md:text-base text-white/65 mt-4 max-w-md">{t('welcomeSubtitle')}</p>
            <div className="hero-stagger flex flex-wrap items-center gap-4 mt-6 text-[11px] text-white/55">
              <span className="inline-flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5 text-[#d7b477]" /> Small batch roasted</span>
              <span className="inline-flex items-center gap-1.5"><Clock3 className="w-3.5 h-3.5 text-[#d7b477]" /> Served 8am — 10pm</span>
            </div>
          </div>

          {lastOrderToken && !activeOrder && (
            <div className="hero-stagger">
              <button
                type="button"
                onClick={handleReorderLast}
                disabled={reordering}
                className="min-h-[44px] px-5 rounded-full bg-[#f6f8f5] text-[#071a12] font-extrabold text-xs flex items-center gap-2 shadow-lg hover:bg-mintGreen transition"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{t('reorderLast')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Green Wave Divider */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 48"
          preserveAspectRatio="none"
          className="w-full h-6 md:h-8 block text-[#071a12] fill-current"
        >
          <path d="M0,16 C320,48 640,0 960,24 C1200,42 1340,12 1440,16 L1440,48 L0,48 Z" />
        </svg>
      </section>

      {/* Offline Banner */}
      {offlineMode && (
        <div role="status" className="bg-amber-500/20 border-b border-amber-400/30 text-amber-200 text-xs font-semibold px-4 py-2 text-center flex items-center justify-center gap-2">
          <WifiOff className="w-4 h-4" />
          <span>{t('offlineMenuBanner')}</span>
        </div>
      )}

      {/* Main Container */}
      <main className="max-w-[1380px] mx-auto p-4 md:p-8">
        {/* Mobile Active Order Tracker */}
        {(activeOrder || activeOrderId) && (
          <div className="lg:hidden mb-8">
            <LiveTracker
              orderId={activeOrderId}
              orderToken={activeOrderToken}
              initialOrder={activeOrder}
              onOrderMore={handleOrderMore}
            />
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_390px] gap-8 items-start">
          {/* Left Column: Menu Catalog */}
          <div>
            <div className="flex items-end justify-between gap-4 mb-5">
              <div>
                <span className="cafe-kicker">The house selection</span>
                <h3 className="cafe-display text-2xl md:text-3xl text-white mt-1">Made for the moment.</h3>
              </div>
              <span className="hidden sm:block text-[11px] text-white/45 text-right max-w-[170px] leading-relaxed">
                Thoughtful plates, excellent coffee, no rush.
              </span>
            </div>
            {/* Search & Veg Toggle */}
            <div className="flex flex-wrap items-center gap-3 mb-6">
              <div className="cafe-glass flex-1 min-w-[200px] flex items-center gap-2 rounded-full px-4 min-h-[50px]">
                <Search className="w-4 h-4 text-white/60 shrink-0" />
                <input
                  type="text"
                  aria-label={t('searchPlaceholder')}
                  placeholder={t('searchPlaceholder')}
                  value={search}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  className="bg-transparent text-xs text-white placeholder-white/50 focus:outline-none w-full"
                />
                {search && (
                  <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="text-white/50 hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setVegOnly(!vegOnly)}
                aria-pressed={vegOnly}
                className={`flex items-center gap-2 px-4 min-h-[44px] rounded-full text-xs font-bold border transition ${
                  vegOnly ? 'bg-emerald-600 border-emerald-500 text-white' : 'bg-white/5 border-white/15 text-white/80'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-white" />
                {t('vegOnly')}
              </button>
            </div>

            {recentSearches.length > 0 && !search && (
              <div className="flex items-center gap-2 mb-4 overflow-x-auto" aria-label="Recent searches">
                <span className="text-[10px] uppercase tracking-wider text-white/45 whitespace-nowrap">Recent</span>
                {recentSearches.map((entry) => (
                  <button key={entry} type="button" onClick={() => setSearch(entry)} className="px-3 min-h-[30px] rounded-full bg-white/5 border border-white/10 text-[11px] text-white/70 whitespace-nowrap">
                    {entry}
                  </button>
                ))}
              </div>
            )}

            {/* Category Pills */}
            <div className="sticky top-[68px] z-20 -mx-4 px-4 py-3 bg-[#071a12] flex items-center gap-2 overflow-x-auto mb-5 border-y border-white/10 shadow-[0_10px_24px_rgba(4,17,12,.45)]" role="tablist" aria-label="Menu categories">
              <button
                type="button"
                role="tab"
                aria-selected={selectedCat === 'all'}
                onClick={() => setSelectedCat('all')}
                className={`px-4 min-h-[44px] rounded-full text-xs font-extrabold whitespace-nowrap transition ${
                  selectedCat === 'all'
                    ? 'bg-mintGreen text-[#071a12] shadow-md'
                    : 'bg-white/5 text-white/80 hover:bg-white/10'
                }`}
              >
                🍽️ {t('all')}
              </button>
              {(categories || []).map((c) => (
                <button
                  key={c.slug}
                  type="button"
                  role="tab"
                  aria-selected={selectedCat === c.slug}
                  onClick={() => setSelectedCat(c.slug)}
                  className={`px-4 min-h-[44px] rounded-full text-xs font-extrabold whitespace-nowrap transition ${
                    selectedCat === c.slug
                      ? 'bg-mintGreen text-[#071a12] shadow-md'
                      : 'bg-white/5 text-white/80 hover:bg-white/10'
                  }`}
                >
                  {c.emoji} {t(c.slug) || c.name}
                </button>
              ))}
            </div>

            {/* Loading Skeletons */}
            {menuLoading && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true" aria-label="Loading menu">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <div
                    key={n}
                    className="aspect-[1/1.44] min-h-[290px] rounded-[22px] bg-white/5 border border-white/10 p-4 flex flex-col justify-end animate-pulse"
                  >
                    <div className="h-4 bg-white/10 rounded-full w-3/4 mb-2" />
                    <div className="h-3 bg-white/10 rounded-full w-1/2 mb-4" />
                    <div className="h-10 bg-white/10 rounded-full w-full" />
                  </div>
                ))}
              </div>
            )}

            {/* Friendly Error State */}
            {!menuLoading && menuError && (
              <div role="alert" className="p-10 text-center rounded-3xl bg-[#0c241b] border border-rose-400/30 space-y-3">
                <p className="text-sm text-rose-200 font-semibold">{menuError}</p>
                <button
                  type="button"
                  onClick={fetchMenu}
                  className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-full bg-mintGreen text-[#071a12] font-bold text-xs"
                >
                  <RefreshCw className="w-4 h-4" />
                  {t('retry')}
                </button>
              </div>
            )}

            {/* Empty State */}
            {!menuLoading && !menuError && items.length === 0 && !search && (
              <div className="p-12 text-center rounded-3xl bg-[#0c241b] border border-white/10">
                <span className="text-4xl block mb-3" aria-hidden="true">
                  🔍
                </span>
                <h3 className="text-base font-bold text-white mb-1">No items found</h3>
                <p className="text-xs text-white/70 max-w-xs mx-auto">{t('noItemsFound')}</p>
              </div>
            )}

            {!menuLoading && !menuError && search && items.length === 0 && (
              <div className="p-10 text-center rounded-3xl bg-[#0c241b] border border-white/10">
                <Search className="w-8 h-8 mx-auto mb-3 text-white/40" />
                <h3 className="text-base font-bold text-white mb-1">No results for “{search}”</h3>
                <button type="button" onClick={() => setSearch('')} className="text-xs text-mintGreen hover:underline">Clear search</button>
              </div>
            )}

            {/* Menu Grid */}
            {!menuLoading && !menuError && (items || []).length > 0 && (
              <div ref={gridRef} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(items || []).map((item) => (
                  <DishCard key={item._id} item={item} onOpenDetail={setModalItem} />
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Sticky Live Cart/Tracker (Desktop) */}
          <aside className="hidden lg:block sticky top-24">
            {activeOrder || activeOrderId ? (
              <LiveTracker
                orderId={activeOrderId}
                orderToken={activeOrderToken}
                initialOrder={activeOrder}
                onOrderMore={handleOrderMore}
              />
            ) : (
              <div className="p-6 rounded-3xl bg-[#f6f8f5] text-[#071a12] border border-white/20 text-center shadow-xl">
                <span className="text-3xl block mb-2" aria-hidden="true">
                  🧾
                </span>
                <h3 className="text-base font-extrabold mb-1">
                  {t('yourOrder')} · {t('table')} {table}
                </h3>
                <p className="text-xs text-[#071a12]/70 mb-4">
                  {cartCount > 0 ? `${cartCount} ${t('itemsInCart')} · ₹${total}` : t('cartEmpty')}
                </p>
                <button
                  type="button"
                  onClick={() => setCartOpen(true)}
                  className="w-full min-h-[44px] rounded-full bg-[#071a12] text-white font-extrabold text-xs shadow-md hover:bg-[#0d281e] transition"
                >
                  {cartCount > 0 ? `${t('reviewCheckout')} (${cartCount})` : t('openCart')}
                </button>
              </div>
            )}
          </aside>
        </div>

        {/* Customer Legal & Trust Footer */}
        <footer className="cafe-glass cafe-footer mt-16 rounded-[28px] border-t border-white/10 pt-8 pb-24 lg:pb-12 text-center text-xs text-white/60 space-y-4">
          <div className="flex flex-wrap justify-center items-center gap-6 text-white/80 font-medium">
            <Link to="/privacy" className="hover:text-mintGreen transition">
              Privacy Policy
            </Link>
            <span className="text-white/20">•</span>
            <Link to="/terms" className="hover:text-mintGreen transition">
              Terms of Service
            </Link>
            <span className="text-white/20">•</span>
            <Link to="/refunds" className="hover:text-mintGreen transition">
              Refund & Cancellation
            </Link>
          </div>
          <div className="space-y-1">
            <p className="font-semibold text-white/85">Café Emerald — Artisanal Coffee & Gourmet Bakery</p>
            <p>GST Registered Food Services • SAC Code: 996331</p>
            <p>MG Road, Pune, Maharashtra 411001 • Contact: +91 98765 43210</p>
            <p className="text-[10px] text-white/45 pt-2">
              Secure digital payments processed via Razorpay (UPI, Cards & NetBanking)
            </p>
          </div>
        </footer>
      </main>

      {/* Floating Mobile Cart Bar */}
      {cartCount > 0 && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 p-4 bg-gradient-to-t from-[#071a12] via-[#071a12]/95 to-transparent z-40">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="w-full min-h-[48px] rounded-full bg-[#f6f8f5] text-[#071a12] font-extrabold text-sm flex items-center justify-between px-6 shadow-2xl active:scale-[0.98] transition"
          >
            <span>
              {cartCount} {t('itemsInCart')} · ₹{total}
            </span>
            <span className="flex items-center gap-1">
              {t('viewCart')} <ShoppingBag className="w-4 h-4" />
            </span>
          </button>
        </div>
      )}

      {/* Detail Modal */}
      {modalItem && <DetailModal item={modalItem} onClose={() => setModalItem(null)} />}

      {/* Slide-over Cart */}
      <CartDrawer
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        onOrderPlaced={handleOrderPlaced}
        onInvalidQr={() => setInvalidQr(true)}
      />

      {cartCount > 0 && !cartOpen && (
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="lg:hidden fixed bottom-4 left-4 right-4 z-40 min-h-[54px] rounded-full bg-mintGreen text-[#071a12] px-5 flex items-center justify-between font-extrabold text-sm shadow-[0_12px_35px_rgba(56,211,159,0.3)]"
        >
          <span>{cartCount} {cartCount === 1 ? 'item' : 'items'} · ₹{total}</span>
          <span>View cart →</span>
        </button>
      )}
    </div>
  );
}
