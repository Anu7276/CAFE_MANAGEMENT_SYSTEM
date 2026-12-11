import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Heart, ShoppingBag, Plus, Minus, Coffee, Star } from 'lucide-react';
import { useCart } from '../context/CartContext';

export default function DetailModal({ item, onClose }) {
  const { addToCart, cartCount, total } = useCart();
  const [selectedSize, setSelectedSize] = useState(item.sizes?.[0]?.name || '');
  const [qty, setQty] = useState(1);
  const [liked, setLiked] = useState(false);
  const [imgError, setImgError] = useState(false);

  const sizeExtra = item.sizes?.find((s) => s.name === selectedSize)?.extra || 0;
  const currentTotal = (item.price + sizeExtra) * qty;
  const rating = Number(item.rating || item.averageRating || 4.8).toFixed(1);
  const reviewCount = item.reviewCount || item.reviews || 24;

  const handleAdd = () => {
    addToCart(item, selectedSize, qty);
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/85 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.95 }}
          className="relative w-full max-w-[380px] max-h-[92vh] overflow-y-auto rounded-[28px] bg-[#f6f8f5] text-[#17231f] shadow-[0_20px_60px_rgba(0,0,0,0.8)] flex flex-col"
        >
          {/* Hero Image or Fallback */}
          <div className="relative h-[220px] w-full bg-gradient-to-br from-[#e9ecec] via-[#f7f8f7] to-[#dbe1e0] flex items-center justify-center">
            <span className="text-6xl select-none">{item.emoji || '🍽️'}</span>
            {!imgError && item.image && (
              <img
                src={item.image}
                alt=""
                onError={() => setImgError(true)}
                className="absolute inset-0 w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-black/10 pointer-events-none" />

            {/* Top Close & Heart */}
            <div className="absolute top-3 inset-x-3 flex items-center justify-between">
              <button
                onClick={onClose}
                className="w-9 h-9 rounded-xl bg-white/80 backdrop-blur-md border border-black/5 text-[#17231f] flex items-center justify-center shadow"
              >
                <X className="w-4 h-4" />
              </button>
              <button
                onClick={() => setLiked(!liked)}
                className={`w-9 h-9 rounded-xl bg-white/80 backdrop-blur-md border border-black/5 flex items-center justify-center shadow ${
                  liked ? 'text-coralRed' : 'text-white'
                }`}
              >
                <Heart className={`w-4 h-4 ${liked ? 'fill-coralRed' : ''}`} />
              </button>
            </div>
          </div>

          {/* Details Body */}
          <div className="p-5 flex flex-col gap-4">
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-xl font-extrabold text-[#17231f]">{item.name}</h2>
                <span className="text-xl font-extrabold text-coralRed">₹{item.price + sizeExtra}</span>
              </div>
              <p className="text-xs text-[#17231f]/65 mt-1 leading-relaxed">{item.description}</p>
              <div className="flex items-center gap-2 mt-3" aria-label={`${rating} out of 5 stars from ${reviewCount} reviews`}>
                <div className="flex items-center gap-0.5 text-amber-500">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <Star key={star} className="w-3.5 h-3.5 fill-current" />
                  ))}
                </div>
                <span className="text-xs font-bold text-[#17231f]">{rating}</span>
                <span className="text-[11px] text-[#17231f]/50">({reviewCount} reviews)</span>
              </div>
            </div>

            {cartCount > 0 && (
              <div className="flex items-center justify-between rounded-2xl bg-[#e6f7ef] border border-[#b5e8d1] px-3 py-2.5 text-xs">
                <span className="text-[#17231f]/75">Current order · {cartCount} {cartCount === 1 ? 'item' : 'items'}</span>
                <span className="font-extrabold text-[#168b65]">₹{total}</span>
              </div>
            )}

            <div className="grid grid-cols-4 gap-2">
              {[
                ['Energy', item.calories || '210 kcal', '#ff6844'],
                ['Protein', item.protein || '14.6 g', '#ffbd43'],
                ['Fats', item.fats || '22.4 g', '#7651d5'],
                ['Carbs', item.carbs || '16.5 g', '#83b56d']
              ].map(([label, value, color]) => (
                <div key={label} className="rounded-lg p-2 text-white min-h-[64px]" style={{ backgroundColor: color }}>
                  <span className="block text-[9px] opacity-85">{label}</span>
                  <span className="block text-[11px] font-bold mt-1">{value}</span>
                </div>
              ))}
            </div>

            {/* Size Options (Tall, Grande, Venti) */}
            {item.sizes?.length > 0 && (
              <div>
                <span className="text-[11px] font-bold text-[#17231f]/60 uppercase tracking-wider block mb-2">
                  Size Options
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(item.sizes || []).map((s) => (
                    <button
                      key={s.name}
                      onClick={() => setSelectedSize(s.name)}
                      className={`p-2.5 rounded-2xl flex flex-col items-center justify-center border transition ${
                        selectedSize === s.name
                          ? 'bg-white text-emeraldDark border-white shadow-lg'
                          : 'bg-black/40 text-white border-white/15 hover:border-white/30'
                      }`}
                    >
                      <Coffee className="w-4 h-4 mb-1" />
                      <span className="text-xs font-bold">{s.name}</span>
                      {s.extra > 0 && <span className="text-[10px] opacity-75">+₹{s.extra}</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Stepper & Confirm Add Button */}
            <div className="flex items-center gap-3 mt-2">
              <div className="h-12 px-3 bg-[#eef1f3] rounded-lg flex items-center gap-3">
                <button
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="text-[#17231f] hover:text-[#38b890]"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="text-sm font-bold text-[#17231f] min-w-[16px] text-center">{qty}</span>
                <button
                  onClick={() => setQty((q) => q + 1)}
                  className="text-[#17231f] hover:text-[#38b890]"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                onClick={handleAdd}
                className="flex-1 h-12 rounded-lg bg-[#1d2530] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg hover:bg-[#2d3745] active:scale-[0.98] transition"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Add to Order · ₹{currentTotal}</span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
}

