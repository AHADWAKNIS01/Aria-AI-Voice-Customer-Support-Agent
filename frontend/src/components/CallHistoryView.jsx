import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Download,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Lightbulb,
  ListChecks,
  Check,
  Loader2
} from 'lucide-react';
import { computeCallMetrics } from '../data/shared.js';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const resolveAudioUrl = (raw) => {
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw) || raw.startsWith('blob:') || raw.startsWith('data:')) return raw;
  return `${API_BASE}${raw.startsWith('/') ? '' : '/'}${raw}`;
};

const formatTime = (totalSeconds) => {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const parseTimeToSec = (ts) => {
  const m = String(ts || '').match(/(\d+):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};

const getCallDurationSec = (call) => {
  const direct = Number(call?.durationSec ?? call?.duration_sec) || 0;
  if (direct > 0) return direct;
  const turns = Array.isArray(call?.transcript) ? call.transcript : [];
  return turns.reduce((mx, line) => Math.max(mx, parseTimeToSec(line.time || line.timestamp), Number(line.sec) || 0), 0);
};

const getCallDisplayId = (call) => call?.call_id ?? call?.callCode ?? call?.id ?? '—';

const getCallSummary = (call) => {
  const raw = String(call?.call_summary || call?.summary || call?.notes || '').trim();
  if (raw && raw.toLowerCase() !== 'summary pending.') return raw;
  const intent = call?.customer_intent ? `Intent: ${call.customer_intent}.` : '';
  const ord = call?.order_id ? ` Order: ${call.order_id}.` : '';
  const res = call?.resolution_status ? ` Status: ${call.resolution_status}.` : '';
  return (`${intent}${ord}${res}`).trim() || 'Call completed.';
};

const WAVE_BARS = [
  24, 38, 22, 48, 62, 34, 52, 74, 44, 68, 86, 56, 78, 94, 64, 42,
  72, 88, 52, 38, 66, 92, 78, 54, 40, 60, 82, 68, 46, 30, 56, 74,
  48, 34, 62, 78, 52, 28, 44, 58, 36, 22, 32, 20
];

const SPEEDS = [1, 1.25, 1.5, 2];

const getSentimentStyle = (sentiment) => {
  const s = (sentiment || 'Neutral').toLowerCase();
  if (s === 'review' || s === 'needs review' || s === 'negative') {
    return {
      label: 'Review',
      badge: 'bg-amber-500/15 border-amber-400/35 text-amber-300'
    };
  }
  if (s === 'neutral') {
    return {
      label: 'Neutral',
      badge: 'bg-white/[0.08] border-white/[0.15] text-[#D1D5DB]'
    };
  }
  return {
    label: 'Positive',
    badge: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
  };
};

const ACTION_ITEMS_KEY = 'aria_call_action_items_v1';
const getCid = (c) => c?.call_id ?? c?.id;

const buildTranscript = (call) => {
  const turns = call.transcript || [];
  const total = Math.max(call.durationSec || 60, turns.length * 15);
  return turns.map((line, i) => ({
    ...line,
    time:
      line.time ||
      line.timestamp ||
      formatTime(
        line.sec != null
          ? line.sec
          : Math.min(total - 5, i * Math.max(12, Math.floor(total / Math.max(turns.length, 1))))
      )
  }));
};

const buildActionItems = (call) => {
  const items = Array.isArray(call.actionItems) && call.actionItems.length > 0
    ? call.actionItems
    : Array.isArray(call.action_items) && call.action_items.length > 0
    ? call.action_items
    : [];
  return items.filter((it) => String(it?.text || '').trim().toLowerCase() !== 'logged in call history');
};

const AvatarCircle = ({ name, type }) => {
  if (type === 'ai-monogram') {
    return (
      <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#7C3AED] via-[#9333EA] to-[#4F46E5] flex items-center justify-center text-white font-semibold text-xs border border-purple-300/35 shrink-0">
        AI
      </div>
    );
  }
  const initials = (name || 'AU')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const palettes = [
    'from-teal-500/80 to-indigo-600/80',
    'from-purple-500/80 to-violet-700/80',
    'from-emerald-500/75 to-teal-700/80',
    'from-indigo-500/80 to-purple-700/80'
  ];
  const idx = (name?.charCodeAt(0) || 0) % palettes.length;
  return (
    <div
      className={`w-10 h-10 rounded-full bg-gradient-to-br ${palettes[idx]} flex items-center justify-center text-white font-medium text-xs border border-white/15 shrink-0`}
    >
      {initials}
    </div>
  );
};

export default function CallHistoryView({ user = null, calls, selectedCallId = null, aiConfig = null, onOpenCall, onOpenLive }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [selectedId, setSelectedId] = useState(selectedCallId || getCid(calls[0]) || null);

  useEffect(() => {
    if (selectedCallId) setSelectedId(selectedCallId);
  }, [selectedCallId]);

  // Real audio player state (stored recording or on-demand TTS summary playback)
  const audioRef = useRef(null);
  const ttsCacheRef = useRef({});
  const pendingPlayRef = useRef(false);
  const probedSrcRef = useRef(null);
  const probingRef = useRef(false);
  const [generatedUrl, setGeneratedUrl] = useState(null);
  const [loadingAudio, setLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);

  useEffect(() => () => {
    Object.values(ttsCacheRef.current).forEach((u) => {
      try { URL.revokeObjectURL(u); } catch {}
    });
  }, []);

  // Per-call persisted action items state
  const [checkedMap, setCheckedMap] = useState(() => {
    try { return JSON.parse(localStorage.getItem(ACTION_ITEMS_KEY) || '{}'); } catch { return {}; }
  });

  useEffect(() => {
    try { localStorage.setItem(ACTION_ITEMS_KEY, JSON.stringify(checkedMap)); } catch {}
  }, [checkedMap]);

  const filteredCalls = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return calls.filter((c) => {
      const s = (c.sentiment || 'Neutral').toLowerCase();
      if (filter === 'Positive' && s !== 'positive') return false;
      if (
        filter === 'Needs Review' &&
        s !== 'review' &&
        s !== 'needs review' &&
        s !== 'negative'
      ) {
        return false;
      }
      if (!q) return true;
      const caller = String(c.name ?? c.customer_name ?? c.order_id ?? '').toLowerCase();
      return (
        caller.includes(q) ||
        String(c.callCode || c.call_id || '').toLowerCase().includes(q) ||
        String(c.notes || '').toLowerCase().includes(q) ||
        String(c.summary || c.call_summary || '').toLowerCase().includes(q)
      );
    });
  }, [calls, searchQuery, filter]);

  const selectedCall = useMemo(() => {
    return (
      filteredCalls.find((c) => getCid(c) === selectedId || c.id === selectedId) ||
      filteredCalls[0] ||
      calls.find((c) => getCid(c) === selectedId || c.id === selectedId) ||
      calls[0] ||
      null
    );
  }, [filteredCalls, selectedId, calls]);

  const selectedKey = getCid(selectedCall);
  const rawStoredAudio = selectedCall?.audio_url || selectedCall?.recording_url || null;
  const cachedAudio = useMemo(() => {
    if (rawStoredAudio || !selectedKey) return null;
    try {
      const map = JSON.parse(localStorage.getItem('aria_call_audio_v1') || '{}');
      return map[selectedCall?.call_id] || map[selectedKey] || null;
    } catch {
      return null;
    }
  }, [rawStoredAudio, selectedKey, selectedCall?.call_id]);
  const storedAudioSrc = resolveAudioUrl(rawStoredAudio || cachedAudio);
  const [authedAudioBlobUrl, setAuthedAudioBlobUrl] = useState(null);
  const needsAuthAudioFetch = Boolean(storedAudioSrc && /\/api\/calls\/[^/]+\/audio(?:\?|$)/i.test(storedAudioSrc));
  useEffect(() => {
    if (!needsAuthAudioFetch) {
      setAuthedAudioBlobUrl(null);
      return undefined;
    }
    let cancelled = false;
    let objUrl = null;
    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(storedAudioSrc, { headers });
        if (!res.ok) return;
        const blob = await res.blob();
        if (cancelled) return;
        objUrl = URL.createObjectURL(blob);
        setAuthedAudioBlobUrl(objUrl);
      } catch {}
    })();
    return () => {
      cancelled = true;
      if (objUrl) {
        try { URL.revokeObjectURL(objUrl); } catch {}
      }
    };
  }, [storedAudioSrc, needsAuthAudioFetch]);
  const hasRealRecording = Boolean(storedAudioSrc);
  const audioSrc = (needsAuthAudioFetch ? authedAudioBlobUrl : storedAudioSrc) || generatedUrl || null;
  const playableText = useMemo(() => {
    if (!selectedCall) return '';
    const summary = String(selectedCall.summary || selectedCall.call_summary || selectedCall.notes || '').trim();
    if (summary) return summary.slice(0, 480);
    const firstAi = (selectedCall.transcript || []).find((l) => {
      const s = String(l.speaker || '').toLowerCase();
      return Boolean(s) && s !== 'customer' && s !== 'user' && s !== 'tool';
    });
    return String(firstAi?.text || '').trim().slice(0, 480);
  }, [selectedCall]);
  const effVoice = aiConfig?.voiceId || aiConfig?.voice || 'simran_en_customer';
  const effSpeed = Math.max(0.7, Math.min(1.3, Number(aiConfig?.speed) || 1.0));
  const effTone = aiConfig?.tone || 'Friendly';
  const effLang = selectedCall?.language || aiConfig?.language || 'en-IN';
  const voiceKey = `${effVoice}|${effSpeed}|${effTone}|${aiConfig?.language || 'en-IN'}`;
  const ttsCacheKey = selectedKey && playableText ? `${selectedKey}|${voiceKey}|${playableText}` : null;
  const canPlay = Boolean(storedAudioSrc || playableText);
  const speed = SPEEDS[speedIdx];
  const maxTranscriptSec = useMemo(() => {
    const turns = Array.isArray(selectedCall?.transcript) ? selectedCall.transcript : [];
    return turns.reduce((mx, line) => Math.max(mx, parseTimeToSec(line.time || line.timestamp), Number(line.sec) || 0), 0);
  }, [selectedCall]);
  const effectiveDuration = Number.isFinite(audioDuration) && audioDuration > 0
    ? audioDuration
    : (Number(selectedCall?.duration_sec ?? selectedCall?.durationSec) || maxTranscriptSec || 0);
  const hasAudioDuration = effectiveDuration > 0;
  const totalSec = effectiveDuration;

  // Invalidate cached summary TTS blobs when voice/speed/tone/language changes
  useEffect(() => {
    const oldUrls = Object.values(ttsCacheRef.current);
    ttsCacheRef.current = {};
    oldUrls.forEach((u) => {
      try { URL.revokeObjectURL(u); } catch {}
    });
    if (!storedAudioSrc) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setIsPlaying(false);
      setCurrentSec(0);
      setAudioDuration(0);
      setGeneratedUrl(null);
      pendingPlayRef.current = false;
    }
  }, [voiceKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reset playback when switching selected call
  useEffect(() => {
    setIsPlaying(false);
    setCurrentSec(0);
    setAudioDuration(0);
    setAudioError(null);
    pendingPlayRef.current = false;
    probedSrcRef.current = null;
    probingRef.current = false;
    setGeneratedUrl(ttsCacheKey ? ttsCacheRef.current[ttsCacheKey] || null : null);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [selectedKey, ttsCacheKey]);

  const handleAudioMetadata = (el) => {
    if (!el) return;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setAudioDuration(el.duration);
      return;
    }
    if (el.duration === Infinity && el.paused && probedSrcRef.current !== (el.currentSrc || audioSrc)) {
      probedSrcRef.current = el.currentSrc || audioSrc;
      probingRef.current = true;
      const done = () => {
        el.removeEventListener('timeupdate', done);
        el.removeEventListener('durationchange', done);
        if (Number.isFinite(el.duration) && el.duration > 0) setAudioDuration(el.duration);
        try { el.currentTime = 0; } catch {}
        probingRef.current = false;
      };
      el.addEventListener('timeupdate', done);
      el.addEventListener('durationchange', done);
      try { el.currentTime = 1e101; } catch { done(); }
    }
  };

  useEffect(() => {
    if (!audioRef.current) return;
    audioRef.current.playbackRate = speed;
    audioRef.current.muted = muted;
    audioRef.current.volume = volume;
  }, [speed, muted, volume, audioSrc]);

  useEffect(() => {
    if (audioSrc && pendingPlayRef.current && audioRef.current) {
      pendingPlayRef.current = false;
      audioRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    }
  }, [audioSrc]);

  // KPI metrics derived from live calls array
  const metrics = useMemo(() => {
    const { total, resolved, resolutionRate } = computeCallMetrics(calls);
    const sumSec = calls.reduce((acc, c) => acc + getCallDurationSec(c), 0);
    const avgSec = total ? sumSec / total : 0;
    const positive = calls.filter(
      (c) => (c.sentiment || 'Neutral').toLowerCase() === 'positive'
    ).length;
    return {
      total,
      resolved,
      avgDuration: formatTime(avgSec),
      resolutionPct: resolutionRate.toFixed(1),
      positivePct: total ? ((positive / total) * 100).toFixed(1) : '0.0'
    };
  }, [calls]);

  const handleToggleItem = (callKey, itemId, defaultDone) => {
    const mapKey = `${callKey}:${itemId}`;
    setCheckedMap((prev) => {
      const current = prev[mapKey] !== undefined ? prev[mapKey] : defaultDone;
      return { ...prev, [mapKey]: !current };
    });
  };

  const handleExport = () => {
    const rows = [
      ['ID', 'Caller', 'Status', 'Sentiment', 'Duration', 'Timestamp', 'Summary'].join(','),
      ...filteredCalls.map((c) =>
        [
          getCallDisplayId(c),
          `"${(c.customer_name || c.name || '').replace(/"/g, '""')}"`,
          c.status || '',
          c.sentiment || 'Neutral',
          formatTime(getCallDurationSec(c)),
          `"${(c.timestamp || 'Today').replace(/"/g, '""')}"`,
          `"${getCallSummary(c).replace(/\n/g, ' ').replace(/"/g, '""')}"`
        ].join(',')
      )
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aria-call-history.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleTogglePlay = async () => {
    if (!canPlay || loadingAudio) return;
    if (audioSrc && audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
        setIsPlaying(false);
      } else {
        audioRef.current.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      }
      return;
    }
    if (!selectedKey || !playableText || !ttsCacheKey) return;
    setLoadingAudio(true);
    setAudioError(null);
    try {
      const res = await fetch(`${API_BASE}/api/tts/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: playableText,
          speaker: effVoice,
          speed: effSpeed,
          language: effLang
        })
      });
      if (!res.ok) throw new Error(`TTS ${res.status}`);
      const data = await res.json();
      if (!data.audio_base64) throw new Error('No audio returned');
      const bin = atob(data.audio_base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
      ttsCacheRef.current[ttsCacheKey] = url;
      pendingPlayRef.current = true;
      setGeneratedUrl(url);
    } catch {
      setAudioError('Audio unavailable');
    } finally {
      setLoadingAudio(false);
    }
  };

  const handleSeek = (nextTime) => {
    if (!audioSrc || !audioRef.current || effectiveDuration <= 0) return;
    const target = Math.max(0, Math.min(effectiveDuration, Number(nextTime) || 0));
    audioRef.current.currentTime = target;
    setCurrentSec(target);
  };

  const handleScrub = (e) => {
    if (!audioSrc || !audioRef.current || effectiveDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    handleSeek(ratio * effectiveDuration);
  };

  const progressRatio = hasAudioDuration ? Math.max(0, Math.min(1, currentSec / totalSec)) : 0;
  const transcriptLines = selectedCall ? buildTranscript(selectedCall) : [];
  const actionItems = selectedCall ? buildActionItems(selectedCall) : [];

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-y-auto lg:overflow-hidden">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-3">
          <h2 className="text-[20px] font-semibold text-[#F3F4F6] tracking-tight">
            Call History
          </h2>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A1C24] hover:bg-[#232632] border border-white/[0.1] text-[12px] font-medium text-[#E5E7EB] transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#9CA3AF]" />
            <span>Export</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="call-history-search"
              name="call-history-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search calls..."
              className="h-8 w-44 sm:w-52 pl-8 pr-3 rounded-lg bg-[#101217] border border-white/[0.08] text-[12.5px] text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none focus:border-purple-500/50"
            />
          </div>

          {['All', 'Positive', 'Needs Review'].map((pill) => {
            const active = filter === pill;
            let cls = 'bg-[#1A1C24] border-white/[0.1] text-[#9CA3AF] hover:text-white';
            if (active && pill === 'All') {
              cls = 'bg-gradient-to-r from-purple-600 to-violet-500 border-purple-400/50 text-white shadow-[0_0_12px_rgba(168,85,247,0.45)]';
            } else if (active && pill === 'Positive') {
              cls = 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300';
            } else if (active && pill === 'Needs Review') {
              cls = 'bg-amber-500/20 border-amber-400/50 text-amber-300';
            } else if (pill === 'Positive') {
              cls = 'bg-emerald-500/10 border-emerald-400/25 text-emerald-300/80 hover:bg-emerald-500/15';
            } else if (pill === 'Needs Review') {
              cls = 'bg-amber-500/10 border-amber-400/25 text-amber-300/80 hover:bg-amber-500/15';
            }
            return (
              <button
                key={pill}
                type="button"
                onClick={() => setFilter(pill)}
                className={`px-3 py-1 rounded-full text-[11.5px] font-medium border transition-all cursor-pointer ${cls}`}
              >
                {pill}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4 KPI Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-4">
          <div className="text-[11.5px] text-[#9CA3AF]">Total Calls</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-[24px] font-semibold text-[#F3F4F6] tabular-nums leading-none">
              {metrics.total}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10.5px] font-medium">
              Live
            </span>
          </div>
        </div>

        <div className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-4">
          <div className="text-[11.5px] text-[#9CA3AF]">Avg. Duration</div>
          <div className="mt-1.5 text-[24px] font-semibold text-[#F3F4F6] tabular-nums leading-none">
            {metrics.avgDuration}
          </div>
        </div>

        <div className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-4">
          <div className="text-[11.5px] text-[#9CA3AF]">AI Resolution</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-[24px] font-semibold text-[#F3F4F6] tabular-nums leading-none">
              {metrics.resolutionPct}%
            </span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[10.5px] font-medium tabular-nums">
              {metrics.resolved}/{metrics.total} resolved
            </span>
          </div>
        </div>

        <div className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-4">
          <div className="text-[11.5px] text-[#9CA3AF]">Positive Sentiment</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="text-[24px] font-semibold text-[#F3F4F6] tabular-nums leading-none">
              {metrics.positivePct}%
            </span>
            <span className="px-2 py-0.5 rounded-full bg-purple-500/15 border border-purple-400/35 text-[#C084FC] text-[10.5px] font-medium">
              Score
            </span>
          </div>
        </div>
      </div>

      {/* Main 3-Column Split */}
      <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-3">
        {/* Left: Call List */}
        <section className="xl:col-span-3 bg-[#15171E] border border-white/[0.08] aura-card-surface rounded-xl p-3 flex flex-col gap-2 overflow-y-auto min-h-[220px]">
          {filteredCalls.length > 0 ? (
            filteredCalls.map((call) => {
              const key = getCid(call);
              const isSelected = getCid(selectedCall) === key;
              const style = getSentimentStyle(call.sentiment);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedId(key)}
                  className={`w-full text-left rounded-xl p-3 border flex items-center justify-between gap-2 transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#7C3AED]/25 via-[#1C222A]/90 to-[#14B8A6]/20 border-[#2DD4BF]/55 shadow-[0_0_16px_rgba(168,85,247,0.16)]'
                      : 'bg-[#1A1C24] border-white/[0.08] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AvatarCircle name={call.name} type={call.avatarType} />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#F3F4F6] truncate">
                        {call.customer_name || call.name || getCallDisplayId(call)}
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] tabular-nums mt-0.5">
                        {formatTime(getCallDurationSec(call))}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-medium border shrink-0 ${style.badge}`}
                  >
                    {style.label}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="text-center py-8 text-xs text-[#6B7280]">
              No calls match this filter.
            </div>
          )}
        </section>

        {/* Center: Player + Transcript */}
        <section className="xl:col-span-6 bg-[#15171E] border border-white/[0.08] aura-card-surface rounded-xl p-4 sm:p-5 flex flex-col gap-4 overflow-y-auto min-h-[300px]">
          {selectedCall ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[18px] font-semibold text-[#F3F4F6] leading-tight">
                    {selectedCall.customer_name || selectedCall.name || getCallDisplayId(selectedCall)}
                  </h3>
                  <div className="text-[11.5px] text-[#9CA3AF] mt-0.5">
                    {selectedCall.timestamp || 'Today'} · ID #{getCallDisplayId(selectedCall)}
                  </div>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-[15px] font-medium text-[#D1D5DB] tabular-nums">
                    {formatTime(getCallDurationSec(selectedCall))}
                  </span>
                  <button
                    type="button"
                    onClick={() => (onOpenLive ? onOpenLive() : onOpenCall?.(getCid(selectedCall)))}
                    className="px-2.5 py-1 rounded-lg bg-[#1A1C24] hover:bg-purple-600/25 border border-white/[0.1] hover:border-purple-400/45 text-[11px] font-medium text-[#D1D5DB] hover:text-white transition-colors cursor-pointer"
                  >
                    New Call
                  </button>
                </div>
              </div>

              {/* Audio Element */}
              {audioSrc && (
                <audio
                  ref={audioRef}
                  src={audioSrc}
                  preload="metadata"
                  onLoadedMetadata={(e) => handleAudioMetadata(e.currentTarget)}
                  onDurationChange={(e) => {
                    if (Number.isFinite(e.currentTarget.duration) && e.currentTarget.duration > 0) {
                      setAudioDuration(e.currentTarget.duration);
                    }
                  }}
                  onTimeUpdate={(e) => {
                    if (!probingRef.current) setCurrentSec(e.currentTarget.currentTime || 0);
                  }}
                  onEnded={() => setIsPlaying(false)}
                  onError={() => {
                    setIsPlaying(false);
                    setAudioError('Failed to load recording audio.');
                  }}
                />
              )}

              {hasRealRecording ? (
                /* Primary Full Call Recording Player */
                <div className="bg-[#1A1C24] border border-purple-500/25 rounded-xl p-4 flex items-center gap-4">
                  <button
                    type="button"
                    disabled={Boolean(audioError)}
                    onClick={handleTogglePlay}
                    className="w-11 h-11 rounded-full bg-gradient-to-br from-purple-500 to-violet-700 hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center shadow-[0_0_18px_rgba(168,85,247,0.45)] shrink-0 cursor-pointer transition-all"
                    aria-label={isPlaying ? 'Pause full call recording' : 'Play full call recording'}
                  >
                    {isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[12px] font-semibold text-[#F3F4F6]">
                        Full Call Recording
                      </span>
                      {audioError && (
                        <span className="text-[11px] text-rose-400 font-medium">{audioError}</span>
                      )}
                    </div>

                    {/* Waveform Bars */}
                    <div
                      onClick={handleScrub}
                      className="h-10 flex items-center gap-[3px] select-none cursor-pointer"
                      title="Click to seek"
                    >
                      {WAVE_BARS.map((h, i) => {
                        const pct = i / (WAVE_BARS.length - 1);
                        const played = !audioError && pct <= progressRatio;
                        const isCenter = pct > 0.35 && pct < 0.65;
                        return (
                          <div
                            key={i}
                            style={{ height: `${Math.max(16, h)}%` }}
                            className={`flex-1 rounded-full transition-colors duration-150 ${
                              played
                                ? isCenter
                                  ? 'bg-gradient-to-t from-purple-400 to-[#2DD4BF]'
                                  : 'bg-purple-400'
                                : 'bg-white/[0.15]'
                            }`}
                          />
                        );
                      })}
                    </div>

                    {/* Scrubber Bar */}
                    <input
                      type="range"
                      min={0}
                      max={effectiveDuration || 1}
                      step={0.1}
                      value={Math.min(currentSec, effectiveDuration || 1)}
                      disabled={effectiveDuration <= 0 || !audioSrc || Boolean(audioError)}
                      onInput={(e) => handleSeek(e.currentTarget.value)}
                      onChange={(e) => handleSeek(e.currentTarget.value)}
                      className="mt-1.5 w-full h-1.5 accent-purple-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      aria-label="Seek recording"
                    />

                    <div className="mt-2 flex items-center justify-between text-[11px] text-[#9CA3AF] tabular-nums">
                      <span>
                        {audioError ? 'Recording failed to load' : `${formatTime(currentSec)} / ${effectiveDuration > 0 ? formatTime(effectiveDuration) : '--:--'}`}
                      </span>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setMuted((v) => !v)}
                          className="hover:text-white cursor-pointer"
                          aria-label={muted ? 'Unmute' : 'Mute'}
                        >
                          {muted || volume === 0 ? (
                            <VolumeX className="w-3.5 h-3.5 text-red-400" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          value={muted ? 0 : volume}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setVolume(v);
                            if (v > 0 && muted) setMuted(false);
                          }}
                          className="w-14 accent-purple-500 cursor-pointer"
                          aria-label="Volume"
                        />
                        <button
                          type="button"
                          onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
                          className="hover:text-white font-medium cursor-pointer"
                          title="Change playback speed"
                        >
                          {speed.toFixed(speed === 1 || speed === 2 ? 1 : 2)}x
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* Fallback for legacy calls with no stored recording */
                <div className="bg-[#1A1C24]/70 border border-white/[0.07] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium text-[#9CA3AF]">
                      Recording unavailable
                    </div>
                    {(audioError || (generatedUrl && audioDuration > 0)) && (
                      <div className="text-[11px] text-[#6B7280] tabular-nums mt-0.5">
                        {audioError ? audioError : `Summary: ${formatTime(currentSec)} / ${formatTime(totalSec)}`}
                      </div>
                    )}
                  </div>
                  {playableText && (
                    <button
                      type="button"
                      disabled={loadingAudio}
                      onClick={handleTogglePlay}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-[11.5px] font-medium text-[#D1D5DB] disabled:opacity-40 cursor-pointer transition-colors shrink-0"
                    >
                      {loadingAudio ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isPlaying ? (
                        <Pause className="w-3.5 h-3.5" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>{loadingAudio ? 'Loading...' : isPlaying ? 'Pause Summary' : 'Play Summary'}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Timestamped Transcript */}
              <div className="space-y-2.5 flex-1">
                {transcriptLines.map((line, i) => {
                  const spk = (line.speaker || '').toUpperCase();
                  const isTool = spk === 'TOOL';
                  const isAI = !isTool && spk !== 'CUSTOMER' && spk !== 'USER';
                  const callVoiceName = selectedCall.voice_settings?.voice_name || (spk !== 'AI' && spk !== 'ARIA' && line.speaker ? line.speaker : 'ARIA');
                  const latencyMs = line.latency_ms ?? line.latency?.total_ms ?? null;
                  if (isTool) {
                    return (
                      <div key={i} className="flex items-start gap-2.5 text-[11.5px] font-mono bg-amber-500/10 border border-amber-400/25 rounded-lg px-2.5 py-1.5 text-amber-200">
                        <span className="text-[10.5px] text-amber-300/70 tabular-nums shrink-0">{line.time}</span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px] font-semibold shrink-0">TOOL</span>
                        <span className="break-all flex-1">{line.text}</span>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={i}
                      className="flex items-start gap-2.5 text-[13px] leading-relaxed"
                    >
                      <span className="text-[11px] text-[#6B7280] tabular-nums mt-0.5 shrink-0 w-10">
                        {line.time}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-medium shrink-0 ${
                          isAI
                            ? 'bg-purple-500/25 border border-purple-400/40 text-purple-200'
                            : 'bg-teal-500/15 border border-teal-400/35 text-teal-200'
                        }`}
                      >
                        {isAI ? callVoiceName : String(selectedCall.customer_name || selectedCall.name || user?.name || user?.email?.split('@')[0] || 'Caller').split(' ')[0]}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-[#E5E7EB]">{line.text}</p>
                        {latencyMs != null && (
                          <span className="text-[10px] text-[#5EEAD4] tabular-nums">{latencyMs}ms</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="text-center py-12 text-xs text-[#6B7280]">
              Select a call to inspect its transcript and summary.
            </div>
          )}
        </section>

        {/* Right: AI Summary + Action Items */}
        <aside className="xl:col-span-3 flex flex-col gap-3 min-h-0">
          {/* AI Summary */}
          <section className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-4 shrink-0">
            <div className="flex items-center gap-2 pb-2.5 border-b border-white/[0.08]">
              <Lightbulb className="w-4 h-4 text-[#A855F7] drop-shadow-[0_0_8px_rgba(168,85,247,0.7)]" />
              <h3 className="text-[14px] font-medium text-[#E5E7EB]">
                AI Summary
              </h3>
            </div>

            {selectedCall ? (
              <div className="mt-3 space-y-2.5">
                <div className="flex items-start gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#A855F7] shadow-[0_0_8px_#A855F7] mt-1.5 shrink-0" />
                  <p className="text-[12.5px] text-[#D1D5DB] leading-relaxed">
                    {getCallSummary(selectedCall)}
                  </p>
                </div>
                {selectedCall.aiQualityScore != null && (
                  <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-[11.5px]">
                    <span className="text-[#9CA3AF]">AI Quality Score</span>
                    <span className="px-2 py-0.5 rounded-full bg-purple-500/20 border border-purple-400/35 text-[#C084FC] font-medium tabular-nums">
                      {selectedCall.aiQualityScore}/100
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-3 text-xs text-[#6B7280]">No call selected.</p>
            )}
          </section>

          {/* Action Items */}
          <section className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-4 flex-1 overflow-y-auto min-h-[160px]">
            <div className="flex items-center gap-2 pb-2.5 border-b border-white/[0.08]">
              <ListChecks className="w-4 h-4 text-[#A855F7]" />
              <h3 className="text-[14px] font-medium text-[#E5E7EB]">
                Action Items
              </h3>
            </div>

            <div className="mt-3 space-y-2.5">
              {actionItems.length === 0 ? (
                <p className="text-[12px] text-[#6B7280] py-2">No action items</p>
              ) : (
                actionItems.map((item) => {
                  const callKey = getCid(selectedCall);
                  const mapKey = `${callKey}:${item.id}`;
                  const done =
                    checkedMap[mapKey] !== undefined ? checkedMap[mapKey] : item.done;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleToggleItem(callKey, item.id, item.done)}
                      className="w-full flex items-start gap-2.5 text-left group cursor-pointer"
                    >
                      <span
                        className={`w-4 h-4 rounded mt-0.5 flex items-center justify-center shrink-0 border transition-colors ${
                          done
                            ? 'bg-purple-600 border-purple-400 text-white'
                            : 'bg-[#101217] border-white/[0.2] group-hover:border-purple-400/60'
                        }`}
                      >
                        {done && <Check className="w-3 h-3" strokeWidth={3} />}
                      </span>
                      <span
                        className={`text-[12.5px] leading-snug ${
                          done ? 'text-[#9CA3AF] line-through' : 'text-[#E5E7EB]'
                        }`}
                      >
                        {item.text}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
