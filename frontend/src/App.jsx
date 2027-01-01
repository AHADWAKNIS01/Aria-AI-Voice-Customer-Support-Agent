import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import {
  Menu,
  X,
  LayoutGrid,
  Radio,
  History,
  Bell,
  ChevronDown,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  CheckCircle2
} from 'lucide-react';
import DashboardView from './components/DashboardView.jsx';
import LandingPage from './components/LandingPage.jsx';
import { LoginPage, SignupPage } from './components/AuthPages.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';

const CallHistoryView = lazy(() => import('./components/CallHistoryView.jsx'));
const VoiceAssistantView = lazy(() => import('./components/VoiceAssistantView.jsx'));
const AdminPortal = lazy(() => import('./components/AdminPortal.jsx'));

const ROUTE_FALLBACK = (
  <div className="min-h-screen bg-[#0A0B0F] flex items-center justify-center text-sm text-white/60">
    Loading...
  </div>
);
import { ORDERS_KEY, CALLS_KEY, USER_KEY, AI_CONFIG_KEY, readAiConfig } from './data/shared.js';
import { INITIAL_ORDERS } from './data/catalog.js';
import { supabase, rowToCall, callToRow, rowToAiConfig, aiConfigToRow, getAuthHeaders, getGuestSessionId } from './lib/supabase.js';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const SESSION_ONLY_KEY = 'aria_session_only_user';
const ADMIN_EMAILS = String(import.meta.env.VITE_ADMIN_EMAILS || 'admin@gmail.com')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const isAdminUser = (u) => {
  if (!u) return false;
  if (String(u?.app_metadata?.role || '').trim().toLowerCase() === 'admin') return true;
  if (String(u?.role || '').trim().toLowerCase() === 'admin') return true;
  const em = String(u.email || '').trim().toLowerCase();
  return Boolean(em && ADMIN_EMAILS.includes(em));
};

const NAV_ITEMS = [
  { id: 'Dashboard', label: 'Dashboard', icon: LayoutGrid, path: '/user/dashboard' },
  { id: 'Voice Assistant', label: 'Voice Assistant', icon: Radio, path: '/user/voice' },
  { id: 'Call History', label: 'Call History', icon: History, path: '/user/history' }
];

const mergeApiSettings = (prev, data) => {
  const voice = data.voice ?? data.voice_id ?? data.voiceId ?? prev.voiceId ?? prev.voice;
  const speed = data.speed != null ? Number(data.speed) : prev.speed;
  const tone = data.tone ?? prev.tone;
  const language = data.language ?? prev.language;
  const autoDetect = data.auto_detect_lang ?? data.autoDetectLang ?? (language === 'Auto-detect');
  const replyLength = data.reply_length ?? data.replyLength ?? prev.replyLength;
  const customInstructions = data.custom_instructions ?? data.customInstructions ?? prev.customInstructions ?? '';
  const maxWords = data.max_words != null ? Number(data.max_words) : prev.maxWords;
  const requireVerification = data.require_verification ?? data.requireVerification ?? prev.requireVerification;
  const confirmCancel = data.confirm_cancel ?? data.confirmCancel ?? prev.confirmCancel;
  const readOrderIdsSlowly = data.read_order_ids_slowly ?? data.readOrderIdsSlowly ?? prev.readOrderIdsSlowly;
  const autoEscalateFrustrated = data.auto_escalate_frustrated ?? data.autoEscalateFrustrated ?? prev.autoEscalateFrustrated;
  const escalationThreshold = data.escalation_threshold != null ? Number(data.escalation_threshold) : prev.escalationThreshold;
  const greetingScript = data.greeting_script ?? data.greetingScript ?? prev.greetingScript;
  const verificationScript = data.verification_script ?? data.verificationScript ?? prev.verificationScript;
  const cancelScript = data.cancel_script ?? data.cancelScript ?? prev.cancelScript;
  const closingScript = data.closing_script ?? data.closingScript ?? prev.closingScript;
  return {
    ...prev,
    voice,
    voiceId: voice,
    speed,
    tone,
    language,
    auto_detect_lang: Boolean(autoDetect),
    autoDetectLang: Boolean(autoDetect),
    reply_length: replyLength,
    replyLength,
    custom_instructions: customInstructions,
    customInstructions,
    max_words: maxWords,
    maxWords,
    require_verification: requireVerification,
    requireVerification,
    confirm_cancel: confirmCancel,
    confirmCancel,
    read_order_ids_slowly: readOrderIdsSlowly,
    readOrderIdsSlowly,
    auto_escalate_frustrated: autoEscalateFrustrated,
    autoEscalateFrustrated,
    escalation_threshold: escalationThreshold,
    escalationThreshold,
    greeting_script: greetingScript,
    greetingScript,
    verification_script: verificationScript,
    verificationScript,
    cancel_script: cancelScript,
    cancelScript,
    closing_script: closingScript,
    closingScript
  };
};

const ADMIN_TAB_TO_PATH = {
  dashboard: '/admin/dashboard',
  'voice-manager': '/admin/controls',
  calls: '/admin/calls',
  orders: '/admin/orders'
};

const parseLocation = () => {
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const callId = params.get('callId') || null;
  if (path === '/') return { view: 'landing', callId: null };
  if (path === '/user/dashboard') return { view: 'app', nav: 'Dashboard', callId: null };
  if (path === '/user/voice') return { view: 'app', nav: 'Voice Assistant', callId: null };
  if (path === '/user/history') return { view: 'app', nav: 'Call History', callId };
  if (path === '/login') return { view: 'login', callId: null };
  if (path === '/signup') return { view: 'signup', callId: null };
  if (path === '/admin/login') return { view: 'login', callId: null };
  if (path === '/admin/signup') return { view: 'signup', callId: null };
  if (path === '/admin/dashboard') return { view: 'admin', adminTab: 'dashboard', callId: null };
  if (path === '/admin/controls') return { view: 'admin', adminTab: 'voice-manager', callId: null };
  if (path === '/admin/calls') return { view: 'admin', adminTab: 'calls', callId };
  if (path === '/admin/orders') return { view: 'admin', adminTab: 'orders', callId: null };
  if (path === '/admin/settings') return { view: 'admin', adminTab: 'dashboard', callId: null };
  return { view: 'landing', fallbackHome: true, callId: null };
};

const AriaLogoMark = () => (
  <img
    src="/aria-logo.png"
    alt="ARIA"
    className="w-7 h-7 object-contain shrink-0 drop-shadow-[0_0_12px_rgba(168,85,247,0.55)]"
  />
);

const mergeOrdersWithSeed = (rows) => {
  const byId = new Map();
  for (const seed of INITIAL_ORDERS) {
    byId.set(String(seed.order_id).toUpperCase(), seed);
  }
  if (Array.isArray(rows)) {
    for (const r of rows) {
      if (r?.order_id) byId.set(String(r.order_id).toUpperCase(), r);
    }
  }
  return Array.from(byId.values()).sort((a, b) => String(a.order_id).localeCompare(String(b.order_id)));
};

export default function App() {
  const loadSeqRef = useRef(0);
  const lastFetchKeyRef = useRef('');
  const [orders, setOrders] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(ORDERS_KEY) || 'null');
      if (Array.isArray(saved) && saved.some((o) => String(o.order_id).startsWith('ORD-10'))) return saved;
    } catch {}
    return INITIAL_ORDERS;
  });

  const [calls, setCalls] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CALLS_KEY) || 'null');
      return Array.isArray(saved) ? saved : [];
    } catch { return []; }
  });

  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
  });
  const [authReady, setAuthReady] = useState(!supabase);
  const [aiConfig, setAiConfig] = useState(() => readAiConfig());

  const initialLoc = parseLocation();
  const [route, setRoute] = useState(initialLoc.view);
  const [activeNav, setActiveNav] = useState(initialLoc.nav || 'Dashboard');
  const [adminTab, setAdminTab] = useState(initialLoc.adminTab || 'dashboard');
  const [selectedCallId, setSelectedCallId] = useState(initialLoc.callId || null);
  const [pendingPath, setPendingPath] = useState(null);
  const [initialCallContext, setInitialCallContext] = useState(null);
  const [autoStartSignal, setAutoStartSignal] = useState(null);

  const [sidebarOpenMobile, setSidebarOpenMobile] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [toast, setToast] = useState(null);
  const isSidebarExpanded = sidebarOpen || sidebarHovered;

  const navigate = useCallback((path, { replace = false } = {}) => {
    const target = path || '/';
    if (replace) window.history.replaceState({}, '', target);
    else if (window.location.pathname + window.location.search !== target) {
      window.history.pushState({}, '', target);
    }
    const loc = parseLocation();
    setRoute(loc.view);
    if (loc.nav) setActiveNav(loc.nav);
    if (loc.adminTab) setAdminTab(loc.adminTab);
    setSelectedCallId(loc.callId || null);
    window.scrollTo(0, 0);
  }, []);

  // Redirect unknown paths cleanly to `/` and listen to browser back/forward
  useEffect(() => {
    if (initialLoc.fallbackHome) {
      window.history.replaceState({}, '', '/');
    }
    const onPop = () => {
      const loc = parseLocation();
      if (loc.fallbackHome) {
        window.history.replaceState({}, '', '/');
      }
      setRoute(loc.view);
      if (loc.nav) setActiveNav(loc.nav);
      if (loc.adminTab) setAdminTab(loc.adminTab);
      setSelectedCallId(loc.callId || null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Refetch orders, calls & settings whenever auth user or admin scope changes (deduped per scope)
  useEffect(() => {
    const adminScope = route === 'admin' && isAdminUser(user) ? '?scope=admin' : '';
    const fetchKey = `${user?.id ?? 'guest'}:${adminScope || 'user'}`;
    if (lastFetchKeyRef.current === fetchKey) return undefined;
    lastFetchKeyRef.current = fetchKey;
    const seq = ++loadSeqRef.current;
    let active = true;
    const isCurrent = () => active && seq === loadSeqRef.current;
    (async () => {
      try {
        const authHeaders = await getAuthHeaders();
        if (!isCurrent()) return;
        const [ordRes, callRes, cfgRes] = await Promise.all([
          fetch(`${API_BASE}/api/orders${adminScope}`, { headers: authHeaders }),
          fetch(`${API_BASE}/api/calls${adminScope}`, { headers: authHeaders }),
          fetch(`${API_BASE}/api/settings`)
        ]);
        if (!isCurrent()) return;
        if (ordRes.ok) {
          const data = await ordRes.json();
          if (isCurrent()) {
            setOrders(Array.isArray(data) && data.length > 0 ? mergeOrdersWithSeed(data) : mergeOrdersWithSeed([]));
          }
        }
        if (callRes.ok) {
          const data = await callRes.json();
          if (isCurrent() && Array.isArray(data)) setCalls(data.map(rowToCall));
        }
        if (cfgRes.ok) {
          const data = await cfgRes.json();
          if (isCurrent() && data && typeof data === 'object') {
            setAiConfig((prev) => mergeApiSettings(prev, data));
          }
        }
      } catch {
        // Backend offline — keep seed/cached orders
      }
    })();
    return () => { active = false; };
  }, [user?.id, route]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live WebSocket sync across tabs (topic-only pings → scoped REST refetch, zero PII on WS)
  const latestUserRef = useRef(user);
  const latestRouteRef = useRef(route);
  useEffect(() => { latestUserRef.current = user; }, [user]);
  useEffect(() => { latestRouteRef.current = route; }, [route]);

  useEffect(() => {
    const wsUrl = API_BASE
      ? `${API_BASE.replace(/^http/i, 'ws')}/ws/updates`
      : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws/updates`;
    let ws = null;
    let closed = false;
    let retryMs = 2000;
    let retryTimer = null;
    let pingTimer = null;

    const refetchTopic = async (topic) => {
      try {
        const curUser = latestUserRef.current;
        const curRoute = latestRouteRef.current;
        const adminScope = curRoute === 'admin' && isAdminUser(curUser) ? '?scope=admin' : '';
        if (topic === 'orders') {
          const headers = await getAuthHeaders();
          const res = await fetch(`${API_BASE}/api/orders${adminScope}`, { headers });
          if (res.ok) {
            const data = await res.json();
            setOrders(Array.isArray(data) && data.length > 0 ? mergeOrdersWithSeed(data) : mergeOrdersWithSeed([]));
          }
        } else if (topic === 'calls') {
          const headers = await getAuthHeaders();
          const res = await fetch(`${API_BASE}/api/calls${adminScope}`, { headers });
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) setCalls(data.map(rowToCall));
          }
        } else if (topic === 'settings') {
          const res = await fetch(`${API_BASE}/api/settings`);
          if (res.ok) {
            const data = await res.json();
            if (data && typeof data === 'object') {
              setAiConfig((prev) => mergeApiSettings(prev, data));
            }
          }
        }
      } catch {
        // Ignore transient offline errors during live refresh
      }
    };

    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        return;
      }
      ws.onopen = () => {
        retryMs = 2000;
        window.__ariaSendWs = (payload) => {
          try {
            if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
          } catch {}
        };
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) ws.send('ping');
        }, 25000);
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg?.type === 'orders' || msg?.type === 'calls' || msg?.type === 'settings') {
            refetchTopic(msg.type);
          }
        } catch {}
      };
      ws.onclose = () => {
        clearInterval(pingTimer);
        if (closed) return;
        retryTimer = setTimeout(connect, retryMs);
        retryMs = Math.min(retryMs * 2, 10000);
      };
      ws.onerror = () => {
        try { ws.close(); } catch {}
      };
    };

    connect();
    return () => {
      closed = true;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      try { ws?.close(); } catch {}
    };
  }, []);

  // Load Supabase session + profile on mount and auth changes (settings come from Render /api/settings)
  const loadSupabaseData = async (authUser) => {
    if (!supabase || !authUser) return;
    try {
      const { data: profile } = await supabase.from('profiles').select('*').eq('id', authUser.id).maybeSingle();
      const nextUser = {
        id: authUser.id,
        name: profile?.full_name || authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || 'User',
        email: profile?.email || authUser.email,
        goal: profile?.skin_goal || 'Radiance',
        role: profile?.role || 'user',
        app_metadata: authUser.app_metadata || {}
      };
      setUser(nextUser);
    } catch {}
  };

  useEffect(() => {
    if (!supabase) {
      setUser(null);
      setAuthReady(true);
      return undefined;
    }
    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      if (data.session?.user) {
        await loadSupabaseData(data.session.user);
      } else {
        setUser(null);
        setCalls([]);
        try { localStorage.removeItem(USER_KEY); } catch {}
        await loadSupabaseData(null);
      }
      if (mounted) setAuthReady(true);
    }).catch(() => {
      if (mounted) {
        setUser(null);
        setAuthReady(true);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session?.user) {
        setUser(null);
        setCalls([]);
        setOrders(INITIAL_ORDERS);
        try { localStorage.removeItem(USER_KEY); } catch {}
      } else {
        loadSupabaseData(session.user);
      }
      setAuthReady(true);
    });
    return () => {
      mounted = false;
      sub?.subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    try { localStorage.setItem(ORDERS_KEY, JSON.stringify(orders)); } catch {}
  }, [orders]);

  useEffect(() => {
    try { localStorage.setItem(CALLS_KEY, JSON.stringify(calls)); } catch {}
  }, [calls]);

  useEffect(() => {
    try {
      if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
      else localStorage.removeItem(USER_KEY);
    } catch {}
  }, [user]);

  useEffect(() => {
    try { localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(aiConfig)); } catch {}
  }, [aiConfig]);

  useEffect(() => {
    const onBeforeUnload = () => {
      try {
        if (sessionStorage.getItem(SESSION_ONLY_KEY) === '1') {
          localStorage.removeItem(USER_KEY);
        }
      } catch {}
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 5500);
    return () => clearTimeout(t);
  }, [toast]);

  const showToast = (message, actionLabel = null, onAction = null) => setToast({ message, actionLabel, onAction });

  const handleStartCall = (topic = null, prompt = null) => {
    const ctx = topic || prompt ? { topic: topic || null, prompt: prompt || null } : null;
    setInitialCallContext(ctx);
    setAutoStartSignal({ topic: topic || null, prompt: prompt || null, ts: Date.now() });
    setSidebarOpenMobile(false);
    navigate('/user/voice');
  };

  const handleOpenCall = (callId) => {
    const cid = callId ? encodeURIComponent(callId) : '';
    const base = route === 'admin' ? '/admin/calls' : '/user/history';
    setSelectedCallId(callId || null);
    setSidebarOpenMobile(false);
    navigate(cid ? `${base}?callId=${cid}` : base);
  };

  const handleSaveCall = async (record) => {
    const key = record.call_id || record.id;
    const enriched = {
      ...record,
      user_id: user?.id || record.user_id || null,
      user_email: user?.email || record.user_email || null,
      guest_session_id: user?.id ? null : (record.guest_session_id || getGuestSessionId())
    };
    setCalls((prev) => [enriched, ...prev.filter((c) => (c.call_id || c.id) !== key)]);
    showToast('Call saved to Call History', 'View →', () => {
      setToast(null);
      handleOpenCall(key);
    });
  };

  const handleSetOrders = useCallback((updater) => {
    setOrders((prev) => (typeof updater === 'function' ? updater(prev) : updater));
  }, []);

  const handleConfigChange = async (nextCfg, { skipPersist = false } = {}) => {
    const resolved = typeof nextCfg === 'function' ? nextCfg(aiConfig) : nextCfg;
    setAiConfig(resolved);
    if (skipPersist) return;
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`;
      }
      await fetch(`${API_BASE}/api/settings`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          speed: resolved.speed,
          tone: resolved.tone,
          voice: resolved.voice || resolved.voiceId,
          language: resolved.language,
          reply_length: resolved.reply_length || resolved.replyLength,
          custom_instructions: resolved.custom_instructions ?? resolved.customInstructions ?? '',
          max_words: resolved.max_words ?? resolved.maxWords,
          require_verification: resolved.require_verification ?? resolved.requireVerification,
          confirm_cancel: resolved.confirm_cancel ?? resolved.confirmCancel,
          read_order_ids_slowly: resolved.read_order_ids_slowly ?? resolved.readOrderIdsSlowly,
          auto_escalate_frustrated: resolved.auto_escalate_frustrated ?? resolved.autoEscalateFrustrated,
          escalation_threshold: resolved.escalation_threshold ?? resolved.escalationThreshold,
          greeting_script: resolved.greeting_script ?? resolved.greetingScript,
          verification_script: resolved.verification_script ?? resolved.verificationScript,
          cancel_script: resolved.cancel_script ?? resolved.cancelScript,
          closing_script: resolved.closing_script ?? resolved.closingScript
        })
      });
    } catch {}
  };

  const openAdmin = (path = '/admin/dashboard') => {
    if (user) {
      navigate(path);
    } else {
      setPendingPath(path);
      navigate('/admin/login');
    }
  };

  const handleAuthSuccess = (nextUser, remember = true) => {
    setUser(nextUser);
    try {
      if (remember) sessionStorage.removeItem(SESSION_ONLY_KEY);
      else sessionStorage.setItem(SESSION_ONLY_KEY, '1');
    } catch {}
    const dest = isAdminUser(nextUser) ? '/admin/dashboard' : '/user/dashboard';
    setPendingPath(null);
    navigate(dest, { replace: true });
    showToast(`Welcome, ${nextUser.name}!`);
  };

  // Redirect signed-in users away from auth pages after session verification
  useEffect(() => {
    if (!authReady) return;
    if (user && (route === 'login' || route === 'signup')) {
      navigate(isAdminUser(user) ? '/admin/dashboard' : '/user/dashboard', { replace: true });
    }
  }, [authReady, route, user, navigate]);

  const handleLogout = async () => {
    if (supabase) await supabase.auth.signOut().catch(() => {});
    try { sessionStorage.removeItem(SESSION_ONLY_KEY); } catch {}
    setCalls([]);
    setOrders(INITIAL_ORDERS);
    setUser(null);
    setShowProfileMenu(false);
    navigate('/');
    showToast('Signed out.');
  };

  const toastBanner = toast && (
    <div className="fixed bottom-5 right-5 z-50 bg-[#1A1C24] border border-purple-400/40 rounded-xl px-4 py-3 flex items-center gap-3 shadow-2xl">
      <CheckCircle2 className="w-4 h-4 text-[#5EEAD4] shrink-0" />
      <span className="text-[12.5px] text-[#F3F4F6]">{toast.message}</span>
      {toast.actionLabel && (
        <button type="button" onClick={toast.onAction} className="text-[12px] font-semibold text-[#C084FC] underline cursor-pointer">
          {toast.actionLabel}
        </button>
      )}
      <button type="button" onClick={() => setToast(null)} className="text-[#9CA3AF] hover:text-white cursor-pointer">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const handleRefreshAdminCalls = useCallback(async () => {
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetch(`${API_BASE}/api/calls?scope=admin`, { headers: authHeaders });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (Array.isArray(data)) setCalls(data.map(rowToCall));
      showToast('Call logs refreshed.');
    } catch (err) {
      showToast(`Refresh failed: ${err?.message || 'Backend offline'}`);
    }
  }, []);

  // /admin/* — protected by verified Supabase session + single admin email allowlist
  if (route === 'admin') {
    return (
      <ProtectedRoute
        isReady={authReady}
        isAllowed={Boolean(user && isAdminUser(user))}
        redirectTo={user ? '/user/dashboard' : '/admin/login'}
        onRedirect={(path) => navigate(path, { replace: true })}
      >
        <Suspense fallback={ROUTE_FALLBACK}>
          <AdminPortal
            user={user}
            orders={orders}
            setOrders={handleSetOrders}
            calls={calls}
            setCalls={setCalls}
            aiConfig={aiConfig}
            onConfigChange={handleConfigChange}
            onRefreshCalls={handleRefreshAdminCalls}
            onBackToSite={() => navigate('/')}
            onLogout={handleLogout}
            onResetAllData={async () => {
              try {
                const headers = {};
                if (supabase) {
                  const { data } = await supabase.auth.getSession();
                  if (data?.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`;
                }
                const res = await fetch(`${API_BASE}/api/demo/reset?reset_calls=true`, { method: 'POST', headers });
                if (res.ok) {
                  const data = await res.json();
                  if (Array.isArray(data.orders)) setOrders(data.orders);
                }
              } catch {
                setOrders(INITIAL_ORDERS);
              }
              setCalls([]);
            }}
            onNotify={(m) => showToast(m)}
            initialTab={adminTab}
            selectedCallIdProp={selectedCallId}
            onTabChange={(tabId) => navigate(ADMIN_TAB_TO_PATH[tabId] || '/admin/dashboard')}
            skipInternalAuth
          />
        </Suspense>
        {toastBanner}
      </ProtectedRoute>
    );
  }

  // / — Landing Page
  if (route === 'landing') {
    return (
      <>
        <LandingPage
          user={user}
          orders={orders}
          onOrderCreated={(ord) => handleSetOrders((prev) => [ord, ...prev.filter((o) => o.order_id !== ord.order_id)])}
          onGoLogin={() => { setPendingPath(null); navigate('/admin/login'); }}
          onGoSignup={() => { setPendingPath(null); navigate('/admin/signup'); }}
          onGoApp={() => navigate('/user/voice')}
          onGoAdmin={() => openAdmin('/admin/dashboard')}
          onNotify={(m) => showToast(m)}
        />
        {toastBanner}
      </>
    );
  }

  // /admin/login
  if (route === 'login') {
    return (
      <>
        <LoginPage
          onBack={() => navigate('/')}
          onGoSignup={() => navigate('/admin/signup')}
          onGoAdmin={() => openAdmin('/admin/dashboard')}
          onSuccess={handleAuthSuccess}
          onNotify={(m) => showToast(m)}
        />
        {toastBanner}
      </>
    );
  }

  // /admin/signup
  if (route === 'signup') {
    return (
      <>
        <SignupPage
          onBack={() => navigate('/')}
          onGoLogin={() => navigate('/admin/login')}
          onSuccess={handleAuthSuccess}
          onNotify={(m) => showToast(m)}
        />
        {toastBanner}
      </>
    );
  }

  // /user/dashboard, /user/voice, /user/history — ZERO login required
  const displayName = user?.name || 'Guest';
  const userInitials = displayName.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
  const followUpCount = calls.filter((c) => c.handed_off_to_human || c.resolution_status === 'UNRESOLVED').length;

  return (
    <div className="min-h-screen lg:h-screen w-full bg-[#08090C] text-[#F3F4F6] font-sans antialiased flex flex-col lg:overflow-hidden selection:bg-purple-500/30">
      <style>{`
        .aura-brushed-metal {
          background-color: rgba(16, 18, 24, 0.9);
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
        }
        .aura-card-surface { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06); }
      `}</style>

      <div className="flex-1 flex flex-col lg:flex-row gap-3 p-3 min-h-0 relative">
        {sidebarOpenMobile && (
          <div onClick={() => setSidebarOpenMobile(false)} className="fixed inset-0 bg-black/60 z-30 lg:hidden" />
        )}

        <aside
          onMouseEnter={() => { if (!sidebarOpen) setSidebarHovered(true); }}
          onMouseLeave={() => setSidebarHovered(false)}
          className={`
            bg-[#101218]/90 backdrop-blur-xl border border-white/[0.08] rounded-xl shrink-0 flex flex-col z-40 overflow-hidden
            fixed lg:static inset-y-3 left-3 transition-all duration-200
            ${isSidebarExpanded ? 'w-[260px]' : 'w-[72px]'}
            ${sidebarOpenMobile ? 'translate-x-0 w-[260px]' : '-translate-x-[115%] lg:translate-x-0'}
          `}
        >
          <div className={`flex items-center px-3.5 pt-3.5 pb-3 ${isSidebarExpanded ? 'justify-between' : 'justify-center'}`}>
            <button type="button" onClick={() => navigate('/')} className="flex items-center gap-2.5 min-w-0 cursor-pointer">
              <AriaLogoMark />
              {isSidebarExpanded && (
                <div className="min-w-0 text-left">
                  <div className="text-[19px] font-medium tracking-[0.12em] text-[#F3F4F6] leading-tight">ARIA</div>
                  <div className="text-[10.5px] text-[#9CA3AF] truncate">Your Skincare AI</div>
                </div>
              )}
            </button>
            {isSidebarExpanded && (
              <button
                type="button"
                onClick={() => { setSidebarOpen((v) => !v); setSidebarHovered(false); setSidebarOpenMobile(false); }}
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                title={sidebarOpen ? 'Collapse sidebar' : 'Pin sidebar open'}
              >
                {sidebarOpen ? <PanelLeftClose className="w-[18px] h-[18px]" /> : <PanelLeftOpen className="w-[18px] h-[18px]" />}
              </button>
            )}
          </div>

          <nav className="px-3 py-2 space-y-1.5 flex-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={!isSidebarExpanded ? item.label : undefined}
                  onClick={() => { setSidebarOpenMobile(false); navigate(item.path); }}
                  className={`w-full flex items-center rounded-xl text-[13px] font-medium transition-all cursor-pointer ${
                    isSidebarExpanded ? 'justify-between px-3.5 py-2.5' : 'justify-center p-2.5'
                  } ${
                    isActive
                      ? 'bg-gradient-to-r from-purple-600 to-violet-500 text-white shadow-[0_0_16px_rgba(168,85,247,0.45)]'
                      : 'text-[#9CA3AF] hover:text-[#F3F4F6] hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    {isSidebarExpanded && <span className="truncate">{item.label}</span>}
                  </span>
                  {isSidebarExpanded && item.id === 'Call History' && (
                    <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-white/15 tabular-nums">{calls.length}</span>
                  )}
                </button>
              );
            })}
          </nav>

          {isSidebarExpanded && (
            <div className="mx-3 mb-3 rounded-xl p-3.5 bg-gradient-to-br from-[#231938]/90 via-[#191C26] to-[#112A2A]/85 border border-purple-500/25 relative overflow-hidden shrink-0">
              <div className="pointer-events-none absolute -bottom-6 -right-6 w-20 h-20 rounded-full bg-teal-400/20 blur-xl" />
              <div className="flex items-center gap-2.5 relative z-10">
                <img src="/aria-logo.png" alt="ARIA" className="w-7 h-7 object-contain" />
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[#F3F4F6] truncate">Aura Skincare</div>
                  <div className="text-[10.5px] text-[#9CA3AF] truncate">Beauty. Naturally.</div>
                </div>
              </div>
            </div>
          )}

          <div className="px-3 pb-3 pt-1 border-t border-white/[0.07] shrink-0">
            <button
              type="button"
              title={!isSidebarExpanded ? (user ? 'Logout' : 'Admin Portal') : undefined}
              onClick={user ? handleLogout : () => openAdmin('/admin/dashboard')}
              className={`w-full flex items-center rounded-lg text-[13px] font-medium text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] cursor-pointer ${
                isSidebarExpanded ? 'gap-2.5 px-3 py-2' : 'justify-center p-2.5'
              }`}
            >
              <LogOut className="w-4 h-4 shrink-0" />
              {isSidebarExpanded && <span>{user ? 'Logout' : 'Admin Login'}</span>}
            </button>
          </div>
        </aside>

        {/* Right Workspace */}
        <div className="flex-1 flex flex-col gap-3 min-w-0 min-h-0">
          <header className="bg-[#101218]/90 backdrop-blur-xl h-11 shrink-0 rounded-xl border border-white/[0.08] px-3.5 flex items-center justify-between gap-2 relative z-20">
            <div className="flex items-center gap-2.5 min-w-0">
              <button type="button" onClick={() => setSidebarOpenMobile(true)} className="lg:hidden p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] cursor-pointer" aria-label="Open Sidebar">
                <Menu className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => { setSidebarOpen((v) => !v); setSidebarHovered(false); }} className="hidden lg:flex p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] cursor-pointer" aria-label="Toggle Sidebar">
                <Menu className="w-4 h-4" />
              </button>
              <h1 className="text-[14px] font-medium text-[#F3F4F6] truncate">ARIA Support</h1>
              <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#101217] border border-white/[0.08] text-[11px] text-[#D1D5DB] shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-[#A855F7] shadow-[0_0_8px_#A855F7]" />
                <span>{activeNav}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 relative">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setShowNotifications((v) => !v); setShowProfileMenu(false); }}
                  className="w-8 h-8 rounded-lg bg-[#1A1C24]/80 hover:bg-[#252834] border border-white/[0.08] flex items-center justify-center text-[#9CA3AF] hover:text-white relative cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-4 h-4" />
                  {followUpCount > 0 && <span className="w-1.5 h-1.5 rounded-full bg-red-500 absolute top-1.5 right-1.5" />}
                </button>
                {showNotifications && (
                  <div className="absolute right-0 mt-2 w-64 bg-[#1A1C24] border border-white/[0.1] rounded-xl p-3 shadow-2xl z-50 text-xs">
                    <div className="font-medium text-[#F3F4F6] pb-2 border-b border-white/[0.08]">Notifications</div>
                    <div className="pt-2 space-y-2 text-[#9CA3AF]">
                      <div className="text-[#D1D5DB]">{orders.length} live orders ready for Aria verification.</div>
                      <div>{calls.length} call records saved.</div>
                    </div>
                  </div>
                )}
              </div>

              {!user ? (
                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-lg bg-[#1A1C24]/80 border border-white/[0.08] text-[11.5px] font-medium text-[#D1D5DB]">
                    Customer
                  </span>
                  <button
                    type="button"
                    onClick={() => openAdmin('/admin/dashboard')}
                    className="px-2.5 py-1 rounded-lg bg-[#1A1C24]/80 hover:bg-[#252834] border border-white/[0.08] text-[11.5px] font-medium text-[#C084FC] cursor-pointer"
                  >
                    Admin
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => { setShowProfileMenu((v) => !v); setShowNotifications(false); }}
                    className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-lg bg-[#1A1C24]/80 hover:bg-[#252834] border border-white/[0.08] cursor-pointer"
                  >
                    <div className="w-6 h-6 rounded-full bg-gradient-to-br from-purple-500 to-teal-400 flex items-center justify-center text-[10px] font-semibold text-white">{userInitials}</div>
                    <span className="hidden sm:inline text-[12px] font-medium text-[#F3F4F6]">{displayName}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF]" />
                  </button>
                  {showProfileMenu && (
                    <div className="absolute right-0 mt-2 w-40 bg-[#1A1C24] border border-white/[0.1] rounded-xl p-1.5 shadow-2xl z-50 text-xs space-y-0.5">
                      <button type="button" onClick={() => { setShowProfileMenu(false); navigate('/'); }} className="w-full text-left px-2.5 py-1.5 rounded-lg text-[#D1D5DB] hover:bg-white/[0.06] cursor-pointer">
                        Store Landing
                      </button>
                      <button type="button" onClick={() => { setShowProfileMenu(false); openAdmin('/admin/dashboard'); }} className="w-full text-left px-2.5 py-1.5 rounded-lg text-[#C084FC] hover:bg-purple-500/15 cursor-pointer">
                        Admin Portal
                      </button>
                      <button type="button" onClick={handleLogout} className="w-full text-left px-2.5 py-1.5 rounded-lg text-red-300 hover:bg-red-500/10 cursor-pointer">
                        Logout
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </header>

          {activeNav === 'Dashboard' && (
            <DashboardView
              orders={orders}
              calls={calls}
              userName={displayName}
              onStartCall={handleStartCall}
              onOpenCall={handleOpenCall}
              onNavigate={(navId) => {
                const match = NAV_ITEMS.find((n) => n.id === navId);
                navigate(match ? match.path : '/user/dashboard');
              }}
            />
          )}

          {activeNav === 'Voice Assistant' && (
            <ProtectedRoute
              isReady={authReady}
              isAllowed={Boolean(user)}
              redirectTo="/login"
              onRedirect={(path) => navigate(path, { replace: true })}
            >
              <Suspense fallback={ROUTE_FALLBACK}>
                <VoiceAssistantView
                  user={user}
                  orders={orders}
                  setOrders={handleSetOrders}
                  onSaveCall={handleSaveCall}
                  onNotify={(msg) => showToast(msg)}
                  autoStartSignal={autoStartSignal}
                  onClearAutoStart={() => setAutoStartSignal(null)}
                  initialCallContext={initialCallContext}
                  onClearInitialContext={() => setInitialCallContext(null)}
                  aiConfig={aiConfig}
                />
              </Suspense>
            </ProtectedRoute>
          )}

          {activeNav === 'Call History' && (
            <Suspense fallback={ROUTE_FALLBACK}>
              <CallHistoryView
                user={user}
                calls={calls}
                selectedCallId={selectedCallId}
                aiConfig={aiConfig}
                onOpenCall={handleOpenCall}
                onOpenLive={() => navigate('/user/voice')}
              />
            </Suspense>
          )}
        </div>
      </div>

      {toastBanner}
    </div>
  );
}
