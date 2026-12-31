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
  { code: 'en-IN', label: 'English (IN)', sub: 'Indian English' },
  { code: 'en-US', label: 'English (US)', sub: 'American English' },
  { code: 'en-GB', label: 'English (UK)', sub: 'British English' },
  { code: 'hi-IN', label: 'Hindi (हिन्दी)', sub: 'Devanagari / Voice' },
  { code: 'hinglish', label: 'Hinglish', sub: 'Mix EN + HI' },
  { code: 'es-ES', label: 'Spanish', sub: 'Español' },
  { code: 'fr-FR', label: 'French', sub: 'Français' }
];

export const DEFAULT_AI_CONFIG = {
  version: 'v2.4',
  voiceId: 'elena-warm',
  speed: 1.0,
  pitch: 1.04,
  tone: 'Luxury Concierge',
  language: 'en-IN',
  autoDetectLang: true,
  replyLength: 'Balanced',
  maxWords: 60,
  requireVerification: true,
  confirmCancel: true,
  readOrderIdsSlowly: true,
  autoEscalateFrustrated: true,
  escalationThreshold: 72,
  greetingScript: "Hello! Welcome to Aura Skincare. I'm Aria. How can I help you today?",
  verificationScript: 'Please share your order ID and last four digits of your registered phone number.',
  cancelScript: "I've confirmed your order is eligible for free cancellation. Shall I go ahead and process an instant refund?",
  closingScript: 'Thank you for choosing Aura Skincare! Wishing you a radiant day ahead.'
};

export const STORE_PRODUCTS = [
  { id: 'lumina-serum', name: 'Lumina Hyaluronic Serum', size: '30ml', price: 2499, stock: 142, category: 'Serums', tag: 'Radiance', accent: 'violet', shape: 'dropper' },
  { id: 'velvet-cloud', name: 'Velvet Cloud Barrier Cream', size: '50ml', price: 1899, stock: 86, category: 'Moisturizers', tag: 'Barrier Repair', accent: 'teal', shape: 'jar' },
  { id: 'hydra-mist', name: 'Hydra Mist Balancing Essence', size: '100ml', price: 1299, stock: 214, category: 'Mists', tag: 'Hydration', accent: 'indigo', shape: 'mist' },
  { id: 'obsidian-oil', name: 'Obsidian Recovery Night Oil', size: '30ml', price: 2899, stock: 58, category: 'Oils', tag: 'Overnight', accent: 'lavender', shape: 'oil' }
];

export const readAiConfig = () => {
  try {
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    return raw ? { ...DEFAULT_AI_CONFIG, ...JSON.parse(raw) } : DEFAULT_AI_CONFIG;
  } catch {
    return DEFAULT_AI_CONFIG;
  }
};
