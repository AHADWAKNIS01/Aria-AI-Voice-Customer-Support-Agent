import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ShoppingBag,
  Menu,
  X,
  ArrowRight,
  Star,
  Sparkles,
  CheckCircle2,
  Plus,
  Minus,
  Trash2,
  Truck,
  Droplets,
  Moon,
  Wind,
  ChevronRight,
  AudioLines,
  PhoneCall
} from 'lucide-react';
import heroProductImg from '../assets/hero-product.jpg';
import { CATALOG_PRODUCTS, INITIAL_ORDERS } from '../data/catalog.js';

const STORAGE_CART_KEY = 'aura_skincare_bag_v1';
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const PRODUCTS = CATALOG_PRODUCTS;

const CATEGORIES = ['All', 'Serums', 'Sun Care', 'Cleansers', 'Moisturizers', 'Sets'];

const VOICE_SCENARIOS = [
  {
    id: 'status',
    label: 'Order Status',
    user: 'Where is my Vitamin C Serum order ORD-101?',
    aria: "Hello! Welcome to Aura Skincare. I'm Aria. Your order ORD-101 (Vitamin C Serum 30ml) is Out for Delivery and expected by 6 PM today."
  },
  {
    id: 'delivery',
    label: 'Fast Delivery',
    user: 'Can I track my Skincare Gift Box order ORD-105?',
    aria: 'Of course! Order ORD-105 has Shipped via Delhivery (DL-441506) and is expected in 2 days.'
  },
  {
    id: 'cancel',
    label: 'Easy Cancel',
    user: 'Please cancel ORD-103 before it ships.',
    aria: "I checked ORD-103 (Green Tea Face Wash + Toner) and it is in Processing, so it is eligible for free cancellation. Shall I cancel it now?"
  }
];

const RITUAL_STEPS = [
  { num: '01', title: 'Mist & Balance', desc: 'Micro-fine electrolytes rebalance skin pH and prep receptors for deeper serum absorption.', icon: Wind, accent: 'text-indigo-300 border-indigo-400/30 bg-indigo-500/15' },
  { num: '02', title: 'Infuse & Glow', desc: 'Bio-fermented hyaluronic layers flood the dermis with weightless, light-reflecting hydration.', icon: Droplets, accent: 'text-purple-300 border-purple-400/30 bg-purple-500/15' },
  { num: '03', title: 'Lock & Restore', desc: 'Ceramide lipids and bakuchiol seal actives overnight so you wake to calm, glass-like radiance.', icon: Moon, accent: 'text-teal-300 border-teal-400/30 bg-teal-500/15' }
];

const REVIEWS = [
  { name: 'Ananya Deshmukh', role: 'Mumbai · Verified Buyer', quote: 'Vitamin C Serum completely transformed my skin brightness in ten days. Plus, asking Aria about my delivery took literally seconds.' },
  { name: 'Rohan Kulkarni', role: 'Bengaluru · Verified Buyer', quote: 'The Night Repair Cream feels weightless even in humid weather. Clean ingredients, and zero hold-time support.' },
  { name: 'Meera Nair', role: 'Pune · Verified Buyer', quote: 'I cancelled a duplicate order by voice at midnight through Aria and got my confirmation right away. Effortless experience.' }
];

const formatINR = (num) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(num);

const ProductBottleArt = ({ shape = 'dropper', accent = 'violet', size = 'md' }) => {
  const palettes = {
    violet: { c1: '#9333EA', c2: '#C084FC', c3: '#2DD4BF', glow: 'rgba(147,51,234,0.42)' },
    teal: { c1: '#0D9488', c2: '#2DD4BF', c3: '#818CF8', glow: 'rgba(45,212,191,0.38)' },
    indigo: { c1: '#4F46E5', c2: '#818CF8', c3: '#C084FC', glow: 'rgba(99,102,241,0.4)' },
    lavender: { c1: '#7E22CE', c2: '#D8B4FE', c3: '#6366F1', glow: 'rgba(192,132,252,0.4)' }
  };
  const p = palettes[accent] || palettes.violet;
  const uid = `b-${shape}-${accent}-${size}`;
  const hCls = size === 'sm' ? 'h-16' : 'h-[195px]';

  return (
    <div className={`relative w-full ${hCls} flex items-center justify-center select-none`}>
      <div className="absolute inset-x-8 bottom-3 h-8 rounded-full blur-2xl opacity-70" style={{ background: p.glow }} />
      <svg viewBox="0 0 220 280" className="h-full w-auto max-w-full drop-shadow-[0_18px_28px_rgba(0,0,0,0.65)]" fill="none">
        <defs>
          <linearGradient id={`${uid}-g`} x1="65" y1="70" x2="155" y2="250" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="rgba(255,255,255,0.22)" />
            <stop offset="35%" stopColor="rgba(18,20,30,0.92)" />
            <stop offset="100%" stopColor="rgba(10,12,20,0.96)" />
          </linearGradient>
          <linearGradient id={`${uid}-l`} x1="70" y1="120" x2="150" y2="245" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={p.c2} stopOpacity="0.82" />
            <stop offset="55%" stopColor={p.c1} stopOpacity="0.68" />
            <stop offset="100%" stopColor={p.c3} stopOpacity="0.72" />
          </linearGradient>
          <linearGradient id={`${uid}-c`} x1="88" y1="20" x2="132" y2="85" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3F4252" />
            <stop offset="50%" stopColor="#14161F" />
            <stop offset="100%" stopColor="#2A2D3A" />
          </linearGradient>
        </defs>
        <ellipse cx="110" cy="252" rx="68" ry="11" fill={p.glow} opacity="0.45" />
        {shape === 'dropper' && (
          <g>
            <path d="M97 28 C97 16, 123 16, 123 28 L123 50 L97 50 Z" fill={`url(#${uid}-c)`} />
            <rect x="90" y="48" width="40" height="22" rx="4" fill="#232634" stroke="rgba(255,255,255,0.22)" />
            <path d="M90 70 C74 74, 62 88, 62 110 L62 232 C62 243, 71 250, 82 250 L138 250 C149 250, 158 243, 158 232 L158 110 C158 88, 146 74, 130 70 Z" fill={`url(#${uid}-g)`} stroke="rgba(255,255,255,0.22)" />
            <path d="M68 128 C88 122, 132 136, 152 126 L152 231 C152 239, 145 244, 136 244 L84 244 C75 244, 68 239, 68 231 Z" fill={`url(#${uid}-l)`} />
            <rect x="74" y="148" width="72" height="68" rx="8" fill="rgba(7,8,13,0.72)" stroke="rgba(255,255,255,0.2)" />
            <text x="110" y="178" textAnchor="middle" fill="#FFF" fontSize="14" fontWeight="600" letterSpacing="4">AURA</text>
            <text x="110" y="195" textAnchor="middle" fill="#C084FC" fontSize="6.5" letterSpacing="1.6">LUMINA SERUM</text>
          </g>
        )}
        {shape === 'jar' && (
          <g>
            <rect x="52" y="106" width="116" height="32" rx="10" fill={`url(#${uid}-c)`} stroke="rgba(255,255,255,0.24)" />
            <path d="M46 138 L174 138 L174 222 C174 238, 160 248, 144 248 L76 248 C60 248, 46 238, 46 222 Z" fill={`url(#${uid}-g)`} stroke="rgba(255,255,255,0.22)" />
            <path d="M52 156 L168 156 L168 220 C168 233, 156 242, 142 242 L78 242 C64 242, 52 233, 52 220 Z" fill={`url(#${uid}-l)`} />
            <rect x="68" y="168" width="84" height="54" rx="8" fill="rgba(7,8,13,0.72)" stroke="rgba(255,255,255,0.2)" />
            <text x="110" y="192" textAnchor="middle" fill="#FFF" fontSize="14" fontWeight="600" letterSpacing="4">AURA</text>
            <text x="110" y="207" textAnchor="middle" fill="#2DD4BF" fontSize="6.5" letterSpacing="1.5">VELVET CLOUD</text>
          </g>
        )}
        {shape === 'mist' && (
          <g>
            <rect x="92" y="28" width="36" height="40" rx="6" fill={`url(#${uid}-c)`} stroke="rgba(255,255,255,0.2)" />
            <rect x="74" y="68" width="72" height="180" rx="18" fill={`url(#${uid}-g)`} stroke="rgba(255,255,255,0.22)" />
            <rect x="80" y="102" width="60" height="140" rx="13" fill={`url(#${uid}-l)`} />
            <rect x="82" y="138" width="56" height="68" rx="6" fill="rgba(7,8,13,0.72)" stroke="rgba(255,255,255,0.18)" />
            <text x="110" y="168" textAnchor="middle" fill="#FFF" fontSize="13" fontWeight="600" letterSpacing="3.5">AURA</text>
            <text x="110" y="183" textAnchor="middle" fill="#818CF8" fontSize="6.2" letterSpacing="1.4">HYDRA MIST</text>
          </g>
        )}
        {shape === 'oil' && (
          <g>
            <path d="M98 30 C98 18, 122 18, 122 30 L122 54 L98 54 Z" fill={`url(#${uid}-c)`} />
            <rect x="88" y="52" width="44" height="24" rx="5" fill="#1E2130" stroke="rgba(255,255,255,0.24)" />
            <path d="M88 76 C68 84, 58 108, 58 134 L58 214 C58 238, 76 248, 110 248 C144 248, 162 238, 162 214 L162 134 C162 108, 152 84, 132 76 Z" fill={`url(#${uid}-g)`} stroke="rgba(255,255,255,0.22)" />
            <path d="M64 136 C86 128, 134 142, 156 134 L156 212 C156 232, 140 242, 110 242 C80 242, 64 232, 64 212 Z" fill={`url(#${uid}-l)`} />
            <rect x="74" y="148" width="72" height="62" rx="8" fill="rgba(7,8,13,0.72)" stroke="rgba(255,255,255,0.22)" />
            <text x="110" y="176" textAnchor="middle" fill="#FFF" fontSize="14" fontWeight="600" letterSpacing="4">AURA</text>
            <text x="110" y="191" textAnchor="middle" fill="#D8B4FE" fontSize="6" letterSpacing="1.6">NIGHT OIL</text>
          </g>
        )}
      </svg>
    </div>
  );
};

const MiniWaveCanvas = () => {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let raf;
    let phase = 0;
    const draw = () => {
      const w = (canvas.width = canvas.clientWidth * 2 || 600);
      const h = (canvas.height = canvas.clientHeight * 2 || 140);
      ctx.clearRect(0, 0, w, h);
      const cy = h / 2;
      phase += 0.04;
      const bars = 42;
      const span = w * 0.86;
      const step = span / bars;
      const sx = (w - span) / 2;
      for (let i = 0; i < bars; i++) {
        const d = Math.abs((i - (bars - 1) / 2) / ((bars - 1) / 2));
        const env = Math.exp(-Math.pow(d * 2.2, 2));
        const bh = Math.max(8, h * 0.72 * env * (0.4 + 0.6 * (0.5 + 0.5 * Math.sin(phase * 2.2 + i * 0.42))));
        const g = ctx.createLinearGradient(0, cy - bh / 2, 0, cy + bh / 2);
        g.addColorStop(0, '#E9D5FF');
        g.addColorStop(0.5, '#A855F7');
        g.addColorStop(1, '#2DD4BF');
        ctx.fillStyle = g;
        ctx.fillRect(sx + i * step, cy - bh / 2, Math.max(4, step * 0.45), bh);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={canvasRef} className="w-full h-24 block" />;
};

export default function LandingPage({ user, orders = INITIAL_ORDERS, onOrderCreated, onGoLogin, onGoSignup, onGoApp, onGoAdmin, onNotify }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE_CART_KEY) || '[]'); } catch { return []; }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [quickView, setQuickView] = useState(null);
  const [category, setCategory] = useState('All');
  const [sizes, setSizes] = useState(() => Object.fromEntries(PRODUCTS.map((p) => [p.id, 0])));
  const [checkingOut, setCheckingOut] = useState(false);
  const [phoneLast4, setPhoneLast4] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [scenario, setScenario] = useState(VOICE_SCENARIOS[0]);
  const [email, setEmail] = useState('');
  const [subscribed, setSubscribed] = useState(false);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_CART_KEY, JSON.stringify(cart)); } catch {}
  }, [cart]);

  const filtered = useMemo(() => (category === 'All' ? PRODUCTS : PRODUCTS.filter((p) => p.category === category)), [category]);
  const cartCount = useMemo(() => cart.reduce((a, b) => a + b.qty, 0), [cart]);
  const subtotal = useMemo(() => cart.reduce((a, b) => a + b.price * b.qty, 0), [cart]);
  const shippingFee = subtotal > 0 && subtotal < 499 ? 50 : 0;
  const orderTotal = subtotal + shippingFee;

  const scrollTo = (id) => {
    setMobileMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const addToCart = (product, sIdx = 0) => {
    const s = product.sizes[sIdx] || product.sizes[0];
    const key = `${product.id}-${s.label}`;
    setCart((prev) =>
      prev.find((it) => it.key === key)
        ? prev.map((it) => (it.key === key ? { ...it, qty: it.qty + 1 } : it))
        : [...prev, { key, name: product.name, sizeLabel: s.label, price: s.price, shape: product.shape, accent: product.accent, qty: 1 }]
    );
    onNotify?.(`Added ${product.name} (${s.label}) to bag`);
  };

  const handleCheckout = async () => {
    if (!cart.length || checkingOut) return;
    const digits = phoneLast4.replace(/\D/g, '').slice(-4);
    if (digits.length !== 4) {
      setCheckoutError('Please enter the last 4 digits of your phone number.');
      return;
    }
    setCheckoutError('');
    setCheckingOut(true);
    const maxNum = orders.reduce((acc, o) => {
      const m = String(o.order_id || '').match(/(\d+)$/);
      return m ? Math.max(acc, Number(m[1])) : acc;
    }, 106);
    const orderId = `ORD-${maxNum + 1}`;
    const newOrder = {
      order_id: orderId,
      phone_last4: digits,
      customer_name: user?.name || 'Guest Customer',
      items: cart.map((it) => `${it.name}${it.qty > 1 ? ` x${it.qty}` : ''}`).join(', '),
      total: orderTotal,
      payment_type: orderTotal > 2500 ? 'Prepaid' : 'COD',
      status: 'Processing',
      est_delivery: 'Expected in 3–5 business days',
      tracking: null,
      cancel_eligible: true
    };
    try {
      const res = await fetch(`${API_BASE}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newOrder)
      });
      const saved = res.ok ? await res.json() : newOrder;
      onOrderCreated?.(saved);
      setCart([]);
      setPhoneLast4('');
      setCartOpen(false);
      onNotify?.(`Order ${saved.order_id} placed! Track it anytime with ARIA (last 4: ${digits}).`);
    } catch {
      onOrderCreated?.(newOrder);
      setCart([]);
      setPhoneLast4('');
      setCartOpen(false);
      onNotify?.(`Order ${orderId} saved locally! Track it with ARIA (last 4: ${digits}).`);
    } finally {
      setCheckingOut(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#08090C] text-[#F3F4F6] font-sans antialiased relative overflow-x-hidden selection:bg-purple-500/30">
      <style>{`
        @keyframes ariaMarquee { 0% { transform: translateX(0%); } 100% { transform: translateX(-50%); } }
        @keyframes chipBob { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-6px); } }
        .animate-marquee { animation: ariaMarquee 26s linear infinite; }
        .animate-bob-1 { animation: chipBob 5s ease-in-out infinite; }
        .animate-bob-2 { animation: chipBob 6s ease-in-out infinite 0.7s; }
      `}</style>

      {/* Ambient Glow */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute -top-24 left-[15%] w-[520px] h-[520px] rounded-full bg-purple-600/15 blur-[120px]" />
        <div className="absolute top-[35%] -right-24 w-[480px] h-[480px] rounded-full bg-teal-500/10 blur-[120px]" />
      </div>

      {/* Navbar */}
      <header className="sticky top-0 z-40 px-4 sm:px-6 pt-3 relative">
        <div className="max-w-7xl mx-auto aura-brushed-metal border border-white/[0.08] rounded-2xl px-4 sm:px-5 py-2.5 flex items-center justify-between gap-4">
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="flex items-center gap-2.5 cursor-pointer">
            <img src="/aria-logo.png" alt="ARIA" className="w-7 h-7 object-contain drop-shadow-[0_0_12px_rgba(168,85,247,0.55)]" />
            <span className="text-[18px] font-semibold tracking-[0.14em] text-[#F3F4F6]">ARIA</span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-[13px] text-[#9CA3AF]">
            {[['collection', 'Collection'], ['ritual', 'Ritual'], ['voice-care', 'Voice Care'], ['reviews', 'Reviews']].map(([id, label]) => (
              <button key={id} type="button" onClick={() => scrollTo(id)} className="hover:text-white transition-colors cursor-pointer">{label}</button>
            ))}
          </nav>

          <div className="flex items-center gap-2.5">
            <button type="button" onClick={() => setCartOpen(true)} className="relative w-9 h-9 rounded-xl bg-[#1A1C24] hover:bg-[#232632] border border-white/[0.08] flex items-center justify-center text-[#D1D5DB] cursor-pointer" aria-label="Open Bag">
              <ShoppingBag className="w-4 h-4" />
              {cartCount > 0 && <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-purple-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">{cartCount}</span>}
            </button>

            {user ? (
              <button type="button" onClick={onGoApp} className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[12.5px] font-medium bg-teal-500/20 border border-teal-400/40 text-teal-200 hover:bg-teal-500/30 cursor-pointer">
                <span>Open Dashboard</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <>
                <button type="button" onClick={onGoLogin} className="hidden sm:inline-flex px-3.5 py-2 rounded-full text-[12.5px] font-medium text-[#D1D5DB] hover:text-white hover:bg-white/[0.06] cursor-pointer">Log In</button>
                <button type="button" onClick={onGoSignup} className="hidden sm:inline-flex px-4 py-2 rounded-full text-[12.5px] font-semibold text-white bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] hover:brightness-110 shadow-[0_0_20px_rgba(168,85,247,0.38)] cursor-pointer">Sign Up</button>
              </>
            )}

            <button type="button" onClick={() => setMobileMenuOpen((v) => !v)} className="md:hidden w-9 h-9 rounded-xl bg-[#1A1C24] border border-white/[0.08] flex items-center justify-center text-[#D1D5DB] cursor-pointer">
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden max-w-7xl mx-auto mt-2 bg-[#1A1C24] border border-white/[0.08] rounded-2xl p-4 space-y-2">
            {[['collection', 'Collection'], ['ritual', 'Ritual'], ['voice-care', 'Voice Care'], ['reviews', 'Reviews']].map(([id, label]) => (
              <button key={id} type="button" onClick={() => scrollTo(id)} className="w-full text-left px-3 py-2 rounded-xl text-[13px] text-[#D1D5DB] hover:bg-white/[0.06]">{label}</button>
            ))}
            <div className="pt-2 border-t border-white/[0.08] flex gap-2">
              {user ? (
                <button type="button" onClick={onGoApp} className="flex-1 py-2 rounded-xl bg-teal-500/20 border border-teal-400/40 text-teal-200 text-[13px] font-medium">Open Dashboard</button>
              ) : (
                <>
                  <button type="button" onClick={onGoLogin} className="flex-1 py-2 rounded-xl bg-[#101217] border border-white/[0.1] text-[13px]">Log In</button>
                  <button type="button" onClick={onGoSignup} className="flex-1 py-2 rounded-xl bg-purple-600 text-[13px] font-semibold">Sign Up</button>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <section className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-16 lg:pt-16 lg:pb-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6 space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#15171E] border border-white/[0.08] text-[12px] text-[#C084FC]">
            <span className="w-2 h-2 rounded-full bg-[#2DD4BF] animate-pulse" />
            <span>Powered by ARIA Voice AI</span>
          </div>
          <h1 className="text-[40px] sm:text-[54px] lg:text-[60px] font-semibold tracking-[-0.03em] leading-[1.06] text-white">
            Clinical glow,{' '}
            <span className="bg-gradient-to-r from-purple-300 via-indigo-300 to-teal-300 bg-clip-text text-transparent">voiced for you.</span>
          </h1>
          <p className="text-[15px] sm:text-[16.5px] text-[#9CA3AF] leading-relaxed max-w-lg">
            Bio-fermented skincare rituals paired with instant 24/7 voice care. Track orders, update deliveries, or cancel eligible orders just by speaking with ARIA.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button type="button" onClick={() => scrollTo('collection')} className="px-6 py-3 rounded-full text-[14px] font-semibold text-white bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] hover:brightness-110 shadow-[0_0_24px_rgba(168,85,247,0.4)] flex items-center gap-2 cursor-pointer">
              <span>Shop Collection</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button type="button" onClick={onGoApp} className="px-6 py-3 rounded-full text-[14px] font-medium bg-[#1A1C24] hover:bg-[#232632] border border-white/[0.1] text-[#F3F4F6] flex items-center gap-2 cursor-pointer">
              <AudioLines className="w-4 h-4 text-[#5EEAD4]" />
              <span>{user ? 'Open Voice Hub' : 'Try ARIA Live'}</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-6 pt-2 text-[12.5px] text-[#9CA3AF]">
            <span className="flex items-center gap-1.5"><Star className="w-4 h-4 text-amber-300 fill-amber-300" /><strong className="text-white tabular-nums">4.9★</strong> Rating</span>
            <span className="flex items-center gap-1.5"><PhoneCall className="w-4 h-4 text-[#C084FC]" />24/7 Voice Care</span>
            <span className="flex items-center gap-1.5"><Truck className="w-4 h-4 text-[#5EEAD4]" />Free Delivery on ₹499+</span>
          </div>
        </div>

        {/* Product Hero Card using Uploaded Render */}
        <div
          className="lg:col-span-6 relative"
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setTilt({ x: -((e.clientY - r.top) / r.height - 0.5) * 8, y: ((e.clientX - r.left) / r.width - 0.5) * 10 });
          }}
          onMouseLeave={() => setTilt({ x: 0, y: 0 })}
        >
          <div
            style={{ transform: `perspective(1000px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`, transition: 'transform 0.25s ease-out' }}
            className="relative rounded-[24px] overflow-hidden border border-white/[0.1] bg-[#15171E] shadow-[0_28px_70px_rgba(0,0,0,0.65)] aspect-[16/10]"
          >
            <img src={heroProductImg} alt="Aura Skincare serum and moisturizer" className="w-full h-full object-cover object-left" />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-[#08090C]/35 via-transparent to-purple-500/15" />

            <div className="animate-bob-1 absolute top-4 right-4 bg-[#101217]/85 backdrop-blur-md border border-white/[0.12] rounded-xl px-3.5 py-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#5EEAD4]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#2DD4BF] animate-pulse" />ARIA Live • Online
              </div>
              <div className="text-[10px] text-[#9CA3AF]">English · Hindi · Hinglish</div>
            </div>

            <div className="animate-bob-2 absolute bottom-4 right-4 bg-[#101217]/85 backdrop-blur-md border border-white/[0.12] rounded-xl px-3.5 py-2">
              <div className="text-[11.5px] font-semibold text-white">Vitamin C Serum</div>
              <div className="text-[10px] text-[#C084FC] tabular-nums">₹699 · Bestseller</div>
            </div>
          </div>
        </div>
      </section>

      {/* Marquee */}
      <div className="relative z-10 border-y border-white/[0.07] bg-[#101217]/60 py-3 overflow-hidden">
        <div className="flex whitespace-nowrap animate-marquee text-[11.5px] tracking-[0.14em] uppercase text-[#9CA3AF]">
          {[0, 1].map((k) => (
            <div key={k} className="flex items-center gap-10 pr-10 shrink-0">
              <span>Dermatologist Tested</span><span className="text-purple-400">•</span>
              <span>Vegan &amp; Cruelty-Free</span><span className="text-teal-400">•</span>
              <span>Bio-Fermented Hyaluronic</span><span className="text-indigo-400">•</span>
              <span>Paraben Free</span><span className="text-purple-400">•</span>
              <span>Instant Voice Order Tracking</span><span className="text-teal-400">•</span>
            </div>
          ))}
        </div>
      </div>

      {/* Product Collection */}
      <section id="collection" className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <span className="text-[11px] uppercase tracking-[0.2em] text-[#5EEAD4] font-semibold">The Collection</span>
            <h2 className="text-[28px] sm:text-[36px] font-semibold tracking-tight text-white mt-1">Engineered for calm radiance.</h2>
          </div>
          <div className="flex flex-wrap gap-1.5 bg-[#15171E] border border-white/[0.08] p-1.5 rounded-full">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-all cursor-pointer ${category === cat ? 'bg-gradient-to-r from-purple-600 to-violet-500 text-white shadow-[0_0_14px_rgba(168,85,247,0.4)]' : 'text-[#9CA3AF] hover:text-white'}`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {filtered.map((p) => {
            const sIdx = sizes[p.id] || 0;
            const sz = p.sizes[sIdx] || p.sizes[0];
            return (
              <div key={p.id} className="bg-[#1A1C24] border border-white/[0.08] hover:border-purple-500/40 aura-card-surface rounded-2xl p-4 flex flex-col transition-all">
                <button type="button" onClick={() => setQuickView(p)} className="relative rounded-xl bg-[#101217] border border-white/[0.06] mb-3 overflow-hidden cursor-pointer">
                  <ProductBottleArt shape={p.shape} accent={p.accent} />
                  <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full text-[10px] bg-[#15171E]/90 border border-white/10 text-[#D1D5DB]">{p.tag}</span>
                  <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full text-[10px] bg-[#15171E]/90 border border-white/10 text-amber-300 flex items-center gap-1 tabular-nums"><Star className="w-2.5 h-2.5 fill-amber-300" />{p.rating.toFixed(1)}</span>
                </button>
                <h3 className="text-[15px] font-semibold text-[#F3F4F6]">{p.name}</h3>
                <p className="text-[12px] text-[#9CA3AF] mt-1 flex-1">{p.shortDesc}</p>
                <div className="flex gap-1.5 mt-3">
                  {p.sizes.map((s, idx) => (
                    <button key={s.label} type="button" onClick={() => setSizes((prev) => ({ ...prev, [p.id]: idx }))} className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${sIdx === idx ? 'bg-purple-500/25 border-purple-400/50 text-white' : 'bg-[#101217] border-white/[0.08] text-[#9CA3AF]'}`}>{s.label}</button>
                  ))}
                </div>
                <div className="flex items-center justify-between mt-4 pt-3 border-t border-white/[0.07]">
                  <span className="text-[16px] font-semibold text-white tabular-nums">{formatINR(sz.price)}</span>
                  <button type="button" onClick={() => addToCart(p, sIdx)} className="px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-purple-600 border border-white/10 text-[12px] font-medium text-white flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" />Add</button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Voice Care Spotlight */}
      <section id="voice-care" className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="bg-[#15171E] border border-white/[0.08] aura-card-surface rounded-2xl p-6 sm:p-9 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 space-y-4">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-500/20 border border-purple-400/35 text-[#C084FC] text-[11.5px] font-medium"><Sparkles className="w-3.5 h-3.5" />24/7 Voice Concierge</span>
            <h2 className="text-[28px] sm:text-[34px] font-semibold tracking-tight text-white leading-tight">Meet <span className="text-[#C084FC]">ARIA</span>, your skincare &amp; order specialist.</h2>
            <p className="text-[13.5px] text-[#9CA3AF] leading-relaxed">Skip tickets and hold music. Verify your order in seconds, check delivery status, or cancel eligible orders effortlessly.</p>
            <div className="flex flex-wrap gap-2">
              {VOICE_SCENARIOS.map((sc) => (
                <button key={sc.id} type="button" onClick={() => setScenario(sc)} className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium border cursor-pointer ${scenario.id === sc.id ? 'bg-teal-500/20 border-teal-400/50 text-teal-200' : 'bg-[#1A1C24] border-white/[0.08] text-[#9CA3AF] hover:text-white'}`}>{sc.label}</button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 bg-[#1A1C24] border border-white/[0.08] rounded-2xl p-5 space-y-3">
            <div className="flex justify-between text-[11.5px] text-[#9CA3AF] border-b border-white/[0.07] pb-2.5">
              <span className="flex items-center gap-2 text-white font-medium"><span className="w-2 h-2 rounded-full bg-[#2DD4BF] animate-pulse" />ARIA Live Preview</span>
              <span className="tabular-nums">Target &lt; 2s response</span>
            </div>
            <MiniWaveCanvas />
            <div className="space-y-2 text-[12.5px]">
              <div className="flex justify-end"><div className="max-w-[85%] rounded-2xl px-3.5 py-2 bg-teal-500/15 border border-teal-400/30 text-white"><span className="text-[10px] font-semibold text-[#5EEAD4] block">You</span>{scenario.user}</div></div>
              <div className="flex justify-start"><div className="max-w-[90%] rounded-2xl px-3.5 py-2 bg-purple-500/15 border border-purple-400/30 text-[#F3F4F6]"><span className="text-[10px] font-semibold text-[#C084FC] block">ARIA</span>{scenario.aria}</div></div>
            </div>
          </div>
        </div>
      </section>

      {/* Ritual + Stats */}
      <section id="ritual" className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-12">
        <div className="text-center max-w-lg mx-auto mb-10">
          <span className="text-[11px] uppercase tracking-[0.2em] text-[#C084FC] font-semibold">Daily Ritual</span>
          <h2 className="text-[28px] sm:text-[34px] font-semibold text-white mt-1">Three steps to luminous balance.</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {RITUAL_STEPS.map((st) => {
            const Icon = st.icon;
            return (
              <div key={st.num} className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-2xl p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${st.accent}`}><Icon className="w-5 h-5" /></div>
                  <span className="text-[26px] font-semibold text-white/15 tabular-nums">{st.num}</span>
                </div>
                <h3 className="text-[16px] font-semibold text-white">{st.title}</h3>
                <p className="text-[12.5px] text-[#9CA3AF] leading-relaxed mt-1.5">{st.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Reviews & Newsletter */}
      <section id="reviews" className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {REVIEWS.map((r) => (
            <div key={r.name} className="bg-[#1A1C24] border border-white/[0.08] rounded-2xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex gap-1 mb-2.5">{[0, 1, 2, 3, 4].map((i) => <Star key={i} className="w-3.5 h-3.5 text-amber-300 fill-amber-300" />)}</div>
                <p className="text-[13px] text-[#D1D5DB] leading-relaxed">“{r.quote}”</p>
              </div>
              <div className="mt-4 pt-3 border-t border-white/[0.07]">
                <div className="text-[13px] font-semibold text-white">{r.name}</div>
                <div className="text-[11px] text-[#9CA3AF]">{r.role}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="bg-[#15171E] border border-white/[0.08] rounded-2xl p-7 text-center max-w-xl mx-auto">
          <h3 className="text-[21px] font-semibold text-white">Join the Aura ritual list</h3>
          <p className="text-[12.5px] text-[#9CA3AF] mt-1">Get skincare tips &amp; updates.</p>
          {subscribed ? (
            <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-teal-500/20 border border-teal-400/40 text-teal-200 text-[12.5px]"><CheckCircle2 className="w-4 h-4" />Subscribed! Check your inbox.</div>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); if (email.includes('@')) { setSubscribed(true); onNotify?.('Subscribed to Aura Skincare!'); } }} className="mt-4 flex flex-col sm:flex-row gap-2 max-w-md mx-auto">
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="flex-1 h-10 px-4 rounded-full bg-[#101217] border border-white/[0.08] text-[13px] text-white placeholder-[#6B7280] focus:outline-none focus:border-purple-500/50" />
              <button type="submit" className="px-5 h-10 rounded-full bg-purple-600 hover:bg-purple-500 text-white text-[13px] font-semibold cursor-pointer">Subscribe</button>
            </form>
          )}
        </div>
      </section>

      <footer className="relative z-10 border-t border-white/[0.07] py-7 px-4 sm:px-6 mt-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3 text-[12px] text-[#9CA3AF]">
          <div className="flex items-center gap-2"><img src="/aria-logo.png" alt="ARIA" className="w-5 h-5 object-contain" /><span className="font-semibold tracking-[0.14em] text-white">ARIA</span><span>· Aura Skincare</span></div>
          <div className="flex items-center gap-4">
            <span>© 2026 Aura Skincare. All rights reserved.</span>
            {onGoAdmin && (
              <button type="button" onClick={onGoAdmin} className="text-[#9CA3AF] hover:text-[#5EEAD4] underline underline-offset-2 cursor-pointer">
                Admin
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Quick View Modal */}
      {quickView && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4" onClick={() => setQuickView(null)}>
          <div className="bg-[#1A1C24] border border-white/[0.1] rounded-2xl max-w-xl w-full p-6 grid grid-cols-1 sm:grid-cols-2 gap-5 items-center relative" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setQuickView(null)} className="absolute right-3.5 top-3.5 p-1.5 rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            <div className="rounded-xl bg-[#101217] border border-white/[0.08] p-3"><ProductBottleArt shape={quickView.shape} accent={quickView.accent} /></div>
            <div className="space-y-2.5">
              <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-purple-500/20 border border-purple-400/35 text-[#C084FC]">{quickView.tag}</span>
              <h3 className="text-[20px] font-semibold text-white">{quickView.name}</h3>
              <p className="text-[12.5px] text-[#9CA3AF]">{quickView.shortDesc}</p>
              <div className="flex flex-wrap gap-1.5 pt-1">{quickView.ingredients.map((ing) => <span key={ing} className="px-2 py-0.5 rounded-md text-[10.5px] bg-[#101217] border border-white/[0.08] text-[#D1D5DB]">{ing}</span>)}</div>
              <button type="button" onClick={() => { addToCart(quickView, sizes[quickView.id] || 0); setQuickView(null); setCartOpen(true); }} className="w-full h-10 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#14B8A6] text-white text-[13px] font-semibold mt-2 cursor-pointer">
                Add to Bag · {formatINR(quickView.sizes[sizes[quickView.id] || 0].price)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Bag Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div onClick={() => setCartOpen(false)} className="absolute inset-0 bg-black/60" />
          <div className="relative w-full max-w-md bg-[#15171E] border-l border-white/[0.08] h-full p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
                <span className="flex items-center gap-2 text-[15px] font-semibold text-white"><ShoppingBag className="w-4 h-4 text-[#C084FC]" />Your Bag ({cartCount})</span>
                <button type="button" onClick={() => setCartOpen(false)} className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="mt-4 space-y-3 max-h-[64vh] overflow-y-auto pr-1">
                {cart.length === 0 ? <div className="text-center py-12 text-[#6B7280] text-[13px]">Your bag is empty.</div> : cart.map((it) => (
                  <div key={it.key} className="bg-[#1A1C24] border border-white/[0.08] rounded-xl p-3 flex items-center gap-3">
                    <div className="w-14 shrink-0 bg-[#101217] rounded-lg"><ProductBottleArt shape={it.shape} accent={it.accent} size="sm" /></div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-white truncate">{it.name}</div>
                      <div className="text-[11px] text-[#9CA3AF]">{it.sizeLabel} · <span className="text-[#D1D5DB] tabular-nums">{formatINR(it.price)}</span></div>
                      <div className="flex items-center gap-2 mt-2">
                        <button type="button" onClick={() => setCart((prev) => prev.map((x) => x.key === it.key ? { ...x, qty: x.qty - 1 } : x).filter((x) => x.qty > 0))} className="w-6 h-6 rounded bg-white/[0.08] flex items-center justify-center cursor-pointer"><Minus className="w-3 h-3" /></button>
                        <span className="text-[12px] tabular-nums">{it.qty}</span>
                        <button type="button" onClick={() => setCart((prev) => prev.map((x) => x.key === it.key ? { ...x, qty: x.qty + 1 } : x))} className="w-6 h-6 rounded bg-white/[0.08] flex items-center justify-center cursor-pointer"><Plus className="w-3 h-3" /></button>
                      </div>
                    </div>
                    <button type="button" onClick={() => setCart((prev) => prev.filter((x) => x.key !== it.key))} className="text-[#9CA3AF] hover:text-rose-300 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                  </div>
                ))}
              </div>
            </div>
            {cart.length > 0 && (
              <div className="pt-4 border-t border-white/[0.08] space-y-3">
                <div>
                  <label htmlFor="checkout-phone4" className="block text-[11.5px] text-[#9CA3AF] mb-1">Last 4 digits of phone (for Aria order verification)</label>
                  <input
                    id="checkout-phone4"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={phoneLast4}
                    onChange={(e) => { setPhoneLast4(e.target.value.replace(/\D/g, '').slice(0, 4)); setCheckoutError(''); }}
                    placeholder="e.g. 4321"
                    className="w-full h-10 px-3.5 rounded-xl bg-[#101217] border border-white/[0.1] text-[13px] text-white placeholder-[#6B7280] tabular-nums focus:outline-none focus:border-purple-500/50"
                  />
                  {checkoutError && <p className="text-[11px] text-rose-300 mt-1">{checkoutError}</p>}
                </div>
                <div className="space-y-1 text-[13px]">
                  <div className="flex justify-between"><span className="text-[#9CA3AF]">Subtotal</span><span className="text-[#D1D5DB] tabular-nums">{formatINR(subtotal)}</span></div>
                  <div className="flex justify-between"><span className="text-[#9CA3AF]">Shipping</span><span className={shippingFee === 0 ? 'text-emerald-300' : 'text-[#D1D5DB] tabular-nums'}>{shippingFee === 0 ? 'Free' : formatINR(shippingFee)}</span></div>
                  <div className="flex justify-between text-[14px] pt-1 border-t border-white/[0.06]"><span className="text-[#9CA3AF]">Total</span><span className="text-white font-semibold tabular-nums">{formatINR(orderTotal)}</span></div>
                </div>
                <button type="button" disabled={checkingOut || phoneLast4.length !== 4} onClick={handleCheckout} className="w-full h-11 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#14B8A6] text-white text-[13.5px] font-semibold disabled:opacity-50 cursor-pointer">{checkingOut ? 'Placing order...' : `Checkout · ${formatINR(orderTotal)}`}</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
