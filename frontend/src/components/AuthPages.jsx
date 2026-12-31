import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  Check,
  CheckCircle2,
  Loader2,
  Sparkles,
  BadgeCheck
} from 'lucide-react';
import heroProductImg from '../assets/hero-product.jpg';
import { supabase } from '../lib/supabase.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RATE_LIMIT_MSG =
  'Too many email requests. Please wait a few minutes and try again.';

const formatAuthError = (err, fallback) => {
  const code = err?.code || '';
  const msg = err?.message || '';
  if (
    code === 'over_email_send_rate_limit' ||
    err?.status === 429 ||
    /rate\s*limit|over_email_send_rate_limit|too many requests/i.test(msg)
  ) {
    if (import.meta.env.DEV) {
      console.warn('Supabase email rate limit reached; disable Confirm email in Supabase for local testing.');
    }
    return RATE_LIMIT_MSG;
  }
  return msg || fallback;
};

const useCooldown = (initial = 0) => {
  const [seconds, setSeconds] = useState(initial);
  useEffect(() => {
    if (seconds <= 0) return undefined;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);
  return [seconds, () => setSeconds(60)];
};

const SKIN_GOALS = ['Hydration', 'Radiance', 'Barrier Repair', 'Sensitive'];

const FloatingInput = ({ id, label, type = 'text', value, onChange, icon: Icon, rightSlot, valid }) => {
  const [focused, setFocused] = useState(false);
  const lifted = focused || value.length > 0;

  return (
    <div
      className={`relative rounded-xl border transition-all ${
        focused
          ? 'border-purple-400/70 bg-[#101217] shadow-[0_0_18px_rgba(168,85,247,0.2)]'
          : 'border-white/[0.1] bg-[#101217]/80 hover:border-white/[0.18]'
      }`}
    >
      {Icon && <Icon className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${focused ? 'text-[#C084FC]' : 'text-[#6B7280]'}`} />}
      <input
        id={id}
        type={type}
        value={value}
        onChange={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder=" "
        className={`w-full bg-transparent text-[13.5px] text-white outline-none pt-5 pb-2 ${Icon ? 'pl-10' : 'pl-3.5'} ${rightSlot ? 'pr-11' : 'pr-4'}`}
      />
      <label
        htmlFor={id}
        className={`pointer-events-none absolute transition-all ${Icon ? 'left-10' : 'left-3.5'} ${
          lifted ? 'top-1.5 text-[10px] font-medium text-[#C084FC]' : 'top-1/2 -translate-y-1/2 text-[13px] text-[#9CA3AF]'
        }`}
      >
        {label}
      </label>
      {rightSlot && <div className="absolute right-3 top-1/2 -translate-y-1/2">{rightSlot}</div>}
      {!rightSlot && valid && <CheckCircle2 className="w-4 h-4 text-[#5EEAD4] absolute right-3.5 top-1/2 -translate-y-1/2" />}
    </div>
  );
};

const ProductShowcasePanel = ({ eyebrow, title, subtitle, alignRight = false }) => (
  <div className={`flex lg:col-span-5 relative overflow-hidden flex-col justify-between p-6 sm:p-8 bg-[#12141B] ${alignRight ? 'border-t lg:border-t-0 lg:border-l border-white/[0.08]' : 'border-b lg:border-b-0 lg:border-r border-white/[0.08]'}`}>
    <div className="pointer-events-none absolute -top-16 -left-16 w-64 h-64 rounded-full bg-purple-600/20 blur-3xl" />
    <div className="pointer-events-none absolute -bottom-16 -right-12 w-64 h-64 rounded-full bg-teal-500/15 blur-3xl" />

    <div className={`relative z-10 flex items-center gap-2.5 ${alignRight ? 'lg:justify-end' : ''}`}>
      <img src="/aria-logo.png" alt="ARIA" className="w-7 h-7 object-contain drop-shadow-[0_0_10px_rgba(168,85,247,0.6)]" />
      <span className="text-[18px] font-semibold tracking-[0.14em] text-white">ARIA</span>
    </div>

    <div className="relative z-10 my-5 lg:my-6 rounded-2xl overflow-hidden border border-white/[0.1] bg-[#0B0C10] shadow-[0_20px_50px_rgba(0,0,0,0.6)] aspect-[16/10]">
      <img
        src={heroProductImg}
        alt="Aura Skincare serum and moisturizer"
        className="w-full h-full object-cover object-[28%_center]"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090C]/45 via-transparent to-transparent" />
    </div>

    <div className={`relative z-10 ${alignRight ? 'lg:text-right' : ''}`}>
      <div className="text-[12px] font-semibold text-[#5EEAD4]">{eyebrow}</div>
      <h3 className="text-[19px] font-semibold text-white mt-0.5">{title}</h3>
      <p className="text-[12.5px] text-[#D1D5DB]/85 mt-1 leading-relaxed">{subtitle}</p>
    </div>
  </div>
);

const REMEMBER_EMAIL_KEY = 'aria_remember_email';

export function LoginPage({ onBack, onGoSignup, onGoAdmin, onSuccess, onNotify, onSkipAuthDev, isAdminRoute }) {
  const isAdminMode = isAdminRoute ?? (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin'));
  const [email, setEmail] = useState(() => {
    try { return localStorage.getItem(REMEMBER_EMAIL_KEY) || ''; } catch { return ''; }
  });
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [remember, setRemember] = useState(() => {
    try { return localStorage.getItem(REMEMBER_EMAIL_KEY) !== null; } catch { return true; }
  });
  const [forgot, setForgot] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSent, setResetSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [error, setError] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(() =>
    typeof window !== 'undefined' && /type=recovery/.test(window.location.hash || '')
  );
  const [newPwd, setNewPwd] = useState('');
  const [confirmNewPwd, setConfirmNewPwd] = useState('');
  const [resetCooldown, startResetCooldown] = useCooldown(0);
  const [resendCooldown, startResendCooldown] = useCooldown(0);

  useEffect(() => {
    if (!supabase) return undefined;
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') setRecoveryMode(true);
    });
    return () => sub?.subscription?.unsubscribe();
  }, []);

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    setError('');
    if (!supabase) { setError('Supabase auth not configured.'); return; }
    if (newPwd.length < 8) { setError('Password must be at least 8 characters.'); return; }
    if (newPwd !== confirmNewPwd) { setError('Passwords do not match.'); return; }
    setLoading(true);
    try {
      const { error: updErr } = await supabase.auth.updateUser({ password: newPwd });
      if (updErr) throw updErr;
      setRecoveryMode(false);
      setNewPwd('');
      setConfirmNewPwd('');
      if (window.location.hash) window.history.replaceState({}, '', window.location.pathname + window.location.search);
      onNotify?.('Password updated! You can now sign in.');
    } catch (err) {
      setError(formatAuthError(err, 'Could not update password.'));
    } finally {
      setLoading(false);
    }
  };

  const handleRememberChange = (checked) => {
    setRemember(checked);
    try {
      if (checked && email.trim()) localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim());
      else if (!checked) localStorage.removeItem(REMEMBER_EMAIL_KEY);
    } catch {}
  };

  const handleResendConfirm = async () => {
    if (!supabase || !email.includes('@') || resendCooldown > 0) return;
    setError('');
    try {
      const { error: resendErr } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim()
      });
      if (resendErr) throw resendErr;
      startResendCooldown();
      onNotify?.('Confirmation email resent.');
    } catch (err) {
      setError(formatAuthError(err, 'Could not resend confirmation email.'));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNeedsConfirm(false);
    if (!EMAIL_RE.test(email.trim()) || password.length < 4) {
      setError('Please enter a valid email and password.');
      return;
    }
    try {
      if (remember) localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim());
      else localStorage.removeItem(REMEMBER_EMAIL_KEY);
    } catch {}
    setLoading(true);
    try {
      if (supabase) {
        const { data, error: authErr } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (authErr) throw authErr;
        const meta = data.user?.user_metadata || {};
        setDone(true);
        const user = {
          id: data.user.id,
          name: meta.full_name || email.split('@')[0].replace(/[._-]/g, ' '),
          email: data.user.email,
          goal: meta.skin_goal || 'Radiance',
          app_metadata: data.user.app_metadata || {}
        };
        setTimeout(() => onSuccess(user, remember), 300);
      } else {
        setError('Supabase auth not configured.');
      }
    } catch (err) {
      if (err?.code === 'email_not_confirmed' || /not\s*confirmed/i.test(err?.message || '')) {
        setNeedsConfirm(true);
      }
      setError(formatAuthError(err, 'Sign in failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = () => {
    if (!import.meta.env.DEV) return;
    setLoading(true);
    setTimeout(() => {
      setLoading(false);
      onSuccess({ name: 'Ahad', email: 'ahad@auraskincare.in', goal: 'Hydration' }, remember);
    }, 400);
  };

  return (
    <div className="min-h-screen w-full bg-[#08090C] text-[#F3F4F6] flex items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      <div className="pointer-events-none fixed -top-24 left-[18%] w-[480px] h-[480px] rounded-full bg-purple-600/15 blur-[120px]" />
      <div className="pointer-events-none fixed bottom-0 right-[10%] w-[420px] h-[420px] rounded-full bg-teal-500/10 blur-[120px]" />

      <div className="relative z-10 w-full max-w-5xl bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-[26px] overflow-hidden grid grid-cols-1 lg:grid-cols-12 shadow-[0_32px_80px_rgba(0,0,0,0.65)] lg:min-h-[560px]">
        <ProductShowcasePanel
          eyebrow="ARIA Voice Concierge"
          title="Aura Skincare Ritual"
          subtitle="Track orders, manage skincare routines, and enjoy 24/7 voice support in English, Hindi or Hinglish."
        />

        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
          <button type="button" onClick={onBack} className="self-start inline-flex items-center gap-1.5 text-[12.5px] text-[#9CA3AF] hover:text-white mb-6 cursor-pointer">
            <ArrowLeft className="w-4 h-4" />Back to Home
          </button>

          {recoveryMode ? (
            <form noValidate onSubmit={handleUpdatePassword} className="space-y-4">
              <div>
                <h2 className="text-[26px] font-semibold text-white">Set new password</h2>
                <p className="text-[13px] text-[#9CA3AF] mt-1">Enter a new password for your account.</p>
              </div>
              {error && <div className="rounded-xl px-3.5 py-2.5 bg-rose-500/15 border border-rose-400/35 text-rose-200 text-[12px]">{error}</div>}
              <FloatingInput
                id="rec-pwd"
                label="New password"
                type={showPwd ? 'text' : 'password'}
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                icon={Lock}
                rightSlot={<button type="button" onClick={() => setShowPwd((v) => !v)} className="text-[#9CA3AF] hover:text-white cursor-pointer">{showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>}
              />
              <FloatingInput id="rec-confirm" label="Confirm new password" type={showPwd ? 'text' : 'password'} value={confirmNewPwd} onChange={(e) => setConfirmNewPwd(e.target.value)} icon={Lock} valid={confirmNewPwd.length > 0 && confirmNewPwd === newPwd} />
              <button type="submit" disabled={loading} className="w-full h-11 rounded-xl bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] text-[14px] font-semibold text-white flex items-center justify-center gap-2 cursor-pointer">
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Update Password'}
              </button>
              <button type="button" onClick={() => { setRecoveryMode(false); setError(''); }} className="text-[12.5px] text-[#C084FC] hover:underline cursor-pointer">← Back to Sign In</button>
            </form>
          ) : forgot ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-[26px] font-semibold text-white">Reset password</h2>
                <p className="text-[13px] text-[#9CA3AF] mt-1">Enter your email and we’ll send a reset link.</p>
              </div>
              {resetSent ? (
                <div className="space-y-3">
                  <div className="rounded-xl p-4 bg-teal-500/15 border border-teal-400/35 text-teal-200 text-[13px] flex items-center gap-2.5">
                    <CheckCircle2 className="w-5 h-5 shrink-0" />
                    <span>Reset link sent to <strong>{resetEmail}</strong>.</span>
                  </div>
                  {error && <div className="rounded-xl px-3.5 py-2.5 bg-rose-500/15 border border-rose-400/35 text-rose-200 text-[12px]">{error}</div>}
                  <button
                    type="button"
                    disabled={resetCooldown > 0}
                    onClick={async () => {
                      setError('');
                      if (supabase) {
                        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(resetEmail.trim(), {
                          redirectTo: `${window.location.origin}/admin/login`
                        });
                        if (resetErr) { setError(formatAuthError(resetErr, 'Could not resend email.')); return; }
                      }
                      startResetCooldown();
                      onNotify?.('Password reset link resent.');
                    }}
                    className="w-full h-10 rounded-xl bg-[#101217] border border-white/[0.1] text-[12.5px] font-medium text-[#D1D5DB] hover:text-white disabled:opacity-50 cursor-pointer"
                  >
                    {resetCooldown > 0 ? `Resend link in ${resetCooldown}s` : 'Resend Reset Link'}
                  </button>
                </div>
              ) : (
                <form noValidate onSubmit={async (e) => {
                  e.preventDefault();
                  setError('');
                  if (!EMAIL_RE.test(resetEmail.trim())) { setError('Please enter a valid email address.'); return; }
                  if (supabase) {
                    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(resetEmail.trim(), {
                      redirectTo: `${window.location.origin}/admin/login`
                    });
                    if (resetErr) { setError(formatAuthError(resetErr, 'Could not send reset email.')); return; }
                  }
                  startResetCooldown();
                  setResetSent(true);
                  onNotify?.('Password reset link sent.');
                }} className="space-y-4">
                  {error && <div className="rounded-xl px-3.5 py-2.5 bg-rose-500/15 border border-rose-400/35 text-rose-200 text-[12px]">{error}</div>}
                  <FloatingInput id="rst-email" label="Email address" type="email" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} icon={Mail} valid={EMAIL_RE.test(resetEmail.trim())} />
                  <button type="submit" className="w-full h-11 rounded-xl bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] text-[14px] font-semibold text-white cursor-pointer">Send Reset Link</button>
                </form>
              )}
              <button type="button" onClick={() => { setForgot(false); setResetSent(false); setError(''); }} className="text-[12.5px] text-[#C084FC] hover:underline cursor-pointer">← Back to Sign In</button>
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <h2 className="text-[28px] font-semibold text-white tracking-tight">{isAdminMode ? 'Admin Portal Sign In' : 'Welcome back'}</h2>
                <p className="text-[13px] text-[#9CA3AF] mt-1">{isAdminMode ? 'Authorized administrators only — manage ARIA Voice AI & orders.' : 'Sign in to your Aura Skincare & ARIA dashboard.'}</p>
              </div>

              {error && <div className="rounded-xl px-3.5 py-2.5 bg-rose-500/15 border border-rose-400/35 text-rose-200 text-[12px]">{error}</div>}
            {needsConfirm && supabase && (
              <button
                type="button"
                disabled={resendCooldown > 0}
                onClick={handleResendConfirm}
                className="w-full h-10 rounded-xl bg-[#101217] border border-white/[0.1] text-[12.5px] font-medium text-[#5EEAD4] hover:text-white disabled:opacity-50 cursor-pointer"
              >
                {resendCooldown > 0 ? `Resend confirmation email in ${resendCooldown}s` : 'Resend confirmation email'}
              </button>
            )}

              <form noValidate onSubmit={handleSubmit} className="space-y-4">
                <FloatingInput id="li-email" label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} icon={Mail} valid={EMAIL_RE.test(email.trim())} />
                <FloatingInput
                  id="li-pwd"
                  label="Password"
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  icon={Lock}
                  rightSlot={<button type="button" onClick={() => setShowPwd((v) => !v)} className="text-[#9CA3AF] hover:text-white cursor-pointer">{showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>}
                />
                <div className="flex items-center justify-between text-[12px]">
                  <label className="flex items-center gap-2 text-[#D1D5DB] cursor-pointer"><input type="checkbox" checked={remember} onChange={(e) => handleRememberChange(e.target.checked)} className="accent-purple-500" />Remember me</label>
                  <button type="button" onClick={() => { setError(''); setForgot(true); }} className="text-[#C084FC] hover:underline cursor-pointer">Forgot password?</button>
                </div>
                <button type="submit" disabled={loading} className="w-full h-11 rounded-xl bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] hover:brightness-110 text-[14px] font-semibold text-white flex items-center justify-center gap-2 shadow-[0_0_22px_rgba(168,85,247,0.35)] cursor-pointer">
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : done ? <><Check className="w-4 h-4" /><span>Signed In!</span></> : 'Sign In'}
                </button>
              </form>

              {import.meta.env.DEV && (
                <>
                  <div className="flex items-center gap-3 text-[11px] text-[#6B7280] uppercase"><div className="flex-1 h-px bg-white/[0.08]" /><span>or</span><div className="flex-1 h-px bg-white/[0.08]" /></div>

                  <button type="button" onClick={handleDemo} className="w-full h-11 rounded-xl bg-[#101217] hover:bg-[#232632] border border-white/[0.1] text-[13px] font-medium text-[#5EEAD4] flex items-center justify-center gap-2 cursor-pointer">
                    <Sparkles className="w-4 h-4" />Continue with Demo Account
                  </button>
                </>
              )}

              {!isAdminMode && (
                <p className="text-center text-[12.5px] text-[#9CA3AF]">
                  New to Aura Skincare?{' '}
                  <button type="button" onClick={() => { setError(''); onGoSignup?.(); }} className="text-[#C084FC] font-semibold hover:underline cursor-pointer">Create account</button>
                </p>
              )}
              {import.meta.env.DEV && onSkipAuthDev && (
                <p className="text-center text-[11.5px] text-amber-300/90">
                  <button type="button" onClick={onSkipAuthDev} className="hover:text-amber-200 underline underline-offset-2 cursor-pointer">
                    Continue to Admin Demo (skip auth)
                  </button>
                </p>
              )}
              {!isAdminMode && onGoAdmin && (
                <p className="text-center text-[11.5px] text-[#6B7280]">
                  <button type="button" onClick={() => { setError(''); onGoAdmin(); }} className="hover:text-[#5EEAD4] underline underline-offset-2 cursor-pointer">Admin &amp; AI Voice Manager →</button>
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SignupPage({ onBack, onGoLogin, onSuccess, onNotify, onSkipAuthDev }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [goal, setGoal] = useState('Radiance');
  const [terms, setTerms] = useState(true);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [error, setError] = useState('');
  const [resendCooldown, startResendCooldown] = useCooldown(0);

  const checks = useMemo(() => ({
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    number: /\d/.test(password),
    symbol: /[^A-Za-z0-9]/.test(password)
  }), [password]);
  const score = Object.values(checks).filter(Boolean).length;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError('Please enter your full name.');
    if (!EMAIL_RE.test(email.trim())) return setError('Please enter a valid email address.');
    if (password.length < 8 || score < 2) return setError('Password must be at least 8 characters and include uppercase, a number, or a symbol.');
    if (password !== confirm) return setError('Passwords do not match.');
    if (!terms) return setError('Please accept the Terms & Privacy Policy.');

    setLoading(true);
    try {
      if (supabase) {
        const { data, error: authErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { full_name: name.trim(), skin_goal: goal } }
        });
        if (authErr) throw authErr;
        if (data.session) {
          setDone(true);
          onSuccess({ id: data.user.id, name: name.trim(), email: email.trim(), goal });
          return;
        }
        setNeedsConfirm(true);
        startResendCooldown();
        if (import.meta.env.DEV) {
          console.warn('Email confirmation required; disable Confirm email in Supabase for local testing.');
        }
        setError('Account created! Please check your inbox and confirm your email address to sign in.');
        return;
      } else {
        setDone(true);
        setTimeout(() => onSuccess({ name: name.trim(), email: email.trim(), goal }), 350);
      }
    } catch (err) {
      setError(formatAuthError(err, 'Sign up failed.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResendConfirm = async () => {
    if (!supabase || !email.includes('@') || resendCooldown > 0) return;
    setError('');
    try {
      const { error: resendErr } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim()
      });
      if (resendErr) throw resendErr;
      startResendCooldown();
      onNotify?.('Confirmation email resent.');
    } catch (err) {
      setError(formatAuthError(err, 'Could not resend confirmation email.'));
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#08090C] text-[#F3F4F6] flex items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      <div className="pointer-events-none fixed -top-24 right-[15%] w-[480px] h-[480px] rounded-full bg-purple-600/15 blur-[120px]" />
      <div className="pointer-events-none fixed bottom-0 left-[10%] w-[420px] h-[420px] rounded-full bg-teal-500/10 blur-[120px]" />

      <div className="relative z-10 w-full max-w-5xl bg-[#1A1C24] border border-white/[0.08] aura-card-surface rounded-[26px] overflow-hidden grid grid-cols-1 lg:grid-cols-12 shadow-[0_32px_80px_rgba(0,0,0,0.65)] lg:min-h-[600px]">
        <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
          <button type="button" onClick={onBack} className="self-start inline-flex items-center gap-1.5 text-[12.5px] text-[#9CA3AF] hover:text-white mb-5 cursor-pointer">
            <ArrowLeft className="w-4 h-4" />Back to Home
          </button>

          <div className="space-y-4">
            <div>
              <h2 className="text-[28px] font-semibold text-white tracking-tight">Create your account</h2>
              <p className="text-[13px] text-[#9CA3AF] mt-1">Personalize your ritual &amp; unlock 24/7 ARIA voice concierge.</p>
            </div>

            {error && <div className="rounded-xl px-3.5 py-2.5 bg-rose-500/15 border border-rose-400/35 text-rose-200 text-[12px]">{error}</div>}
            {needsConfirm && supabase && (
              <button
                type="button"
                disabled={resendCooldown > 0}
                onClick={handleResendConfirm}
                className="w-full h-10 rounded-xl bg-[#101217] border border-white/[0.1] text-[12.5px] font-medium text-[#5EEAD4] hover:text-white disabled:opacity-50 cursor-pointer"
              >
                {resendCooldown > 0 ? `Resend confirmation email in ${resendCooldown}s` : 'Resend confirmation email'}
              </button>
            )}

            <form noValidate onSubmit={handleSubmit} className="space-y-3.5">
              <FloatingInput id="su-name" label="Full name" value={name} onChange={(e) => setName(e.target.value)} icon={User} valid={name.trim().length >= 2} />
              <FloatingInput id="su-email" label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} icon={Mail} valid={EMAIL_RE.test(email.trim())} />
              <FloatingInput
                id="su-pwd"
                label="Password"
                type={showPwd ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                icon={Lock}
                rightSlot={<button type="button" onClick={() => setShowPwd((v) => !v)} className="text-[#9CA3AF] hover:text-white cursor-pointer">{showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>}
              />

              {password.length > 0 && (
                <div className="space-y-1.5 px-1">
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((lvl) => (
                      <div key={lvl} className={`h-1.5 rounded-full transition-all ${score >= lvl ? (score <= 1 ? 'bg-amber-400' : score <= 3 ? 'bg-indigo-400' : 'bg-teal-400') : 'bg-white/10'}`} />
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-x-3 text-[10.5px]">
                    <span className={checks.length ? 'text-teal-300' : 'text-[#6B7280]'}>✓ 8+ chars</span>
                    <span className={checks.upper ? 'text-teal-300' : 'text-[#6B7280]'}>✓ Uppercase</span>
                    <span className={checks.number ? 'text-teal-300' : 'text-[#6B7280]'}>✓ Number</span>
                    <span className={checks.symbol ? 'text-teal-300' : 'text-[#6B7280]'}>✓ Symbol</span>
                  </div>
                </div>
              )}

              <FloatingInput id="su-confirm" label="Confirm password" type={showPwd ? 'text' : 'password'} value={confirm} onChange={(e) => setConfirm(e.target.value)} icon={Lock} valid={confirm.length > 0 && confirm === password} />

              <div>
                <div className="text-[11.5px] font-medium text-[#D1D5DB] mb-2">Primary Skin Goal</div>
                <div className="flex flex-wrap gap-2">
                  {SKIN_GOALS.map((g) => (
                    <button key={g} type="button" onClick={() => setGoal(g)} className={`px-3 py-1.5 rounded-full text-[12px] font-medium border cursor-pointer ${goal === g ? 'bg-purple-500/30 border-purple-400 text-white' : 'bg-[#101217] border-white/[0.08] text-[#9CA3AF] hover:text-white'}`}>{g}</button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-[12px] text-[#D1D5DB] cursor-pointer pt-1">
                <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} className="accent-purple-500" />
                I agree to Aura Skincare’s Terms &amp; Privacy Policy
              </label>

              <button type="submit" disabled={loading} className="w-full h-11 rounded-xl bg-gradient-to-r from-[#7C3AED] via-[#9333EA] to-[#14B8A6] hover:brightness-110 text-[14px] font-semibold text-white flex items-center justify-center gap-2 shadow-[0_0_22px_rgba(168,85,247,0.35)] cursor-pointer">
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : done ? <><BadgeCheck className="w-5 h-5" /><span>Account Created!</span></> : 'Create Account'}
              </button>
            </form>

            <p className="text-center text-[12.5px] text-[#9CA3AF]">
              Already have an account?{' '}
              <button type="button" onClick={() => { setError(''); onGoLogin?.(); }} className="text-[#C084FC] font-semibold hover:underline cursor-pointer">Sign In</button>
            </p>
            {import.meta.env.DEV && onSkipAuthDev && (
              <p className="text-center text-[11.5px] text-amber-300/90">
                <button type="button" onClick={onSkipAuthDev} className="hover:text-amber-200 underline underline-offset-2 cursor-pointer">
                  Continue to Admin Demo (skip auth)
                </button>
              </p>
            )}
          </div>
        </div>

        <ProductShowcasePanel
          alignRight
          eyebrow={`Personalized for ${goal}`}
          title="Welcome Credit Included"
          subtitle="Enjoy ₹300 off your first ritual and instant voice order verification through ARIA."
        />
      </div>
    </div>
  );
}
