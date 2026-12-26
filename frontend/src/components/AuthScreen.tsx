import { useState } from 'react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  UtensilsCrossed,
} from 'lucide-react';
import { Logo } from './Logo';

interface AuthScreenProps {
  initialMode?: 'login' | 'signup';
  submitting: boolean;
  error: string | null;
  datasetStats?: { restaurants: number; dishes: number } | null;
  onLogin: (email: string, password: string) => void;
  onSignup: (name: string, email: string, password: string) => void;
  onClearError: () => void;
}

export function AuthScreen({
  initialMode = 'login',
  submitting,
  error,
  datasetStats,
  onLogin,
  onSignup,
  onClearError,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const switchMode = (next: 'login' | 'signup') => {
    setMode(next);
    onClearError();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'signup') {
      onSignup(name.trim(), email.trim(), password);
    } else {
      onLogin(email.trim(), password);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2]">
      <div className="mx-auto grid min-h-screen max-w-6xl grid-cols-1 items-center gap-10 px-5 py-10 lg:grid-cols-12 lg:px-8">
        {/* Left editorial hero */}
        <div className="lg:col-span-6">
          <Logo size="lg" subtitle="AI Food Ordering Assistant" />

          <h1
            className="mt-8 text-4xl font-bold leading-[1.12] tracking-tight text-[#1F1D1A] sm:text-5xl"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Your meals,{' '}
            <span className="text-[#EA580C]">remembered & protected</span>.
          </h1>

          <p className="mt-4 max-w-md text-base leading-relaxed text-[#5C564E]">
            Sign in to keep your cart, orders, dietary preferences, and Twiggy Genie
            conversations completely isolated to your account.
          </p>

          <div className="mt-8 space-y-3">
            <div className="flex items-start gap-3 rounded-2xl border border-[#E8E0D5] bg-white/80 p-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF1E6] text-[#EA580C]">
                <Sparkles className="h-4.5 w-4.5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#1F1D1A]">
                  Smart Food Assistant
                </p>
                <p className="text-xs text-[#5C564E]">
                  Chat or speak naturally in English, Hindi, or Hinglish to discover dishes and order effortlessly.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-2xl border border-[#E8E0D5] bg-white/80 p-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <ShieldCheck className="h-4.5 w-4.5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-[#1F1D1A]">
                  Safe & Personalized
                </p>
                <p className="text-xs text-[#5C564E]">
                  Your dietary preferences, allergies, saved cart, and orders stay private to your account.
                </p>
              </div>
            </div>

            {datasetStats ? (
              <div className="flex items-center gap-3 rounded-2xl border border-[#E8E0D5] bg-white/80 px-4 py-3 text-xs font-medium text-[#5C564E]">
                <UtensilsCrossed className="h-4 w-4 text-[#EA580C]" />
                <span>
                  <strong className="text-[#1F1D1A]">{datasetStats.restaurants}</strong> restaurants ·{' '}
                  <strong className="text-[#1F1D1A]">{datasetStats.dishes.toLocaleString('en-IN')}</strong> dishes ready to explore
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Right Login / Signup Card */}
        <div className="lg:col-span-6">
          <div className="mx-auto w-full max-w-md rounded-3xl border border-[#E8E0D5] bg-white p-6 shadow-xl shadow-stone-900/5 sm:p-8">
            {/* Mode Switcher */}
            <div
              className="mb-6 grid grid-cols-2 rounded-2xl bg-[#F4EFE6] p-1"
              role="tablist"
              aria-label="Authentication mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'login'}
                onClick={() => switchMode('login')}
                className={`rounded-xl py-2.5 text-sm font-semibold transition ${
                  mode === 'login'
                    ? 'bg-white text-[#1F1D1A] shadow-xs'
                    : 'text-[#5C564E] hover:text-[#1F1D1A]'
                }`}
              >
                Log In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                onClick={() => switchMode('signup')}
                className={`rounded-xl py-2.5 text-sm font-semibold transition ${
                  mode === 'signup'
                    ? 'bg-white text-[#1F1D1A] shadow-xs'
                    : 'text-[#5C564E] hover:text-[#1F1D1A]'
                }`}
              >
                Sign Up
              </button>
            </div>

            <h2 className="text-xl font-bold text-[#1F1D1A]">
              {mode === 'login' ? 'Welcome back' : 'Create your account'}
            </h2>
            <p className="mt-1 text-sm text-[#5C564E]">
              {mode === 'login'
                ? 'Enter your email and password to access your cart and orders.'
                : 'Sign up in seconds. You can customize diet and allergens inside your profile.'}
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {mode === 'signup' ? (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="mb-1.5 block text-xs font-semibold text-[#1F1D1A]"
                  >
                    Full Name
                  </label>
                  <div className="relative">
                    <UserIcon className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9A9186]" />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Aarav Sharma"
                      className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] py-2.5 pr-3.5 pl-10 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      autoComplete="name"
                    />
                  </div>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-xs font-semibold text-[#1F1D1A]"
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9A9186]" />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] py-2.5 pr-3.5 pl-10 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    autoComplete="email"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="mb-1.5 block text-xs font-semibold text-[#1F1D1A]"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#9A9186]" />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'signup' ? 8 : 1}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      mode === 'signup' ? 'At least 8 characters' : 'Enter your password'
                    }
                    className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] py-2.5 pr-10 pl-10 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-[#8C847A] hover:text-[#1F1D1A]"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error ? (
                <div
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                  role="alert"
                >
                  {error}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#EA580C] px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-orange-600/20 transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting
                  ? mode === 'login'
                    ? 'Logging in...'
                    : 'Creating account...'
                  : mode === 'login'
                    ? 'Log In'
                    : 'Create Account'}
                {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
