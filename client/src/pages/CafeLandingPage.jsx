import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, BellRing, Check, ChefHat, QrCode, ShieldCheck, Sparkles } from 'lucide-react';

const benefits = [
  { icon: QrCode, title: 'Branded QR ordering', copy: 'Turn every table into a beautiful, always-current digital menu.' },
  { icon: ChefHat, title: 'Calmer service', copy: 'Send clear orders straight to the team and reduce counter queues.' },
  { icon: BarChart3, title: 'Owner-level clarity', copy: 'See what sells, when it sells, and where your café can grow.' },
  { icon: BellRing, title: 'Better repeat visits', copy: 'Make reordering, loyalty, and customer favourites feel effortless.' },
];

export default function CafeLandingPage() {
  return (
    <main className="cafe-page min-h-screen text-white overflow-hidden">
      <nav className="max-w-6xl mx-auto px-5 md:px-8 py-5 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-3">
          <img src="/cafe-emerald-wordmark.svg" alt="Café Emerald" className="h-9 w-auto" />
          <span className="hidden sm:inline border-l border-white/15 pl-3 text-[10px] uppercase tracking-[.2em] text-white/50">For café owners</span>
        </Link>
        <Link to="/admin" className="text-xs font-bold text-white/70 hover:text-mintGreen transition">Open dashboard <ArrowRight className="inline w-3.5 h-3.5 ml-1" /></Link>
      </nav>

      <section className="max-w-6xl mx-auto px-5 md:px-8 pt-14 pb-20 md:pt-24 md:pb-28 grid lg:grid-cols-[1.05fr_.95fr] gap-12 items-center">
        <div>
          <div className="flex items-center gap-3 mb-6"><span className="cafe-kicker">Built for independent cafés</span><span className="cafe-rule w-14" /></div>
          <h1 className="text-5xl md:text-7xl font-extrabold tracking-[-.06em] leading-[.95] max-w-3xl">Make every table feel <span className="cafe-display text-mintGreen italic">looked after.</span></h1>
          <p className="mt-7 max-w-xl text-base md:text-lg leading-relaxed text-white/65">A beautiful QR ordering and café operations platform for owners who want a smoother service, happier teams, and a brand customers remember.</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link to="/t/1" className="inline-flex items-center gap-2 rounded-full bg-mintGreen px-5 py-3.5 text-sm font-extrabold text-[#071a12] hover:-translate-y-0.5 transition">See the customer experience <ArrowRight className="w-4 h-4" /></Link>
            <Link to="/admin" className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-5 py-3.5 text-sm font-bold text-white hover:bg-white/10 transition">Explore the dashboard</Link>
          </div>
          <div className="mt-8 flex items-center gap-5 text-[11px] text-white/50"><span><Check className="inline w-3.5 h-3.5 text-mintGreen mr-1" /> No hardware required</span><span><Check className="inline w-3.5 h-3.5 text-mintGreen mr-1" /> Launch in one afternoon</span></div>
        </div>

        <div className="relative rounded-[30px] border border-white/12 bg-[#0d281e]/80 p-4 shadow-[0_30px_90px_rgba(0,0,0,.35)] rotate-1">
          <div className="rounded-[23px] bg-[#f6f8f5] p-5 text-[#071a12] min-h-[360px]">
            <div className="flex items-center justify-between border-b border-[#071a12]/10 pb-4"><span className="text-xs font-extrabold">Owner overview</span><span className="rounded-full bg-[#dff8ed] px-2.5 py-1 text-[10px] font-bold text-emerald-800">Live today</span></div>
            <div className="grid grid-cols-2 gap-3 mt-5"><div className="rounded-2xl bg-[#e8f5ee] p-4"><p className="text-[10px] text-[#071a12]/55">Today’s sales</p><strong className="block mt-2 text-2xl">₹24,680</strong><span className="text-[10px] text-emerald-700">↑ 18.4% vs last week</span></div><div className="rounded-2xl bg-[#f3eadc] p-4"><p className="text-[10px] text-[#071a12]/55">Orders served</p><strong className="block mt-2 text-2xl">184</strong><span className="text-[10px] text-[#8f6c32]">Peak: 7–9 pm</span></div></div>
            <div className="mt-4 rounded-2xl bg-[#071a12] p-4 text-white"><div className="flex items-center justify-between"><span className="text-xs font-bold">Popular this week</span><BarChart3 className="w-4 h-4 text-mintGreen" /></div><div className="mt-4 space-y-3 text-[11px]"><div><div className="flex justify-between mb-1"><span>Cold brew</span><span>82 orders</span></div><div className="h-1.5 rounded-full bg-white/10"><div className="h-full w-[82%] rounded-full bg-mintGreen" /></div></div><div><div className="flex justify-between mb-1"><span>Truffle toast</span><span>61 orders</span></div><div className="h-1.5 rounded-full bg-white/10"><div className="h-full w-[61%] rounded-full bg-[#d7b477]" /></div></div></div></div>
          </div>
          <div className="absolute -bottom-5 -left-5 rounded-2xl border border-mintGreen/20 bg-[#123526] px-4 py-3 shadow-xl"><Sparkles className="inline w-4 h-4 text-mintGreen mr-2" /><span className="text-xs font-bold">Designed for hospitality</span></div>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-5 md:px-8 pb-24"><div className="cafe-rule mb-10" /><div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">{benefits.map(({ icon: Icon, title, copy }) => <article key={title} className="rounded-3xl border border-white/10 bg-white/[.04] p-5"><Icon className="w-5 h-5 text-mintGreen mb-8" /><h2 className="font-bold text-sm">{title}</h2><p className="mt-2 text-xs leading-relaxed text-white/55">{copy}</p></article>)}</div></section>

      <footer className="border-t border-white/10 py-8 text-center text-xs text-white/45"><ShieldCheck className="inline w-4 h-4 mr-1 text-mintGreen" /> Built for independent cafés with 1–5 locations.</footer>
    </main>
  );
}
