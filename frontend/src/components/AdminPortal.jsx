import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  LayoutDashboard,
  SlidersHorizontal,
  History,
  Package,
  Settings,
  LogOut,
  ShieldCheck,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  Bell,
  Sparkles,
  Mic,
  Play,
  Pause,
  Square,
  RotateCcw,
  Save,
  Download,
  Copy,
  Check,
  CheckCircle2,
  AlertCircle,
  Search,
  ChevronDown,
  ChevronUp,
  Menu,
  X,
  Volume2,
  Globe,
  MessageSquare,
  Clock,
  TrendingUp,
  ArrowUpRight,
  PhoneCall,
  Terminal,
  RefreshCw,
  Zap,
  Shield,
  ArrowLeft,
  Plus,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';
import {
  AI_CONFIG_KEY,
  ORDERS_KEY,
  CALLS_KEY,
  VOICES,
  LANGUAGES,
  DEFAULT_AI_CONFIG,
  computeCallMetrics
} from '../data/shared.js';
import { CATALOG_PRODUCTS, INITIAL_ORDERS } from '../data/catalog.js';
import { getAuthHeaders } from '../lib/supabase.js';

const resolveAudioUrl = (raw) => {
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw) || raw.startsWith('blob:') || raw.startsWith('data:')) return raw;
  return `${API_BASE}${raw.startsWith('/') ? '' : '/'}${raw}`;
};

const getCid = (c) => c?.call_id ?? c?.id;

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const STORAGE_SESSION = 'aria_admin_session';
const STORAGE_AUDIT = 'aria_admin_audit';
const STORAGE_GLASS = 'aria_admin_glass';
const STORAGE_SYSTEM = 'aria_admin_system';
const ACTION_ITEMS_KEY = 'aria_call_action_items_v1';

const mapCfgToBackend = (cfg) => ({
  speed: Math.max(0.7, Math.min(1.3, Number(cfg?.speed) || 1.0)),
  tone: cfg?.tone || 'Friendly',
  voice: cfg?.voice || cfg?.voiceId || 'aria-neutral',
  auto_detect_lang: Boolean(cfg?.autoDetectLang ?? cfg?.auto_detect_lang),
  language: (cfg?.autoDetectLang ?? cfg?.auto_detect_lang) ? 'Auto-detect' : (cfg?.language || 'Auto-detect'),
  reply_length: cfg?.reply_length || cfg?.replyLength || 'Short',
  custom_instructions: cfg?.custom_instructions ?? cfg?.customInstructions ?? '',
  max_words: Number(cfg?.max_words ?? cfg?.maxWords) || 35,
  require_verification: cfg?.require_verification ?? cfg?.requireVerification ?? true,
  confirm_cancel: cfg?.confirm_cancel ?? cfg?.confirmCancel ?? true,
  read_order_ids_slowly: cfg?.read_order_ids_slowly ?? cfg?.readOrderIdsSlowly ?? true,
  auto_escalate_frustrated: cfg?.auto_escalate_frustrated ?? cfg?.autoEscalateFrustrated ?? true,
  escalation_threshold: Number(cfg?.escalation_threshold ?? cfg?.escalationThreshold) || 72,
  greeting_script: cfg?.greeting_script ?? cfg?.greetingScript ?? '',
  verification_script: cfg?.verification_script ?? cfg?.verificationScript ?? '',
  cancel_script: cfg?.cancel_script ?? cfg?.cancelScript ?? '',
  closing_script: cfg?.closing_script ?? cfg?.closingScript ?? ''
});

const TONES = [
  { id: 'Luxury Concierge', desc: 'Refined, poised, attentive white-glove hospitality.' },
  { id: 'Warm & Empathetic', desc: 'Caring, gentle phrasing that validates customer feelings.' },
  { id: 'Professional & Crisp', desc: 'Structured, concise, and business-efficient responses.' },
  { id: 'Friendly & Casual', desc: 'Approachable, upbeat everyday conversation style.' },
  { id: 'Calm & Reassuring', desc: 'Steady, soothing pacing for frustrated or urgent callers.' }
];

const REPLY_LENGTHS = [
  { id: 'Short', sub: '1–2 sentences · ~30 words max', defaultWords: 30 },
  { id: 'Balanced', sub: '2–3 sentences · ~60 words max', defaultWords: 60 },
  { id: 'Detailed', sub: '3–5 sentences · ~100 words max', defaultWords: 100 }
];

const replyLengthForWords = (w) => {
  const n = Number(w) || 30;
  if (n <= 45) return 'Short';
  if (n <= 80) return 'Balanced';
  return 'Detailed';
};

const DEFAULT_AUDIT = [];

const formatINR = (num) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(num);

const formatSec = (s) => {
  const safe = Math.max(0, Math.floor(Number(s) || 0));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
};

const bumpVersion = (v) => {
  const m = String(v).match(/v(\d+)\.(\d+)/);
  return m ? `v${m[1]}.${Number(m[2]) + 1}` : 'v2.5';
};

const readStorage = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const initialsOf = (name = 'User') =>
  name.split(/\s+/).filter(Boolean).map((n) => n[0]).join('').slice(0, 2).toUpperCase();

const fillRoundedRect = (ctx, x, y, w, h, r) => {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
  ctx.fill();
};

const AriaLogo = ({ size = 28, showBadge = true }) => (
  <div className="flex items-center gap-2.5 select-none">
    <img
      src="/aria-logo.png"
      alt="ARIA"
      style={{ width: size, height: size }}
      className="object-contain shrink-0 drop-shadow-[0_0_12px_rgba(168,85,247,0.55)]"
    />
    <span className="text-[18px] font-semibold tracking-[0.18em] text-[#F3F4F6]">ARIA</span>
    {showBadge && (
      <span className="px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold tracking-wider uppercase bg-purple-500/20 border border-purple-400/40 text-purple-200">
        ADMIN
      </span>
    )}
  </div>
);

const ProductSvgArt = React.memo(({ shape = 'dropper', accent = 'violet' }) => {
  const map = {
    violet: ['#9333EA', '#C084FC', '#2DD4BF'],
    teal: ['#0D9488', '#2DD4BF', '#6366F1'],
    indigo: ['#4F46E5', '#818CF8', '#C084FC'],
    lavender: ['#7E22CE', '#D8B4FE', '#6366F1']
  };
  const [c1, c2, c3] = map[accent] || map.violet;
  const uid = `adm-${shape}-${accent}`;
  return (
    <svg viewBox="0 0 120 140" className="w-full h-28 mx-auto drop-shadow-[0_10px_18px_rgba(0,0,0,0.55)]" fill="none">
      <defs>
        <linearGradient id={uid} x1="30" y1="30" x2="90" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={c2} stopOpacity="0.85" />
          <stop offset="55%" stopColor={c1} stopOpacity="0.65" />
          <stop offset="100%" stopColor={c3} stopOpacity="0.7" />
        </linearGradient>
      </defs>
      <ellipse cx="60" cy="126" rx="34" ry="6" fill={c1} fillOpacity="0.32" />
      {shape === 'jar' ? (
        <g>
          <rect x="30" y="54" width="60" height="16" rx="5" fill="#1F2230" stroke="rgba(255,255,255,0.22)" />
          <rect x="26" y="70" width="68" height="52" rx="12" fill={`url(#${uid})`} stroke="rgba(255,255,255,0.25)" />
          <rect x="38" y="84" width="44" height="26" rx="4" fill="rgba(7,8,13,0.65)" />
          <text x="60" y="100" textAnchor="middle" fill="#fff" fontSize="8" letterSpacing="2">AURA</text>
        </g>
      ) : shape === 'mist' ? (
        <g>
          <rect x="49" y="16" width="22" height="22" rx="4" fill="#1F2230" stroke="rgba(255,255,255,0.22)" />
          <rect x="40" y="38" width="40" height="84" rx="10" fill={`url(#${uid})`} stroke="rgba(255,255,255,0.25)" />
          <rect x="44" y="64" width="32" height="36" rx="4" fill="rgba(7,8,13,0.65)" />
          <text x="60" y="85" textAnchor="middle" fill="#fff" fontSize="7.5" letterSpacing="2">AURA</text>
        </g>
      ) : (
        <g>
          <path d="M52 20 C52 12, 68 12, 68 20 L68 34 L52 34 Z" fill="#1F2230" />
          <rect x="48" y="32" width="24" height="12" rx="3" fill="#2B2E3E" stroke="rgba(255,255,255,0.2)" />
          <path d="M48 44 C38 48, 34 56, 34 68 L34 114 C34 120, 39 124, 46 124 L74 124 C81 124, 86 120, 86 114 L86 68 C86 56, 82 48, 72 44 Z" fill={`url(#${uid})`} stroke="rgba(255,255,255,0.25)" />
          <rect x="40" y="68" width="40" height="38" rx="4" fill="rgba(7,8,13,0.65)" />
          <text x="60" y="90" textAnchor="middle" fill="#fff" fontSize="8" letterSpacing="2">AURA</text>
        </g>
      )}
    </svg>
  );
});

const WaveformCanvas = React.memo(({ isSpeaking = false, speed = 1.0 }) => {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const animRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    const resize = () => {
      if (!containerRef.current || !canvasRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvasRef.current.width = Math.floor(width * dpr);
      canvasRef.current.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(container);
    else window.addEventListener('resize', resize);

    let phase = 0;
    const draw = () => {
      if (!canvasRef.current) return;
      ctx.clearRect(0, 0, width, height);
      const cy = height / 2;
      phase += isSpeaking ? 0.048 * speed : 0.015;

      [
        { color: 'rgba(192,132,252,0.22)', amp: isSpeaking ? 24 : 9, freq: 0.013, off: 0, blur: 18, lw: 14 },
        { color: 'rgba(45,212,191,0.16)', amp: isSpeaking ? 18 : 6, freq: 0.017, off: 2.1, blur: 16, lw: 10 }
      ].forEach((rb) => {
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = rb.color;
        ctx.lineWidth = rb.lw;
        ctx.lineCap = 'round';
        ctx.shadowColor = rb.color;
        ctx.shadowBlur = rb.blur;
        for (let i = 0; i <= 60; i++) {
          const t = i / 60;
          const x = t * width;
          const env = 0.25 + 0.75 * Math.sin(t * Math.PI);
          const y = cy + Math.sin(x * rb.freq + phase + rb.off) * rb.amp * env;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      });

      const bars = 44;
      const span = Math.min(width * 0.88, 360);
      const step = span / bars;
      const barW = Math.max(2, Math.min(3.2, step * 0.5));
      const startX = (width - span) / 2;

      for (let i = 0; i < bars; i++) {
        const norm = (i - (bars - 1) / 2) / ((bars - 1) / 2);
        const env = Math.exp(-Math.pow(Math.abs(norm) * 2.15, 2));
        const mod = 0.5 + 0.5 * Math.sin(phase * 2.8 + i * 0.44);
        const bh = Math.max(3, (isSpeaking ? height * 0.78 : height * 0.28) * env * (0.35 + 0.65 * mod));
        const x = startX + i * step;
        const y = cy - bh / 2;
        const g = ctx.createLinearGradient(x, y, x, y + bh);
        g.addColorStop(0, 'rgba(255,255,255,0.9)');
        g.addColorStop(0.5, 'rgba(168,85,247,0.95)');
        g.addColorStop(1, 'rgba(45,212,191,0.85)');
        ctx.fillStyle = g;
        fillRoundedRect(ctx, x - barW / 2, y, barW, bh, barW / 2);
      }

      animRef.current = requestAnimationFrame(draw);
    };
    animRef.current = requestAnimationFrame(draw);
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', resize);
    };
  }, [isSpeaking, speed]);

  return (
    <div ref={containerRef} className="w-full h-24 relative rounded-xl overflow-hidden bg-black/25 border border-white/[0.06]">
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
});

const OFFLINE_SIM_MSG = 'Backend offline — start server to test live replies';

export default function AdminPortal({
  user = null,
  orders = [],
  setOrders,
  calls = [],
  setCalls,
  aiConfig,
  onConfigChange,
  onRefreshCalls,
  onBackToSite,
  onLogout,
  onResetAllData,
  onNotify,
  initialTab = 'dashboard',
  selectedCallIdProp = null,
  onTabChange,
  skipInternalAuth = false
}) {
  // Auth (hardcoded fallback removed — gated by App.jsx / Supabase Auth)
  const [session, setSession] = useState(() =>
    skipInternalAuth ? { email: user?.email || 'admin@gmail.com', name: user?.name || 'Admin', role: 'Admin', loggedInAt: new Date().toLocaleString('en-IN') } : null
  );
  useEffect(() => {
    if (user?.email) {
      setSession((prev) => ({
        email: user.email,
        name: user.name || 'Admin',
        role: 'Admin',
        loggedInAt: prev?.loggedInAt || new Date().toLocaleString('en-IN')
      }));
    }
  }, [user?.email, user?.name]);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [shakeError, setShakeError] = useState(false);
  const [showDemoCreds, setShowDemoCreds] = useState(false);

  // Navigation & UI
  const [activePage, setActivePage] = useState(initialTab);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem('aria_admin_sidebar_collapsed') === '1'; } catch { return false; }
  });
  const [pendingOrderStatuses, setPendingOrderStatuses] = useState({});
  const [savingOrderId, setSavingOrderId] = useState(null);
  useEffect(() => {
    try { localStorage.setItem('aria_admin_sidebar_collapsed', sidebarCollapsed ? '1' : '0'); } catch {}
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (initialTab) setActivePage(initialTab);
  }, [initialTab]);

  const changePage = (pageId) => {
    setActivePage(pageId);
    onTabChange?.(pageId);
  };
  const [glassPreset, setGlassPreset] = useState(() => readStorage(STORAGE_GLASS, 'balanced'));
  const [notifOpen, setNotifOpen] = useState(false);

  // AI Config & Audit
  const savedConfig = aiConfig || DEFAULT_AI_CONFIG;
  const [draftConfig, setDraftConfig] = useState(savedConfig);
  const [auditLog, setAuditLog] = useState(DEFAULT_AUDIT);
  const [publishError, setPublishError] = useState('');
  const [publishingCfg, setPublishingCfg] = useState(false);
  const [dashData, setDashData] = useState(null);
  const [dashError, setDashError] = useState('');
  const [userSearch, setUserSearch] = useState('');

  // Load admin dashboard metrics directly from DB (refreshes when calls/orders change)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`${API_BASE}/api/admin/dashboard`, { headers, cache: 'no-store' });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body?.detail || `HTTP ${res.status}`);
        }
        const data = await res.json();
        if (active) {
          setDashData(data);
          setDashError('');
        }
      } catch (err) {
        if (active) {
          setDashData(null);
          setDashError(`Dashboard load failed: ${err?.message || 'Backend error'}`);
        }
      }
    })();
    return () => { active = false; };
  }, [calls.length, orders.length, activePage]);

  // Load admin audit log from Supabase via backend API (admin-only)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`${API_BASE}/api/audit-logs`, { headers });
        if (!res.ok) return;
        const rows = await res.json();
        if (active && Array.isArray(rows)) {
          setAuditLog(rows.map((r) => ({
            id: r.id,
            version: r.version,
            time: r.created_at ? new Date(r.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '',
            author: r.author || 'Admin',
            summary: r.summary || ''
          })));
        }
      } catch {}
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setDraftConfig({
      ...savedConfig,
      autoDetectLang: Boolean(savedConfig.autoDetectLang ?? savedConfig.auto_detect_lang ?? savedConfig.language === 'Auto-detect')
    });
  }, [savedConfig]);

  // System settings
  const [sysSettings, setSysSettings] = useState(() =>
    readStorage(STORAGE_SYSTEM, {
      speechFallback: true,
      recordingStorage: true,
      autoSummaries: true,
      maskPhones: true
    })
  );
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Charts, simulator, filters
  const [trendRange, setTrendRange] = useState('7D');
  const [hoveredBar, setHoveredBar] = useState(null);
  const [simPrompt, setSimPrompt] = useState('Check my order status');
  const [simReply, setSimReply] = useState('');
  const [simError, setSimError] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const previewAudioRef = useRef(null);

  const [callSearch, setCallSearch] = useState('');
  const [callSentimentFilter, setCallSentimentFilter] = useState('All');
  const [selectedCallId, setSelectedCallId] = useState(selectedCallIdProp || getCid(calls[0]) || null);

  useEffect(() => {
    if (selectedCallIdProp) setSelectedCallId(selectedCallIdProp);
  }, [selectedCallIdProp]);
  const callAudioRef = useRef(null);
  const callProbedSrcRef = useRef(null);
  const callProbingRef = useRef(false);
  const callTtsCacheRef = useRef({});
  const callPendingPlayRef = useRef(false);
  const [callGeneratedUrl, setCallGeneratedUrl] = useState(null);
  const [callLoadingAudio, setCallLoadingAudio] = useState(false);
  const [callAudioError, setCallAudioError] = useState('');
  const [callAudioDuration, setCallAudioDuration] = useState(0);
  const [isPlayingCall, setIsPlayingCall] = useState(false);
  const [callPlaySec, setCallPlaySec] = useState(0);
  const [callPlaySpeed, setCallPlaySpeed] = useState(1.0);
  const [showToolTrace, setShowToolTrace] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [refreshingCalls, setRefreshingCalls] = useState(false);
  const [checkedMap, setCheckedMap] = useState(() => readStorage(ACTION_ITEMS_KEY, {}));

  useEffect(() => {
    try { localStorage.setItem(ACTION_ITEMS_KEY, JSON.stringify(checkedMap)); } catch {}
  }, [checkedMap]);

  const handleRefreshCalls = useCallback(async () => {
    if (!onRefreshCalls || refreshingCalls) return;
    setRefreshingCalls(true);
    try {
      await onRefreshCalls();
    } finally {
      setRefreshingCalls(false);
    }
  }, [onRefreshCalls, refreshingCalls]);

  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState('All');
  const [orderError, setOrderError] = useState('');
  const [addOrderOpen, setAddOrderOpen] = useState(false);
  const [addingOrder, setAddingOrder] = useState(false);
  const [addOrderError, setAddOrderError] = useState('');
  const [newOrder, setNewOrder] = useState({
    order_id: '',
    customer_name: '',
    phone_last4: '',
    items: '',
    total: '',
    payment_type: 'Prepaid',
    status: 'Processing',
    notes: ''
  });

  const handleAddOrder = async (e) => {
    e.preventDefault();
    setAddOrderError('');
    const oid = newOrder.order_id.trim().toUpperCase();
    const cname = newOrder.customer_name.trim();
    const p4 = newOrder.phone_last4.replace(/\D/g, '');
    const items = newOrder.items.trim();
    const total = Number(newOrder.total);
    if (!oid || !/^ORD-\d+$/i.test(oid)) return setAddOrderError('Order ID required (e.g. ORD-201).');
    if ((orders || []).some((o) => String(o.order_id || '').toUpperCase() === oid)) return setAddOrderError(`Order ${oid} already exists.`);
    if (!cname) return setAddOrderError('Customer name is required.');
    if (p4.length !== 4) return setAddOrderError('Phone last 4 digits must be exactly 4 numbers.');
    if (!items) return setAddOrderError('Items description is required.');
    if (!Number.isFinite(total) || total <= 0) return setAddOrderError('Total value must be greater than 0.');
    setAddingOrder(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`${API_BASE}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          create_only: true,
          order_id: oid,
          customer_name: cname,
          phone_last4: p4,
          items,
          total,
          payment_type: newOrder.payment_type,
          status: newOrder.status,
          cancel_eligible: newOrder.status === 'Processing',
          notes: newOrder.notes.trim() || newOrder.status,
          est_delivery: newOrder.notes.trim() || '3–5 business days'
        })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.detail || `HTTP ${res.status}`);
      }
      const saved = await res.json();
      setOrders?.((prev) => [saved, ...prev.filter((o) => String(o.order_id).toUpperCase() !== oid)]);
      setNewOrder({ order_id: '', customer_name: '', phone_last4: '', items: '', total: '', payment_type: 'Prepaid', status: 'Processing', notes: '' });
      setAddOrderOpen(false);
      onNotify?.(`Added order ${oid} — ready for call verification.`);
    } catch (err) {
      setAddOrderError(err?.message || 'Failed to add order.');
    } finally {
      setAddingOrder(false);
    }
  };

  useEffect(() => {
    try { localStorage.setItem(STORAGE_GLASS, JSON.stringify(glassPreset)); } catch {}
  }, [glassPreset]);

  useEffect(() => {
    try { localStorage.setItem(STORAGE_SYSTEM, JSON.stringify(sysSettings)); } catch {}
  }, [sysSettings]);

  const selectedCall = useMemo(
    () => calls.find((c) => getCid(c) === selectedCallId || c.id === selectedCallId) || calls[0] || null,
    [calls, selectedCallId]
  );
  const selectedCallKey = getCid(selectedCall);
  const storedCallAudioUrl = resolveAudioUrl(selectedCall?.audio_url || selectedCall?.recording_url || null);
  const [authedCallBlobUrl, setAuthedCallBlobUrl] = useState(null);
  const needsAuthCallAudio = Boolean(storedCallAudioUrl && /\/api\/calls\/[^/]+\/audio(?:\?|$)/i.test(storedCallAudioUrl));
  useEffect(() => {
    if (!needsAuthCallAudio) {
      setAuthedCallBlobUrl(null);
      return undefined;
    }
    let cancelled = false;
    let objUrl = null;
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(storedCallAudioUrl, { headers });
        if (!res.ok) return;
        const blob = await res.blob();
        if (cancelled) return;
        objUrl = URL.createObjectURL(blob);
        setAuthedCallBlobUrl(objUrl);
      } catch {}
    })();
    return () => {
      cancelled = true;
      if (objUrl) {
        try { URL.revokeObjectURL(objUrl); } catch {}
      }
    };
  }, [storedCallAudioUrl, needsAuthCallAudio]);
  const hasRealCallRecording = Boolean(storedCallAudioUrl);
  const activeCallAudioSrc = (needsAuthCallAudio ? authedCallBlobUrl : storedCallAudioUrl) || callGeneratedUrl || null;
  const callSummaryText = useMemo(
    () => String(selectedCall?.call_summary || selectedCall?.summary || selectedCall?.notes || '').trim().slice(0, 480),
    [selectedCall]
  );
  const effSavedCfg = savedConfig || aiConfig || DEFAULT_AI_CONFIG;
  const effCallVoice = effSavedCfg.voiceId || effSavedCfg.voice || 'simran_en_customer';
  const effCallSpeed = Math.max(0.7, Math.min(1.3, Number(effSavedCfg.speed) || 1.0));
  const effCallTone = effSavedCfg.tone || 'Friendly';
  const effCallLang = selectedCall?.language || effSavedCfg.language || 'Auto-detect';
  const savedVoiceKey = `${effCallVoice}|${effCallSpeed}|${effCallTone}|${effSavedCfg.language || 'Auto-detect'}`;
  const callTtsCacheKey = selectedCallKey && callSummaryText ? `${selectedCallKey}|${savedVoiceKey}|${callSummaryText}` : null;

  // Clear cached summary TTS blobs when savedConfig changes (never draftConfig)
  useEffect(() => {
    const oldUrls = Object.values(callTtsCacheRef.current);
    callTtsCacheRef.current = {};
    oldUrls.forEach((u) => {
      try { URL.revokeObjectURL(u); } catch {}
    });
    if (!storedCallAudioUrl) {
      if (callAudioRef.current) {
        callAudioRef.current.pause();
        callAudioRef.current.currentTime = 0;
      }
      setIsPlayingCall(false);
      setCallPlaySec(0);
      setCallAudioDuration(0);
      setCallGeneratedUrl(null);
      callPendingPlayRef.current = false;
    }
  }, [savedVoiceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setIsPlayingCall(false);
    setCallPlaySec(0);
    setCallAudioDuration(0);
    setCallAudioError('');
    callPendingPlayRef.current = false;
    callProbedSrcRef.current = null;
    callProbingRef.current = false;
    setCallGeneratedUrl(callTtsCacheKey ? callTtsCacheRef.current[callTtsCacheKey] || null : null);
    if (callAudioRef.current) {
      callAudioRef.current.pause();
      callAudioRef.current.currentTime = 0;
    }
  }, [selectedCallKey, callTtsCacheKey]);

  const handleCallAudioMetadata = (el) => {
    if (!el) return;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setCallAudioDuration(el.duration);
      return;
    }
    if (el.duration === Infinity && el.paused && callProbedSrcRef.current !== (el.currentSrc || activeCallAudioSrc)) {
      callProbedSrcRef.current = el.currentSrc || activeCallAudioSrc;
      callProbingRef.current = true;
      const done = () => {
        el.removeEventListener('timeupdate', done);
        el.removeEventListener('durationchange', done);
        if (Number.isFinite(el.duration) && el.duration > 0) setCallAudioDuration(el.duration);
        try { el.currentTime = 0; } catch {}
        callProbingRef.current = false;
      };
      el.addEventListener('timeupdate', done);
      el.addEventListener('durationchange', done);
      try { el.currentTime = 1e101; } catch { done(); }
    }
  };

  useEffect(() => {
    if (!callAudioRef.current) return;
    callAudioRef.current.playbackRate = callPlaySpeed;
  }, [callPlaySpeed, activeCallAudioSrc]);

  useEffect(() => {
    if (activeCallAudioSrc && callPendingPlayRef.current && callAudioRef.current) {
      callPendingPlayRef.current = false;
      callAudioRef.current.play().then(() => setIsPlayingCall(true)).catch(() => setIsPlayingCall(false));
    }
  }, [activeCallAudioSrc]);

  useEffect(() => () => {
    Object.values(callTtsCacheRef.current).forEach((u) => {
      try { URL.revokeObjectURL(u); } catch {}
    });
  }, []);

  const handleToggleCallPlay = async () => {
    if (callLoadingAudio) return;
    if (activeCallAudioSrc && callAudioRef.current) {
      if (isPlayingCall) {
        callAudioRef.current.pause();
        setIsPlayingCall(false);
      } else {
        callAudioRef.current.play().then(() => setIsPlayingCall(true)).catch(() => setIsPlayingCall(false));
      }
      return;
    }
    if (!selectedCallKey || !callSummaryText || !callTtsCacheKey) {
      setCallAudioError('No audio or summary available');
      return;
    }
    setCallLoadingAudio(true);
    setCallAudioError('');
    try {
      const res = await fetch(`${API_BASE}/api/tts/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: callSummaryText,
          speaker: effCallVoice,
          speed: effCallSpeed,
          language: effCallLang
        })
      });
      if (!res.ok) throw new Error(`TTS ${res.status}`);
      const data = await res.json();
      if (!data.audio_base64) throw new Error('No audio returned');
      const bin = atob(data.audio_base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
      callTtsCacheRef.current[callTtsCacheKey] = url;
      callPendingPlayRef.current = true;
      setCallGeneratedUrl(url);
    } catch {
      setCallAudioError('Audio unavailable');
    } finally {
      setCallLoadingAudio(false);
    }
  };

  useEffect(() => () => {
    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.pause();
        if (previewAudioRef.current.src?.startsWith('blob:')) URL.revokeObjectURL(previewAudioRef.current.src);
      } catch {}
    }
  }, []);

  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(draftConfig) !== JSON.stringify(savedConfig),
    [draftConfig, savedConfig]
  );

  const activeVoice = useMemo(
    () => VOICES.find((v) => v.id === savedConfig.voiceId) || VOICES[0],
    [savedConfig.voiceId]
  );
  const activeLangObj = useMemo(
    () => LANGUAGES.find((l) => l.code === savedConfig.language) || LANGUAGES[0],
    [savedConfig.language]
  );

  const glassOpacityValue = glassPreset === 'clear' ? '0.025' : glassPreset === 'frosted' ? '0.075' : '0.044';

  const stopSpeaking = useCallback(() => {
    setIsSpeaking(false);
    if (previewAudioRef.current) {
      try {
        previewAudioRef.current.pause();
        previewAudioRef.current.currentTime = 0;
        if (previewAudioRef.current.src?.startsWith('blob:')) URL.revokeObjectURL(previewAudioRef.current.src);
      } catch {}
      previewAudioRef.current = null;
    }
  }, []);

  const playBase64Wav = useCallback((base64) => {
    stopSpeaking();
    if (!base64) return;
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
    const audio = new Audio(url);
    previewAudioRef.current = audio;
    audio.onplay = () => setIsSpeaking(true);
    audio.onended = () => {
      setIsSpeaking(false);
      URL.revokeObjectURL(url);
      if (previewAudioRef.current === audio) previewAudioRef.current = null;
    };
    audio.onerror = () => {
      setIsSpeaking(false);
      URL.revokeObjectURL(url);
      setSimError('Audio playback failed.');
    };
    audio.play().catch(() => {
      setIsSpeaking(false);
      setSimError('Audio autoplay blocked by browser.');
    });
  }, [stopSpeaking]);

  const speakText = useCallback(async (text, cfg = draftConfig, voiceOverride = null) => {
    setSimError('');
    const payload = mapCfgToBackend(cfg);
    if (voiceOverride?.id) payload.voice = voiceOverride.id;
    try {
      const res = await fetch(`${API_BASE}/api/tts/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          speaker: payload.voice,
          speed: payload.speed,
          language: payload.language
        })
      });
      if (!res.ok) throw new Error(`TTS preview failed (${res.status})`);
      const data = await res.json();
      if (!data.audio_base64) throw new Error('No audio returned');
      playBase64Wav(data.audio_base64);
    } catch (err) {
      setIsSpeaking(false);
      setSimError(err?.message || OFFLINE_SIM_MSG);
      onNotify?.(`Preview unavailable: ${err?.message || 'Backend offline'}`);
    }
  }, [draftConfig, onNotify, playBase64Wav]);

  const handleLogout = () => {
    stopSpeaking();
    try { localStorage.removeItem(STORAGE_SESSION); } catch {}
    if (onLogout) {
      onLogout();
      return;
    }
    setSession(null);
    onNotify?.('Signed out safely');
  };

  const handleSavePublish = async () => {
    const nextVersion = bumpVersion(savedConfig.version);
    const published = { ...draftConfig, version: nextVersion };
    setPublishError('');
    setPublishingCfg(true);
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`${API_BASE}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(mapCfgToBackend(published))
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        const detail = errBody?.detail || `HTTP ${res.status}`;
        throw new Error(`Save failed (${detail})`);
      }
      const savedRemote = await res.json().catch(() => published);
      if (savedRemote?.storage_warning) {
        throw new Error(`Supabase error: ${savedRemote.storage_warning}`);
      }
      onConfigChange?.(published, { skipPersist: true });
      const vName = VOICES.find((v) => v.id === published.voiceId)?.name || published.voiceId;
      const entry = {
        id: `aud-${Date.now()}`,
        version: nextVersion,
        time: new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
        author: session?.email || session?.name || 'Admin',
        summary: `Published ${vName} (${Number(published.speed).toFixed(2)}x), ${published.tone}, ${published.language}, ${published.replyLength} · saved live.`
      };
      setAuditLog((prev) => [entry, ...prev].slice(0, 30));
      try {
        await fetch(`${API_BASE}/api/audit-logs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify(entry)
        });
      } catch {}
      onNotify?.(`AI Config ${nextVersion} published live!`);
    } catch (err) {
      const msg = err?.message || 'Failed to save voice settings to server.';
      setPublishError(msg);
      onNotify?.(msg);
    } finally {
      setPublishingCfg(false);
    }
  };

  const handleRunSimulator = async (promptText) => {
    const p = (promptText ?? simPrompt).trim() || 'Check my order status';
    setSimPrompt(p);
    setSimLoading(true);
    setSimError('');
    stopSpeaking();
    try {
      const form = new FormData();
      form.append('call_id', 'ADMIN-SIM');
      form.append('history', '[]');
      form.append('voice_settings', JSON.stringify(mapCfgToBackend(draftConfig)));
      form.append('text_override', p);
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`${API_BASE}/api/voice/turn`, { method: 'POST', headers: authHeaders, body: form });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.detail || `Backend returned ${res.status}`);
      }
      const data = await res.json();
      setSimReply(data.reply_text || 'No reply text returned.');
      if (data.audio_base64) playBase64Wav(data.audio_base64);
    } catch {
      setSimReply(OFFLINE_SIM_MSG);
      setSimError(OFFLINE_SIM_MSG);
    } finally {
      setSimLoading(false);
    }
  };

  const handleExportCSV = () => {
    const header = ['Call ID', 'Caller', 'User Email', 'Status', 'Duration (s)', 'Sentiment', 'Quality'];
    const rows = calls.map((c) => [c.callCode || c.id, c.name, c.user_email || '—', c.status, c.durationSec || 0, c.sentiment || 'Neutral', c.aiQualityScore || '']);
    const csv = [header, ...rows].map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `aria-call-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('Exported call logs to CSV');
  };

  const handleExportConfigJSON = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(savedConfig, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `aria-ai-config-${savedConfig.version}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.(`Downloaded aria-ai-config-${savedConfig.version}.json`);
  };

  const handleResetAllDemoData = () => {
    onResetAllData?.();
    onConfigChange?.(DEFAULT_AI_CONFIG);
    setDraftConfig(DEFAULT_AI_CONFIG);
    setAuditLog(DEFAULT_AUDIT);
    setGlassPreset('balanced');
    setConfirmResetOpen(false);
    try {
      localStorage.removeItem(AI_CONFIG_KEY);
      localStorage.removeItem(ORDERS_KEY);
      localStorage.removeItem(CALLS_KEY);
      localStorage.removeItem(STORAGE_AUDIT);
    } catch {}
    onNotify?.('All demo data restored to defaults');
  };

  const filteredCalls = useMemo(() => {
    const q = callSearch.trim().toLowerCase();
    return calls.filter((c) => {
      const sent = (c.sentiment === 'Review' || c.sentiment === 'Negative') ? 'Needs Review' : (c.sentiment || 'Neutral');
      const matchSent = callSentimentFilter === 'All' || sent === callSentimentFilter;
      const matchQ = !q || (c.name || '').toLowerCase().includes(q) || (c.user_email || '').toLowerCase().includes(q) || (c.callCode || '').toLowerCase().includes(q) || (c.summary || '').toLowerCase().includes(q);
      return matchSent && matchQ;
    });
  }, [calls, callSearch, callSentimentFilter]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((o) => {
      const matchStatus = orderStatusFilter === 'All' || o.status === orderStatusFilter;
      const matchQ = !q || (o.order_id || '').toLowerCase().includes(q) || (o.customer_name || '').toLowerCase().includes(q) || (o.items || '').toLowerCase().includes(q);
      return matchStatus && matchQ;
    });
  }, [orders, orderSearch, orderStatusFilter]);

  const toggleActionItem = useCallback((callKey, itemId, defaultDone = false) => {
    const mapKey = `${callKey}:${itemId}`;
    setCheckedMap((prev) => {
      const current = prev[mapKey] !== undefined ? prev[mapKey] : defaultDone;
      const next = !current;
      setCalls?.((cs) =>
        cs.map((c) =>
          getCid(c) !== callKey ? c : { ...c, actionItems: (c.actionItems || []).map((it) => (it.id === itemId ? { ...it, done: next } : it)) }
        )
      );
      return { ...prev, [mapKey]: next };
    });
  }, [setCalls]);

  const persistOrderUpdate = async (orderId, patch, label) => {
    const prevOrder = orders.find((o) => o.order_id === orderId);
    if (!prevOrder) return;
    const nextOrder = { ...prevOrder, ...patch };
    setOrderError('');
    setOrders?.((prev) => prev.map((o) => (o.order_id === orderId ? nextOrder : o)));
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`${API_BASE}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(nextOrder)
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.detail || `Backend returned ${res.status}`);
      }
      const saved = await res.json();
      setOrders?.((prev) => prev.map((o) => (o.order_id === orderId ? { ...o, ...saved } : o)));
      onNotify?.(label);
    } catch (err) {
      setOrders?.((prev) => prev.map((o) => (o.order_id === orderId ? prevOrder : o)));
      const msg = `Failed to save ${orderId}: ${err?.message || 'Backend offline'}`;
      setOrderError(msg);
      onNotify?.(msg);
    }
  };

  const handleStageOrderStatus = (orderId, originalStatus, nextStatus) => {
    setOrderError('');
    setPendingOrderStatuses((prev) => {
      if (nextStatus === originalStatus) {
        const copy = { ...prev };
        delete copy[orderId];
        return copy;
      }
      return { ...prev, [orderId]: nextStatus };
    });
  };

  const handleCancelOrderStatus = (orderId) => {
    setPendingOrderStatuses((prev) => {
      const copy = { ...prev };
      delete copy[orderId];
      return copy;
    });
  };

  const handleSaveOrderStatus = async (orderId) => {
    const nextStatus = pendingOrderStatuses[orderId];
    if (!nextStatus || savingOrderId === orderId) return;
    setOrderError('');
    setSavingOrderId(orderId);
    const patch = { status: nextStatus };
    if (nextStatus === 'Delivered') patch.notes = 'Order has been delivered.';
    else if (nextStatus === 'Cancelled') patch.notes = 'Order has been cancelled.';
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`${API_BASE}/api/orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(patch)
      });
      if (!res.ok) throw new Error('save_failed');
      const savedRow = await res.json();
      setOrders?.((prev) => prev.map((o) => (o.order_id === orderId ? { ...o, ...savedRow } : o)));
      // Reload fresh list from DB so UI matches Supabase exactly
      try {
        const freshRes = await fetch(`${API_BASE}/api/orders?scope=admin`, { headers: authHeaders, cache: 'no-store' });
        if (freshRes.ok) {
          const freshList = await freshRes.json();
          if (Array.isArray(freshList)) setOrders?.(freshList);
        }
      } catch {}
      setPendingOrderStatuses((prev) => {
        const copy = { ...prev };
        delete copy[orderId];
        return copy;
      });
      onNotify?.('Saved');
    } catch {
      // Restore old status and show generic message (details stay server-side)
      setPendingOrderStatuses((prev) => {
        const copy = { ...prev };
        delete copy[orderId];
        return copy;
      });
      setOrderError("Couldn't save order");
      onNotify?.("Couldn't save order");
    } finally {
      setSavingOrderId(null);
    }
  };

  const dashCalls = useMemo(
    () => (Array.isArray(dashData?.calls) ? dashData.calls : calls.filter((c) => String(c.user_email || '').trim())),
    [dashData?.calls, calls]
  );

  const sentimentStats = useMemo(() => {
    const total = Math.max(1, dashCalls.length);
    const pos = dashCalls.filter((c) => String(c.customer_sentiment || c.sentiment || '').toUpperCase() === 'POSITIVE').length;
    const neg = dashCalls.filter((c) => ['NEGATIVE', 'REVIEW', 'NEEDS REVIEW'].includes(String(c.customer_sentiment || c.sentiment || '').toUpperCase())).length;
    const neu = Math.max(0, dashCalls.length - pos - neg);
    return {
      posPct: Math.round((pos / total) * 100),
      neuPct: Math.round((neu / total) * 100),
      negPct: Math.round((neg / total) * 100),
      revPct: Math.round((neg / total) * 100)
    };
  }, [dashCalls]);

  const avgDuration = useMemo(() => {
    if (!calls.length) return '00:00';
    return formatSec(calls.reduce((a, b) => a + (b.durationSec || 0), 0) / calls.length);
  }, [calls]);

  const styleBlock = (
    <style>{`
      :root { --glass-opacity: ${glassOpacityValue}; }
      .aria-glass {
        background: #14161D;
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .aria-glass-strong {
        background: #161922;
        border: 1px solid rgba(255, 255, 255, 0.1);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
      }
      @keyframes shakeX { 0%,100%{transform:translateX(0)} 20%,60%{transform:translateX(-7px)} 40%,80%{transform:translateX(7px)} }
      .animate-shake { animation: shakeX 0.42s ease-in-out; }
      input[type="range"].aria-slider { -webkit-appearance:none; appearance:none; height:6px; border-radius:999px; background:rgba(255,255,255,0.12); outline:none; }
      input[type="range"].aria-slider::-webkit-slider-thumb { -webkit-appearance:none; width:16px; height:16px; border-radius:50%; background:linear-gradient(135deg,#A855F7,#5EEAD4); box-shadow:0 0 12px rgba(168,85,247,0.7); cursor:pointer; border:2px solid #fff; }
    `}</style>
  );

  const ambientBackdrop = (
    <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
      <div className="absolute -top-28 left-[12%] w-[520px] h-[520px] rounded-full bg-purple-600/18 blur-[120px]" />
      <div className="absolute top-[38%] -right-24 w-[480px] h-[480px] rounded-full bg-indigo-500/12 blur-[125px]" />
      <div className="absolute bottom-[-10%] left-[-4%] w-[440px] h-[440px] rounded-full bg-teal-500/12 blur-[115px]" />
    </div>
  );

  // Redirect handled by App.jsx
  if (!session) return null;

  // ============================================================
  // AUTHENTICATED ADMIN WORKSPACE
  // ============================================================
  // Build oldest -> newest full 7-day or 30-day trend series; teal bar = solved
  const trendData = (() => {
    const days = trendRange === '7D' ? 7 : 30;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const buckets = new Map();
    const series = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const entry = { iso, label, calls: 0, solved: 0 };
      buckets.set(iso, entry);
      series.push(entry);
    }
    dashCalls.forEach((c) => {
      const rawDate = c.created_at || c.timestamp || '';
      const parsed = rawDate ? new Date(rawDate) : null;
      const iso = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toISOString().slice(0, 10) : '';
      const b = buckets.get(iso);
      if (!b) return;
      b.calls += 1;
      const st = String(c.resolution_status || c.status || '').toLowerCase();
      if (st === 'solved' || st === 'resolved') b.solved += 1;
    });
    return series;
  })();
  const maxCalls = Math.max(1, ...trendData.map((d) => d.calls));
  const intentBreakdown = (() => {
    if (!dashCalls.length) return [];
    const counts = new Map();
    dashCalls.forEach((c) => {
      const k = c.customer_intent || 'GENERAL_INQUIRY';
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    const colors = ['bg-purple-500', 'bg-teal-400', 'bg-indigo-400', 'bg-amber-400'];
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([label, count], idx) => ({ label, pct: Math.round((count / dashCalls.length) * 100), color: colors[idx % colors.length] }));
  })();
  const followUpCalls = dashCalls.filter((c) =>
    ['unresolved', 'unverified', 'incomplete'].includes(String(c.resolution_status || c.status || '').toLowerCase())
  );
  const navItems = [
    { id: 'dashboard', label: 'Admin Dashboard', icon: LayoutDashboard },
    { id: 'voice-manager', label: 'AI Voice Manager', icon: SlidersHorizontal },
    { id: 'calls', label: 'Call Logs', icon: History },
    { id: 'orders', label: 'Orders & Catalog', icon: Package }
  ];
  const pageTitles = {
    dashboard: 'Admin Dashboard',
    'voice-manager': 'AI Voice Manager',
    calls: 'Call Logs & Transcripts',
    orders: 'Orders & Catalog'
  };

  return (
    <div className="min-h-screen w-full bg-[#08090C] text-[#F3F4F6] font-sans antialiased relative overflow-x-clip">
      {styleBlock}
      {ambientBackdrop}

      <div className="relative z-10 flex min-h-screen p-3 gap-4 items-start">
        {mobileSidebarOpen && <div onClick={() => setMobileSidebarOpen(false)} className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden" />}

        <aside className={`fixed lg:sticky lg:top-3 lg:h-[calc(100vh-1.5rem)] lg:self-start inset-y-3 left-3 z-50 w-[256px] ${sidebarCollapsed ? 'lg:w-[72px] lg:px-2.5' : 'lg:w-[256px]'} shrink-0 aura-brushed-metal border border-white/[0.08] rounded-xl p-4 flex flex-col justify-between overflow-hidden transition-all duration-300 lg:translate-x-0 ${mobileSidebarOpen ? 'translate-x-0' : '-translate-x-[120%]'}`}>
          <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
            <div className={`flex items-center pb-4 mb-4 border-b border-white/[0.08] ${sidebarCollapsed ? 'lg:justify-center lg:px-0 justify-between px-1' : 'justify-between px-1'}`}>
              {!sidebarCollapsed && <AriaLogo size={26} showBadge />}
              {sidebarCollapsed && (
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(false)}
                  title="Expand sidebar"
                  aria-label="Expand sidebar"
                  className="hidden lg:flex w-9 h-9 items-center justify-center rounded-lg text-[#D1D5DB] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className={`${sidebarCollapsed ? 'hidden' : 'hidden lg:flex'} p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] cursor-pointer`}
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => setMobileSidebarOpen(false)} aria-label="Close menu" className="lg:hidden p-1.5 rounded-lg text-[#9CA3AF] hover:text-white"><X className="w-4 h-4" /></button>
            </div>
            <nav className={`space-y-1.5 ${sidebarCollapsed ? 'lg:flex lg:flex-col lg:items-center' : ''}`}>
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    aria-label={item.label}
                    onClick={() => { changePage(item.id); setMobileSidebarOpen(false); }}
                    className={`flex items-center transition-all cursor-pointer rounded-xl text-[13.5px] font-medium ${
                      sidebarCollapsed ? 'w-full px-3.5 py-2.5 gap-3 lg:w-[44px] lg:h-[44px] lg:p-0 lg:justify-center lg:gap-0' : 'w-full px-3.5 py-2.5 gap-3'
                    } ${
                      active ? 'bg-gradient-to-r from-purple-600 to-violet-500 text-white shadow-sm' : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.05]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className={sidebarCollapsed ? 'lg:hidden' : ''}>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className={`mt-4 shrink-0 ${sidebarCollapsed ? 'space-y-2.5 lg:flex lg:flex-col lg:items-center lg:space-y-2' : 'space-y-2.5'}`}>
            {onBackToSite && (
              <button
                type="button"
                onClick={onBackToSite}
                title="Back to Storefront"
                aria-label="Back to Storefront"
                className={`rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[#D1D5DB] text-[12px] font-medium flex items-center justify-center cursor-pointer ${
                  sidebarCollapsed ? 'w-full py-2 gap-1.5 lg:w-[44px] lg:h-[44px] lg:p-0 lg:gap-0' : 'w-full py-2 gap-1.5'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Back to Storefront</span>
              </button>
            )}
            <div className={sidebarCollapsed ? 'aria-glass rounded-xl p-3 space-y-2.5 w-full lg:bg-transparent lg:border-0 lg:shadow-none lg:backdrop-blur-none lg:p-0 lg:flex lg:flex-col lg:items-center lg:space-y-2' : 'aria-glass rounded-xl p-3 space-y-2.5'}>
              <div className={`flex items-center ${sidebarCollapsed ? 'gap-2.5 lg:justify-center lg:gap-0' : 'gap-2.5'}`}>
                <div
                  title={`${session.name} (${user?.email || session.email || 'admin'})`}
                  className={`${sidebarCollapsed ? 'w-9 h-9 lg:w-[44px] lg:h-[44px]' : 'w-9 h-9'} rounded-full bg-gradient-to-br from-purple-500 to-teal-400 flex items-center justify-center text-[12px] font-bold text-white shrink-0`}
                >
                  {initialsOf(session.name || 'Admin')}
                </div>
                <div className={`min-w-0 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                  <div className="text-[13px] font-semibold text-white truncate">{session.name}</div>
                  <div className="text-[11px] text-[#9CA3AF] truncate">{user?.email || session.email || 'admin@gmail.com'}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign Out"
                aria-label="Sign Out"
                className={`rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-200 text-[12px] font-medium flex items-center justify-center cursor-pointer ${
                  sidebarCollapsed ? 'w-full py-1.5 gap-1.5 lg:w-[44px] lg:h-[44px] lg:p-0 lg:gap-0' : 'w-full py-1.5 gap-1.5'
                }`}
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span className={sidebarCollapsed ? 'lg:hidden' : ''}>Sign Out</span>
              </button>
            </div>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col gap-4 transition-all duration-300">
          <header className="aura-brushed-metal border border-white/[0.08] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setMobileSidebarOpen(true)} className="lg:hidden p-2 rounded-xl aria-glass text-[#D1D5DB]"><Menu className="w-4 h-4" /></button>
              <h1 className="text-[18px] sm:text-[20px] font-semibold tracking-tight text-white">{pageTitles[activePage]}</h1>
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[11px] font-medium tabular-nums">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                AI Online · {savedConfig.version}
              </span>
              <span className="hidden xl:inline-flex items-center px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.09] text-[#D1D5DB] text-[11.5px] tabular-nums">
                {activeVoice.name} · {savedConfig.speed.toFixed(1)}x · {activeLangObj.label}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <button type="button" onClick={() => setNotifOpen((v) => !v)} className="w-9 h-9 rounded-xl aria-glass hover:bg-white/[0.08] flex items-center justify-center text-[#D1D5DB] relative cursor-pointer" aria-label="Notifications">
                  <Bell className="w-4 h-4" />
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-purple-400" />
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-72 aria-glass-strong rounded-2xl p-3 z-40 space-y-2">
                    <div className="text-[12px] font-semibold text-white pb-1.5 border-b border-white/[0.08]">Recent Activity</div>
                    {auditLog.slice(0, 3).map((a) => (
                      <div key={a.id} className="text-[11px] text-[#D1D5DB] pb-1.5 border-b border-white/[0.05] last:border-0">
                        <span className="text-[#C084FC] font-semibold">{a.version}</span> · {a.summary}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <button type="button" onClick={() => changePage('voice-manager')} className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-purple-600 to-violet-500 text-white text-[12px] font-medium cursor-pointer">
                <Mic className="w-3.5 h-3.5" />Live Simulator
              </button>
            </div>
          </header>

          {/* PAGE: DASHBOARD */}
          {activePage === 'dashboard' && (
            <div className="space-y-4">
              {dashError && (
                <div className="rounded-xl px-4 py-3 bg-rose-500/15 border border-rose-400/40 text-rose-200 text-[12.5px] flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2"><AlertCircle className="w-4 h-4 shrink-0" />{dashError}</span>
                  <button type="button" onClick={() => setActivePage('dashboard')} className="text-[11px] underline cursor-pointer">Retry</button>
                </div>
              )}
              {(() => {
                const dStats = dashData?.stats;
                const activeCalls = Array.isArray(dashData?.calls) ? dashData.calls : calls;
                const activeOrders = Array.isArray(dashData?.orders) ? dashData.orders : orders;
                const cm = computeCallMetrics(activeCalls);
                const totalUsers = dStats ? dStats.total_users : new Set(activeCalls.map((c) => (c.user_email || '').trim().toLowerCase()).filter(Boolean)).size;
                const totalCalls = dStats ? dStats.total_calls : cm.total;
                const solved = dStats ? dStats.solved : cm.solved;
                const unresolved = dStats ? dStats.unresolved : cm.unresolved;
                const unverified = dStats ? dStats.unverified : cm.unverified;
                const incomplete = dStats ? dStats.incomplete : cm.incomplete;
                const resRate = dStats ? dStats.resolution_rate : cm.resolutionRate;
                const posCount = dStats ? dStats.positive_count : cm.positive;
                const posPct = dStats ? dStats.positive_pct : sentimentStats.posPct;
                const avgHandle = dStats ? formatSec(dStats.avg_duration_sec) : avgDuration;
                const totalOrders = dStats ? dStats.total_orders : activeOrders.length;
                const dashUsers = (Array.isArray(dashData?.users) ? dashData.users : []).filter((u) => {
                  const q = userSearch.trim().toLowerCase();
                  return !q || String(u.email || '').toLowerCase().includes(q);
                });
                return (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 min-[1400px]:grid-cols-6 gap-3">
                      {[
                        { label: 'Total Users', value: dashError ? '—' : String(totalUsers), delta: 'Live', icon: Shield },
                        { label: 'Recorded Calls', value: dashError ? '—' : String(totalCalls), delta: 'Live', icon: PhoneCall },
                        { label: 'AI Resolution Rate', value: dashError ? '—' : `${resRate}%`, delta: `${solved}/${totalCalls}`, icon: Sparkles },
                        { label: 'Avg. Handle Time', value: dashError ? '—' : avgHandle, delta: 'Live', icon: Clock },
                        { label: 'Positive Sentiment', value: dashError ? '—' : `${posPct}%`, delta: `${posCount}/${totalCalls}`, icon: TrendingUp },
                        { label: 'Total Orders', value: dashError ? '—' : String(totalOrders), delta: 'DB', icon: Package }
                      ].map((kpi) => {
                        const Icon = kpi.icon;
                        return (
                          <div key={kpi.label} className="aria-glass rounded-xl p-[14px] h-[96px] flex flex-col justify-between">
                            <div className="flex items-center justify-between gap-2 text-[#9CA3AF] text-[12px] leading-tight">
                              <span className="truncate">{kpi.label}</span>
                              <Icon className="w-4 h-4 text-[#C084FC] shrink-0" />
                            </div>
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-[24px] font-semibold text-white tabular-nums leading-none">{kpi.value}</span>
                              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 tabular-nums shrink-0">{kpi.delta}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        { label: 'Solved', value: dashError ? '—' : solved, cls: 'text-emerald-300 border-emerald-400/25 bg-emerald-500/10' },
                        { label: 'Unresolved', value: dashError ? '—' : unresolved, cls: 'text-amber-300 border-amber-400/25 bg-amber-500/10' },
                        { label: 'Unverified', value: dashError ? '—' : unverified, cls: 'text-rose-300 border-rose-400/25 bg-rose-500/10' },
                        { label: 'Incomplete', value: dashError ? '—' : incomplete, cls: 'text-[#D1D5DB] border-white/15 bg-white/[0.04]' }
                      ].map((st) => (
                        <div key={st.label} className={`h-[48px] rounded-xl border px-4 flex items-center justify-between ${st.cls}`}>
                          <span className="text-[12px] font-medium">{st.label}</span>
                          <span className="text-[16px] font-semibold tabular-nums">{st.value}</span>
                        </div>
                      ))}
                    </div>

                    <div className="aria-glass rounded-xl p-5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-[15px] font-semibold text-white">Users ({dashUsers.length})</h2>
                        <div className="relative w-full sm:w-64">
                          <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input id="admin-users-search" name="adminUsersSearch" type="text" value={userSearch} onChange={(e) => setUserSearch(e.target.value)} placeholder="Search user email..." className="w-full h-8 pl-8 pr-3 rounded-lg bg-[#101217]/80 border border-white/10 text-[12px] text-white outline-none focus:border-purple-400/50" />
                        </div>
                      </div>
                      <div className="overflow-auto max-h-[280px]">
                        <table className="w-full text-left text-[12px] min-w-[700px]">
                          <thead>
                            <tr className="text-[#9CA3AF] border-b border-white/[0.08] text-[11px]">
                              <th className="py-2 px-2">Email</th>
                              <th className="py-2 px-2">Total</th>
                              <th className="py-2 px-2">Solved</th>
                              <th className="py-2 px-2">Unresolved</th>
                              <th className="py-2 px-2">Unverified</th>
                              <th className="py-2 px-2">Incomplete</th>
                              <th className="py-2 px-2">Avg Time</th>
                              <th className="py-2 px-2">Last Call</th>
                            </tr>
                          </thead>
                          <tbody>
                            {dashUsers.length === 0 ? (
                              <tr><td colSpan={8} className="h-[40px] px-2 text-center text-[#6B7280]">{dashError ? 'Unable to load users.' : 'No users found.'}</td></tr>
                            ) : dashUsers.map((u) => (
                              <tr key={u.email} className="h-[40px] border-b border-white/[0.05] hover:bg-white/[0.03] tabular-nums whitespace-nowrap">
                                <td className="px-2 text-[#5EEAD4] font-medium">{u.email}</td>
                                <td className="px-2 text-white font-semibold">{u.total_calls}</td>
                                <td className="px-2 text-emerald-300">{u.solved}</td>
                                <td className="px-2 text-amber-300">{u.unresolved}</td>
                                <td className="px-2 text-rose-300">{u.unverified}</td>
                                <td className="px-2 text-[#9CA3AF]">{u.incomplete}</td>
                                <td className="px-2 text-[#D1D5DB]">{formatSec(u.avg_duration_sec)}</td>
                                <td className="px-2 text-[#9CA3AF]">{u.last_call_at ? new Date(u.last_call_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                );
              })()}

              <div className="aria-glass rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-purple-400/30" style={{ background: 'linear-gradient(100deg, rgba(147,51,234,0.14), rgba(99,102,241,0.08), rgba(45,212,191,0.1))' }}>
                <div className="space-y-2.5">
                  <div className="text-[12px] font-semibold uppercase tracking-wider text-[#5EEAD4] flex items-center gap-1.5"><Zap className="w-3.5 h-3.5" />Live AI Voice Config ({savedConfig.version})</div>
                  <div className="flex flex-wrap gap-2 text-[12px]">
                    <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/15">Voice: <strong className="text-purple-200">{activeVoice.name}</strong></span>
                    <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/15 tabular-nums">Speed: <strong className="text-teal-200">{savedConfig.speed.toFixed(2)}x</strong></span>
                    <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/15">Tone: <strong className="text-indigo-200">{savedConfig.tone}</strong></span>
                    <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/15">Language: <strong className="text-emerald-200">{activeLangObj.label}</strong></span>
                    <span className="px-3 py-1 rounded-full bg-white/[0.06] border border-white/15 tabular-nums">Length: <strong className="text-amber-200">{savedConfig.replyLength} (~{savedConfig.maxWords}w)</strong></span>
                  </div>
                </div>
                <button type="button" onClick={() => changePage('voice-manager')} className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#14B8A6] text-white text-[13px] font-semibold flex items-center gap-1.5 shrink-0 hover:brightness-110 cursor-pointer">
                  <span>Open AI Voice Manager</span><ArrowUpRight className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                <div className="aria-glass rounded-xl p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h2 className="text-[15px] font-semibold text-white">Call Volume &amp; AI Resolution Trend</h2>
                      <p className="text-[11.5px] text-[#9CA3AF]">Violet: Total calls · Teal: Resolved by ARIA</p>
                    </div>
                    <div className="flex gap-1 p-1 rounded-lg bg-white/[0.04] border border-white/10">
                      {['7D', '30D'].map((r) => (
                        <button key={r} type="button" onClick={() => setTrendRange(r)} className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer ${trendRange === r ? 'bg-purple-600 text-white' : 'text-[#9CA3AF] hover:text-white'}`}>{r}</button>
                      ))}
                    </div>
                  </div>
                  <div className="relative h-[280px] w-full">
                    {trendData.every((d) => d.calls === 0) ? (
                      <div className="h-full flex items-center justify-center text-[12.5px] text-[#6B7280]">No calls in this period</div>
                    ) : (
                    <svg viewBox="0 0 560 190" className="w-full h-full overflow-visible">
                      {[0, 0.5, 1].map((t) => <line key={t} x1="20" y1={160 - t * 130} x2="540" y2={160 - t * 130} stroke="rgba(255,255,255,0.06)" strokeDasharray="4 4" />)}
                      {trendData.map((d, i) => {
                        const slot = 520 / trendData.length;
                        const cx = 20 + slot * i + slot / 2;
                        const barW = trendRange === '30D' ? Math.max(3, slot * 0.34) : 14;
                        const h1 = (d.calls / maxCalls) * 128;
                        const h2 = (d.solved / maxCalls) * 128;
                        const showLbl = trendRange === '7D' || i % 5 === 0 || i === trendData.length - 1;
                        return (
                          <g key={d.iso} onMouseEnter={() => setHoveredBar(d)} onMouseLeave={() => setHoveredBar(null)} className="cursor-pointer">
                            <rect x={cx - barW - 1} y={160 - h1} width={barW} height={h1} rx="3" fill="#9333EA" opacity={hoveredBar?.iso === d.iso ? 1 : 0.85} />
                            <rect x={cx + 1} y={160 - h2} width={barW} height={h2} rx="3" fill="#5EEAD4" opacity={hoveredBar?.iso === d.iso ? 1 : 0.85} />
                            {showLbl && <text x={cx} y="180" textAnchor="middle" fill="#9CA3AF" fontSize={trendRange === '30D' ? '9' : '10.5'}>{d.label}</text>}
                          </g>
                        );
                      })}
                    </svg>
                    )}
                    {hoveredBar && (
                      <div className="absolute top-0 right-0 aria-glass-strong rounded-lg px-2.5 py-1.5 text-[11px] tabular-nums">
                        <strong className="text-white">{hoveredBar.label}:</strong> <span className="text-purple-300">{hoveredBar.calls} calls</span> · <span className="text-teal-300">{hoveredBar.solved} solved</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="aria-glass rounded-xl p-5 flex flex-col gap-4">
                  <h2 className="text-[15px] font-semibold text-white">Sentiment &amp; Intent Breakdown</h2>
                  {dashCalls.length === 0 ? (
                    <div className="h-[280px] flex items-center justify-center text-[12.5px] text-[#6B7280]">No data yet</div>
                  ) : (
                    <>
                      <div className="flex items-center gap-5">
                        <svg viewBox="0 0 100 100" className="w-28 h-28 shrink-0 -rotate-90">
                          <circle cx="50" cy="50" r="38" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="12" />
                          <circle cx="50" cy="50" r="38" fill="none" stroke="#34D399" strokeWidth="12" strokeDasharray={`${(sentimentStats.posPct / 100) * 239} 239`} />
                          <circle cx="50" cy="50" r="38" fill="none" stroke="#818CF8" strokeWidth="12" strokeDasharray={`${(sentimentStats.neuPct / 100) * 239} 239`} strokeDashoffset={-((sentimentStats.posPct / 100) * 239)} />
                          <circle cx="50" cy="50" r="38" fill="none" stroke="#F87171" strokeWidth="12" strokeDasharray={`${(sentimentStats.negPct / 100) * 239} 239`} strokeDashoffset={-(((sentimentStats.posPct + sentimentStats.neuPct) / 100) * 239)} />
                        </svg>
                        <div className="space-y-1.5 text-[12px] flex-1">
                          <div className="flex justify-between"><span className="text-emerald-300">● Positive</span><span className="text-white tabular-nums">{sentimentStats.posPct}%</span></div>
                          <div className="flex justify-between"><span className="text-indigo-300">● Neutral</span><span className="text-white tabular-nums">{sentimentStats.neuPct}%</span></div>
                          <div className="flex justify-between"><span className="text-rose-400">● Negative</span><span className="text-white tabular-nums">{sentimentStats.negPct}%</span></div>
                        </div>
                      </div>
                      <div className="space-y-2 text-[11.5px]">
                        {intentBreakdown.map((it) => (
                          <div key={it.label}>
                            <div className="flex justify-between text-[#D1D5DB] mb-1"><span>{it.label}</span><span className="tabular-nums text-white">{it.pct}%</span></div>
                            <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden"><div className={`h-full rounded-full ${it.color}`} style={{ width: `${it.pct}%` }} /></div>
                          </div>
                        ))}
                      </div>
                      {followUpCalls.length > 0 && (
                        <div className="pt-2 border-t border-white/[0.07] space-y-1.5">
                          <div className="text-[11px] font-semibold text-amber-300">Follow-up Queue ({followUpCalls.length})</div>
                          {followUpCalls.slice(0, 3).map((fc) => {
                            const key = getCid(fc);
                            return (
                              <button key={key} type="button" onClick={() => { setSelectedCallId(key); changePage('calls'); }} className="w-full text-left px-2.5 py-1.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/25 text-[11px] text-amber-100 flex justify-between cursor-pointer">
                                <span className="truncate">{fc.name || key}</span>
                                <span className="shrink-0 ml-2 text-amber-300">{fc.resolution_status || 'FOLLOW_UP'}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <div className="aria-glass rounded-xl p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-[15px] font-semibold text-white">Recent Customer Calls</h2>
                    <button type="button" onClick={() => changePage('calls')} className="text-[12px] text-[#C084FC] hover:underline cursor-pointer">View All →</button>
                  </div>
                  <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                    {dashCalls.length === 0 ? (
                      <div className="py-6 text-center text-[12.5px] text-[#6B7280]">No calls yet</div>
                    ) : dashCalls.slice(0, 4).map((c) => {
                      const key = getCid(c);
                      const isNeg = ['NEGATIVE', 'REVIEW', 'NEEDS REVIEW'].includes(String(c.customer_sentiment || c.sentiment || '').toUpperCase());
                      const isPos = String(c.customer_sentiment || c.sentiment || '').toUpperCase() === 'POSITIVE';
                      return (
                      <button key={key} type="button" onClick={() => { setSelectedCallId(key); changePage('calls'); }} className="w-full text-left p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.07] flex flex-wrap items-center justify-between gap-3 cursor-pointer">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-purple-500/80 to-indigo-500/80 flex items-center justify-center text-[11.5px] font-bold text-white">{initialsOf(c.name)}</div>
                          <div>
                            <div className="text-[13px] font-semibold text-white">{c.name}</div>
                            <div className="text-[10.5px] text-[#5EEAD4]/85 truncate">{c.user_email || '—'}</div>
                            <div className="text-[11px] text-[#9CA3AF] tabular-nums">{c.callCode || key} · {formatSec(c.durationSec)} · {c.timestamp}</div>
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${isPos ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300' : isNeg ? 'bg-rose-500/15 border-rose-400/35 text-rose-400' : 'bg-indigo-500/15 border-indigo-400/35 text-indigo-200'}`}>
                          {isPos ? 'Positive' : isNeg ? 'Negative' : 'Neutral'}
                        </span>
                      </button>
                      );
                    })}
                  </div>
                </div>
                <div className="aria-glass rounded-xl p-5 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-[15px] font-semibold text-white">Recent Aura Skincare Orders</h2>
                    <button type="button" onClick={() => setActivePage('orders')} className="text-[12px] text-[#5EEAD4] hover:underline cursor-pointer">Manage →</button>
                  </div>
                  <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                    {[...(Array.isArray(dashData?.orders) ? dashData.orders : orders)]
                      .sort((a, b) => {
                        const dt = String(b.created_at || '').localeCompare(String(a.created_at || ''));
                        if (dt !== 0) return dt;
                        const na = Number((String(a.order_id || '').match(/(\d+)/) || [])[1]) || 0;
                        const nb = Number((String(b.order_id || '').match(/(\d+)/) || [])[1]) || 0;
                        return nb - na;
                      })
                      .slice(0, 4)
                      .map((o) => (
                      <div key={o.order_id} className="p-3 rounded-xl bg-white/[0.03] border border-white/[0.07] flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-white tabular-nums">{o.order_id} · {o.customer_name}</div>
                          <div className="text-[11px] text-[#9CA3AF] truncate">{o.items}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[12.5px] font-semibold text-white tabular-nums">{formatINR(o.total)}</div>
                          <span className={`text-[10px] font-medium ${o.status === 'Delivered' ? 'text-emerald-300' : o.status === 'Shipped' ? 'text-teal-300' : o.status === 'Cancelled' ? 'text-rose-300' : 'text-amber-300'}`}>{o.status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PAGE: AI VOICE MANAGER */}
          {activePage === 'voice-manager' && (
            <div className="space-y-4">
              <div className="aria-glass rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-[13px] text-[#D1D5DB]">Active Version: <strong className="text-white tabular-nums">{savedConfig.version}</strong></span>
                  {publishError
                    ? <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-rose-500/20 border border-rose-400/45 text-rose-200">{publishError}</span>
                    : hasUnsavedChanges
                    ? <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/20 border border-amber-400/40 text-amber-200">Unsaved Changes</span>
                    : <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">All Saved Live</span>}
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => { setPublishError(''); setDraftConfig({ ...DEFAULT_AI_CONFIG, version: savedConfig.version }); onNotify?.('Draft reset to defaults'); }} className="px-3.5 py-2 rounded-xl aria-glass hover:bg-white/[0.08] text-[12.5px] font-medium text-[#D1D5DB] flex items-center gap-1.5 cursor-pointer">
                    <RotateCcw className="w-3.5 h-3.5" />Reset Defaults
                  </button>
                  <button type="button" disabled={publishingCfg} onClick={handleSavePublish} className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] disabled:opacity-50 text-[12.5px] font-semibold text-white flex items-center gap-1.5 shadow-sm hover:brightness-110 cursor-pointer">
                    {publishingCfg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}{publishingCfg ? 'Saving...' : 'Save & Publish Live'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                <div className="xl:col-span-7 space-y-4">
                  <div className="aria-glass rounded-xl p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <h2 className="text-[15px] font-semibold text-white flex items-center gap-2"><Mic className="w-4 h-4 text-[#C084FC]" />1. AI Voice Selection</h2>
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-white/[0.06] border border-white/10 text-[#9CA3AF]">Applies from next call</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {VOICES.map((v) => (
                        <div key={v.id} onClick={() => setDraftConfig((d) => ({ ...d, voiceId: v.id }))} className={`cursor-pointer rounded-xl p-3 border transition-all ${draftConfig.voiceId === v.id ? 'bg-purple-500/20 border-purple-400/60 shadow-[0_0_16px_rgba(147,51,234,0.25)]' : 'bg-white/[0.03] border-white/[0.08] hover:border-white/20'}`}>
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className={`w-8 h-8 rounded-full bg-gradient-to-br ${v.grad} flex items-center justify-center text-[11px] font-bold text-white`}>{v.name.slice(0, 2).toUpperCase()}</div>
                            <button type="button" onClick={(e) => { e.stopPropagation(); speakText(`Hello, I am ${v.name}. Welcome to Aura Skincare.`, draftConfig, v); }} className="px-2 py-1 rounded-lg bg-white/[0.08] hover:bg-purple-500/40 text-[10.5px] font-medium text-white flex items-center gap-1 cursor-pointer"><Play className="w-2.5 h-2.5" />Preview</button>
                          </div>
                          <div className="text-[13px] font-semibold text-white">{v.name}</div>
                          <div className="text-[10.5px] text-[#5EEAD4]">{v.accent}</div>
                          <div className="text-[10.5px] text-[#9CA3AF] mt-0.5">{v.tag}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="aria-glass rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h2 className="text-[15px] font-semibold text-white flex items-center gap-2"><Volume2 className="w-4 h-4 text-[#5EEAD4]" />2. Speaking Speed</h2>
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">Live (next reply)</span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-teal-500/20 border border-teal-400/40 text-teal-200 text-[12px] font-semibold tabular-nums">{draftConfig.speed.toFixed(2)}x</span>
                    </div>
                    <input type="range" min="0.7" max="1.3" step="0.05" value={Math.max(0.7, Math.min(1.3, Number(draftConfig.speed) || 1.0))} onChange={(e) => setDraftConfig((d) => ({ ...d, speed: parseFloat(e.target.value) }))} className="aria-slider w-full" />
                    <div className="flex flex-wrap gap-2">
                      {[['0.7x Slow', 0.7], ['1.0x Normal', 1.0], ['1.15x Brisk', 1.15], ['1.3x Fast', 1.3]].map(([label, val]) => (
                        <button key={label} type="button" onClick={() => setDraftConfig((d) => ({ ...d, speed: val }))} className={`px-3 py-1 rounded-full text-[11.5px] font-medium border tabular-nums cursor-pointer ${Math.abs(draftConfig.speed - val) < 0.01 ? 'bg-teal-500/25 border-teal-400/50 text-teal-100' : 'bg-white/[0.04] border-white/10 text-[#D1D5DB]'}`}>{label}</button>
                      ))}
                    </div>
                  </div>

                  <div className="aria-glass rounded-xl p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <h2 className="text-[15px] font-semibold text-white flex items-center gap-2"><Sparkles className="w-4 h-4 text-[#C084FC]" />3. Conversation Tone</h2>
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">Live (next reply)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {TONES.map((t) => (
                        <button key={t.id} type="button" onClick={() => setDraftConfig((d) => ({ ...d, tone: t.id }))} className={`text-left p-3 rounded-xl border cursor-pointer ${draftConfig.tone === t.id ? 'bg-purple-500/20 border-purple-400/60 text-white' : 'bg-white/[0.03] border-white/[0.08] text-[#D1D5DB] hover:border-white/20'}`}>
                          <div className="text-[13px] font-semibold">{t.id}</div>
                          <div className="text-[11px] text-[#9CA3AF] mt-0.5">{t.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="aria-glass rounded-xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h2 className="text-[15px] font-semibold text-white flex items-center gap-2"><Globe className="w-4 h-4 text-indigo-300" />4. Language &amp; Region</h2>
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-white/[0.06] border border-white/10 text-[#9CA3AF]">Applies from next call</span>
                      </div>
                      <label className="flex items-center gap-2 text-[12px] text-[#D1D5DB] cursor-pointer">
                        <input type="checkbox" checked={draftConfig.autoDetectLang} onChange={(e) => setDraftConfig((d) => ({ ...d, autoDetectLang: e.target.checked, ...(e.target.checked ? { language: 'Auto-detect' } : {}) }))} className="accent-teal-400" />Auto-detect language
                      </label>
                    </div>
                    {draftConfig.autoDetectLang && (
                      <div className="text-[11px] text-teal-200 bg-teal-500/10 border border-teal-400/30 rounded-lg px-2.5 py-1.5">
                        Auto-detect is ON — overrides manual language choice and mirrors the caller&apos;s language.
                      </div>
                    )}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                      {LANGUAGES.map((l) => {
                        const isOverridden = draftConfig.autoDetectLang && l.code !== 'Auto-detect';
                        const isSelected = draftConfig.autoDetectLang ? l.code === 'Auto-detect' : draftConfig.language === l.code;
                        return (
                          <button
                            key={l.code}
                            type="button"
                            disabled={isOverridden}
                            onClick={() => setDraftConfig((d) => ({ ...d, language: l.code, autoDetectLang: l.code === 'Auto-detect' }))}
                            className={`text-left p-2.5 rounded-xl border ${isSelected ? 'bg-indigo-500/25 border-indigo-400/60 text-white' : 'bg-white/[0.03] border-white/[0.08] text-[#D1D5DB]'} ${isOverridden ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                          >
                            <div className="text-[12.5px] font-semibold">{l.label}</div>
                            <div className="text-[10.5px] text-[#9CA3AF]">{isOverridden ? 'Overridden' : l.sub}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="aria-glass rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-[15px] font-semibold text-white flex items-center gap-2"><MessageSquare className="w-4 h-4 text-[#C084FC]" />5. Reply Length &amp; Custom Instructions</h2>
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] bg-white/[0.06] border border-white/10 text-[#9CA3AF]">Applies from next call</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {REPLY_LENGTHS.map((rl) => (
                        <button key={rl.id} type="button" onClick={() => setDraftConfig((d) => ({ ...d, replyLength: rl.id, maxWords: rl.defaultWords }))} className={`text-left p-3.5 rounded-xl border cursor-pointer ${draftConfig.replyLength === rl.id ? 'bg-purple-500/20 border-purple-400/60 text-white' : 'bg-white/[0.03] border-white/[0.08] text-[#D1D5DB]'}`}>
                          <div className="text-[13.5px] font-semibold">{rl.id}</div>
                          <div className="text-[11px] text-[#9CA3AF] mt-1">{rl.sub}</div>
                        </button>
                      ))}
                    </div>
                    <div>
                      <div className="flex justify-between text-[12px] text-[#D1D5DB] mb-1.5"><span>Max Words per Reply</span><span className="tabular-nums text-white font-semibold">{draftConfig.maxWords} words ({replyLengthForWords(draftConfig.maxWords)})</span></div>
                      <input type="range" min="15" max="140" step="5" value={draftConfig.maxWords} onChange={(e) => { const w = parseInt(e.target.value, 10); setDraftConfig((d) => ({ ...d, maxWords: w, replyLength: replyLengthForWords(w) })); }} className="aria-slider w-full" />
                    </div>
                    <div className="pt-2 border-t border-white/[0.07]">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <label className="text-[12px] font-medium text-[#D1D5DB]">Custom Instructions</label>
                        <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-500/15 border border-amber-400/35 text-amber-200">Policy always wins (cannot override Section 5)</span>
                      </div>
                      <textarea rows={3} value={draftConfig.customInstructions || ''} onChange={(e) => setDraftConfig((d) => ({ ...d, customInstructions: e.target.value }))} placeholder="Optional promo or phrasing notes (cannot override verification/cancellation/medical policies)..." className="w-full p-3 rounded-xl bg-[#101217]/80 border border-white/[0.1] focus:border-purple-400/60 text-[12.5px] text-white outline-none resize-none" />
                    </div>
                  </div>

                  <div className="aria-glass rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setAdvancedOpen((v) => !v)}
                      className="w-full px-5 py-3.5 flex items-center justify-between text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                    >
                      <div>
                        <div className="text-[14px] font-semibold text-white">Advanced Controls</div>
                        <div className="text-[11px] text-[#9CA3AF]">Behavior, guardrails &amp; editable AI scripts</div>
                      </div>
                      {advancedOpen ? <ChevronUp className="w-4 h-4 text-[#9CA3AF]" /> : <ChevronDown className="w-4 h-4 text-[#9CA3AF]" />}
                    </button>
                    {advancedOpen && (
                      <div className="px-5 pb-5 pt-2 border-t border-white/[0.08] space-y-5">
                        <div className="space-y-3">
                          <h2 className="text-[14px] font-semibold text-white">6. Behavior &amp; Guardrails</h2>
                          {[
                            'Require Order ID + Last 4 phone digits before lookup',
                            'Confirm explicitly before cancel_order'
                          ].map((label) => (
                            <div key={label} className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] text-[12.5px] text-[#D1D5DB]">
                              <span>{label}</span>
                              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 shrink-0">Always on</span>
                            </div>
                          ))}
                          {[
                            ['readOrderIdsSlowly', 'Read Order IDs slowly'],
                            ['autoEscalateFrustrated', 'Auto-escalate frustrated callers']
                          ].map(([key, label]) => (
                            <label key={key} className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06] cursor-pointer text-[12.5px] text-[#D1D5DB]">
                              <span>{label}</span>
                              <input type="checkbox" checked={!!draftConfig[key]} onChange={(e) => setDraftConfig((d) => ({ ...d, [key]: e.target.checked }))} className="accent-purple-500 w-4 h-4 shrink-0" />
                            </label>
                          ))}
                          <div className="pt-2">
                            <div className="flex justify-between text-[12px] text-[#D1D5DB] mb-1.5"><span>Escalation Confidence Threshold</span><span className="tabular-nums text-amber-300 font-semibold">{draftConfig.escalationThreshold}%</span></div>
                            <input type="range" min="50" max="95" step="1" value={draftConfig.escalationThreshold} onChange={(e) => setDraftConfig((d) => ({ ...d, escalationThreshold: parseInt(e.target.value, 10) }))} className="aria-slider w-full" />
                          </div>
                        </div>

                        <div className="space-y-3 pt-2 border-t border-white/[0.07]">
                          <h2 className="text-[14px] font-semibold text-white">7. Editable AI Scripts</h2>
                          {[
                            ['greetingScript', 'Opening Greeting (synced live to Voice Assistant)'],
                            ['verificationScript', 'Verification Prompt'],
                            ['cancelScript', 'Cancellation Confirmation Script'],
                            ['closingScript', 'Closing / Human Handoff Script']
                          ].map(([key, label]) => (
                            <div key={key}>
                              <label className="block text-[11.5px] text-[#D1D5DB] mb-1">{label}</label>
                              <textarea rows={2} value={draftConfig[key]} onChange={(e) => setDraftConfig((d) => ({ ...d, [key]: e.target.value }))} className="w-full p-3 rounded-xl bg-[#101217]/80 border border-white/[0.1] focus:border-purple-400/60 text-[12.5px] text-white outline-none resize-none" />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-3">
                  <div className="aria-glass rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <h2 className="text-[15px] font-semibold text-white">Live Voice &amp; Reply Simulator</h2>
                      <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium ${isSpeaking ? 'bg-teal-500/20 text-teal-300 border border-teal-400/40' : 'bg-white/[0.06] text-[#9CA3AF] border border-white/10'}`}>{isSpeaking ? 'Speaking...' : 'Ready'}</span>
                    </div>
                    <WaveformCanvas isSpeaking={isSpeaking} speed={draftConfig.speed} />
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      <span className="px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-200 border border-purple-400/35">{VOICES.find((v) => v.id === draftConfig.voiceId)?.name}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-200 border border-teal-400/35 tabular-nums">{draftConfig.speed.toFixed(2)}x</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/35">{draftConfig.tone}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-white/[0.08] text-white border border-white/15">{draftConfig.autoDetectLang ? 'Auto-detect' : LANGUAGES.find((l) => l.code === draftConfig.language)?.label}</span>
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/35 tabular-nums">{draftConfig.replyLength} (~{draftConfig.maxWords}w)</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {['Check my order status', 'Cancel my order', 'Recommend serum for dry skin', 'Speak to a human'].map((qp) => (
                        <button key={qp} type="button" onClick={() => handleRunSimulator(qp)} className="px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-purple-500/25 border border-white/10 text-[11px] text-[#D1D5DB] cursor-pointer">{qp}</button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input type="text" value={simPrompt} onChange={(e) => setSimPrompt(e.target.value)} placeholder="Type a custom customer prompt..." className="flex-1 h-10 px-3 rounded-xl bg-[#101217]/80 border border-white/[0.1] text-[12.5px] text-white outline-none focus:border-purple-400/60" />
                      {isSpeaking
                        ? <button type="button" onClick={stopSpeaking} className="px-3.5 h-10 rounded-xl bg-rose-500/25 border border-rose-400/45 text-rose-200 text-[12px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"><Square className="w-3.5 h-3.5" />Stop</button>
                        : <button type="button" disabled={simLoading} onClick={() => handleRunSimulator()} className="px-3.5 h-10 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-[12px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer">{simLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}Test</button>}
                    </div>
                    <div className={`rounded-xl p-3.5 border text-[12.5px] leading-relaxed ${simError ? 'bg-rose-500/10 border-rose-400/35 text-rose-200' : 'bg-purple-500/10 border-purple-400/30 text-[#F3F4F6]'}`}>
                      <span className={`text-[10.5px] font-semibold uppercase tracking-wider block mb-1 ${simError ? 'text-rose-300' : 'text-[#C084FC]'}`}>Live ARIA Output (/api/voice/turn)</span>
                      {simLoading ? 'Waiting for live backend reply...' : (simReply || 'Click Test or pick a prompt to query the live backend.')}
                    </div>
                  </div>

                  <div className="aria-glass rounded-xl p-5">
                    <h3 className="text-[14px] font-semibold text-white mb-3">Configuration Audit Log</h3>
                    <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                      {auditLog.length === 0 ? (
                        <div className="text-[12px] text-[#6B7280] text-center py-4">No saved changes yet. Click Save &amp; Publish Live to log a change.</div>
                      ) : auditLog.map((a) => (
                        <div key={a.id} className="p-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] text-[11.5px]">
                          <div className="flex items-center justify-between mb-1">
                            <span className="px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-200 font-semibold tabular-nums">{a.version}</span>
                            <span className="text-[#9CA3AF] text-[10.5px]">{a.time}</span>
                          </div>
                          <p className="text-[#D1D5DB]">{a.summary}</p>
                          <div className="text-[10px] text-[#6B7280] mt-1">by {a.author}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PAGE: CALL LOGS */}
          {activePage === 'calls' && (
            <div className="space-y-3">
              <div className="aria-glass rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                  <div className="relative flex-1 max-w-xs">
                    <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input type="text" value={callSearch} onChange={(e) => setCallSearch(e.target.value)} placeholder="Search caller, code, summary..." className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#101217]/80 border border-white/10 text-[12.5px] text-white outline-none focus:border-purple-400/50" />
                  </div>
                  {['All', 'Positive', 'Neutral', 'Needs Review'].map((s) => (
                    <button key={s} type="button" onClick={() => setCallSentimentFilter(s)} className={`px-3 py-1.5 rounded-full text-[11.5px] font-medium border cursor-pointer ${callSentimentFilter === s ? 'bg-purple-600/80 border-purple-400/60 text-white' : 'bg-white/[0.04] border-white/10 text-[#D1D5DB]'}`}>{s}</button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={refreshingCalls}
                    onClick={handleRefreshCalls}
                    className="px-3.5 py-2 rounded-xl aria-glass hover:bg-white/[0.08] disabled:opacity-50 text-[12px] font-medium text-[#D1D5DB] flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingCalls ? 'animate-spin text-[#C084FC]' : ''}`} />
                    <span>{refreshingCalls ? 'Refreshing...' : 'Refresh'}</span>
                  </button>
                  <button type="button" onClick={handleExportCSV} className="px-3.5 py-2 rounded-xl aria-glass hover:bg-white/[0.08] text-[12px] font-medium text-[#5EEAD4] flex items-center gap-1.5 cursor-pointer">
                    <Download className="w-3.5 h-3.5" />Export CSV
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                <div className="lg:col-span-3 aria-glass rounded-xl p-3 space-y-2 max-h-[640px] overflow-y-auto">
                  {refreshingCalls ? (
                    <div className="flex items-center justify-center gap-2 text-[12px] text-[#9CA3AF] py-6">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C084FC]" />Loading calls...
                    </div>
                  ) : filteredCalls.length === 0 ? <div className="text-[12px] text-[#6B7280] text-center py-6">No matching calls</div> : filteredCalls.map((c) => {
                    const key = getCid(c);
                    return (
                    <button key={key} type="button" onClick={() => setSelectedCallId(key)} className={`w-full text-left p-3 rounded-xl border cursor-pointer ${getCid(selectedCall) === key ? 'bg-purple-500/20 border-purple-400/50' : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.06]'}`}>
                      <div className="flex items-center justify-between"><span className="text-[13px] font-semibold text-white truncate">{c.name}</span><span className="text-[11px] text-[#9CA3AF] tabular-nums">{formatSec(c.durationSec)}</span></div>
                      <div className="text-[10.5px] text-[#5EEAD4]/85 truncate mt-0.5">{c.user_email || '—'}</div>
                      <div className="text-[11px] text-[#9CA3AF] mt-0.5 tabular-nums">{c.callCode || key} · {c.status}</div>
                    </button>
                    );
                  })}
                </div>

                {selectedCall && (
                  <div className="lg:col-span-5 aria-glass rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
                      <div>
                        <h3 className="text-[16px] font-semibold text-white">{selectedCall.name}</h3>
                        <p className="text-[11.5px] text-[#9CA3AF] tabular-nums">{selectedCall.user_email || '—'} · {selectedCall.timestamp} · {selectedCall.callCode || selectedCall.id}</p>
                      </div>
                      <span className="text-[13px] font-semibold text-[#5EEAD4] tabular-nums">{formatSec(selectedCall.durationSec)}</span>
                    </div>

                    {activeCallAudioSrc && (
                      <audio
                        ref={callAudioRef}
                        src={activeCallAudioSrc}
                        preload="metadata"
                        onLoadedMetadata={(e) => handleCallAudioMetadata(e.currentTarget)}
                        onDurationChange={(e) => {
                          if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
                            setCallAudioDuration(e.currentTarget.duration);
                          }
                        }}
                        onTimeUpdate={(e) => {
                          if (!callProbingRef.current) setCallPlaySec(e.currentTarget.currentTime || 0);
                        }}
                        onEnded={() => setIsPlayingCall(false)}
                        onError={() => {
                          setIsPlayingCall(false);
                          setCallAudioError('Failed to load call recording.');
                        }}
                      />
                    )}
                    <div className="rounded-xl p-3.5 bg-white/[0.04] border border-white/10 space-y-2.5">
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="font-medium text-[#E5E7EB]">
                          {hasRealCallRecording ? 'Play Call Recording' : 'Play Summary (AI Audio)'}
                        </span>
                        {!hasRealCallRecording && <span className="text-[10.5px] text-[#9CA3AF]">No recording stored</span>}
                      </div>
                      <div className="flex items-center gap-3">
                        <button type="button" disabled={callLoadingAudio} onClick={handleToggleCallPlay} className="w-9 h-9 rounded-full bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white flex items-center justify-center shrink-0 cursor-pointer">
                          {callLoadingAudio ? <Loader2 className="w-4 h-4 animate-spin" /> : isPlayingCall ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                        </button>
                        <svg viewBox="0 0 240 40" aria-label="Seek summary audio" className={`flex-1 h-10 ${Boolean(activeCallAudioSrc) && !callAudioError && ((Number.isFinite(callAudioDuration) && callAudioDuration > 0) || (Number(selectedCall?.duration_sec ?? selectedCall?.durationSec) || 0) > 0) ? 'cursor-pointer' : 'cursor-default'}`} onClick={(e) => {
                          const maxTr = (selectedCall.transcript || []).reduce((mx, l) => {
                            const m = String(l.time || l.timestamp || '').match(/(\d+):(\d{2})/);
                            return Math.max(mx, m ? Number(m[1]) * 60 + Number(m[2]) : 0, Number(l.sec) || 0);
                          }, 0);
                          const total = Number.isFinite(callAudioDuration) && callAudioDuration > 0
                            ? callAudioDuration
                            : (Number(selectedCall?.duration_sec ?? selectedCall?.durationSec) || maxTr || 0);
                          if (!activeCallAudioSrc || !callAudioRef.current || total <= 0) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const target = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * total;
                          callAudioRef.current.currentTime = target;
                          setCallPlaySec(target);
                        }}>
                          {Array.from({ length: 48 }).map((_, i) => {
                            const h = 8 + Math.abs(Math.sin(i * 0.55 + (selectedCall.durationSec || 60))) * 26;
                            const total = Math.max(1, Number.isFinite(callAudioDuration) && callAudioDuration > 0 ? callAudioDuration : (Number(selectedCall?.duration_sec ?? selectedCall?.durationSec) || 60));
                            const played = Boolean(activeCallAudioSrc) && i / 48 <= callPlaySec / total;
                            return <rect key={i} x={i * 5} y={20 - h / 2} width="3" height={h} rx="1.5" fill={played ? '#5EEAD4' : 'rgba(168,85,247,0.45)'} />;
                          })}
                        </svg>
                      </div>
                      {(() => {
                        const maxTr = (selectedCall.transcript || []).reduce((mx, l) => {
                          const m = String(l.time || l.timestamp || '').match(/(\d+):(\d{2})/);
                          return Math.max(mx, m ? Number(m[1]) * 60 + Number(m[2]) : 0, Number(l.sec) || 0);
                        }, 0);
                        const effDur = Number.isFinite(callAudioDuration) && callAudioDuration > 0
                          ? callAudioDuration
                          : (Number(selectedCall?.duration_sec ?? selectedCall?.durationSec) || maxTr || 0);
                        const seekTo = (val) => {
                          if (!callAudioRef.current || !activeCallAudioSrc || effDur <= 0) return;
                          const next = Math.max(0, Math.min(effDur, Number(val) || 0));
                          callAudioRef.current.currentTime = next;
                          setCallPlaySec(next);
                        };
                        return (
                          <>
                            <input
                              type="range"
                              min={0}
                              max={effDur || 1}
                              step={0.1}
                              value={Math.min(callPlaySec, effDur || 1)}
                              disabled={effDur <= 0 || !activeCallAudioSrc || Boolean(callAudioError)}
                              onInput={(e) => seekTo(e.currentTarget.value)}
                              onChange={(e) => seekTo(e.currentTarget.value)}
                              className="w-full h-1.5 accent-purple-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              aria-label="Seek call recording"
                            />
                            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] tabular-nums">
                              <span>
                                {callLoadingAudio
                                  ? 'Generating summary audio...'
                                  : callAudioError
                                  ? callAudioError
                                  : hasRealCallRecording
                                  ? `${formatSec(callPlaySec)} / ${effDur > 0 ? formatSec(effDur) : '--:--'}`
                                  : activeCallAudioSrc
                                  ? `Summary: ${formatSec(callPlaySec)} / ${effDur > 0 ? formatSec(effDur) : '--:--'}`
                                  : 'Click play for summary audio'}
                              </span>
                              <button type="button" disabled={!activeCallAudioSrc} onClick={() => setCallPlaySpeed((s) => (s === 1 ? 1.25 : s === 1.25 ? 1.5 : 1))} className="px-2 py-0.5 rounded bg-white/[0.08] disabled:opacity-40 text-white font-medium cursor-pointer disabled:cursor-not-allowed">{callPlaySpeed}x</button>
                            </div>
                          </>
                        );
                      })()}
                    </div>

                    <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                      {(selectedCall.transcript || []).map((line, i) => {
                        const spk = String(line.speaker || '').toUpperCase();
                        const isTool = spk === 'TOOL';
                        const isAI = !isTool && spk !== 'CUSTOMER' && spk !== 'USER';
                        const speakerLabel = isAI ? (selectedCall.voice_settings?.voice_name || line.speaker) : line.speaker;
                        const latencyMs = line.latency_ms ?? line.latency?.total_ms ?? null;
                        if (isTool) {
                          return (
                            <div key={i} className="px-2.5 py-1.5 rounded-lg text-[11px] font-mono bg-gradient-to-r from-purple-500/15 to-teal-500/15 border border-teal-400/30 text-teal-100 flex items-center gap-2">
                              <span className="text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-purple-500/30 text-purple-100 shrink-0">TOOL</span>
                              <span className="break-all flex-1">{line.text}</span>
                              {line.time && <span className="text-[10px] text-[#9CA3AF] tabular-nums shrink-0">{line.time}</span>}
                            </div>
                          );
                        }
                        return (
                          <div key={i} className="p-3 rounded-xl text-[12.5px] bg-white/[0.03] border border-white/[0.06] text-[#D1D5DB]">
                            <div className="flex items-center gap-2 mb-1">
                              <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${isAI ? 'bg-purple-500/30 text-purple-200' : 'bg-teal-500/30 text-teal-200'}`}>{speakerLabel}</span>
                              {line.time && <span className="text-[10.5px] text-[#9CA3AF] tabular-nums">{line.time}</span>}
                              {isAI && latencyMs != null && <span className="ml-auto text-[10px] text-[#5EEAD4] tabular-nums">{latencyMs}ms</span>}
                            </div>
                            {line.text}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {selectedCall && (
                  <div className="lg:col-span-4 space-y-3">
                    <div className="aria-glass rounded-xl p-4">
                      <h3 className="text-[14px] font-semibold text-white mb-2 flex items-center gap-1.5"><Sparkles className="w-4 h-4 text-[#C084FC]" />AI Summary</h3>
                      <p className="text-[12.5px] text-[#D1D5DB] leading-relaxed">{selectedCall.summary || 'No summary generated.'}</p>
                    </div>
                    <div className="aria-glass rounded-xl p-4">
                      <button type="button" onClick={() => setShowToolTrace((v) => !v)} className="w-full flex items-center justify-between text-[14px] font-semibold text-white cursor-pointer">
                        <span className="flex items-center gap-1.5"><Terminal className="w-4 h-4 text-[#5EEAD4]" />Call Metadata &amp; Notes</span>
                        {showToolTrace ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      {showToolTrace && (
                        <pre className="mt-3 p-3 rounded-xl bg-black/40 border border-white/10 text-[11px] text-teal-200 font-mono overflow-x-auto whitespace-pre-wrap">
                          {JSON.stringify({
                            code: selectedCall.callCode || selectedCall.call_id,
                            status: selectedCall.status,
                            customer_intent: selectedCall.customer_intent || null,
                            order_id: selectedCall.order_id || null,
                            tools_used: selectedCall.tools_used || selectedCall.toolsUsed || [],
                            voice_settings: selectedCall.voice_settings || null,
                            quality: selectedCall.aiQualityScore,
                            notes: selectedCall.notes
                          }, null, 2)}
                        </pre>
                      )}
                    </div>
                    <div className="aria-glass rounded-xl p-4">
                      <h3 className="text-[14px] font-semibold text-white mb-2.5">Action Items</h3>
                      <div className="space-y-2">
                        {(selectedCall.actionItems || []).length === 0 ? (
                          <div className="text-[12px] text-[#6B7280]">No action items</div>
                        ) : (selectedCall.actionItems || []).map((it) => {
                          const callKey = getCid(selectedCall);
                          const mapKey = `${callKey}:${it.id}`;
                          const done = checkedMap[mapKey] !== undefined ? checkedMap[mapKey] : !!it.done;
                          return (
                            <label key={it.id} className="flex items-start gap-2.5 text-[12.5px] text-[#D1D5DB] cursor-pointer">
                              <input type="checkbox" checked={done} onChange={() => toggleActionItem(callKey, it.id, !!it.done)} className="accent-purple-500 mt-0.5" />
                              <span className={done ? 'line-through text-[#6B7280]' : ''}>{it.text}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PAGE: ORDERS & CATALOG */}
          {activePage === 'orders' && (
            <div className="space-y-4">
              <div className="aria-glass rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-xs">
                    <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input id="admin-orders-search" name="adminOrdersSearch" type="text" value={orderSearch} onChange={(e) => setOrderSearch(e.target.value)} placeholder="Search order ID, customer, product..." className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#101217]/80 border border-white/10 text-[12.5px] text-white outline-none focus:border-purple-400/50" />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {['All', 'Processing', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'].map((st) => (
                      <button key={st} type="button" onClick={() => setOrderStatusFilter(st)} className={`px-3 py-1 rounded-full text-[11.5px] font-medium border cursor-pointer ${orderStatusFilter === st ? 'bg-teal-500/25 border-teal-400/50 text-teal-100' : 'bg-white/[0.04] border-white/10 text-[#D1D5DB]'}`}>{st}</button>
                    ))}
                    <button type="button" onClick={() => { setAddOrderOpen((v) => !v); setAddOrderError(''); }} className="ml-1 px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#14B8A6] text-white text-[12px] font-semibold flex items-center gap-1 cursor-pointer hover:brightness-110">
                      <Plus className="w-3.5 h-3.5" />Add Order
                    </button>
                  </div>
                </div>
                {addOrderOpen && (
                  <form onSubmit={handleAddOrder} className="rounded-xl p-3.5 bg-[#101217]/90 border border-purple-400/30 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[12px]">
                      <input type="text" required value={newOrder.order_id} onChange={(e) => setNewOrder((o) => ({ ...o, order_id: e.target.value }))} placeholder="Order ID (e.g. ORD-201)" className="h-9 px-3 rounded-lg bg-[#1A1C24] border border-white/10 text-white outline-none focus:border-purple-400/60" />
                      <input type="text" required value={newOrder.customer_name} onChange={(e) => setNewOrder((o) => ({ ...o, customer_name: e.target.value }))} placeholder="Customer name" className="h-9 px-3 rounded-lg bg-[#1A1C24] border border-white/10 text-white outline-none focus:border-purple-400/60" />
                      <input type="text" required maxLength={4} value={newOrder.phone_last4} onChange={(e) => setNewOrder((o) => ({ ...o, phone_last4: e.target.value.replace(/\D/g, '').slice(0, 4) }))} placeholder="Phone last 4 (e.g. 9876)" className="h-9 px-3 rounded-lg bg-[#1A1C24] border border-white/10 text-white outline-none focus:border-purple-400/60 font-mono" />
                      <input type="number" required min="1" step="1" value={newOrder.total} onChange={(e) => setNewOrder((o) => ({ ...o, total: e.target.value }))} placeholder="Total (₹)" className="h-9 px-3 rounded-lg bg-[#1A1C24] border border-white/10 text-white outline-none focus:border-purple-400/60" />
                      <input type="text" required value={newOrder.items} onChange={(e) => setNewOrder((o) => ({ ...o, items: e.target.value }))} placeholder="Items (e.g. Vitamin C Serum)" className="h-9 px-3 rounded-lg bg-[#1A1C24] border border-white/10 text-white outline-none focus:border-purple-400/60 sm:col-span-2" />
                      <select value={newOrder.payment_type} onChange={(e) => setNewOrder((o) => ({ ...o, payment_type: e.target.value }))} className="h-9 px-2.5 rounded-lg bg-[#1A1C24] border border-white/10 text-white outline-none">
                        <option value="Prepaid">Prepaid</option>
                        <option value="COD">COD</option>
                      </select>
                      <select value={newOrder.status} onChange={(e) => setNewOrder((o) => ({ ...o, status: e.target.value }))} className="h-9 px-2.5 rounded-lg bg-[#1A1C24] border border-white/10 text-white outline-none">
                        {['Processing', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input type="text" value={newOrder.notes} onChange={(e) => setNewOrder((o) => ({ ...o, notes: e.target.value }))} placeholder="Optional notes / ETA" className="flex-1 min-w-[200px] h-8 px-3 rounded-lg bg-[#1A1C24] border border-white/10 text-[12px] text-white outline-none focus:border-purple-400/60" />
                      <div className="flex items-center gap-2">
                        <button type="button" onClick={() => setAddOrderOpen(false)} className="px-3 py-1.5 rounded-lg bg-white/[0.06] text-[#D1D5DB] text-[12px] cursor-pointer">Cancel</button>
                        <button type="submit" disabled={addingOrder} className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-[12px] font-semibold cursor-pointer">{addingOrder ? 'Saving...' : 'Save Order'}</button>
                      </div>
                    </div>
                    {addOrderError && <div className="text-[11.5px] text-rose-300">{addOrderError}</div>}
                  </form>
                )}
                {orderError && (
                  <div className="rounded-xl px-3.5 py-2 bg-rose-500/15 border border-rose-400/35 text-rose-200 text-[12px] flex items-center justify-between">
                    <span>{orderError}</span>
                    <button type="button" onClick={() => setOrderError('')} className="text-[11px] underline cursor-pointer">Dismiss</button>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12.5px] min-w-[760px]">
                    <thead>
                      <tr className="text-[#9CA3AF] border-b border-white/[0.08] text-[11.5px]">
                        <th className="py-2.5 px-2">Order ID</th>
                        <th className="py-2.5 px-2">Customer</th>
                        <th className="py-2.5 px-2">Phone</th>
                        <th className="py-2.5 px-2">Items</th>
                        <th className="py-2.5 px-2">Value</th>
                        <th className="py-2.5 px-2">Notes</th>
                        <th className="py-2.5 px-2">Cancel Eligible</th>
                        <th className="py-2.5 px-2">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredOrders.map((o) => (
                        <tr key={o.order_id} className="border-b border-white/[0.05] hover:bg-white/[0.03]">
                          <td className="py-3 px-2 font-semibold text-white tabular-nums">{o.order_id}</td>
                          <td className="py-3 px-2 text-[#D1D5DB]">{o.customer_name}</td>
                          <td className="py-3 px-2 text-[#9CA3AF] font-mono">{sysSettings.maskPhones ? `••••${o.phone_last4}` : o.phone_last4}</td>
                          <td className="py-3 px-2 text-[#D1D5DB]">{o.items}</td>
                          <td className="py-3 px-2">
                            <div className="font-semibold text-white tabular-nums">{formatINR(o.total)}</div>
                            <div className="text-[10.5px] text-[#9CA3AF]">{o.payment_type || 'Prepaid'}</div>
                          </td>
                          <td className="py-3 px-2 text-[#9CA3AF] max-w-[220px]">
                            {o.status === 'Delivered'
                              ? 'Order has been delivered.'
                              : o.status === 'Cancelled'
                              ? 'Order has been cancelled.'
                              : (o.notes || o.est_delivery)}
                          </td>
                          <td className="py-3 px-2">
                            {(() => {
                              const eligible = o.status === 'Processing';
                              return (
                                <span
                                  title="Auto (Processing only)"
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-medium border ${eligible ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300' : 'bg-white/[0.05] border-white/10 text-[#9CA3AF]'}`}
                                >
                                  {eligible ? 'Eligible' : 'Locked'} · Auto (Processing only)
                                </span>
                              );
                            })()}
                          </td>
                          <td className="py-3 px-2">
                            {(() => {
                              const currentVal = pendingOrderStatuses[o.order_id] ?? o.status;
                              const isDirty = pendingOrderStatuses[o.order_id] !== undefined && pendingOrderStatuses[o.order_id] !== o.status;
                              const isSaving = savingOrderId === o.order_id;
                              return (
                                <div className="flex items-center gap-1.5">
                                  <select
                                    value={currentVal}
                                    disabled={isSaving}
                                    onChange={(e) => handleStageOrderStatus(o.order_id, o.status, e.target.value)}
                                    className="bg-[#12141E] border border-white/15 rounded-lg px-2 py-1 text-[11.5px] text-white outline-none disabled:opacity-50"
                                  >
                                    {['Processing', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'].map((s) => <option key={s} value={s}>{s}</option>)}
                                  </select>
                                  {isDirty && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isSaving}
                                        onClick={() => handleSaveOrderStatus(o.order_id)}
                                        className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
                                      >
                                        {isSaving ? 'Saving...' : 'Save'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isSaving}
                                        onClick={() => handleCancelOrderStatus(o.order_id)}
                                        className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-50 text-[#D1D5DB] text-[11px] cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h2 className="text-[16px] font-semibold text-white mb-3">Aura Skincare Product Catalog</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {CATALOG_PRODUCTS.map((p) => (
                    <div key={p.id} className="aria-glass rounded-xl p-4 flex flex-col justify-between">
                      <div className="rounded-xl bg-black/25 border border-white/[0.06] py-3 mb-3"><ProductSvgArt shape={p.shape} accent={p.accent} /></div>
                      <div>
                        <div className="text-[10.5px] text-[#5EEAD4] font-medium">{p.category} · {p.sizes?.[0]?.label || p.tag}</div>
                        <div className="text-[14.5px] font-semibold text-white mt-0.5">{p.name}</div>
                        <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-white/[0.07]">
                          <span className="text-[15px] font-semibold text-white tabular-nums">{formatINR(p.price)}</span>
                          <span className={`text-[11px] ${p.cod_eligible ? 'text-emerald-300' : 'text-amber-300'}`}>{p.cod_eligible ? p.payment_type : 'Prepaid only'}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
