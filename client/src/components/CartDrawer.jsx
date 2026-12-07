import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { X, Plus, Minus, ArrowRight, ShieldCheck, Banknote, Smartphone, CreditCard, Landmark, Wallet, AlertCircle } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useI18n } from '../context/I18nContext';
import { prefersReducedMotion } from '../hooks/useLenisGsap';
import api from '../api/client';

gsap.registerPlugin(useGSAP);

export default function CartDrawer({ isOpen, onClose, onOrderPlaced, onInvalidQr }) {
  const { cart, table, tableSig, updateQty, clearCart, subtotal, tax, total } = useCart();
  const { t } = useI18n();
  const [note, setNote] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('counter');
  const [onlinePaymentEnabled, setOnlinePaymentEnabled] = useState(true);
  const [enabledMethods, setEnabledMethods] = useState({
    counter: true,
    upi: true,
    card: true,
    netbanking: true,
    wallet: true
  });
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const drawerRef = useRef(null);

  useGSAP(
    () => {
      if (!isOpen || !drawerRef.current || prefersReducedMotion()) return;
      gsap.fromTo(
        drawerRef.current,
        { x: 80, opacity: 0.5 },
        { x: 0, opacity: 1, duration: 0.28, ease: 'power3.out' }
      );
    },
    { dependencies: [isOpen], scope: drawerRef }
  );

  useEffect(() => {
    api
      .get('/settings')
      .then((res) => {
        if (res.data?.data) {
          const s = res.data.data;
          const isEnabled = s.onlinePaymentEnabled !== false;
          setOnlinePaymentEnabled(isEnabled);
          if (s.enabledPaymentMethods) {
            setEnabledMethods({
              counter: s.enabledPaymentMethods.counter !== false,
              upi: s.enabledPaymentMethods.upi !== false,
              card: s.enabledPaymentMethods.card !== false,
              netbanking: s.enabledPaymentMethods.netbanking !== false,
              wallet: s.enabledPaymentMethods.wallet !== false
            });
          }
          if (!isEnabled) {
            setPaymentMethod('counter');
          }
        }
      })
      .catch(() => {});
  }, []);

  const handleCheckout = async () => {
    if (!cart.length || loading) return;
    setLoading(true);
    setErrorMsg('');

    try {
      const idempotencyKey = 'idemp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);

      const res = await api.post(
        '/orders',
        {
          table,
          tableSig,
          items: (cart || []).map((c) => ({
            itemId: c.id,
            name: c.name,
            size: c.size,
            qty: c.qty
          })),
          note,
          couponCode: couponCode.trim() || undefined,
          paymentMethod
        },
        {
          headers: {
            'Idempotency-Key': idempotencyKey,
            ...(tableSig ? { 'X-Table-Sig': tableSig } : {})
          }
        }
      );

      if (res.data.success) {
        try {
          localStorage.setItem('emerald_last_order_token', res.data.data.orderToken);
        } catch {}
        clearCart();
        onClose();
        onOrderPlaced(res.data.data);
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'Unable to place order right now. Please try again or ask staff.';
      if (err.response?.status === 403 && msg.toLowerCase().includes('table token')) {
        onClose();
        if (onInvalidQr) onInvalidQr();
        return;
      }
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const paymentOptions = [
    { id: 'counter', label: t('payCounter'), icon: Banknote, visible: enabledMethods.counter },
    { id: 'upi', label: t('payUpi'), icon: Smartphone, visible: onlinePaymentEnabled && enabledMethods.upi },
    { id: 'card', label: t('payCard'), icon: CreditCard, visible: onlinePaymentEnabled && enabledMethods.card },
    { id: 'netbanking', label: t('payNetbanking'), icon: Landmark, visible: onlinePaymentEnabled && enabledMethods.netbanking },
    { id: 'wallet', label: t('payWallet'), icon: Wallet, visible: onlinePaymentEnabled && enabledMethods.wallet }
  ].filter((o) => o.visible);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex justify-end bg-black/75 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={t('yourOrder')}
    >
      <div
        ref={drawerRef}
        className="w-full max-w-[440px] bg-[#0c241b] border-l border-white/10 h-full flex flex-col justify-between shadow-2xl p-6"
      >
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex items-center justify-between pb-4 border-b border-white/10">
            <div>
              <h2 className="text-xl font-extrabold text-white">{t('yourOrder')}</h2>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-xs text-mintGreen font-semibold">
                  {t('table')} {table}
                </span>
                {tableSig && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emeraldDark/80 text-mintGreen border border-mintGreen/30">
                    <ShieldCheck className="w-3 h-3" /> Verified QR
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close cart drawer"
              className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center text-white hover:bg-white/20 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mt-3 p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Cart Items List with data-lenis-prevent */}
          <div
            data-lenis-prevent
            className="mt-4 flex flex-col gap-3 flex-1 overflow-y-auto pr-1"
          >
            {!(cart && cart.length) ? (
              <div className="text-center py-10 text-white/60 text-sm">{t('cartEmpty')}</div>
            ) : (
              (cart || []).map((item, idx) => (
                <div
                  key={`${item.id}-${item.size}`}
                  className="flex items-center justify-between p-3 rounded-2xl bg-black/30 border border-white/10"
                >
                  {item.image ? (
                    <img
                      src={item.image}
                      alt={item.name}
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="w-12 h-12 rounded-xl object-cover"
                    />
                  ) : null}
                  <div className="flex-1 ml-3 min-w-0">
                    <h4 className="text-sm font-bold text-white truncate">{item.name}</h4>
                    <span className="text-[11px] text-white/70 block">
                      {item.size ? `${item.size} · ` : ''}₹{item.price} each
                    </span>
                  </div>

                  <div className="flex items-center gap-1 bg-black/40 rounded-full px-1.5 py-1 border border-white/10">
                    <button
                      type="button"
                      aria-label={`Decrease ${item.name} quantity`}
                      onClick={() => updateQty(idx, -1)}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white hover:text-coralRed"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-xs font-bold text-white min-w-[16px] text-center">{item.qty}</span>
                    <button
                      type="button"
                      aria-label={`Increase ${item.name} quantity`}
                      onClick={() => updateQty(idx, 1)}
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white hover:text-mintGreen"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Note, Coupon & Payment Method */}
          {cart.length > 0 && (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor="barista-note" className="text-[11px] font-bold text-white/70 uppercase tracking-wider block mb-1">
                    {t('specialNote')}
                  </label>
                  <input
                    id="barista-note"
                    type="text"
                    placeholder="Oat milk, less sugar..."
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={300}
                    className="w-full h-11 bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white placeholder-white/40 focus:outline-none focus:border-mintGreen"
                  />
                </div>
                <div>
                  <label htmlFor="coupon-code" className="text-[11px] font-bold text-white/70 uppercase tracking-wider block mb-1">
                    Promo Code
                  </label>
                  <input
                    id="coupon-code"
                    type="text"
                    placeholder={t('couponPlaceholder')}
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    maxLength={40}
                    className="w-full h-11 bg-black/40 border border-white/15 rounded-xl px-3 text-xs text-white placeholder-white/40 focus:outline-none focus:border-mintGreen uppercase"
                  />
                </div>
              </div>

              <div>
                <span className="text-[11px] font-bold text-white/70 uppercase tracking-wider block mb-1.5">
                  Payment Option
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {paymentOptions.map((opt) => {
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPaymentMethod(opt.id)}
                        className={`min-h-[44px] py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                          paymentMethod === opt.id
                            ? 'border-mintGreen bg-mintGreen/15 text-mintGreen shadow-sm shadow-mintGreen/10'
                            : 'border-white/15 bg-black/25 text-white/80 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer & Checkout */}
        <div className="pt-4 mt-3 border-t border-white/10">
          <div className="space-y-1 mb-3 text-xs">
            <div className="flex justify-between text-white/70">
              <span>{t('subtotal')}</span>
              <span>₹{subtotal}</span>
            </div>
            <div className="flex justify-between text-white/70">
              <span>{t('gstTax')}</span>
              <span>₹{tax}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-white pt-1 border-t border-white/10">
              <span>{t('totalPayable')}</span>
              <span className="text-mintGreen text-base">₹{total}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={!cart.length || loading}
            onClick={handleCheckout}
            className={`w-full h-12 rounded-full font-bold flex items-center justify-center gap-2 transition ${
              cart.length && !loading
                ? 'bg-mintGreen text-[#071a12] hover:bg-[#88e7bd] shadow-lg shadow-mintGreen/20'
                : 'bg-white/10 text-white/40 cursor-not-allowed'
            }`}
          >
            {loading ? (
              <span>Securing & Placing Order...</span>
            ) : (
              <>
                <span>
                  {t('placeOrder')} · ₹{total}
                </span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
