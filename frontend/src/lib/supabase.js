import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(url && key);

export const supabase = isSupabaseConfigured ? createClient(url, key) : null;

const GUEST_SESSION_KEY = 'aria_guest_session_id';

export const getGuestSessionId = () => {
  try {
    let id = localStorage.getItem(GUEST_SESSION_KEY);
    if (!id) {
      id = `guest_${crypto.randomUUID?.() ?? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`}`;
      localStorage.setItem(GUEST_SESSION_KEY, id);
    }
    return id;
  } catch {
    return 'guest_default';
  }
};

export const getAuthHeaders = async () => {
  if (supabase) {
    try {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (token) return { Authorization: `Bearer ${token}` };
    } catch {}
  }
  return { 'X-Guest-Session': getGuestSessionId() };
};

const normalizeSentiment = (raw) => {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'POSITIVE') return { label: 'Positive', upper: 'POSITIVE' };
  if (s === 'NEGATIVE' || s === 'REVIEW' || s === 'NEEDS REVIEW') return { label: 'Negative', upper: 'NEGATIVE' };
  return { label: 'Neutral', upper: 'NEUTRAL' };
};

export const rowToCall = (r) => {
  const cid = r.call_id || r.id;
  const cname = r.customer_name || r.name || '';
  const sent = normalizeSentiment(r.customer_sentiment ?? r.sentiment);
  return {
    id: r.id || cid,
    call_id: cid,
    callCode: r.call_code || cid,
    user_id: r.user_id ?? null,
    user_email: r.user_email ?? null,
    guest_session_id: r.guest_session_id ?? null,
    order_id: r.order_id ?? null,
    orderId: r.order_id ?? null,
    customer_name: cname,
    name: cname || cid,
    status: r.status,
    type: r.type,
    durationSec: r.duration_sec ?? r.durationSec ?? 0,
    duration_sec: r.duration_sec ?? r.durationSec ?? 0,
    timestamp: r.display_timestamp || (r.created_at ? new Date(r.created_at).toLocaleString() : ''),
    isTicking: false,
    avatarType: r.avatar_type || 'initials',
    aiStatus: r.ai_status || 'Summary',
    sentiment: sent.label,
    aiQualityScore: r.ai_quality_score ?? 85,
    resolution_status: r.resolution_status ?? (r.handed_off_to_human ? 'HANDED_OFF' : 'RESOLVED'),
    handed_off_to_human: Boolean(r.handed_off_to_human),
    call_summary: r.call_summary ?? r.summary ?? '',
    customer_intent: r.customer_intent ?? null,
    customer_verified: Boolean(r.customer_verified),
    customer_sentiment: sent.upper,
    tools_used: r.tools_used ?? r.tool_trace ?? [],
    voice_settings: r.voice_settings ?? null,
    language: r.language ?? null,
    audio_url: r.audio_url ?? r.recording_url ?? null,
    summary: r.summary || r.call_summary || '',
    actionItems: r.action_items || [],
    transcript: r.transcript || [],
    toolsUsed: r.tool_trace || r.tools_used || [],
    notes: r.notes || ''
  };
};

export const callToRow = (c, userId) => {
  const sent = normalizeSentiment(c.customer_sentiment ?? c.sentiment);
  return {
  id: c.id || c.call_id,
  call_id: c.call_id ?? c.id ?? null,
  call_code: c.callCode || c.call_id,
  user_id: userId || c.user_id || null,
  user_email: c.user_email ?? null,
  guest_session_id: c.guest_session_id ?? null,
  customer_name: c.customer_name || c.name || null,
  order_id: c.order_id ?? c.orderId ?? null,
  name: c.name || c.customer_name || null,
  status: c.status,
  type: c.type || 'completed',
  duration_sec: c.duration_sec ?? c.durationSec ?? 0,
  display_timestamp: c.timestamp || null,
  avatar_type: c.avatarType || 'initials',
  ai_status: c.aiStatus || 'Summary',
  sentiment: sent.label,
  ai_quality_score: c.aiQualityScore ?? 85,
  resolution_status: c.resolution_status ?? null,
  handed_off_to_human: Boolean(c.handed_off_to_human),
  call_summary: c.call_summary ?? c.summary ?? '',
  customer_intent: c.customer_intent ?? null,
  customer_verified: Boolean(c.customer_verified),
  customer_sentiment: sent.upper,
  tools_used: c.tools_used ?? [],
  voice_settings: c.voice_settings ?? null,
  language: c.language ?? null,
  audio_url: c.audio_url ?? c.recording_url ?? null,
  summary: c.summary || c.call_summary || '',
  action_items: c.actionItems || [],
  transcript: c.transcript || [],
  tool_trace: c.toolsUsed || [],
  notes: c.notes || ''
  };
};

export const rowToOrder = (r) => ({
  order_id: r.order_id,
  customer_name: r.customer_name,
  phone_last4: r.phone_last4,
  items: r.items,
  total: r.total,
  payment_type: r.payment_type,
  status: r.status,
  est_delivery: r.est_delivery,
  tracking: r.tracking,
  notes: r.notes,
  cancel_eligible: r.cancel_eligible ?? (r.status === 'Processing'),
  user_id: r.user_id ?? null,
  user_email: r.user_email ?? null,
  guest_session_id: r.guest_session_id ?? null
});

export const orderToRow = (o, userId) => ({
  order_id: o.order_id,
  customer_name: o.customer_name,
  phone_last4: o.phone_last4,
  items: o.items,
  total: o.total,
  payment_type: o.payment_type,
  status: o.status,
  est_delivery: o.est_delivery,
  tracking: o.tracking ?? null,
  notes: o.notes ?? null,
  cancel_eligible: o.cancel_eligible ?? (o.status === 'Processing'),
  user_id: userId || o.user_id || null,
  user_email: o.user_email ?? null,
  guest_session_id: o.guest_session_id ?? null
});

export const rowToAiConfig = (r) => ({
  version: r.version,
  voiceId: r.voice_id,
  speed: Number(r.speed),
  pitch: Number(r.pitch),
  tone: r.tone,
  language: r.language,
  autoDetectLang: r.auto_detect_lang,
  replyLength: r.reply_length,
  maxWords: r.max_words,
  customInstructions: r.custom_instructions ?? '',
  requireVerification: r.require_verification,
  confirmCancel: r.confirm_cancel,
  readOrderIdsSlowly: r.read_order_ids_slowly,
  autoEscalateFrustrated: r.auto_escalate_frustrated,
  escalationThreshold: r.escalation_threshold,
  greetingScript: r.greeting_script,
  verificationScript: r.verification_script,
  cancelScript: r.cancel_script,
  closingScript: r.closing_script
});

export const aiConfigToRow = (c) => ({
  version: c.version,
  voice_id: c.voiceId,
  speed: c.speed,
  pitch: c.pitch,
  tone: c.tone,
  language: c.language,
  auto_detect_lang: c.autoDetectLang,
  reply_length: c.replyLength,
  max_words: c.maxWords,
  custom_instructions: c.customInstructions ?? c.custom_instructions ?? '',
  require_verification: c.requireVerification,
  confirm_cancel: c.confirmCancel,
  read_order_ids_slowly: c.readOrderIdsSlowly,
  auto_escalate_frustrated: c.autoEscalateFrustrated,
  escalation_threshold: c.escalationThreshold,
  greeting_script: c.greetingScript,
  verification_script: c.verificationScript,
  cancel_script: c.cancelScript,
  closing_script: c.closingScript
});
