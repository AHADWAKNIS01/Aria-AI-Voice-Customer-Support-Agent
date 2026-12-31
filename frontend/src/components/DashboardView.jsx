import React, { useState, useMemo } from 'react';
import {
  Mic,
  ChevronRight,
  Phone,
  Clock,
  Smile,
  Sparkles,
  Zap,
  Leaf,
  Package,
  RotateCcw,
  Truck,
  History,
  Play,
  ArrowRight,
  X,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import heroProductImg from '../assets/hero-product.jpg';
import { CATALOG_PRODUCTS } from '../data/catalog.js';

const SUPPORT_TOPICS = {
  product: {
    title: 'Product Info',
    subtitle: 'Aura Skincare catalog & safe usage guidance',
    prompt: 'Hi, can you tell me about your Vitamin C Serum and Night Repair Cream?',
    points: [
      ...CATALOG_PRODUCTS.map(
        (p) => `${p.name} — ₹${p.price.toLocaleString('en-IN')} (${p.cod_eligible ? p.payment_type === 'COD' ? 'COD eligible' : 'Prepaid' : 'Prepaid only — above ₹2,500 COD limit'})`
      ),
      'For skin/medical advice, please consult a doctor or dermatologist.'
    ]
  },
  order: {
    title: 'Order Status',
    subtitle: 'Live orders from backend · Verify with Aria before cancelling',
    prompt: 'Can you check the status of my order?'
  },
  returns: {
    title: 'Returns & Refunds',
    subtitle: 'Official Aura Skincare policy (Section 5)',
    prompt: 'What is the return and damaged item policy?',
    points: [
      'Returns: Accepted within 7 days of delivery ONLY for unopened, unused items in original packaging.',
      'Damaged or defective items: Report within 48 hours of delivery with photos for a replacement (human handoff).',
      'Cancellation: Allowed ONLY while status is Processing. Shipped or Out for Delivery orders cannot be cancelled — refuse delivery at the door.',
      'Skin & health questions: Aria does not give medical advice; please consult a doctor.'
    ]
  },
  delivery: {
    title: 'Delivery Info',
    subtitle: 'Shipping windows, charges & COD rules',
    prompt: 'How long does standard delivery take and is COD available?',
    points: [
      'Shipping: Free on orders of ₹499 and above; ₹50 below ₹499.',
      'Delivery time: 3–5 business days.',
      'Cash on Delivery (COD): Available for orders up to ₹2,500 (cash or UPI at the door).',
      'Discounts apply only when added by the manager in Custom instructions.'
    ]
  }
};

const formatINR = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

export default function DashboardView({
  orders = [],
  calls = [],
  userName = 'Guest',
  onStartCall,
  onOpenCall,
  onNavigate
}) {
  const [activeModal, setActiveModal] = useState(null);

  const stats = useMemo(() => {
    const totalCalls = calls.length;
    if (totalCalls === 0) {
      return { totalCalls: 0, timeSavedMin: 0, resolutionRate: 0 };
    }
    const totalSeconds = calls.reduce((acc, c) => acc + (Number(c.durationSec) || 0), 0);
    const timeSavedMin = totalSeconds > 0 ? Math.round(totalSeconds / 60) : 0;
    const resolvedCount = calls.filter((c) => {
      if (c.resolution_status) return c.resolution_status === 'RESOLVED';
      return !c.handed_off_to_human && (c.status || '').toLowerCase() === 'completed';
    }).length;
    const resolutionRate = Math.round((resolvedCount / totalCalls) * 100);
    return { totalCalls, timeSavedMin, resolutionRate };
  }, [calls]);

  const quickActions = [
    { id: 'product', label: 'Product\nInfo', icon: Leaf, accent: 'text-[#5EEAD4]' },
    { id: 'order', label: 'Order\nStatus', icon: Package, accent: 'text-[#C084FC]' },
    { id: 'returns', label: 'Returns &\nRefunds', icon: RotateCcw, accent: 'text-[#5EEAD4]' },
    { id: 'delivery', label: 'Delivery\nInfo', icon: Truck, accent: 'text-[#A78BFA]' }
  ];

  const topic = activeModal ? SUPPORT_TOPICS[activeModal] : null;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-3 pr-0.5">
      {/* TOP ROW: Hero Greeting + KPI Grid & Highlight Card */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 shrink-0">
        {/* Hero Greeting Card with Full-Bleed Product Visual */}
        <section className="xl:col-span-7 bg-[#15171E] border border-white/[0.08] aura-card-surface rounded-xl relative overflow-hidden flex items-center justify-end p-5 sm:p-7 min-h-[245px]">
          <img
            src={heroProductImg}
            alt="Aura Skincare serum and moisturizer"
            className="pointer-events-none absolute inset-0 w-full h-full object-cover object-left opacity-95"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-[#15171E]/65 to-[#15171E]/95" />
          <div className="pointer-events-none absolute -top-16 -left-16 w-72 h-72 rounded-full bg-purple-600/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-20 -right-10 w-72 h-72 rounded-full bg-teal-500/15 blur-3xl" />

          <div className="relative z-10 w-full sm:w-[58%] min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#101217]/85 backdrop-blur-sm border border-white/[0.1] text-[11px] text-[#C084FC] mb-2.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#A855F7] shadow-[0_0_8px_#A855F7]" />
              <span>AI Voice Assistant Ready</span>
            </span>

            <h2 className="text-[26px] sm:text-[32px] font-semibold tracking-tight text-[#F3F4F6] leading-tight">
              Hello, {userName}! <span aria-hidden="true">👋</span>
            </h2>
            <p className="text-[14px] sm:text-[15px] text-[#D1D5DB] mt-1">
              How can ARIA help you today?
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onStartCall()}
                className="inline-flex items-center gap-2.5 px-6 py-2.5 rounded-full bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] hover:brightness-110 text-white text-[14px] font-medium shadow-[0_0_24px_rgba(168,85,247,0.4)] transition-all cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                <span>Talk to ARIA</span>
                <ChevronRight className="w-4 h-4" />
              </button>
              <span className="text-[12px] text-[#D1D5DB]">
                Speak in English, Hindi or Hinglish
              </span>
            </div>
          </div>
        </section>

        {/* Right Stack: 3 KPI Cards + Highlight Banner */}
        <div className="xl:col-span-5 flex flex-col gap-3">
          {/* 3 KPI Stat Cards */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-3.5 relative overflow-hidden">
              <div className="pointer-events-none absolute -bottom-6 -right-6 w-16 h-16 rounded-full bg-teal-500/15 blur-xl" />
              <div className="w-8 h-8 rounded-lg bg-teal-500/15 border border-teal-400/25 flex items-center justify-center text-[#5EEAD4]">
                <Phone className="w-4 h-4" />
              </div>
              <div className="text-[22px] sm:text-[24px] font-semibold text-[#F3F4F6] tabular-nums mt-2.5 leading-none">
                {stats.totalCalls}
              </div>
              <div className="text-[11px] text-[#9CA3AF] mt-1.5">Total Calls</div>
            </div>

            <div className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-3.5 relative overflow-hidden">
              <div className="pointer-events-none absolute -bottom-6 -right-6 w-16 h-16 rounded-full bg-purple-500/20 blur-xl" />
              <div className="w-8 h-8 rounded-lg bg-purple-500/15 border border-purple-400/25 flex items-center justify-center text-[#C084FC]">
                <Clock className="w-4 h-4" />
              </div>
              <div className="text-[22px] sm:text-[24px] font-semibold text-[#F3F4F6] tabular-nums mt-2.5 leading-none">
                {stats.timeSavedMin}m
              </div>
              <div className="text-[11px] text-[#9CA3AF] mt-1.5">Time Saved</div>
            </div>

            <div className="bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-xl p-3.5 relative overflow-hidden">
              <div className="pointer-events-none absolute -bottom-6 -right-6 w-16 h-16 rounded-full bg-emerald-500/15 blur-xl" />
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center text-emerald-400">
                <Smile className="w-4 h-4" />
              </div>
              <div className="text-[22px] sm:text-[24px] font-semibold text-[#F3F4F6] tabular-nums mt-2.5 leading-none">
                {stats.resolutionRate}%
              </div>
              <div className="text-[11px] text-[#9CA3AF] mt-1.5">Resolved</div>
            </div>
          </div>

          {/* Highlight Card */}
          <section className="flex-1 bg-gradient-to-r from-[#1A1C24] via-[#1C1B29] to-[#172128] border border-white/[0.08] aura-card-surface rounded-xl p-4 sm:p-5 flex items-center justify-between gap-3 relative overflow-hidden min-h-[104px]">
            <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-36 bg-[radial-gradient(circle_at_right,rgba(168,85,247,0.24),transparent_70%)]" />
            <div className="relative z-10">
              <h3 className="text-[16px] font-medium text-[#F3F4F6] flex items-center gap-1.5">
                <span>Healthy Skin, Happy You</span>
                <Sparkles className="w-4 h-4 text-[#A855F7] shrink-0" />
              </h3>
              <p className="text-[12px] text-[#9CA3AF] mt-0.5">
                Guardrail-backed recommendations &amp; verified order checks.
              </p>
              <button
                type="button"
                onClick={() => setActiveModal('product')}
                className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#101217] hover:bg-[#232632] border border-white/[0.1] text-[12px] font-medium text-[#E5E7EB] transition-colors cursor-pointer"
              >
                <span>Explore Products</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        </div>
      </div>

      {/* BOTTOM ROW: Quick Support + Recent Conversations */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 flex-1 min-h-0">
        {/* Quick Support 2x2 Grid */}
        <section className="xl:col-span-4 bg-[#15171E] border border-white/[0.08] aura-card-surface rounded-xl p-4 flex flex-col">
          <div className="flex items-center gap-2 pb-3 border-b border-white/[0.07]">
            <Zap className="w-4 h-4 text-[#5EEAD4]" />
            <h3 className="text-[15px] font-medium text-[#F3F4F6]">Quick Support</h3>
          </div>

          <div className="grid grid-cols-2 gap-2.5 mt-3 flex-1">
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => setActiveModal(action.id)}
                  className="bg-[#1A1C24] hover:bg-[#222530] border border-white/[0.08] hover:border-purple-500/40 aura-card-surface rounded-xl p-4 flex flex-col items-center justify-center text-center gap-2 transition-all cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-lg bg-[#101217] border border-white/[0.08] flex items-center justify-center">
                    <Icon className={`w-4 h-4 ${action.accent}`} />
                  </div>
                  <span className="text-[12.5px] font-medium text-[#E5E7EB] leading-snug whitespace-pre-line">
                    {action.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Recent Conversations */}
        <section className="xl:col-span-8 bg-[#15171E] border border-white/[0.08] aura-card-surface rounded-xl p-4 flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-[#C084FC]" />
              <h3 className="text-[15px] font-medium text-[#F3F4F6]">
                Recent Conversations
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('Call History')}
              className="inline-flex items-center gap-1 text-[12px] text-[#9CA3AF] hover:text-[#F3F4F6] transition-colors cursor-pointer"
            >
              <span>View All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="mt-3 space-y-2.5 overflow-y-auto flex-1 pr-0.5">
            {calls.length === 0 ? (
              <div className="py-10 text-center text-[13px] text-[#6B7280]">
                No conversations yet. Click <span className="text-[#C084FC]">Talk to ARIA</span> to start your first call.
              </div>
            ) : (
              calls.map((call) => {
                const cid = call.call_id || call.id;
                const snippet = call.call_summary || call.transcript?.[0]?.text || call.notes || 'Conversation logged';
                const statusLabel = call.resolution_status || call.status || 'LOGGED';
                return (
                  <div
                    key={cid}
                    onClick={() => onOpenCall(cid)}
                    className="bg-[#1A1C24] hover:bg-[#212430] border border-white/[0.08] hover:border-white/20 aura-card-surface rounded-xl px-3.5 py-3 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 border ${
                          call.handed_off_to_human
                            ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                            : 'bg-teal-500/15 border-teal-400/30 text-[#5EEAD4]'
                        }`}
                      >
                        <Mic className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[13.5px] font-medium text-[#F3F4F6] truncate">
                            {call.name || call.order_id || cid}
                          </span>
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-white/[0.07] text-[#9CA3AF] shrink-0">
                            {statusLabel}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#9CA3AF] truncate mt-0.5">
                          {snippet}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="hidden sm:inline text-[11.5px] text-[#6B7280] tabular-nums">
                        {call.timestamp || 'Today'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenCall(cid);
                        }}
                        className="w-8 h-8 rounded-full bg-[#101217] hover:bg-purple-600/30 border border-white/[0.1] hover:border-purple-400/50 flex items-center justify-center text-[#E5E7EB] transition-colors cursor-pointer"
                        aria-label={`Open conversation ${cid}`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Quick Support Modal */}
      {topic && (
        <div
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
          onClick={() => setActiveModal(null)}
        >
          <div
            className="w-full max-w-md bg-[#1A1C24] border border-white/[0.1] aura-card-surface rounded-2xl p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-white/[0.08]">
              <div>
                <h3 className="text-[15px] font-medium text-[#F3F4F6]">
                  {topic.title}
                </h3>
                <p className="text-[12px] text-[#9CA3AF] mt-0.5">
                  {topic.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="p-1 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeModal === 'order' ? (
              <div className="py-4 space-y-2.5 max-h-[340px] overflow-y-auto pr-0.5">
                {orders.map((order) => {
                  const isProcessing = order.status === 'Processing';
                  return (
                    <div
                      key={order.order_id}
                      className="bg-[#101217] border border-white/[0.08] rounded-xl p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-[#F3F4F6] flex items-center gap-1.5">
                          <span className="tabular-nums">{order.order_id}</span>
                          <span className="text-[#6B7280]">·</span>
                          <span className="truncate text-[#D1D5DB] font-normal">
                            {order.items}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#9CA3AF] mt-1 flex items-center gap-1.5 flex-wrap">
                          {order.status === 'Cancelled' ? (
                            <AlertCircle className="w-3 h-3 text-red-400" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                          )}
                          <span>{order.status}</span>
                          <span className="text-[#6B7280]">· {formatINR(order.total)}</span>
                          {order.est_delivery && order.status !== 'Cancelled' && (
                            <span className="text-[#6B7280]">· {order.est_delivery}</span>
                          )}
                        </div>
                      </div>

                      {isProcessing && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveModal(null);
                            onStartCall('Cancel Order', `I want to cancel order ${order.order_id}`);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-400/35 text-purple-200 text-[11px] font-medium shrink-0 transition-colors cursor-pointer"
                        >
                          Cancel via Aria
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <ul className="py-4 space-y-2.5">
                {topic.points.map((pt, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 text-[12.5px] text-[#D1D5DB] leading-relaxed"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#A855F7] shadow-[0_0_8px_#A855F7] mt-1.5 shrink-0" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="pt-2 border-t border-white/[0.08] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#101217] hover:bg-[#232632] border border-white/[0.08] text-[12px] text-[#D1D5DB] transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const prompt = topic.prompt;
                  const title = topic.title;
                  setActiveModal(null);
                  onStartCall(title, prompt);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[12px] font-medium transition-colors cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Ask ARIA</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
