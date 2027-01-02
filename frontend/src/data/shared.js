export const ORDERS_KEY = 'aria_aura_skincare_orders_v1';
export const CALLS_KEY = 'aria_aura_skincare_calls_v1';
export const USER_KEY = 'aria_aura_skincare_user_v1';
export const AI_CONFIG_KEY = 'aria_ai_config';

export const VOICES = [
  { id: 'aria-neutral', name: 'Aria Neutral', accent: 'Neutral / Global', tag: 'Clear & Balanced · Default', grad: 'from-violet-600 to-indigo-500', pitchMod: 1.0, langPref: 'en-IN' },
  { id: 'elena-warm', name: 'Elena Warm', accent: 'British / Soft', tag: 'Luxury Concierge · Soft', grad: 'from-fuchsia-600 to-purple-500', pitchMod: 1.04, langPref: 'en-GB' },
  { id: 'maya-crisp', name: 'Maya Crisp', accent: 'US / Neutral', tag: 'Energetic · Fast Support', grad: 'from-indigo-500 to-cyan-500', pitchMod: 1.08, langPref: 'en-US' },
  { id: 'nova-calm', name: 'Nova Calm', accent: 'Global / Warm', tag: 'Soothing · Reassuring', grad: 'from-purple-600 to-teal-500', pitchMod: 0.94, langPref: 'en-US' },
  { id: 'aarav-support', name: 'Aarav Support', accent: 'Indian English', tag: 'Indian English · Friendly', grad: 'from-teal-500 to-emerald-500', pitchMod: 0.88, langPref: 'en-IN' },
  { id: 'priya-bilingual', name: 'Priya Bilingual', accent: 'EN / HI', tag: 'English / Hindi · Conversational', grad: 'from-violet-500 to-teal-400', pitchMod: 1.02, langPref: 'hi-IN' }
];

export const LANGUAGES = [
  { code: 'Auto-detect', label: 'Auto-detect', sub: 'Auto EN / HI / Hinglish' },
  { code: 'en-IN', label: 'English (IN)', sub: 'Indian English' },
  { code: 'hi-IN', label: 'Hindi', sub: 'हिन्दी · Devanagari / Voice' },
  { code: 'hinglish', label: 'Hinglish', sub: 'Mix EN + HI' }
];

export const DEFAULT_AI_CONFIG = {
  version: 'v1.0',
  voiceId: 'aria-neutral',
  speed: 1.0,
  pitch: 1.0,
  tone: 'Friendly & Casual',
  language: 'Auto-detect',
  autoDetectLang: true,
  replyLength: 'Short',
  maxWords: 35,
  customInstructions: '',
  requireVerification: true,
  confirmCancel: true,
  readOrderIdsSlowly: true,
  autoEscalateFrustrated: true,
  escalationThreshold: 72,
  greetingScript: "Hello! Welcome to Aura Skincare. I'm Aria. How can I help you today?",
  verificationScript: 'Please share your order ID and last four digits of your registered phone number.',
  cancelScript: "I've verified order {order_id} is still Processing. Please say yes to confirm cancelling {order_id}.",
  closingScript: 'Thank you for choosing Aura Skincare! Wishing you a radiant day ahead.'
};

export const normalizeCallStatus = (raw) => {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'solved' || s === 'resolved' || s === 'completed') return 'RESOLVED';
  if (s === 'unresolved' || s === 'handed_off' || s === 'handed off' || s === 'escalated' || s === 'transferred') return 'UNRESOLVED';
  if (s === 'unverified') return 'UNVERIFIED';
  return 'INCOMPLETE';
};

export const computeCallMetrics = (calls = []) => {
  const list = Array.isArray(calls) ? calls : [];
  const total = list.length;
  let solved = 0;
  let unresolved = 0;
  let unverified = 0;
  let incomplete = 0;
  let handoffs = 0;
  let positive = 0;
  let neutral = 0;
  let negative = 0;
  for (const c of list) {
    const st = normalizeCallStatus(c?.resolution_status || c?.status);
    if (st === 'RESOLVED') solved += 1;
    else if (st === 'UNRESOLVED') unresolved += 1;
    else if (st === 'UNVERIFIED') unverified += 1;
    else incomplete += 1;
    if (c?.handed_off_to_human) handoffs += 1;
    const sent = String(c?.customer_sentiment ?? c?.sentiment ?? 'NEUTRAL').trim().toUpperCase();
    if (sent === 'POSITIVE') positive += 1;
    else if (sent === 'NEGATIVE' || sent === 'REVIEW' || sent === 'NEEDS REVIEW') negative += 1;
    else neutral += 1;
  }
  const resolved = solved;
  const resolutionRate = total ? Math.round((solved / total) * 100) : 0;
  return { total, solved, resolved, unresolved, unverified, incomplete, resolutionRate, handoffs, positive, neutral, negative };
};

export const readAiConfig = () => {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    return raw ? { ...DEFAULT_AI_CONFIG, ...JSON.parse(raw) } : DEFAULT_AI_CONFIG;
  } catch {
    return DEFAULT_AI_CONFIG;
  }
};
