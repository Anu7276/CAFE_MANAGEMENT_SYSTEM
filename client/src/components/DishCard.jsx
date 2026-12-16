import React, { useState, useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { Heart, ShoppingBag, Plus, Minus } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useI18n } from '../context/I18nContext';
import { getOptimizedImageUrl } from '../utils/imageTransform';
import { prefersReducedMotion } from '../hooks/useLenisGsap';

gsap.registerPlugin(useGSAP);

export default function DishCard({ item, onOpenDetail }) {
  const { addToCart } = useCart();
  const { t } = useI18n();
  const [qty, setQty] = useState(1);
  const [isLiked, setIsLiked] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const cardRef = useRef(null);
  const addBtnRef = useRef(null);

  const { contextSafe } = useGSAP({ scope: cardRef });

  const handleAdd = contextSafe((e) => {
    e.stopPropagation();
    addToCart(item, '', qty);
    setQty(1);
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 900);

    if (!prefersReducedMotion() && addBtnRef.current) {
      gsap.fromTo(
        addBtnRef.current,
        { scale: 0.92 },
        { scale: 1, duration: 0.3, ease: 'back.out(2)' }
      );
    }
  });

  const optimizedSrc = getOptimizedImageUrl(item.image, 480);

  return (
    <article
      ref={cardRef}
      onClick={() => onOpenDetail(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenDetail(item);
        }
      }}
      tabIndex={0}
      role="button"
      aria-label={`${item.name}, ₹${item.price}`}
      className="dish-card relative w-full min-h-[158px] md:h-[300px] rounded-[20px] md:rounded-[26px] overflow-hidden bg-[#06160f] border border-white/10 shadow-[0_16px_36px_rgba(0,0,0,0.35)] flex flex-col justify-between cursor-pointer group select-none transition-all duration-300 hover:-translate-y-1 hover:border-mintGreen/30 hover:shadow-[0_22px_45px_rgba(0,0,0,0.45)]"
    >
      {/* Fallback Emoji Background */}
      <div className="absolute left-0 top-0 bottom-0 w-[38%] md:inset-0 md:w-full bg-gradient-to-br from-[#173b2b] via-[#091f16] to-[#04110b] flex flex-col items-center justify-center text-5xl select-none z-0">
        <span aria-hidden="true">{item.emoji || '🍽️'}</span>
      </div>

      {!imgError && optimizedSrc && (
        <img
          src={optimizedSrc}
          alt={item.name}
          loading="lazy"
          sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
          onError={() => setImgError(true)}
          className="absolute left-0 top-0 bottom-0 w-[38%] h-full md:inset-0 md:w-full object-cover object-[center_25%] transition-transform duration-500 group-hover:scale-105 z-0"
        />
      )}

      <div aria-hidden="true" className="absolute inset-0 z-[1] bg-[radial-gradient(circle_at_75%_18%,rgba(56,211,159,.18),transparent_24%),linear-gradient(180deg,transparent_42%,rgba(4,17,12,.78)_100%)] opacity-80 transition-opacity duration-300 group-hover:opacity-100" />

      {/* Floating Top Header */}
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between p-2.5 md:p-3">
        <div className="flex items-center gap-1.5">
          <div
            className={`w-5 h-5 rounded-[5px] bg-white/95 flex items-center justify-center border ${
              item.isVeg ? 'border-emerald-700' : 'border-rose-700'
            } shadow`}
            title={item.isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
          >
            <span className={`w-2 h-2 rounded-full ${item.isVeg ? 'bg-emerald-700' : 'bg-rose-700'}`} />
          </div>
          {item.sizes?.length > 0 && (
            <span className="bg-black/65 backdrop-blur-md text-[#e5fbf1] text-[10px] font-bold px-2 py-0.5 rounded-full border border-white/20">
              Options
            </span>
          )}
          <span className="hidden md:inline-flex items-center rounded-full bg-[#d7b477]/15 px-2 py-1 text-[9px] font-bold uppercase tracking-[.14em] text-[#f1d7a7]">
            House favourite
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label={isLiked ? `Remove ${item.name} from favorites` : `Save ${item.name} to favorites`}
            onClick={(e) => {
              e.stopPropagation();
              setIsLiked(!isLiked);
            }}
            className={`w-11 h-11 rounded-full bg-black/50 backdrop-blur-md border border-white/25 flex items-center justify-center text-xs transition hover:scale-105 shadow ${
              isLiked ? 'text-coralRed border-coralRed/50' : 'text-white'
            }`}
          >
            <Heart className={`w-4 h-4 ${isLiked ? 'fill-coralRed' : ''}`} />
          </button>
          <button
            type="button"
            aria-label={`View details for ${item.name}`}
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetail(item);
            }}
            className="w-11 h-11 rounded-full bg-black/50 backdrop-blur-md border border-white/25 flex items-center justify-center text-white text-xs transition hover:scale-105 shadow"
          >
            <ShoppingBag className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bottom Scrim */}
      <div className="relative z-10 ml-[38%] min-h-[158px] p-3 pt-10 bg-transparent flex flex-col md:absolute md:inset-x-0 md:bottom-0 md:ml-0 md:min-h-0 md:pt-9 md:pb-14 md:rounded-b-[22px] md:bg-gradient-to-t md:from-black/80 md:via-black/35 md:to-transparent">
        <div className="flex items-baseline justify-between gap-1.5 mb-1">
          <h3 className="text-[13px] md:text-[15px] font-bold text-white line-clamp-1 leading-tight group-hover:text-mintGreen transition">
            {item.name}
          </h3>
          <span className="text-[15px] font-extrabold text-[#d7b477] whitespace-nowrap">
            ₹{item.price}
          </span>
        </div>

        <p className="text-[10px] text-[#ebf8f0]/85 line-clamp-1 leading-tight mb-1 font-normal">
          {item.description}
        </p>

        {/* Action Controls: 44px accessible tap targets */}
        <div className="mt-auto pt-3 flex items-center justify-between gap-2 md:absolute md:left-3 md:right-3 md:bottom-3 md:z-20">
          <div
            onClick={(e) => e.stopPropagation()}
            className="h-11 px-1.5 bg-black/70 border border-white/20 rounded-full flex items-center gap-1"
          >
            <button
              type="button"
              aria-label={`Decrease quantity for ${item.name}`}
              onClick={() => setQty((q) => Math.max(1, q - 1))}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white hover:bg-white/20 active:scale-90"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="text-white text-xs font-bold min-w-[16px] text-center">{qty}</span>
            <button
              type="button"
              aria-label={`Increase quantity for ${item.name}`}
              onClick={() => setQty((q) => Math.min(20, q + 1))}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white hover:bg-white/20 active:scale-90"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            ref={addBtnRef}
            type="button"
            disabled={!item.isAvailable}
            onClick={handleAdd}
            className={`flex-1 h-10 md:h-11 rounded-full font-extrabold text-xs px-3 whitespace-nowrap transition active:scale-95 ${
              item.isAvailable
                ? justAdded
                  ? 'bg-mintGreen text-[#071a12]'
                  : 'bg-[#f6f8f5] text-[#071a12] hover:bg-mintGreen'
                : 'bg-white/10 text-white/50 cursor-not-allowed'
            }`}
          >
            {item.isAvailable ? (justAdded ? '✓ Added' : 'Add') : t('soldOut')}
          </button>
        </div>
      </div>
    </article>
  );
}
