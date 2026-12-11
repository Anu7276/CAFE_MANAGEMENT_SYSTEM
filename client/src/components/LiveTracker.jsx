import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import {
  CheckCircle2,
  Clock,
  Utensils,
  Smile,
  ShieldCheck,
  QrCode,
  Download,
  XCircle,
  AlertCircle
} from 'lucide-react';
import { useSocketState } from '../context/SocketContext';
import { useI18n } from '../context/I18nContext';
import { prefersReducedMotion } from '../hooks/useLenisGsap';
import api from '../api/client';

gsap.registerPlugin(useGSAP);

const formatPrice = (val) => {
  const num = Number(val || 0);
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
};

export default function LiveTracker({ orderId, orderToken, initialOrder, onOrderMore }) {
  const { socket, isConnected, onReconnect } = useSocketState();
  const { t } = useI18n();
  const [order, setOrder] = useState(initialOrder || null);
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [upiModal, setUpiModal] = useState(false);
  const [paymentData, setPaymentData] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const trackerRef = useRef(null);
  const progressLineRef = useRef(null);
  const token = orderToken || initialOrder?.orderToken || orderId;

  const steps = [
    { key: 'new', label: t('orderReceived'), desc: t('orderReceivedDesc'), icon: CheckCircle2 },
    { key: 'preparing', label: t('orderPreparing'), desc: t('orderPreparingDesc'), icon: Utensils },
    { key: 'ready', label: t('orderReady'), desc: t('orderReadyDesc'), icon: Clock },
    { key: 'served', label: t('orderServed'), desc: t('orderServedDesc'), icon: Smile }
  ];

  const fetchOrder = async () => {
    try {
      if (orderToken) {
        const res = await api.get(`/orders/track/${orderToken}`);
        setOrder(res.data.data);
      } else if (orderId) {
        const res = await api.get(`/orders/${orderId}`);
        setOrder(res.data.data);
      }
    } catch (err) {
      console.error('Failed to load order status:', err);
    }
  };

  useEffect(() => {
    if (token && !order) {
      fetchOrder();
    }
  }, [token]);

  useEffect(() => {
    if (!onReconnect) return;
    return onReconnect(() => {
      fetchOrder();
    });
  }, [onReconnect, token]);

  useEffect(() => {
    if (isConnected || !token) return;
    if (order && ['served', 'rejected', 'failed', 'refunded'].includes(order.status)) return;

    const interval = setInterval(() => {
      fetchOrder();
    }, 8000);
    return () => clearInterval(interval);
  }, [isConnected, token, order?.status]);

  useEffect(() => {
    if (!socket || !token) return;
    socket.emit('join:order', token);

    const handleStatusUpdate = (payload) => {
      if (payload.orderToken === token || payload._id === orderId) {
        setOrder((prev) => ({
          ...prev,
          status: payload.status,
          statusHistory: payload.statusHistory || prev?.statusHistory,
          paymentStatus: payload.paymentStatus || prev?.paymentStatus,
          paymentMethod: payload.paymentMethod || prev?.paymentMethod,
          updatedAt: payload.updatedAt
        }));
      }
    };

    const handleRefundUpdate = (updatedOrder) => {
      if (updatedOrder.orderToken === token || updatedOrder._id === orderId) {
        setOrder(updatedOrder);
      }
    };

    socket.on('order:status', handleStatusUpdate);
    socket.on('order:refunded', handleRefundUpdate);

    return () => {
      socket.off('order:status', handleStatusUpdate);
      socket.off('order:refunded', handleRefundUpdate);
    };
  }, [socket, token, orderId]);

  const currentStepIndex = steps.findIndex((s) => s.key === order?.status);
  const estimatedMinutes = currentStepIndex < 0 ? 20 : Math.max(0, (steps.length - currentStepIndex - 1) * 8);

  useGSAP(
    () => {
      if (!progressLineRef.current) return;
      const pct = currentStepIndex < 0 ? 0 : Math.min(100, ((currentStepIndex + 1) / steps.length) * 100);
      if (prefersReducedMotion()) {
        gsap.set(progressLineRef.current, { height: `${pct}%` });
      } else {
        gsap.to(progressLineRef.current, { height: `${pct}%`, duration: 0.45, ease: 'power2.out' });
      }
    },
    { dependencies: [currentStepIndex], scope: trackerRef }
  );

  const handleStartUpiPayment = async () => {
    setPaying(true);
    setErrorMsg('');
    try {
      const res = await api.post('/payments/razorpay/create-order', {
        orderToken: order.orderToken,
        orderId: order._id,
        method: order.paymentMethod && order.paymentMethod !== 'counter' ? order.paymentMethod : 'upi'
      });

      if (res.data.success) {
        setPaymentData(res.data.data);
        setUpiModal(true);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Failed to initiate payment checkout');
    } finally {
      setPaying(false);
    }
  };

  const handleConfirmUpiPaid = async () => {
    setErrorMsg('');
    try {
      const verifyRes = await api.post('/payments/razorpay/verify', {
        razorpayOrderId: paymentData.razorpayOrderId,
        razorpayPaymentId: 'pay_' + Date.now(),
        razorpaySignature: 'sim_verified_sig',
        orderToken: order.orderToken
      });

      if (verifyRes.data.success) {
        setOrder((prev) => ({
          ...prev,
          status: verifyRes.data.data?.status || prev.status,
          paymentStatus: 'paid',
          paymentMethod: verifyRes.data.data?.paymentMethod || 'upi'
        }));
        setUpiModal(false);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Payment confirmation failed');
    }
  };

  const handleCancelOrder = async () => {
    if (!order?._id || !order?.orderToken || cancelling) return;
    setCancelling(true);
    setErrorMsg('');
    try {
      const res = await api.post(`/orders/${order._id}/cancel`, {
        orderToken: order.orderToken,
        reason: 'Customer cancelled from tracker'
      });
      if (res.data.success) {
        setOrder(res.data.data);
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Could not cancel order.');
    } finally {
      setCancelling(false);
    }
  };

  if (!order) {
    return (
      <div className="w-full max-w-[440px] mx-auto p-6 bg-[#0c241b] rounded-3xl border border-white/10 space-y-4 animate-pulse">
        <div className="h-6 bg-white/10 rounded w-1/2" />
        <div className="h-4 bg-white/10 rounded w-1/3" />
        <div className="h-28 bg-white/5 rounded-2xl" />
      </div>
    );
  }

  const apiBase = api.defaults.baseURL || '/api';
  const invoicePdfUrl = `${apiBase}/orders/track/${order.orderToken}/invoice.pdf`;
  const creditNotePdfUrl = `${apiBase}/orders/track/${order.orderToken}/credit-note.pdf`;
  const canCancel = ['payment_pending', 'new'].includes(order.status) && order.paymentStatus !== 'paid';

  return (
    <section
      ref={trackerRef}
      aria-label={t('liveStatus')}
      className="w-full max-w-[440px] mx-auto p-6 bg-[#0c241b] rounded-3xl border border-white/10 shadow-2xl"
    >
      <div className="flex items-center justify-between pb-4 border-b border-white/10 mb-6">
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-extrabold text-mintGreen tracking-wider uppercase block">
              {t('liveStatus')}
            </span>
            <ShieldCheck className="w-3.5 h-3.5 text-mintGreen" />
          </div>
          <h2 className="text-xl font-extrabold text-white">Order #{order.orderNumber}</h2>
        </div>
        <span className="px-3 py-1 bg-white/10 text-white rounded-full text-xs font-bold">
          {t('table')} {order.table}
        </span>
      </div>

      {/* Live region for screen readers */}
      <div aria-live="polite" className="sr-only">
        Order #{order.orderNumber} status is now {order.status}. Payment status: {order.paymentStatus}.
      </div>

      <div className="mb-6 rounded-2xl bg-white/5 border border-white/10 p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold text-white">Order progress</span>
          <span className="text-[11px] text-mintGreen font-semibold">
            {estimatedMinutes > 0 ? `Estimated ${estimatedMinutes} min` : 'Ready to serve'}
          </span>
        </div>
        <div className="flex items-center gap-1" aria-label="Order progress steps">
          {steps.map((step, idx) => (
            <React.Fragment key={step.key}>
              <div className={`h-2.5 w-2.5 rounded-full shrink-0 ${currentStepIndex >= idx ? 'bg-mintGreen' : 'bg-white/20'}`} />
              {idx < steps.length - 1 && <div className={`h-1 flex-1 rounded-full ${currentStepIndex > idx ? 'bg-mintGreen' : 'bg-white/10'}`} />}
            </React.Fragment>
          ))}
        </div>
        <div className="flex justify-between mt-2 text-[9px] text-white/55">
          {steps.map((step) => <span key={step.key}>{step.label}</span>)}
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Step Tracker Timeline with GSAP progress line */}
      <div className="space-y-6 relative before:absolute before:left-4 before:top-3 before:bottom-3 before:w-0.5 before:bg-white/15">
        <div
          ref={progressLineRef}
          className="absolute left-4 top-3 w-0.5 bg-mintGreen transition-none"
          style={{ height: '0%' }}
        />
        {steps.map((step, idx) => {
          const isDone = currentStepIndex >= idx;
          const isCurrent = currentStepIndex === idx;
          const Icon = step.icon;

          return (
            <div key={step.key} className="relative flex items-start gap-4">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center z-10 transition ${
                  isDone
                    ? 'bg-mintGreen text-[#071a12] ring-4 ring-mintGreen/20'
                    : 'bg-black/60 text-white/50 border border-white/20'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="flex-1">
                <h3 className={`text-sm font-bold ${isCurrent ? 'text-mintGreen' : isDone ? 'text-white' : 'text-white/50'}`}>
                  {step.label}
                </h3>
                <p className="text-xs text-white/70">{step.desc}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* GST Invoice Breakdown */}
      {order.items && order.items.length > 0 && (
        <div className="mt-6 pt-4 border-t border-white/10">
          <div className="flex justify-between items-center mb-2">
            <span className="text-[11px] font-bold text-white/60 uppercase tracking-wider">GST Tax Invoice</span>
            <span className="text-[10px] text-mintGreen font-semibold">SAC 996331</span>
          </div>

          <div className="space-y-1.5 text-xs text-white/85 mb-3">
            {(order.items || []).map((item, idx) => (
              <div key={idx} className="flex justify-between items-center">
                <span>
                  {item.qty}x {item.name} {item.size ? `(${item.size})` : ''}
                </span>
                <span className="font-semibold text-white">₹{item.price * item.qty}</span>
              </div>
            ))}
          </div>

          <div className="space-y-1 pt-2 border-t border-white/10 text-[11px] text-white/70">
            <div className="flex justify-between">
              <span>Item Subtotal</span>
              <span>₹{order.subtotal}</span>
            </div>
            {Number(order.discount) > 0 && (
              <div className="flex justify-between text-mintGreen">
                <span>Discount ({order.couponCode || 'PROMO'})</span>
                <span>-₹{order.discount}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>CGST (2.5%)</span>
              <span>₹{order.cgst || Math.round(order.tax / 2)}</span>
            </div>
            <div className="flex justify-between">
              <span>SGST (2.5%)</span>
              <span>₹{order.sgst || Math.round(order.tax / 2)}</span>
            </div>
            <div className="flex justify-between font-bold text-white text-xs pt-1 border-t border-white/10">
              <span>Grand Total</span>
              <span className="text-mintGreen text-sm">₹{order.total}</span>
            </div>
          </div>

          {/* Payment & Invoice PDF Actions */}
          <div className="mt-4 pt-3 border-t border-white/10 space-y-2">
            {order.paymentStatus === 'paid' ? (
              <div className="flex items-center justify-between p-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-xs">
                <span className="font-bold text-emerald-200">
                  {t('paidSettled')} ({order.paymentMethod?.toUpperCase() || 'UPI'})
                </span>
                <span className="text-mintGreen font-bold">₹{formatPrice(order.total)}</span>
              </div>
            ) : (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={handleStartUpiPayment}
                  disabled={paying}
                  className="w-full min-h-[44px] rounded-2xl bg-mintGreen text-[#071a12] font-bold text-xs flex items-center justify-center gap-2 hover:bg-[#88e7bd] transition shadow-lg shadow-mintGreen/20 disabled:opacity-50"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{paying ? 'Connecting Gateway...' : `${t('payUpi')} (₹${formatPrice(order.total)})`}</span>
                </button>
                <div className="text-center text-[11px] text-white/60">{t('payCounter')}</div>
              </div>
            )}

            {order.paymentStatus === 'paid' && (
              <a
                href={invoicePdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] rounded-2xl bg-[#f6f8f5] text-[#071a12] font-bold text-xs flex items-center justify-center gap-2 hover:bg-mintGreen transition"
              >
                <Download className="w-4 h-4" />
                <span>{t('downloadInvoice')}</span>
              </a>
            )}

            {Number(order.refundedAmount) > 0 && (
              <a
                href={creditNotePdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] rounded-2xl bg-amber-100 text-[#071a12] font-bold text-xs flex items-center justify-center gap-2 hover:bg-amber-200 transition"
              >
                <Download className="w-4 h-4" />
                <span>{t('downloadCreditNote')}</span>
              </a>
            )}

            {canCancel && (
              <button
                type="button"
                onClick={handleCancelOrder}
                disabled={cancelling}
                className="w-full min-h-[44px] rounded-2xl border border-rose-400/40 text-rose-300 font-bold text-xs flex items-center justify-center gap-2 hover:bg-rose-500/10 transition"
              >
                <XCircle className="w-4 h-4" />
                <span>{cancelling ? 'Cancelling...' : t('cancelOrder')}</span>
              </button>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={onOrderMore}
        className="w-full mt-4 min-h-[44px] rounded-full border border-white/25 text-white text-xs font-bold hover:bg-white/10 transition"
      >
        {t('orderMore')}
      </button>

      {/* UPI Checkout Modal Portal */}
      {upiModal &&
        paymentData &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
            <div className="bg-[#0b241a] border border-white/20 rounded-3xl p-6 text-center w-full max-w-[340px] shadow-[0_20px_60px_rgba(0,0,0,0.8)] relative z-[10000]">
              <h3 className="text-base font-extrabold text-white mb-1">UPI Instant Checkout</h3>
              <p className="text-xs text-mintGreen font-semibold mb-4">
                Café Emerald {t('table')} {order.table}
              </p>

              <div className="bg-white p-4 rounded-2xl shadow-inner mb-4 inline-block">
                <div className="w-44 h-44 bg-gray-100 flex flex-col items-center justify-center border-2 border-dashed border-gray-300 rounded-xl p-2">
                  <span className="text-3xl mb-1" aria-hidden="true">
                    📱
                  </span>
                  <span className="text-[10px] font-bold text-gray-800 uppercase tracking-wider">UPI / GPay / Paytm</span>
                  <span className="text-[9px] text-gray-600 font-mono mt-1">emeraldcafe@upi</span>
                  <div className="mt-2 text-sm font-extrabold text-[#071a12]">₹{formatPrice(order.total)}</div>
                </div>
              </div>

              <div className="text-xs text-white/70 mb-4">
                Razorpay Order ID:{' '}
                <code className="font-mono text-[10px] text-mintGreen">{paymentData.razorpayOrderId.slice(0, 15)}...</code>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleConfirmUpiPaid}
                  className="flex-1 min-h-[44px] py-3 rounded-xl bg-mintGreen text-[#071a12] font-bold text-xs hover:bg-[#88e7bd] transition shadow-lg shadow-mintGreen/20 active:scale-95"
                >
                  Confirm Payment
                </button>
                <button
                  type="button"
                  onClick={() => setUpiModal(false)}
                  className="px-4 min-h-[44px] py-3 rounded-xl bg-white/10 text-white font-bold text-xs hover:bg-white/20 transition active:scale-95"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
}
