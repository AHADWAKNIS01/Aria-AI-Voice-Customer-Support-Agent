import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Phone,
  Mic,
  MicOff,
  Pause,
  Play,
  UserCheck,
  PhoneOff,
  Volume2,
  VolumeX,
  AudioLines,
  Send,
  AlertTriangle,
  ShieldCheck,
  ShieldAlert,
  Package,
  Terminal,
  RotateCcw,
  Clock,
  Loader2
} from 'lucide-react';

import { VOICES } from '../data/shared.js';

const getVoiceMeta = (cfg) => {
  const id = cfg?.voiceId || cfg?.voice || 'aria-neutral';
  const match = VOICES.find((v) => v.id === id) || VOICES[0];
  return { ...match, firstName: match.name.split(' ')[0] };
};

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const parseTimeToSec = (ts) => {
  const m = String(ts || '').match(/(\d+):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};

const STEPPER_STAGES = [
  { id: 'ready', label: 'Ready' },
  { id: 'listening', label: 'Listening' },
  { id: 'verified', label: 'Verified' },
  { id: 'saved', label: 'Saved' }
];

const MIC_PRESETS = {
  Quiet: { start: 0.022, barge: 0.042 },
  Normal: { start: 0.032, barge: 0.055 },
  Loud: { start: 0.055, barge: 0.085 }
};
const VAD_BARGE_FRAMES = 5;
const VAD_END_SILENCE_MS = 850;
const VAD_MIN_SPEECH_MS = 180;
const VAD_MIN_BLOB_BYTES = 600;
const PRE_ROLL_IDLE_MS = 4000;
const SILENCE_MS = 8000;

const formatTime = (sec) => {
  const safe = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
};

const fillRoundedRect = (ctx, x, y, w, h, r) => {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
  ctx.fill();
};

const statusBadge = (status) => {
  if (status === 'Processing') return 'bg-purple-500/20 border-purple-400/40 text-purple-200';
  if (status === 'Shipped' || status === 'Out for Delivery') return 'bg-teal-500/20 border-teal-400/40 text-teal-200';
  if (status === 'Delivered') return 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200';
  if (status === 'Cancelled') return 'bg-rose-500/20 border-rose-400/40 text-rose-200';
  return 'bg-white/[0.08] border-white/[0.15] text-[#D1D5DB]';
};

const formatINR = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

const mapVoiceSettings = (cfg) => ({
  speed: Math.max(0.7, Math.min(1.3, Number(cfg?.speed) || 1.0)),
  tone: cfg?.tone || 'Friendly & Casual',
  voice: cfg?.voiceId || cfg?.voice || 'aria-neutral',
  auto_detect_lang: Boolean(cfg?.autoDetectLang ?? cfg?.auto_detect_lang ?? cfg?.language === 'Auto-detect'),
  language: (cfg?.autoDetectLang ?? cfg?.auto_detect_lang) ? 'Auto-detect' : (cfg?.language || 'Auto-detect'),
  reply_length: cfg?.replyLength || cfg?.reply_length || 'Short',
  custom_instructions: cfg?.customInstructions ?? cfg?.custom_instructions ?? '',
  max_words: Number(cfg?.maxWords ?? cfg?.max_words) || 35,
  require_verification: cfg?.requireVerification ?? cfg?.require_verification ?? true,
  confirm_cancel: cfg?.confirmCancel ?? cfg?.confirm_cancel ?? true,
  read_order_ids_slowly: cfg?.readOrderIdsSlowly ?? cfg?.read_order_ids_slowly ?? true,
  auto_escalate_frustrated: cfg?.autoEscalateFrustrated ?? cfg?.auto_escalate_frustrated ?? true,
  escalation_threshold: Number(cfg?.escalationThreshold ?? cfg?.escalation_threshold) || 72,
  greeting_script: cfg?.greetingScript ?? cfg?.greeting_script ?? '',
  verification_script: cfg?.verificationScript ?? cfg?.verification_script ?? '',
  cancel_script: cfg?.cancelScript ?? cfg?.cancel_script ?? '',
  closing_script: cfg?.closingScript ?? cfg?.closing_script ?? ''
});

const inferIntent = (tools, textAll) => {
  if (tools.some((t) => t.name === 'cancel_order')) return 'CANCEL_ORDER';
  if (tools.some((t) => t.name === 'transfer_to_human')) return 'HUMAN_HANDOFF';
  if (tools.some((t) => t.name === 'get_order_details')) return 'ORDER_STATUS';
  const low = textAll.toLowerCase();
  if (/cancel|रद्द/.test(low)) return 'CANCEL_ORDER';
  if (/damage|broken|human|agent|टूटा|खराब/.test(low)) return 'HUMAN_HANDOFF';
  if (/return|refund|वापस/.test(low)) return 'RETURN_POLICY';
  if (/order|status|deliver|ship|track|ऑर्डर/.test(low)) return 'ORDER_STATUS';
  return 'GENERAL_INQUIRY';
};

const WaveformCanvas = ({ isActive, mode = 'aria' }) => {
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
    const updateSize = () => {
      if (!containerRef.current || !canvasRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvasRef.current.width = Math.floor(width * dpr);
      canvasRef.current.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    updateSize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateSize) : null;
    if (ro) ro.observe(container);
    else window.addEventListener('resize', updateSize);

    const palette =
      mode === 'customer'
        ? { c1: '45, 212, 191', c2: '52, 211, 153', c3: '99, 102, 241' }
        : mode === 'tool'
        ? { c1: '245, 158, 11', c2: '251, 191, 36', c3: '168, 85, 247' }
        : { c1: '139, 92, 246', c2: '168, 85, 247', c3: '45, 212, 191' };

    let phase = 0;
    const draw = () => {
      if (!canvasRef.current) return;
      ctx.clearRect(0, 0, width, height);
      const cy = height / 2;
      const scale = isActive ? 1.0 : 0.18;
      if (isActive) phase += mode === 'tool' ? 0.05 : 0.03;

      [
        { amp: 28, freq: 0.009, speed: 0.9, color: `rgba(${palette.c1}, 0.22)`, blur: 24, lw: 26 },
        { amp: 20, freq: 0.013, speed: -0.7, color: `rgba(${palette.c3}, 0.14)`, blur: 20, lw: 18 },
        { amp: 14, freq: 0.018, speed: 1.1, color: 'rgba(255, 255, 255, 0.24)', blur: 10, lw: 3 }
      ].forEach((layer, idx) => {
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = layer.color;
        ctx.lineWidth = layer.lw;
        ctx.lineCap = 'round';
        ctx.shadowColor = `rgba(${palette.c2}, 0.5)`;
        ctx.shadowBlur = isActive ? layer.blur : 0;
        for (let i = 0; i <= 84; i++) {
          const t = i / 84;
          const x = t * width;
          const env = 0.4 + 0.6 * Math.sin(t * Math.PI);
          const yOff =
            Math.sin(x * layer.freq + phase * layer.speed + idx * 1.4) * layer.amp * env * scale +
            Math.cos(x * layer.freq * 1.7 - phase * 0.6) * (layer.amp * 0.35) * env * scale;
          if (i === 0) ctx.moveTo(x, cy + yOff);
          else ctx.lineTo(x, cy + yOff);
        }
        ctx.stroke();
        ctx.restore();
      });

      const barCount = 53;
      const spanW = Math.min(width * 0.82, 460);
      const spacing = spanW / barCount;
      const barW = Math.max(2, Math.min(3.4, spacing * 0.5));
      const startX = (width - spanW) / 2;

      for (let i = 0; i < barCount; i++) {
        const norm = (i - (barCount - 1) / 2) / ((barCount - 1) / 2);
        const dist = Math.abs(norm);
        const gaussian = Math.exp(-Math.pow(dist * 2.4, 2));
        const harm = 0.52 + 0.48 * ((Math.sin(phase * 2.5 + i * 0.4) + Math.cos(phase * 1.9 - i * 0.25)) * 0.5);
        const barH = Math.max(3, height * 0.72 * gaussian * (0.42 + 0.58 * harm) * Math.max(0.2, scale));
        const x = startX + i * spacing;
        const y = cy - barH / 2;
        const grad = ctx.createLinearGradient(x, y, x, y + barH);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
        grad.addColorStop(0.45, `rgba(${palette.c2}, 0.95)`);
        grad.addColorStop(1, `rgba(${palette.c3}, 0.8)`);
        ctx.save();
        ctx.fillStyle = grad;
        ctx.shadowColor = `rgba(${palette.c2}, 0.7)`;
        ctx.shadowBlur = isActive && dist < 0.45 ? 12 : 0;
        fillRoundedRect(ctx, x - barW / 2, y, barW, barH, barW / 2);
        ctx.restore();
      }
      if (isActive) animRef.current = requestAnimationFrame(draw);
    };
    draw();

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      animRef.current = null;
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', updateSize);
    };
  }, [isActive, mode]);

  return (
    <div ref={containerRef} className="w-full h-32 sm:h-36 relative select-none">
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
};

export default function VoiceAssistantView({
  user = null,
  orders,
  setOrders,
  onSaveCall,
  onNotify,
  autoStartSignal,
  onClearAutoStart,
  initialCallContext,
  onClearInitialContext,
  aiConfig
}) {
  const [callPhase, setCallPhase] = useState('idle');
  const [voiceStatus, setVoiceStatus] = useState('Idle'); // Idle | Listening | Thinking | Speaking
  const [callId, setCallId] = useState(null);
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isOnHold, setIsOnHold] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [micStatus, setMicStatus] = useState('Mic Ready');
  const [errorBanner, setErrorBanner] = useState(null);
  const [inputText, setInputText] = useState('');
  const [waveformMode, setWaveformMode] = useState('aria');
  const [customerIntent, setCustomerIntent] = useState('—');
  const [verifiedOrder, setVerifiedOrder] = useState(null);
  const [handoffCard, setHandoffCard] = useState(null);
  const [transcript, setTranscript] = useState([]);
  const [toolTrace, setToolTrace] = useState([]);
  const [lastLatency, setLastLatency] = useState(null);
  const [lastAudioUrl, setLastAudioUrl] = useState(null);
  const [isSavingCall, setIsSavingCall] = useState(false);
  const [micSensitivity, setMicSensitivity] = useState('Normal');
  const [resettingDemo, setResettingDemo] = useState(false);
  const [showPreCallModal, setShowPreCallModal] = useState(false);
  const [dontShowPreCallAgain, setDontShowPreCallAgain] = useState(false);
  const PRE_CALL_HIDE_KEY = 'aria_hide_precall_guide_v1';

  useEffect(() => {
    if (!showPreCallModal) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setShowPreCallModal(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showPreCallModal]);

  const callActive = !['idle', 'ended', 'transferred', 'saved'].includes(callPhase);

  // Mutable refs for live Web Audio VAD + barge-in + async turn loop
  const callActiveRef = useRef(false);
  const isMutedRef = useRef(false);
  const isOnHoldRef = useRef(false);
  const ttsEnabledRef = useRef(true);
  const voiceStatusRef = useRef('Idle');
  const aiConfigRef = useRef(aiConfig);
  const transcriptRef = useRef([]);
  const toolTraceRef = useRef([]);
  const verifiedOrderRef = useRef(null);
  const handoffRef = useRef(null);
  const callIdRef = useRef(null);
  const callTokenRef = useRef('');
  const callDurationRef = useRef(0);
  const callStartMsRef = useRef(0);
  const vadThresholdsRef = useRef(MIC_PRESETS.Normal);

  useEffect(() => {
    vadThresholdsRef.current = MIC_PRESETS[micSensitivity] || MIC_PRESETS.Normal;
  }, [micSensitivity]);

  useEffect(() => {
    if (!isSavingCall) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isSavingCall]);

  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const vadTimerRef = useRef(null);
  const isRecordingSpeechRef = useRef(false);
  const isUserSpeakingRef = useRef(false);
  const recorderStartedAtRef = useRef(0);
  const speechStartedAtRef = useRef(0);
  const lastLoudAtRef = useRef(0);
  const bargeFramesRef = useRef(0);
  const silenceStageRef = useRef(0); // 0 = active, 1 = checked in once
  const silenceDeadlineRef = useRef(0);

  const playbackRef = useRef(null);
  const ttsSourceRef = useRef(null);
  const audioQueueRef = useRef([]);
  const queuePlayingRef = useRef(false);
  const queueDoneCbRef = useRef(null);
  const streamDoneRef = useRef(true);
  const playSeqRef = useRef(0);
  const playedSentencesRef = useRef([]);
  const turnSavedRef = useRef(false);
  const mixDestRef = useRef(null);
  const mixRecorderRef = useRef(null);
  const mixChunksRef = useRef([]);
  const abortRef = useRef(null);
  const previewAbortRef = useRef(null);
  const transcriptEndRef = useRef(null);
  const discardRecordingRef = useRef(false);
  const initialPromptSentRef = useRef(false);
  const callPhaseRef = useRef('idle');

  useEffect(() => { callActiveRef.current = callActive; }, [callActive]);
  useEffect(() => { callPhaseRef.current = callPhase; }, [callPhase]);
  useEffect(() => { isMutedRef.current = isMuted; }, [isMuted]);
  useEffect(() => { isOnHoldRef.current = isOnHold; }, [isOnHold]);
  useEffect(() => { ttsEnabledRef.current = ttsEnabled; }, [ttsEnabled]);
  useEffect(() => { voiceStatusRef.current = voiceStatus; }, [voiceStatus]);
  useEffect(() => { aiConfigRef.current = aiConfig; }, [aiConfig]);
  useEffect(() => { transcriptRef.current = transcript; }, [transcript]);
  useEffect(() => { toolTraceRef.current = toolTrace; }, [toolTrace]);
  useEffect(() => { verifiedOrderRef.current = verifiedOrder; }, [verifiedOrder]);
  useEffect(() => { handoffRef.current = handoffCard; }, [handoffCard]);
  useEffect(() => { callIdRef.current = callId; }, [callId]);
  useEffect(() => { callDurationRef.current = callDurationSec; }, [callDurationSec]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  // Sync live orders from backend once on mount (stable ref + in-flight guard prevents loops)
  const setOrdersRef = useRef(setOrders);
  setOrdersRef.current = setOrders;
  const ordersInFlightRef = useRef(false);

  const refreshOrders = useCallback(async (signal) => {
    if (ordersInFlightRef.current) return;
    ordersInFlightRef.current = true;
    try {
      const res = await fetch(`${API_BASE}/api/orders`, { signal, cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setOrdersRef.current?.(data);
      }
    } catch {
      // Request aborted or backend temporarily unavailable
    } finally {
      ordersInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    refreshOrders(controller.signal);
    const onFocus = () => refreshOrders();
    window.addEventListener('focus', onFocus);
    return () => {
      controller.abort();
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshOrders]);

  useEffect(() => {
    if (!callActive || isOnHold) return undefined;
    const t = setInterval(() => setCallDurationSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [callActive, isOnHold]);

  const stopPlayback = useCallback((isInterrupt = false) => {
    const hadActiveTurn = isInterrupt && (!streamDoneRef.current || queuePlayingRef.current || audioQueueRef.current.length > 0);
    if (hadActiveTurn && playedSentencesRef.current.length > 0 && !turnSavedRef.current) {
      turnSavedRef.current = true;
      const partial = `${playedSentencesRef.current.join(' ').trim()} [interrupted]`;
      const spkName = getVoiceMeta(aiConfigRef.current).firstName;
      const tLabel = formatTime(callDurationRef.current);
      setTranscript((prev) => {
        if (prev.length && prev[prev.length - 1]?.text === partial) return prev;
        return [...prev, { time: tLabel, speaker: spkName, text: partial }];
      });
    }
    playedSentencesRef.current = [];
    playSeqRef.current += 1;
    audioQueueRef.current = [];
    queuePlayingRef.current = false;
    queueDoneCbRef.current = null;
    streamDoneRef.current = true;
    if (previewAbortRef.current) {
      try { previewAbortRef.current.abort(); } catch {}
      previewAbortRef.current = null;
    }
    if (ttsSourceRef.current) {
      try {
        ttsSourceRef.current.onended = null;
        ttsSourceRef.current.stop();
        ttsSourceRef.current.disconnect();
      } catch {}
      ttsSourceRef.current = null;
    }
    if (playbackRef.current) {
      const a = playbackRef.current;
      playbackRef.current = null;
      try {
        a.onended = null;
        a.onerror = null;
        a.pause();
        a.currentTime = 0;
        if (a.src?.startsWith('blob:')) URL.revokeObjectURL(a.src);
        a.src = '';
      } catch {}
    }
  }, []);

  const stopAndBuildRecording = useCallback(() => new Promise((resolve) => {
    const rec = mixRecorderRef.current;
    mixRecorderRef.current = null;
    const buildBlob = () => {
      const mime = (rec?.mimeType || 'audio/webm').split(';')[0] || 'audio/webm';
      const blob = mixChunksRef.current.length ? new Blob(mixChunksRef.current, { type: mime }) : null;
      mixChunksRef.current = [];
      return blob;
    };
    if (!rec || rec.state === 'inactive') {
      resolve(buildBlob());
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve(buildBlob());
    };
    const timer = setTimeout(() => {
      console.warn('MediaRecorder onstop timed out; finalizing available chunks.');
      done();
    }, 2000);
    const prevStop = rec.onstop;
    rec.onstop = (ev) => {
      clearTimeout(timer);
      if (typeof prevStop === 'function') prevStop(ev);
      done();
    };
    try { rec.requestData(); } catch (err) { console.warn('requestData failed:', err); }
    try { rec.stop(); } catch (err) {
      clearTimeout(timer);
      console.warn('mixRecorder stop failed:', err);
      done();
    }
  }), []);

  const stopAudioPipeline = useCallback(() => {
    if (vadTimerRef.current) {
      clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (abortRef.current) {
      try { abortRef.current.abort(); } catch {}
      abortRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try { mediaRecorderRef.current.stop(); } catch {}
    }
    mediaRecorderRef.current = null;
    if (mixRecorderRef.current && mixRecorderRef.current.state !== 'inactive') {
      try { mixRecorderRef.current.stop(); } catch {}
    }
    mixRecorderRef.current = null;
    mixDestRef.current = null;
    isRecordingSpeechRef.current = false;
    stopPlayback();
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      try { audioCtxRef.current.close(); } catch {}
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, [stopPlayback]);

  useEffect(() => () => stopAudioPipeline(), [stopAudioPipeline]);

  const resetSilenceClock = useCallback((resetStage = true) => {
    if (resetStage) silenceStageRef.current = 0;
    silenceDeadlineRef.current = Date.now() + SILENCE_MS;
  }, []);

  const setStatus = useCallback((status) => {
    voiceStatusRef.current = status;
    setVoiceStatus(status);
    if (status === 'Listening') setWaveformMode('customer');
    else if (status === 'Thinking') setWaveformMode('tool');
    else setWaveformMode('aria');
  }, []);

  const playSingleBase64 = useCallback(async (base64, seq, onDone, chunkText = '') => {
    if (seq !== playSeqRef.current || !ttsEnabledRef.current || !base64) {
      onDone?.();
      return;
    }
    try {
      const byteChars = atob(base64);
      const bytes = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) bytes[i] = byteChars.charCodeAt(i);

      const markPlayed = () => {
        const clean = String(chunkText || '').trim();
        if (clean && !playedSentencesRef.current.includes(clean)) {
          playedSentencesRef.current.push(clean);
        }
      };

      const ctx = audioCtxRef.current;
      const mixDest = mixDestRef.current;
      if (ctx && ctx.state !== 'closed') {
        if (ctx.state === 'suspended') {
          try { await ctx.resume(); } catch {}
        }
        const decoded = await ctx.decodeAudioData(bytes.buffer.slice(0));
        if (seq !== playSeqRef.current || !callActiveRef.current) return;
        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.connect(ctx.destination);
        if (mixDest) source.connect(mixDest);
        ttsSourceRef.current = source;
        setStatus('Speaking');
        markPlayed();
        source.onended = () => {
          if (ttsSourceRef.current === source) ttsSourceRef.current = null;
          if (seq === playSeqRef.current) onDone?.();
        };
        source.start(0);
        return;
      }

      const blob = new Blob([bytes], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      playbackRef.current = audio;
      setStatus('Speaking');
      markPlayed();

      const finish = () => {
        if (playbackRef.current === audio) playbackRef.current = null;
        URL.revokeObjectURL(url);
        if (seq === playSeqRef.current) onDone?.();
      };
      audio.onended = finish;
      audio.onerror = () => {
        setErrorBanner('Audio playback failed in browser.');
        finish();
      };
      audio.play().catch(() => {
        setErrorBanner('Audio autoplay blocked — click anywhere in the page to enable audio.');
        finish();
      });
    } catch {
      if (seq === playSeqRef.current) onDone?.();
    }
  }, [setStatus]);

  const drainAudioQueue = useCallback((seq) => {
    if (seq !== playSeqRef.current) return;
    if (!audioQueueRef.current.length) {
      queuePlayingRef.current = false;
      if (streamDoneRef.current) {
        const cb = queueDoneCbRef.current;
        queueDoneCbRef.current = null;
        cb?.();
      }
      return;
    }
    queuePlayingRef.current = true;
    const item = audioQueueRef.current.shift();
    const b64 = typeof item === 'string' ? item : item?.b64;
    const txt = typeof item === 'string' ? '' : (item?.text || '');
    playSingleBase64(b64, seq, () => drainAudioQueue(seq), txt);
  }, [playSingleBase64]);

  const enqueueAudioChunk = useCallback((base64, seq, chunkText = '') => {
    if (!ttsEnabledRef.current || !base64 || seq !== playSeqRef.current) return;
    audioQueueRef.current.push({ b64: base64, text: chunkText });
    if (!queuePlayingRef.current) drainAudioQueue(seq);
  }, [drainAudioQueue]);

  const playBase64Audio = useCallback(async (base64, onDone) => {
    stopPlayback();
    if (!ttsEnabledRef.current || !base64) {
      onDone?.();
      return;
    }
    const seq = playSeqRef.current;
    streamDoneRef.current = true;
    queueDoneCbRef.current = onDone || null;
    enqueueAudioChunk(base64, seq);
  }, [stopPlayback, enqueueAudioChunk]);

  const speakViaPreview = useCallback(async (text, onDone) => {
    if (!ttsEnabledRef.current) {
      onDone?.();
      return;
    }
    if (previewAbortRef.current) {
      try { previewAbortRef.current.abort(); } catch {}
      previewAbortRef.current = null;
    }
    const controller = new AbortController();
    previewAbortRef.current = controller;
    const seq = playSeqRef.current;
    const cfg = mapVoiceSettings(aiConfigRef.current);
    try {
      const res = await fetch(`${API_BASE}/api/tts/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          speaker: cfg.voice,
          speed: cfg.speed,
          language: cfg.language
        }),
        signal: controller.signal
      });
      if (!res.ok) throw new Error(`TTS ${res.status}`);
      const data = await res.json();
      if (controller.signal.aborted || seq !== playSeqRef.current || !callActiveRef.current) return;
      if (data.audio_base64) {
        playBase64Audio(data.audio_base64, onDone);
      } else {
        onDone?.();
      }
    } catch (err) {
      if (err?.name === 'AbortError' || seq !== playSeqRef.current || !callActiveRef.current) return;
      setErrorBanner(`Voice provider error: ${err.message}. Check backend/.env keys.`);
      onDone?.();
    } finally {
      if (previewAbortRef.current === controller) previewAbortRef.current = null;
    }
  }, [playBase64Audio]);

  const finalizeCall = useCallback(async ({ disposition, handoff = null, transcriptOverride = null, finalStatus = null }) => {
    const code = callIdRef.current || `CALL-${Math.floor(1000 + Math.random() * 8999)}`;
    try { window.__ariaSendWs?.({ type: 'call_end', call_id: code }); } catch {}
    const recordedBlob = await stopAndBuildRecording();
    stopAudioPipeline();
    setCallPhase(handoff ? 'transferred' : 'saved');
    setStatus('Idle');

    const finalTranscript = transcriptOverride ?? transcriptRef.current;
    const finalTools = toolTraceRef.current;
    const finalOrder = verifiedOrderRef.current;
    const cfg = mapVoiceSettings(aiConfigRef.current);
    const allText = finalTranscript.map((m) => m.text).join(' ');
    const now = new Date();
    const timestamp = `${now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}`;
    const maxTsSec = finalTranscript.reduce((mx, m) => Math.max(mx, parseTimeToSec(m.time || m.timestamp)), 0);
    const elapsedSec = callStartMsRef.current ? Math.round((Date.now() - callStartMsRef.current) / 1000) : 0;
    const computedDurationSec = Math.max(elapsedSec, callDurationRef.current, maxTsSec, 1);
    callStartMsRef.current = 0;

    const userDisplayName = user?.name || (user?.email ? user.email.split('@')[0] : null);
    const callerName = finalOrder?.customer_name || handoff?.customer || userDisplayName || 'Customer';

    const intentCode = inferIntent(finalTools, allText);
    const validStatuses = ['solved', 'unresolved', 'unverified', 'incomplete'];
    const resolutionStatus = validStatuses.includes(finalStatus)
      ? finalStatus
      : handoff
      ? 'unresolved'
      : disposition === 'Cancelled Order'
      ? 'solved'
      : 'incomplete';

    const summaryRaw = handoff
      ? handoff.summary
      : resolutionStatus === 'unverified'
      ? 'Order verification failed 3 times. Call ended as unverified.'
      : finalTools.some((t) => t.name === 'cancel_order' && t.status === 200)
      ? `Customer asked to cancel ${finalOrder?.order_id || 'order'}. Order was in Processing, so it was cancelled.`
      : finalOrder
      ? `Verified ${finalOrder.customer_name} (${finalOrder.order_id}). Status: ${finalOrder.status}. Outcome: ${resolutionStatus}.`
      : `Call ended (${disposition}). Status: ${resolutionStatus}.`;
    const summary = String(summaryRaw || '').trim() || `Call ended (${resolutionStatus}).`;

    const toolNames = [...new Set(finalTools.map((t) => t.name))];
    const actionItems = handoff
      ? [{ id: `${code}-1`, text: `Follow up: ${handoff.reason}`, done: false }]
      : [];
    const guestSid = null;

    const resStatusUpper = (() => {
      const s = String(finalStatus || disposition || '').trim().toLowerCase();
      if (s === 'solved' || s === 'resolved' || s === 'completed') return 'RESOLVED';
      if (s === 'unverified') return 'UNVERIFIED';
      if (handoff || s === 'unresolved' || s.includes('transfer')) return 'UNRESOLVED';
      return 'INCOMPLETE';
    })();
    // Structured schema matching strict 4-status contract
    const record = {
      call_id: code,
      customer_name: callerName,
      user_id: user?.id || null,
      user_email: user?.email || null,
      guest_session_id: guestSid,
      customer_intent: intentCode,
      order_id: finalOrder?.order_id ? String(finalOrder.order_id).trim().toUpperCase() : null,
      customer_verified: Boolean(finalOrder),
      resolution_status: resStatusUpper,
      tools_used: toolNames,
      handed_off_to_human: Boolean(handoff),
      language: cfg.language,
      customer_sentiment: resolutionStatus === 'UNVERIFIED' || resolutionStatus === 'unverified' || handoff ? 'NEGATIVE' : (resolutionStatus === 'RESOLVED' || resolutionStatus === 'solved') ? 'POSITIVE' : 'NEUTRAL',
      voice_settings: {
        speed: cfg.speed,
        tone: cfg.tone,
        reply_length: cfg.reply_length,
        voice: cfg.voice,
        voice_name: getVoiceMeta(aiConfigRef.current).firstName
      },
      call_summary: summary,
      audio_url: null,
      // Existing UI compatibility fields
      id: code.toLowerCase(),
      callCode: code,
      name: callerName,
      status: resStatusUpper,
      type: 'completed',
      durationSec: computedDurationSec,
      duration_sec: computedDurationSec,
      timestamp,
      isTicking: false,
      avatarType: 'initials',
      aiStatus: handoff || resolutionStatus === 'UNVERIFIED' || resolutionStatus === 'unverified' ? 'Flagged' : 'Summary',
      sentiment: handoff || resolutionStatus === 'UNVERIFIED' || resolutionStatus === 'unverified' ? 'Negative' : (resolutionStatus === 'RESOLVED' || resolutionStatus === 'solved') ? 'Positive' : 'Neutral',
      aiQualityScore: handoff ? 80 : (resolutionStatus === 'UNVERIFIED' || resolutionStatus === 'unverified') ? 65 : 92,
      summary,
      toolsUsed: finalTools,
      actionItems,
      transcript: finalTranscript.map((m) => {
        const s = String(m.speaker || '').toLowerCase();
        return {
          time: m.time,
          speaker: s === 'customer' || s === 'user' || s === 'tool' ? m.speaker : 'AI',
          text: m.text,
          latency: m.latency || null
        };
      }),
      notes: summary
    };

    const apiPayload = {
      call_id: code,
      customer_name: callerName,
      guest_session_id: guestSid,
      customer_intent: intentCode,
      order_id: finalOrder?.order_id ? String(finalOrder.order_id).trim().toUpperCase() : null,
      customer_verified: Boolean(finalOrder),
      resolution_status: resolutionStatus,
      tools_used: toolNames,
      handed_off_to_human: Boolean(handoff),
      language: cfg.language,
      customer_sentiment: handoff ? 'NEGATIVE' : 'NEUTRAL',
      voice_settings: {
        speed: cfg.speed,
        tone: cfg.tone,
        reply_length: cfg.reply_length,
        voice: cfg.voice,
        voice_name: getVoiceMeta(aiConfigRef.current).firstName
      },
      call_summary: summary,
      audio_url: null,
      duration_sec: computedDurationSec,
      transcript: record.transcript,
      action_items: actionItems
    };

    setIsSavingCall(true);
    try {
      // 1. Create the call row FIRST so subsequent audio upload can update audio_url
      const tokenHeaders = callTokenRef.current ? { 'X-Call-Token': callTokenRef.current } : {};
      let dbSaveOk = false;
      try {
        const saveRes = await fetch(`${API_BASE}/api/calls`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...tokenHeaders },
          body: JSON.stringify(apiPayload)
        });
        if (!saveRes.ok) {
          const errBody = await saveRes.json().catch(() => ({}));
          const detail = errBody?.detail || `HTTP ${saveRes.status}`;
          throw new Error(detail);
        }
        const saveData = await saveRes.json().catch(() => ({}));
        if (saveData?.storage_warning) {
          throw new Error(saveData.storage_warning);
        }
        dbSaveOk = true;
      } catch (err) {
        console.error(`Call save failed for ${code}:`, err?.message || err);
        setErrorBanner("Couldn't save call");
        onNotify?.("Couldn't save call");
        onClearInitialContext?.();
        return;
      }

      // 2. Verify non-empty recording blob and upload to /api/calls/{call_id}/audio
      let audioUrl = null;
      if (!recordedBlob || recordedBlob.size === 0) {
        const msg = `Recording for ${code} was empty (0 bytes); audio was not uploaded.`;
        console.warn(msg);
        setErrorBanner(msg);
      } else {
        try {
          const fd = new FormData();
          fd.append('file', recordedBlob, `${code}.webm`);
          const upRes = await fetch(`${API_BASE}/api/calls/${encodeURIComponent(code)}/audio`, {
            method: 'POST',
            headers: tokenHeaders,
            body: fd
          });
          if (!upRes.ok) {
            const detail = await upRes.text().catch(() => '');
            throw new Error(`HTTP ${upRes.status} ${detail}`.trim());
          }
          const upData = await upRes.json();
          if (upData.audio_url) {
            audioUrl = upData.audio_url.startsWith('http') ? upData.audio_url : `${API_BASE}${upData.audio_url}`;
          } else {
            throw new Error('Server returned no audio_url');
          }
        } catch (err) {
          const msg = `Recording upload failed for ${code}: ${err.message}`;
          console.warn(msg);
          setErrorBanner(msg);
        }
      }

      // 3. Merge returned audio_url into record, React state, localStorage, and onSaveCall BEFORE finishing
      if (audioUrl) {
        record.audio_url = audioUrl;
        setLastAudioUrl(audioUrl);
        try {
          const cache = JSON.parse(localStorage.getItem('aria_call_audio_v1') || '{}');
          cache[code] = audioUrl;
          localStorage.setItem('aria_call_audio_v1', JSON.stringify(cache));
        } catch (err) {
          console.warn('Failed to persist audio_url in localStorage:', err);
        }
      }
      if (dbSaveOk) onSaveCall(record);
      onClearInitialContext?.();
    } finally {
      setIsSavingCall(false);
    }
  }, [onSaveCall, onClearInitialContext, setStatus, stopAndBuildRecording, stopAudioPipeline, user]);

  const sendTurn = useCallback(async ({ audioBlob = null, textOverride = null }) => {
    if (!callActiveRef.current) return;
    if (abortRef.current) {
      try { abortRef.current.abort(); } catch {}
    }
    const controller = new AbortController();
    abortRef.current = controller;

    resetSilenceClock(true);
    setErrorBanner(null);
    setStatus('Thinking');

    const form = new FormData();
    form.append('call_id', callIdRef.current || 'CALL-LIVE');
    const trimmedHistory = transcriptRef.current
      .filter((m) => {
        const spk = String(m.speaker || '').trim().toLowerCase();
        return Boolean(spk) && spk !== 'tool';
      })
      .slice(-12);
    form.append('history', JSON.stringify(trimmedHistory));
    form.append('voice_settings', JSON.stringify(mapVoiceSettings(aiConfigRef.current)));
    if (textOverride) {
      form.append('text_override', textOverride);
    } else if (audioBlob) {
      form.append('audio', audioBlob, 'utterance.webm');
    }

    const turnStartMs = performance.now();
    stopPlayback(false);
    turnSavedRef.current = false;
    playedSentencesRef.current = [];
    const mySeq = playSeqRef.current;
    streamDoneRef.current = false;
    let clientFirstAudioMs = null;
    try {
      const tokenHeaders = callTokenRef.current ? { 'X-Call-Token': callTokenRef.current } : {};
      const res = await fetch(`${API_BASE}/api/voice/turn/stream`, {
        method: 'POST',
        headers: tokenHeaders,
        body: form,
        signal: controller.signal
      });
      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Backend returned ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuf = '';
      let userTextSeen = '';
      let replyData = null;
      const tLabel = formatTime(callDurationRef.current);

      const handleSseEvent = (evName, payload) => {
        if (!callActiveRef.current || controller.signal.aborted || mySeq !== playSeqRef.current) return;
        if (evName === 'error') {
          throw new Error(payload?.detail || `Stream error (${payload?.stage || 'unknown'})`);
        }
        if (evName === 'user') {
          userTextSeen = String(payload?.user_text || '').trim();
          if (userTextSeen) {
            setTranscript((prev) => [...prev, { time: tLabel, speaker: 'Customer', text: userTextSeen }]);
            if (callPhaseRef.current === 'greeting') {
              setCallPhase('issue');
              callPhaseRef.current = 'issue';
            }
          }
          return;
        }
        if (evName === 'tool') {
          const enriched = {
            name: payload?.tool,
            input: payload?.input || {},
            output: payload?.output || {},
            status: payload?.output?.status_code || 200,
            timestamp: tLabel
          };
          setToolTrace((prev) => [...prev, enriched]);
          setTranscript((prev) => [
            ...prev,
            { time: tLabel, speaker: 'Tool', text: `${enriched.name}(${JSON.stringify(enriched.input)}) → ${enriched.status}` }
          ]);
          if (enriched.name === 'get_order_details' && enriched.output?.verified && enriched.output?.order) {
            setVerifiedOrder(enriched.output.order);
            setCallPhase('response');
          }
          if (enriched.name === 'cancel_order' && enriched.output?.cancelled && enriched.output?.order) {
            setVerifiedOrder(enriched.output.order);
            setCallPhase('action_done');
            refreshOrders();
          }
          if (Array.isArray(payload?.order_updates) && payload.order_updates.length) {
            setOrders((prev) =>
              prev.map((o) => {
                const hit = payload.order_updates.find((u) => u.order_id === o.order_id);
                return hit ? { ...o, ...hit } : o;
              })
            );
          }
          if (payload?.handoff_card) {
            setHandoffCard(payload.handoff_card);
            handoffRef.current = payload.handoff_card;
          }
          setCustomerIntent(inferIntent([...toolTraceRef.current, enriched], userTextSeen));
          return;
        }
        if (evName === 'audio_chunk') {
          if (payload?.audio_base64) {
            if (clientFirstAudioMs === null) {
              clientFirstAudioMs = Math.round(performance.now() - turnStartMs);
            }
            enqueueAudioChunk(payload.audio_base64, mySeq, payload?.text || '');
          }
          return;
        }
        if (evName === 'reply') {
          replyData = payload;
        }
      };

      const processSseBlock = (block) => {
        let evName = 'message';
        const dataLines = [];
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) evName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (!dataLines.length) return;
        let parsed;
        try {
          parsed = JSON.parse(dataLines.join('\n'));
        } catch {
          throw new Error('Malformed stream response');
        }
        handleSseEvent(evName, parsed);
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (mySeq !== playSeqRef.current || controller.signal.aborted) {
          try { await reader.cancel(); } catch {}
          return;
        }
        sseBuf += decoder.decode(value, { stream: true });
        let sep;
        while ((sep = sseBuf.indexOf('\n\n')) !== -1) {
          const block = sseBuf.slice(0, sep);
          sseBuf = sseBuf.slice(sep + 2);
          processSseBlock(block);
        }
      }
      // Flush any trailing SSE event missing a final \n\n delimiter
      if (sseBuf.trim()) {
        processSseBlock(sseBuf);
        sseBuf = '';
      }

      if (!callActiveRef.current || controller.signal.aborted || mySeq !== playSeqRef.current) return;
      if (!replyData) {
        stopPlayback();
        setErrorBanner('Voice response interrupted — please try again.');
        setStatus('Listening');
        resetSilenceClock(false);
        return;
      }
      if (!userTextSeen && !replyData.reply_text) {
        streamDoneRef.current = true;
        setStatus('Listening');
        resetSilenceClock(false);
        return;
      }

      if (replyData.latency) {
        setLastLatency(replyData.latency);
        console.info('[VOICE TIMING]', {
          client_first_audio_ms: clientFirstAudioMs,
          client_roundtrip_ms: Math.round(performance.now() - turnStartMs),
          ...replyData.latency
        });
      }
      if (replyData.handoff_card) {
        setHandoffCard(replyData.handoff_card);
        handoffRef.current = replyData.handoff_card;
      }
      if (replyData.reply_text && !turnSavedRef.current) {
        turnSavedRef.current = true;
        setTranscript((prev) => [
          ...prev,
          {
            time: tLabel,
            speaker: getVoiceMeta(aiConfigRef.current).firstName,
            text: replyData.reply_text,
            latency: replyData.latency || null
          }
        ]);
      }

      const finishTurn = () => {
        if (!callActiveRef.current || mySeq !== playSeqRef.current) return;
        if (replyData.end_call && replyData.handoff_card) {
          finalizeCall({ disposition: 'Transferred to Human', handoff: replyData.handoff_card, finalStatus: replyData.final_status || 'unresolved' });
        } else if (replyData.end_call && replyData.final_status) {
          finalizeCall({ disposition: replyData.final_status, finalStatus: replyData.final_status });
        } else {
          setStatus('Listening');
          resetSilenceClock(true);
        }
      };

      queueDoneCbRef.current = finishTurn;
      streamDoneRef.current = true;
      if (!queuePlayingRef.current && audioQueueRef.current.length === 0) {
        if (replyData.audio_base64) {
          enqueueAudioChunk(replyData.audio_base64, mySeq);
        } else {
          queueDoneCbRef.current = null;
          finishTurn();
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      stopPlayback();
      setErrorBanner(`Voice turn failed: ${err.message}`);
      setStatus('Listening');
      resetSilenceClock(false);
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
    }
  }, [enqueueAudioChunk, finalizeCall, resetSilenceClock, setOrders, setStatus, stopPlayback]);

  const startUtteranceRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || isRecordingSpeechRef.current) return;
    try {
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const recChunks = [];
      rec._discard = false;
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recChunks.push(e.data);
      };
      rec.onstop = () => {
        const discarded = Boolean(rec._discard);
        const baseMime = (mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(recChunks, { type: baseMime });
        const dur = Date.now() - speechStartedAtRef.current;
        if (!discarded && callActiveRef.current && blob.size > VAD_MIN_BLOB_BYTES && dur >= VAD_MIN_SPEECH_MS) {
          sendTurn({ audioBlob: blob });
        } else if (callActiveRef.current && voiceStatusRef.current === 'Listening' && !isRecordingSpeechRef.current) {
          resetSilenceClock(false);
        }
      };
      mediaRecorderRef.current = rec;
      isRecordingSpeechRef.current = true;
      recorderStartedAtRef.current = Date.now();
      rec.start();
    } catch (err) {
      setErrorBanner(`Mic recorder error: ${err.message}`);
    }
  }, [resetSilenceClock, sendTurn]);

  const stopUtteranceRecording = useCallback((discard = false) => {
    if (!isRecordingSpeechRef.current) return;
    isRecordingSpeechRef.current = false;
    isUserSpeakingRef.current = false;
    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (rec) {
      if (discard) rec._discard = true;
      if (rec.state !== 'inactive') {
        try { rec.stop(); } catch {}
      }
    }
  }, []);

  const triggerBargeIn = useCallback(() => {
    stopPlayback(true);
    if (abortRef.current) {
      try { abortRef.current.abort(); } catch {}
      abortRef.current = null;
    }
    setStatus('Listening');
    resetSilenceClock(true);
    startUtteranceRecording();
    isUserSpeakingRef.current = true;
    speechStartedAtRef.current = Date.now();
    lastLoudAtRef.current = Date.now();
  }, [resetSilenceClock, setStatus, startUtteranceRecording, stopPlayback]);

  const ensureMixRecorder = useCallback(async () => {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    let ctx = audioCtxRef.current;
    if (!ctx || ctx.state === 'closed') {
      ctx = new AudioCtx();
      audioCtxRef.current = ctx;
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (!mixDestRef.current) {
      mixDestRef.current = ctx.createMediaStreamDestination();
    }
    if (!mixRecorderRef.current || mixRecorderRef.current.state === 'inactive') {
      try {
        mixChunksRef.current = [];
        const recMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
        const mixRec = new MediaRecorder(mixDestRef.current.stream, recMime ? { mimeType: recMime } : undefined);
        mixRec.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) mixChunksRef.current.push(e.data);
        };
        mixRec.onerror = (e) => console.warn('mixRecorder error:', e?.error || e);
        mixRec.start(1000);
        mixRecorderRef.current = mixRec;
      } catch (err) {
        console.warn('mixRecorder init failed:', err);
        setErrorBanner(`Call recording unavailable: ${err.message}`);
      }
    }
    return ctx;
  }, []);

  const startVadLoop = useCallback(async () => {
    let ctx = null;
    try {
      ctx = await ensureMixRecorder();
    } catch (err) {
      console.warn('AudioContext resume failed:', err);
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicStatus('Unavailable');
      setErrorBanner('Microphone API unavailable in this browser. You can still type below.');
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      streamRef.current = stream;
      if (!ctx || ctx.state === 'closed') {
        ctx = await ensureMixRecorder();
      } else if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      analyserRef.current = analyser;

      // Mic -> mixDest ONLY (never ctx.destination, avoids echo); Aria TTS connects to both
      if (mixDestRef.current) {
        src.connect(mixDestRef.current);
      }

      const samples = new Uint8Array(analyser.fftSize);
      setMicStatus('Mic Ready');

      vadTimerRef.current = setInterval(() => {
        if (!callActiveRef.current || isOnHoldRef.current || isMutedRef.current) return;
        analyser.getByteTimeDomainData(samples);
        let sumSq = 0;
        for (let i = 0; i < samples.length; i++) {
          const v = (samples[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / samples.length);

        // Barge-in when Aria is speaking
        if (voiceStatusRef.current === 'Speaking') {
          if (rms > vadThresholdsRef.current.barge) {
            bargeFramesRef.current += 1;
            if (bargeFramesRef.current >= VAD_BARGE_FRAMES) {
              bargeFramesRef.current = 0;
              triggerBargeIn();
            }
          } else {
            bargeFramesRef.current = 0;
          }
          return;
        }
        bargeFramesRef.current = 0;

        if (voiceStatusRef.current !== 'Listening') {
          // Never capture agent audio in pre-roll recorder
          if (isRecordingSpeechRef.current && !isUserSpeakingRef.current) stopUtteranceRecording(true);
          return;
        }

        // Keep a rolling pre-roll recorder active while Listening (valid WebM header for first syllable)
        if (!isRecordingSpeechRef.current) {
          startUtteranceRecording();
        } else if (!isUserSpeakingRef.current && Date.now() - recorderStartedAtRef.current >= PRE_ROLL_IDLE_MS) {
          stopUtteranceRecording(true);
          startUtteranceRecording();
        }

        // Detect utterance start/end ignoring light background noise
        if (rms > vadThresholdsRef.current.start) {
          lastLoudAtRef.current = Date.now();
          silenceDeadlineRef.current = Date.now() + SILENCE_MS;
          if (!isUserSpeakingRef.current) {
            isUserSpeakingRef.current = true;
            speechStartedAtRef.current = Date.now();
            setWaveformMode('customer');
          }
        } else if (isUserSpeakingRef.current && Date.now() - lastLoudAtRef.current > VAD_END_SILENCE_MS) {
          stopUtteranceRecording(false);
        } else if (!isUserSpeakingRef.current && silenceDeadlineRef.current && Date.now() >= silenceDeadlineRef.current) {
          // Silence handling: pause timer during check-in TTS; restart after playback
          if (silenceStageRef.current === 0) {
            silenceStageRef.current = 1;
            silenceDeadlineRef.current = 0;
            setStatus('Thinking');
            const checkIn = 'Are you still there? क्या आप अभी भी line पर हैं?';
            setTranscript((prev) => [...prev, { time: formatTime(callDurationRef.current), speaker: getVoiceMeta(aiConfigRef.current).firstName, text: checkIn }]);
            speakViaPreview(checkIn, () => {
              if (callActiveRef.current) {
                setStatus('Listening');
                silenceDeadlineRef.current = Date.now() + SILENCE_MS;
              }
            });
          } else {
            silenceDeadlineRef.current = 0;
            setStatus('Thinking');
            const lines = transcriptRef.current;
            const customerLines = lines.filter((m) => String(m.speaker || '').toLowerCase() === 'customer');
            const aiLines = lines.filter((m) => {
              const s = String(m.speaker || '').toLowerCase();
              return s !== 'customer' && s !== 'tool';
            });
            const lastAiText = String(aiLines.at(-1)?.text || '').toLowerCase();
            const pendingStep = /(order id|last 4|last four|phone digits|say yes to confirm|confirm cancel|please repeat|couldn't process|attempt)/i.test(lastAiText);
            const answeredClosing = /(anything else|is your query resolved|has been delivered|has been cancelled|cancelled successfully|free on orders|within 7 days|within 48 hours|up to ₹2,500)/i.test(lastAiText);
            const silenceFinalStatus = handoffRef.current
              ? 'UNRESOLVED'
              : (customerLines.length === 0 || pendingStep)
              ? 'INCOMPLETE'
              : answeredClosing
              ? 'RESOLVED'
              : 'UNRESOLVED';
            const bye = 'I did not hear a response, so I am ending the call politely. Thank you for calling Aura Skincare!';
            setTranscript((prev) => [...prev, { time: formatTime(callDurationRef.current), speaker: getVoiceMeta(aiConfigRef.current).firstName, text: bye }]);
            speakViaPreview(bye, () => finalizeCall({ disposition: 'Silence Timeout', finalStatus: silenceFinalStatus }));
          }
        }
      }, 50);
      return true;
    } catch (err) {
      setMicStatus('Permission Denied');
      setErrorBanner(`Microphone blocked or unavailable (${err.message}). Allow mic access or type below.`);
      return false;
    }
  }, [ensureMixRecorder, finalizeCall, speakViaPreview, startUtteranceRecording, stopUtteranceRecording, triggerBargeIn, setStatus]);

  const handleStartCall = useCallback(async (initialTopic, initialPrompt = null) => {
    stopAudioPipeline();
    setLastAudioUrl(null);
    // Create/resume AudioContext synchronously from user click so Chrome never leaves it suspended
    try {
      await ensureMixRecorder();
    } catch (err) {
      console.warn('AudioContext start/resume failed:', err);
    }
    let newCallId = `CALL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    let newCallToken = '';
    try {
      const startRes = await fetch(`${API_BASE}/api/calls/start`, { method: 'POST' });
      if (!startRes.ok) throw new Error(`HTTP ${startRes.status}`);
      const startData = await startRes.json();
      if (startData?.call_id && startData?.call_token) {
        newCallId = startData.call_id;
        newCallToken = startData.call_token;
      }
    } catch (err) {
      setErrorBanner(`Couldn't start call (${err?.message || 'backend offline'}).`);
      setCallPhase('idle');
      callPhaseRef.current = 'idle';
      callActiveRef.current = false;
      setStatus('Idle');
      return;
    }
    setCallId(newCallId);
    callIdRef.current = newCallId;
    callTokenRef.current = newCallToken;
    callStartMsRef.current = Date.now();
    setCallDurationSec(0);
    setIsMuted(false);
    setIsOnHold(false);
    setErrorBanner(null);
    setCustomerIntent(initialTopic || '—');
    setVerifiedOrder(null);
    setHandoffCard(null);
    setToolTrace([]);
    setLastLatency(null);
    setInputText('');
    initialPromptSentRef.current = false;
    setCallPhase('greeting');
    callPhaseRef.current = 'greeting';
    callActiveRef.current = true;
    setStatus('Connecting');

    // Run live orders & voice config fetches in parallel while showing Connecting
    await Promise.all([
      refreshOrders(),
      (async () => {
        try {
          const cfgRes = await fetch(`${API_BASE}/api/settings`, { cache: 'no-store' });
          if (cfgRes.ok) {
            const fresh = await cfgRes.json();
            if (fresh && typeof fresh === 'object') {
              aiConfigRef.current = {
                ...aiConfigRef.current,
                ...fresh,
                voiceId: fresh.voice ?? fresh.voiceId ?? aiConfigRef.current?.voiceId,
                voice: fresh.voice ?? fresh.voiceId ?? aiConfigRef.current?.voice,
                replyLength: fresh.reply_length ?? fresh.replyLength ?? aiConfigRef.current?.replyLength,
                autoDetectLang: fresh.auto_detect_lang ?? fresh.autoDetectLang ?? (fresh.language === 'Auto-detect'),
                customInstructions: fresh.custom_instructions ?? fresh.customInstructions ?? '',
                maxWords: fresh.max_words != null ? Number(fresh.max_words) : aiConfigRef.current?.maxWords
              };
            }
          }
        } catch {}
      })()
    ]);

    const activeVoiceMeta = getVoiceMeta(aiConfigRef.current);
    const agentFirst = activeVoiceMeta.firstName;
    const rawCustomGreeting = String(aiConfigRef.current?.greetingScript ?? aiConfigRef.current?.greeting_script ?? '').trim();
    const customGreeting = rawCustomGreeting
      ? rawCustomGreeting
          .replace(/\b(I'm|I am|this is|my name is)\s+Aria\b/gi, `$1 ${agentFirst}`)
          .replace(/\bAria\s+here\b/gi, `${agentFirst} here`)
          .replace(/मैं\s+(?:Aria|आरिया)(?=\s|$|[.,!?।])/gi, `मैं ${agentFirst}`)
      : '';
    const greeting = initialTopic
      ? `Hello! Welcome to Aura Skincare. I'm ${agentFirst}. I see you're asking about ${initialTopic.toLowerCase()} — please share your order ID and last four digits of your phone number.`
      : customGreeting || `Hello! Welcome to Aura Skincare. I am ${agentFirst}. मैं आपकी क्या मदद कर सकती हूँ?`;

    const initialLine = [{ time: '00:00', speaker: activeVoiceMeta.firstName, text: greeting }];
    transcriptRef.current = initialLine;
    setTranscript(initialLine);
    try {
      if (callTokenRef.current) {
        window.__ariaSendWs?.({
          type: 'call_start',
          call_id: callIdRef.current,
          call_token: callTokenRef.current,
          language: mapVoiceSettings(aiConfigRef.current).language,
          voice_settings: mapVoiceSettings(aiConfigRef.current)
        });
      }
    } catch {}
    await startVadLoop();
    if (initialPrompt && !initialPromptSentRef.current) {
      initialPromptSentRef.current = true;
      setInputText(initialPrompt);
      speakViaPreview(greeting, () => {
        if (callActiveRef.current) {
          setInputText('');
          sendTurn({ textOverride: initialPrompt });
        }
      });
      return;
    }
    speakViaPreview(greeting, () => {
      if (callActiveRef.current) {
        setStatus('Listening');
        resetSilenceClock(true);
      }
    });
  }, [ensureMixRecorder, resetSilenceClock, sendTurn, setStatus, speakViaPreview, startVadLoop, stopAudioPipeline]);

  useEffect(() => {
    if (!autoStartSignal) return;
    handleStartCall(autoStartSignal.topic, autoStartSignal.prompt || null);
    onClearAutoStart?.();
  }, [autoStartSignal, handleStartCall, onClearAutoStart]);

  const handleTestMic = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Browser mic API unavailable');
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((tr) => tr.stop());
      setMicStatus('Mic Ready');
      setErrorBanner(null);
      onNotify?.('Microphone verified and ready.');
    } catch (err) {
      setMicStatus('Permission Denied');
      setErrorBanner(`Microphone blocked (${err.message}). Allow microphone permission in Chrome.`);
    }
  };

  const handleResetDemoData = async () => {
    setResettingDemo(true);
    try {
      const res = await fetch(`${API_BASE}/api/demo/reset`, { method: 'POST' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (Array.isArray(data.orders)) setOrders(data.orders);
      setVerifiedOrder(null);
      setErrorBanner(null);
      onNotify?.('Demo orders ORD-101 – ORD-106 restored.');
    } catch {
      setErrorBanner("Couldn't reset demo orders");
    } finally {
      setResettingDemo(false);
    }
  };

  const handleEndCall = () => {
    if (!callActive) return;
    const bye = 'Thank you for calling Aura Skincare! Have a wonderful day.';
    const nextTranscript = [
      ...transcriptRef.current,
      { time: formatTime(callDurationRef.current), speaker: getVoiceMeta(aiConfigRef.current).firstName, text: bye }
    ];
    transcriptRef.current = nextTranscript;
    setTranscript(nextTranscript);
    finalizeCall({
      disposition: 'Ended by User',
      handoff: handoffRef.current,
      transcriptOverride: nextTranscript
    });
  };

  const handleManualHandoff = async () => {
    if (!callActive) return;
    const reqText = 'Please connect me to a human support agent right now.';
    const fallbackCard = {
      customer: verifiedOrderRef.current?.customer_name || 'Guest Caller',
      order_id: verifiedOrderRef.current?.order_id || 'N/A',
      reason: 'Customer requested human agent',
      summary: 'Manual escalation triggered from Voice Assistant controls.'
    };
    try {
      await sendTurn({ textOverride: reqText });
    } catch {}
    if (callActiveRef.current && !handoffRef.current) {
      setHandoffCard(fallbackCard);
      handoffRef.current = fallbackCard;
      const tLabel = formatTime(callDurationRef.current);
      const nextTranscript = [
        ...transcriptRef.current,
        { time: tLabel, speaker: getVoiceMeta(aiConfigRef.current).firstName, text: 'Connecting you to a human specialist now with your call details.' }
      ];
      transcriptRef.current = nextTranscript;
      setTranscript(nextTranscript);
      await finalizeCall({
        disposition: 'Transferred to Human',
        handoff: fallbackCard,
        transcriptOverride: nextTranscript
      });
    }
  };

  const handleToggleMute = () => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      setMicStatus(next ? 'Muted' : 'Mic Ready');
      if (streamRef.current) {
        streamRef.current.getAudioTracks().forEach((tr) => { tr.enabled = !next && !isOnHoldRef.current; });
      }
      if (next) {
        stopUtteranceRecording(true);
        if (voiceStatusRef.current === 'Listening') setStatus('Idle');
      } else if (!isOnHoldRef.current && callActiveRef.current && voiceStatusRef.current === 'Idle') {
        setStatus('Listening');
        resetSilenceClock(true);
      }
      return next;
    });
  };

  const handleToggleHold = () => {
    setIsOnHold((prev) => {
      const next = !prev;
      isOnHoldRef.current = next;
      if (streamRef.current) {
        streamRef.current.getAudioTracks().forEach((tr) => { tr.enabled = !next && !isMutedRef.current; });
      }
      if (next) {
        stopPlayback();
        stopUtteranceRecording(true);
        setStatus('Idle');
      } else if (callActiveRef.current && !isMutedRef.current) {
        setStatus('Listening');
        resetSilenceClock(true);
      }
      return next;
    });
  };

  const handleSend = (raw) => {
    const text = (raw || inputText).trim();
    if (!text || !callActive) return;
    setInputText('');
    stopPlayback();
    sendTurn({ textOverride: text });
  };

  const stepIdx = useMemo(() => {
    const map = { idle: 0, greeting: 1, issue: 1, verify: 1, lookup: 1, response: 2, confirm_cancel: 2, action_done: 2, ended: 3, transferred: 3, saved: 3 };
    return map[callPhase] ?? 0;
  }, [callPhase]);

  const statusPillClass =
    voiceStatus === 'Listening'
      ? 'bg-teal-500/20 border-teal-400/50 text-teal-200'
      : voiceStatus === 'Thinking'
      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
      : voiceStatus === 'Speaking'
      ? 'bg-purple-500/25 border-purple-400/50 text-purple-200'
      : 'bg-white/[0.06] border-white/[0.12] text-[#9CA3AF]';

  return (
    <div className="flex-1 flex flex-col gap-3 min-h-0">
      {/* Slim 4-Step Call Flow Pill */}
      <div className="bg-[#1A1C24] border border-white/[0.08] rounded-full px-3 py-1.5 self-start shrink-0 overflow-x-auto max-w-full">
        <div className="flex items-center gap-2 whitespace-nowrap">
          {STEPPER_STAGES.map((stage, idx) => {
            const done = idx < stepIdx;
            const current = idx === stepIdx;
            return (
              <React.Fragment key={stage.id}>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-semibold border ${done ? 'bg-teal-500/20 border-teal-400/50 text-teal-200' : current ? 'bg-purple-500/35 border-purple-400 text-white' : 'bg-[#101217] border-white/[0.1] text-[#6B7280]'}`}>
                    {done ? '✓' : idx + 1}
                  </span>
                  <span className={`text-[11px] font-medium ${current ? 'text-[#F3F4F6]' : done ? 'text-[#5EEAD4]' : 'text-[#6B7280]'}`}>{stage.label}</span>
                </div>
                {idx < STEPPER_STAGES.length - 1 && (
                  <span className={`text-[10px] ${done ? 'text-teal-400/60' : 'text-[#4B5563]'}`}>→</span>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {initialCallContext?.topic && (
        <div className="bg-purple-500/12 border border-purple-400/35 text-purple-200 rounded-xl px-4 py-2 text-[12px] flex items-center justify-between gap-2 shrink-0">
          <span>
            Active Topic: <strong>{initialCallContext.topic}</strong>
            {initialCallContext.prompt ? ` — "${initialCallContext.prompt}"` : ''}
          </span>
          {onClearInitialContext && (
            <button type="button" onClick={onClearInitialContext} className="text-[11px] underline cursor-pointer">Clear</button>
          )}
        </div>
      )}

      {isSavingCall && (
        <div className="bg-purple-500/15 border border-purple-400/35 text-purple-200 rounded-xl px-4 py-2 text-[12px] flex items-center gap-2 shrink-0">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>Saving call recording... please keep this tab open.</span>
        </div>
      )}

      {errorBanner && (
        <div className="bg-rose-500/15 border border-rose-400/40 text-rose-200 rounded-xl px-4 py-2.5 text-[12.5px] flex items-center justify-between gap-3 shrink-0">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {errorBanner}
          </span>
          <button type="button" onClick={() => setErrorBanner(null)} className="text-[11px] underline shrink-0 cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* Main 2-Column Voice Stage + Context */}
      <div className="flex-1 flex flex-col xl:flex-row gap-3 min-h-0">
        <main className="flex-1 bg-[#15171E] border border-white/[0.08] aura-card-surface rounded-xl flex flex-col overflow-hidden min-h-[450px] relative">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(147,51,234,0.08)_0%,transparent_70%)]" />

          {!callActive ? (
            <div className="flex-1 flex flex-col items-center justify-center px-6 py-8 overflow-y-auto relative z-10">
              <div className="w-16 h-16 shrink-0 rounded-2xl bg-[#1A1C24] border border-purple-500/30 flex items-center justify-center shadow-[0_0_28px_rgba(168,85,247,0.28)] mb-4">
                <img src="/aria-logo.png" alt="ARIA" className="w-10 h-10 object-contain" />
              </div>
              <h2 className="text-[22px] sm:text-[26px] font-semibold text-[#F3F4F6] text-center">ARIA · {getVoiceMeta(aiConfigRef.current || aiConfig).firstName} Voice Assistant</h2>
              <p className="text-[13px] text-[#9CA3AF] text-center max-w-md mt-1">
                Hands-free EN / HI / Hinglish call powered by Sarvam AI & Groq with live barge-in, policy guardrails, and real tool calls.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 mt-5">
                <button
                  type="button"
                  disabled={isSavingCall}
                  onClick={() => {
                    let skip = false;
                    try { skip = localStorage.getItem(PRE_CALL_HIDE_KEY) === '1'; } catch {}
                    if (skip) handleStartCall();
                    else {
                      setDontShowPreCallAgain(false);
                      setShowPreCallModal(true);
                    }
                  }}
                  className="px-7 py-3 rounded-full bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed text-white text-[14px] font-medium flex items-center gap-2 shadow-[0_0_24px_rgba(168,85,247,0.4)] cursor-pointer"
                >
                  {isSavingCall ? <Loader2 className="w-4 h-4 animate-spin" /> : <Phone className="w-4 h-4" />}
                  <span>{isSavingCall ? 'Saving...' : callPhase === 'idle' ? 'Start Call' : 'Start New Call'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleTestMic}
                  className="px-4 py-3 rounded-full bg-[#1A1C24] hover:bg-[#232632] border border-white/[0.1] text-[12.5px] font-medium text-[#D1D5DB] flex items-center gap-2 cursor-pointer"
                >
                  <Mic className={`w-4 h-4 ${micStatus === 'Permission Denied' ? 'text-rose-400' : 'text-[#5EEAD4]'}`} />
                  <span>{micStatus}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetDemoData}
                  disabled={resettingDemo}
                  className="px-4 py-3 rounded-full bg-[#1A1C24] hover:bg-[#232632] border border-white/[0.1] text-[12.5px] font-medium text-[#D1D5DB] flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4 text-[#C084FC]" />
                  <span>{resettingDemo ? 'Resetting...' : 'Reset demo data'}</span>
                </button>
              </div>

              {handoffCard && (
                <div className="w-full max-w-3xl mt-4 bg-amber-500/10 border border-amber-400/35 rounded-xl p-4 text-[12.5px] text-amber-100">
                  <div className="flex items-center gap-2 font-semibold text-amber-200 mb-1.5">
                    <UserCheck className="w-4 h-4" />
                    Human Handoff Ticket
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[12px]">
                    <div><span className="text-amber-300/80">Customer:</span> {handoffCard.customer}</div>
                    <div><span className="text-amber-300/80">Order:</span> {handoffCard.order_id}</div>
                    <div><span className="text-amber-300/80">Reason:</span> {handoffCard.reason}</div>
                  </div>
                  <p className="mt-1.5 text-[12px] text-amber-100/90">{handoffCard.summary}</p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0 relative z-10">
              <div className="px-4 pt-2 pb-1 border-b border-white/[0.07] shrink-0">
                <WaveformCanvas isActive={callActive && !isOnHold} mode={waveformMode} />
                <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] pb-1.5 gap-2">
                  <span className="flex items-center gap-2">
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusPillClass}`}>
                      {isOnHold ? 'On Hold' : voiceStatus}
                    </span>
                    <span className="hidden sm:inline flex items-center gap-1">
                      <AudioLines className="w-3.5 h-3.5 text-[#C084FC] inline mr-1" />
                      Hands-free VAD active
                    </span>
                  </span>
                  <span className="flex items-center gap-3 tabular-nums">
                    {lastLatency && (
                      <span className="text-[#5EEAD4] flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {lastLatency.total_ms}ms
                      </span>
                    )}
                    <span>Duration: {formatTime(callDurationSec)}</span>
                  </span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 min-h-0">
                {transcript.map((msg, idx) => (
                  <div key={idx} className={`flex text-[13px] ${msg.speaker === 'Customer' ? 'justify-end' : 'justify-start'}`}>
                    {msg.speaker === 'Tool' ? (
                      <div className="w-full rounded-xl px-3 py-2 bg-amber-500/10 border border-amber-400/25 text-amber-200 text-[11.5px] font-mono flex items-center gap-2">
                        <Terminal className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{msg.text}</span>
                        <span className="ml-auto text-[10px] opacity-70 tabular-nums shrink-0">{msg.time}</span>
                      </div>
                    ) : (
                      (() => {
                        const isAgentMsg = msg.speaker !== 'Customer' && msg.speaker !== 'User';
                        return (
                          <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 border ${isAgentMsg ? 'bg-purple-500/12 border-purple-400/25 text-[#F3F4F6]' : 'bg-teal-500/15 border-teal-400/30 text-white'}`}>
                            <div className="flex items-center gap-2 mb-0.5 text-[10.5px]">
                              <span className={isAgentMsg ? 'text-[#C084FC] font-semibold' : 'text-[#5EEAD4] font-semibold'}>{msg.speaker}</span>
                              <span className="text-[#9CA3AF] tabular-nums">{msg.time}</span>
                              {msg.latency?.total_ms != null && (
                                <span className="ml-auto text-[10px] text-[#5EEAD4] tabular-nums">
                                  {msg.latency.total_ms}ms (STT {msg.latency.stt_ms} · LLM {msg.latency.llm_ms} · TTS {msg.latency.tts_ms})
                                </span>
                              )}
                            </div>
                            <p className="leading-relaxed">{msg.text}</p>
                          </div>
                        );
                      })()
                    )}
                  </div>
                ))}
                <div ref={transcriptEndRef} />
              </div>

              {handoffCard && (
                <div className="mx-4 mb-2 bg-amber-500/12 border border-amber-400/40 rounded-xl p-3 text-[12px] text-amber-100 shrink-0">
                  <div className="font-semibold text-amber-200 flex items-center gap-1.5 mb-1">
                    <UserCheck className="w-4 h-4" />
                    Human Handoff — {handoffCard.customer} ({handoffCard.order_id})
                  </div>
                  <div>Reason: {handoffCard.reason}</div>
                  <div className="opacity-90">{handoffCard.summary}</div>
                </div>
              )}

              {/* Text fallback input for evaluators without a mic */}
              <form onSubmit={(e) => { e.preventDefault(); handleSend(inputText); }} className="px-4 py-2.5 flex items-center gap-2 shrink-0">
                <input
                  id="voice-chat-input"
                  name="voice-chat-input"
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Speak hands-free, or type here (e.g. ORD-103 and 1177)..."
                  className="flex-1 h-9 px-3.5 rounded-xl bg-[#101217] border border-white/[0.08] text-[13px] text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none focus:border-purple-500/50"
                />
                <button type="submit" className="w-9 h-9 rounded-xl bg-purple-600 hover:bg-purple-500 flex items-center justify-center text-white shrink-0 cursor-pointer" aria-label="Send">
                  <Send className="w-4 h-4" />
                </button>
              </form>

              <div className="px-4 pb-3 flex justify-center shrink-0">
                <div className="bg-[#101218]/90 border border-purple-500/25 shadow-[0_0_24px_rgba(168,85,247,0.14)] rounded-full px-3 py-1.5 flex flex-wrap items-center justify-center gap-2">
                  <button type="button" onClick={handleToggleMute} className={`px-3 py-1.5 rounded-full text-[11.5px] font-medium flex items-center gap-1.5 border cursor-pointer ${isMuted ? 'bg-purple-500/25 border-purple-400/50 text-purple-200' : 'bg-[#1A1C24] border-white/[0.08] text-[#D1D5DB]'}`}>
                    {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>{isMuted ? 'Muted' : 'Mute'}</span>
                  </button>
                  <button type="button" onClick={handleToggleHold} className={`px-3 py-1.5 rounded-full text-[11.5px] font-medium flex items-center gap-1.5 border cursor-pointer ${isOnHold ? 'bg-amber-500/20 border-amber-400/45 text-amber-200' : 'bg-[#1A1C24] border-white/[0.08] text-[#D1D5DB]'}`}>
                    {isOnHold ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    <span>{isOnHold ? 'Resume' : 'Hold'}</span>
                  </button>
                  <button type="button" onClick={() => { const next = !ttsEnabled; setTtsEnabled(next); if (!next) stopPlayback(); }} className="px-3 py-1.5 rounded-full text-[11.5px] font-medium flex items-center gap-1.5 border bg-[#1A1C24] border-white/[0.08] text-[#D1D5DB] cursor-pointer">
                    {ttsEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#5EEAD4]" /> : <VolumeX className="w-3.5 h-3.5 text-[#6B7280]" />}
                    <span>{ttsEnabled ? 'TTS On' : 'TTS Off'}</span>
                  </button>
                  <button type="button" onClick={handleManualHandoff} className="px-3 py-1.5 rounded-full text-[11.5px] font-medium flex items-center gap-1.5 border bg-amber-500/15 border-amber-400/40 text-amber-200 hover:bg-amber-500/25 cursor-pointer">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Human Handoff</span>
                  </button>
                  <button type="button" onClick={handleEndCall} className="px-3.5 py-1.5 rounded-full text-[11.5px] font-semibold flex items-center gap-1.5 bg-red-500 hover:bg-red-600 text-white cursor-pointer">
                    <PhoneOff className="w-3.5 h-3.5" />
                    <span>End Call</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* Right Context Panel */}
        <aside className="w-full xl:w-[300px] shrink-0 flex flex-col gap-3 min-h-0 overflow-y-auto">
          <section className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-3.5">
            <div className="flex items-center gap-2 pb-2 border-b border-white/[0.08]">
              <Phone className="w-4 h-4 text-[#C084FC]" />
              <h3 className="text-[13.5px] font-medium text-[#E5E7EB]">Call Details</h3>
            </div>
            <div className="pt-2.5 space-y-2 text-[12px]">
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Status:</span>
                <span className="text-[#5EEAD4] font-medium">{voiceStatus}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Intent:</span>
                <span className="text-[#C084FC] font-medium text-right">{customerIntent}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Verification:</span>
                <span className={`inline-flex items-center gap-1 font-medium ${verifiedOrder ? 'text-emerald-300' : 'text-[#9CA3AF]'}`}>
                  {verifiedOrder ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                  {verifiedOrder ? 'Verified' : 'Pending'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Voice:</span>
                <span className="text-white font-medium">{getVoiceMeta(aiConfigRef.current || aiConfig).name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Live Config:</span>
                <span className="text-[#D1D5DB] tabular-nums">{Number((aiConfigRef.current || aiConfig)?.speed || 1).toFixed(2)}x · {(aiConfigRef.current || aiConfig)?.tone || 'Friendly'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Duration:</span>
                <span className="text-[#F3F4F6] tabular-nums">{formatTime(callDurationSec)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[#9CA3AF]">Mic Sensitivity:</span>
                <div className="inline-flex rounded-lg bg-[#101217] border border-white/[0.08] p-0.5 gap-0.5">
                  {Object.keys(MIC_PRESETS).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMicSensitivity(preset)}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium cursor-pointer transition-colors ${micSensitivity === preset ? 'bg-purple-600 text-white' : 'text-[#9CA3AF] hover:text-white'}`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {verifiedOrder && (
            <section className="bg-[#1A1C24] border border-teal-400/35 aura-card-surface rounded-xl p-3.5">
              <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
                <span className="flex items-center gap-2 text-[13px] font-medium text-[#5EEAD4]">
                  <Package className="w-4 h-4" />
                  Verified Order
                </span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${statusBadge(verifiedOrder.status)}`}>{verifiedOrder.status}</span>
              </div>
              <div className="pt-2.5 space-y-1.5 text-[12px]">
                <div className="font-semibold text-[#F3F4F6] tabular-nums">{verifiedOrder.order_id} · {verifiedOrder.customer_name}</div>
                <div className="text-[#D1D5DB] text-[11.5px]">{verifiedOrder.items}</div>
                <div className="flex justify-between pt-1"><span className="text-[#9CA3AF]">Total:</span><span className="text-[#F3F4F6] tabular-nums">{formatINR(verifiedOrder.total)}</span></div>
                <div className="flex justify-between"><span className="text-[#9CA3AF]">Delivery:</span><span className="text-[#D1D5DB] text-right">{verifiedOrder.est_delivery}</span></div>
                {verifiedOrder.tracking && <div className="flex justify-between"><span className="text-[#9CA3AF]">Tracking:</span><span className="text-[#5EEAD4] tabular-nums">{verifiedOrder.tracking}</span></div>}
                <div className="flex justify-between"><span className="text-[#9CA3AF]">Cancel Eligible:</span><span className={verifiedOrder.status === 'Processing' ? 'text-emerald-300' : 'text-amber-300'}>{verifiedOrder.status === 'Processing' ? 'Yes' : 'No'}</span></div>
              </div>
            </section>
          )}

          <section className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
              <span className="flex items-center gap-2 text-[13px] font-medium text-[#E5E7EB]">
                <Package className="w-4 h-4 text-[#5EEAD4]" />
                Sample Orders
              </span>
              <span className="text-[10px] text-[#9CA3AF]">Test helper</span>
            </div>
            <div className="pt-2 space-y-1.5 max-h-40 overflow-y-auto text-[11px]">
              {(orders || []).map((o) => (
                <div key={o.order_id} className="flex items-center justify-between gap-2 rounded-lg bg-[#101217] border border-white/[0.06] px-2.5 py-1.5">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#F3F4F6] tabular-nums">{o.order_id}</span>
                    <span className="text-[#9CA3AF] font-mono ml-1.5">••••{o.phone_last4}</span>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-medium border shrink-0 ${statusBadge(o.status)}`}>{o.status}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-3.5 flex-1 min-h-[160px] flex flex-col">
            <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
              <span className="flex items-center gap-2 text-[13px] font-medium text-[#E5E7EB]">
                <Terminal className="w-4 h-4 text-amber-300" />
                Backend Tool Trace
              </span>
              <span className="text-[10px] text-[#9CA3AF] tabular-nums">{toolTrace.length} calls</span>
            </div>
            <div className="pt-2.5 space-y-2 overflow-y-auto flex-1">
              {toolTrace.length === 0 ? (
                <div className="text-[11.5px] text-[#6B7280] italic py-4 text-center">No tool calls yet.</div>
              ) : (
                toolTrace.map((t, i) => (
                  <div key={i} className="rounded-xl bg-[#101217] border border-white/[0.08] p-2.5 text-[11px] font-mono">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[#C084FC] font-semibold">{t.name}</span>
                      <span className={t.status === 200 ? 'text-emerald-300' : 'text-rose-400'}>{t.status}</span>
                    </div>
                    <div className="space-y-1 text-[10.5px]">
                      {Object.entries(t.output || {}).map(([k, v]) => {
                        const val = v && typeof v === 'object'
                          ? Object.entries(v).filter(([, sv]) => sv != null && sv !== '').map(([sk, sv]) => `${sk}: ${sv}`).join(' · ')
                          : String(v ?? '—');
                        return (
                          <div key={k} className="flex items-start justify-between gap-2 border-t border-white/[0.05] pt-1 first:border-0 first:pt-0">
                            <span className="text-[#9CA3AF] shrink-0">{k}</span>
                            <span className="text-[#E5E7EB] text-right break-words">{val}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>
      {showPreCallModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowPreCallModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="precall-title"
        >
          <div
            className="w-full max-w-sm bg-[#15171E] border border-purple-500/35 rounded-2xl p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="precall-title" className="text-[16px] font-semibold text-white">Before you start</h3>
              <button type="button" onClick={() => setShowPreCallModal(false)} className="text-[12px] text-[#9CA3AF] hover:text-white cursor-pointer" aria-label="Close">✕</button>
            </div>
            <ul className="space-y-2 text-[13px] text-[#D1D5DB] list-disc pl-5">
              <li>Allow the mic; headphones work best.</li>
              <li>Speak English, Hindi or Hinglish.</li>
              <li>For orders, say the order ID and last 4 phone digits (try ORD-102, 8890).</li>
              <li>You can interrupt Aria anytime.</li>
            </ul>
            <label className="flex items-center gap-2 text-[12px] text-[#9CA3AF] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={dontShowPreCallAgain}
                onChange={(e) => setDontShowPreCallAgain(e.target.checked)}
                className="accent-purple-500 w-3.5 h-3.5"
              />
              <span>Don&apos;t show again</span>
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPreCallModal(false)}
                className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[12.5px] font-medium text-[#D1D5DB] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (dontShowPreCallAgain) {
                    try { localStorage.setItem(PRE_CALL_HIDE_KEY, '1'); } catch {}
                  }
                  setShowPreCallModal(false);
                  handleStartCall();
                }}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] hover:brightness-110 text-white text-[12.5px] font-semibold cursor-pointer"
              >
                Start now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
