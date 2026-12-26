import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LogOut,
  MapPin,
  ShieldCheck,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
import type { Diet, User, UserProfile } from '../types/api';
import { formatInr } from '../lib/format';
import { Logo } from './Logo';

interface ProfileSetupScreenProps {
  user: User;
  submitting: boolean;
  error: string | null;
  onSubmit: (profile: UserProfile & { name?: string }) => void;
  onLogout: () => void;
}

const CITY_OPTIONS = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
] as const;

const DIET_OPTIONS: Array<{
  id: Diet;
  title: string;
  desc: string;
  dot: string;
}> = [
  { id: 'veg', title: 'Vegetarian', desc: 'Pure vegetarian dishes only', dot: 'bg-emerald-600' },
  { id: 'jain', title: 'Jain', desc: 'Strictly Jain-friendly dishes only', dot: 'bg-teal-600' },
  { id: 'eggetarian', title: 'Eggetarian', desc: 'Vegetarian & egg dishes', dot: 'bg-amber-500' },
  { id: 'nonveg', title: 'Non-Vegetarian', desc: 'All dish types allowed', dot: 'bg-red-600' },
];

const ALLERGY_OPTIONS = [
  { value: 'peanut', label: 'Peanuts' },
  { value: 'dairy', label: 'Dairy' },
  { value: 'gluten', label: 'Gluten' },
  { value: 'soy', label: 'Soy' },
  { value: 'shellfish', label: 'Shellfish' },
] as const;

const BUDGET_PRESETS = [250, 500, 800, 1200, 2000] as const;

type StepId = 'name' | 'city' | 'diet' | 'allergies' | 'budget';

export function ProfileSetupScreen({
  user,
  submitting,
  error,
  onSubmit,
  onLogout,
}: ProfileSetupScreenProps) {
  const needsName = !user.name || user.name.trim().length < 2;
  const steps: Array<{ id: StepId; label: string }> = [
    ...(needsName ? [{ id: 'name' as const, label: 'Name' }] : []),
    { id: 'city', label: 'City' },
    { id: 'diet', label: 'Food' },
    { id: 'allergies', label: 'Allergies' },
    { id: 'budget', label: 'Budget' },
  ];

  const [stepIndex, setStepIndex] = useState(0);
  const [name, setName] = useState(user.name ?? '');
  const [city, setCity] = useState(
    CITY_OPTIONS.includes(user.city as (typeof CITY_OPTIONS)[number])
      ? user.city
      : 'Bengaluru'
  );
  const [address, setAddress] = useState(user.address ?? '');
  const [diet, setDiet] = useState<Diet>(user.diet ?? 'veg');

  // Allergies state: Peanuts, Dairy, Gluten, Soy, Shellfish, Other, None
  const knownValues = new Set<string>(ALLERGY_OPTIONS.map((a) => a.value));
  const existingKnown = user.allergens.filter((a) => knownValues.has(a.toLowerCase()));
  const existingOther = user.allergens.filter((a) => !knownValues.has(a.toLowerCase()));

  const [selectedAllergies, setSelectedAllergies] = useState<string[]>(
    existingKnown.map((a) => a.toLowerCase())
  );
  const [otherChecked, setOtherChecked] = useState(existingOther.length > 0);
  const [otherText, setOtherText] = useState(existingOther.join(', '));
  const [noneSelected, setNoneSelected] = useState(user.allergens.length === 0);

  const [budget, setBudget] = useState<number>(user.budget || 500);
  const [stepError, setStepError] = useState<string | null>(null);

  const currentStep = steps[stepIndex];
  const isLastStep = stepIndex === steps.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / steps.length) * 100);

  const toggleAllergy = (value: string) => {
    setNoneSelected(false);
    setSelectedAllergies((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

  const toggleOther = () => {
    setNoneSelected(false);
    setOtherChecked((prev) => {
      if (prev) setOtherText('');
      return !prev;
    });
  };

  const toggleNone = () => {
    setNoneSelected(true);
    setSelectedAllergies([]);
    setOtherChecked(false);
    setOtherText('');
  };

  const buildAllergensList = (): string[] => {
    if (noneSelected) return [];
    const custom = otherChecked
      ? otherText
          .split(',')
          .map((item) => item.trim().toLowerCase())
          .filter((item) => item.length > 0)
      : [];
    return Array.from(new Set([...selectedAllergies, ...custom]));
  };

  const validateCurrentStep = (): boolean => {
    setStepError(null);
    if (currentStep.id === 'name' && name.trim().length < 2) {
      setStepError('Please enter your name (at least 2 characters).');
      return false;
    }
    if (currentStep.id === 'city' && !city) {
      setStepError('Please choose your delivery city.');
      return false;
    }
    if (currentStep.id === 'allergies' && otherChecked && otherText.trim().length === 0) {
      setStepError('Please enter your other allergy or uncheck "Other".');
      return false;
    }
    if (
      currentStep.id === 'budget' &&
      (!Number.isFinite(budget) || budget < 100 || budget > 20000)
    ) {
      setStepError('Please enter a food budget between ₹100 and ₹20,000.');
      return false;
    }
    return true;
  };

  const handleNext = () => {
    if (!validateCurrentStep()) return;
    if (!isLastStep) {
      setStepIndex((idx) => idx + 1);
    }
  };

  const handleBack = () => {
    setStepError(null);
    if (stepIndex > 0) {
      setStepIndex((idx) => idx - 1);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLastStep) {
      handleNext();
      return;
    }
    if (!validateCurrentStep()) return;

    onSubmit({
      ...(needsName ? { name: name.trim() } : {}),
      city,
      ...(address.trim() ? { address: address.trim() } : {}),
      diet,
      allergens: buildAllergensList(),
      budget: Math.round(budget),
    });
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2]">
      {/* Top Bar */}
      <header className="border-b border-[#E8E0D5] bg-white/80 backdrop-blur-xs">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-4">
          <Logo size="sm" subtitle="Profile Setup" />
          <div className="flex items-center gap-3">
            <span className="hidden text-xs font-medium text-[#5C564E] sm:inline">
              {user.name ? `Hi, ${user.name}` : user.email ?? 'Signed in'}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8E0D5] bg-white px-3 py-1.5 text-xs font-semibold text-[#5C564E] transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              Log Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-5 py-8 sm:py-12">
        <div className="mb-6 text-center">
          <h1
            className="text-3xl font-bold tracking-tight text-[#1F1D1A] sm:text-4xl"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Personalize your{' '}
            <span className="text-[#EA580C]">Twiggy Genie</span>
          </h1>
          <p className="mt-2 text-sm text-[#5C564E]">
            Complete these quick preferences so search, cart, and Genie keep every meal safe for you.
          </p>
        </div>

        {/* Step Progress */}
        <div className="mb-6">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[#5C564E]">
            <span>
              Step {stepIndex + 1} of {steps.length}:{' '}
              <span className="text-[#EA580C]">{currentStep.label}</span>
            </span>
            <span>{progressPct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[#EAE2D6]">
            <div
              className="h-full rounded-full bg-[#EA580C] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (idx <= stepIndex) {
                    setStepError(null);
                    setStepIndex(idx);
                  }
                }}
                disabled={idx > stepIndex}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  idx === stepIndex
                    ? 'bg-[#EA580C] text-white'
                    : idx < stepIndex
                      ? 'bg-[#FFF1E6] text-[#C2410C] hover:bg-[#FFE3CC]'
                      : 'bg-[#F4EFE6] text-[#9A9186]'
                }`}
              >
                {idx < stepIndex ? <Check className="h-3 w-3" /> : null}
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Form Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-3xl border border-[#E8E0D5] bg-white p-6 shadow-xl shadow-stone-900/5 sm:p-8"
        >
          {/* Step: Name */}
          {currentStep.id === 'name' ? (
            <div>
              <div className="mb-5 flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF1E6] text-[#EA580C]">
                  <UserIcon className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#1F1D1A]">What should we call you?</h2>
                  <p className="text-xs text-[#5C564E]">Used to personalize your Twiggy Genie experience.</p>
                </div>
              </div>
              <label htmlFor="onboard-name" className="mb-1.5 block text-xs font-semibold text-[#1F1D1A]">
                Full Name
              </label>
              <input
                id="onboard-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Aarav Sharma"
                className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-4 py-3 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                autoFocus
              />
            </div>
          ) : null}

          {/* Step: City */}
          {currentStep.id === 'city' ? (
            <fieldset>
              <div className="mb-5 flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF1E6] text-[#EA580C]">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <legend className="text-lg font-bold text-[#1F1D1A]">
                    Select your delivery city
                  </legend>
                  <p className="text-xs text-[#5C564E]">
                    Restaurants and Genie suggestions will prioritize this city.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {CITY_OPTIONS.map((c) => {
                  const active = city === c;
                  return (
                    <label
                      key={c}
                      className={`flex cursor-pointer items-center justify-between rounded-2xl border-2 px-4 py-3.5 text-sm font-semibold transition ${
                        active
                          ? 'border-[#EA580C] bg-[#FFF1E6] text-[#C2410C]'
                          : 'border-[#E8E0D5] bg-[#FAF7F2] text-[#1F1D1A] hover:border-[#D4C8B8]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="city"
                        value={c}
                        checked={active}
                        onChange={() => setCity(c)}
                        className="sr-only"
                      />
                      <span>{c}</span>
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                          active
                            ? 'border-[#EA580C] bg-[#EA580C] text-white'
                            : 'border-[#C9BFAF] bg-white'
                        }`}
                      >
                        {active ? <Check className="h-3 w-3" /> : null}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="mt-5">
                <label
                  htmlFor="onboard-address"
                  className="mb-1.5 block text-xs font-semibold text-[#1F1D1A]"
                >
                  Delivery Address <span className="font-normal text-[#8C847A]">(optional)</span>
                </label>
                <input
                  id="onboard-address"
                  type="text"
                  maxLength={240}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g., Flat 302, Indiranagar 100 Feet Rd"
                  className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                />
              </div>
            </fieldset>
          ) : null}

          {/* Step: Food Preference */}
          {currentStep.id === 'diet' ? (
            <fieldset>
              <div className="mb-5 flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <legend className="text-lg font-bold text-[#1F1D1A]">
                    What is your food preference?
                  </legend>
                  <p className="text-xs text-[#5C564E]">
                    We automatically filter out dishes that don't match your preference.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {DIET_OPTIONS.map((option) => {
                  const active = diet === option.id;
                  return (
                    <label
                      key={option.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 transition ${
                        active
                          ? 'border-[#EA580C] bg-[#FFF1E6]'
                          : 'border-[#E8E0D5] bg-[#FAF7F2] hover:border-[#D4C8B8]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="diet"
                        value={option.id}
                        checked={active}
                        onChange={() => setDiet(option.id)}
                        className="mt-1 h-4 w-4 accent-[#EA580C]"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-sm font-bold text-[#1F1D1A]">
                          <span className={`h-2.5 w-2.5 rounded-full ${option.dot}`} />
                          {option.title}
                        </span>
                        <span className="mt-0.5 block text-xs text-[#5C564E]">
                          {option.desc}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="mt-5">
                <label
                  htmlFor="onboard-address"
                  className="mb-1.5 block text-xs font-semibold text-[#1F1D1A]"
                >
                  Delivery Address <span className="font-normal text-[#8C847A]">(optional)</span>
                </label>
                <input
                  id="onboard-address"
                  type="text"
                  maxLength={240}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g., Flat 302, Indiranagar 100 Feet Rd"
                  className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                />
              </div>
            </fieldset>
          ) : null}

          {/* Step: Allergies */}
          {currentStep.id === 'allergies' ? (
            <fieldset>
              <div className="mb-5">
                <legend className="text-lg font-bold text-[#1F1D1A]">
                  Any food allergies to avoid?
                </legend>
                <p className="mt-0.5 text-xs text-[#5C564E]">
                  Dishes containing any selected allergen will be blocked automatically.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {ALLERGY_OPTIONS.map((item) => {
                  const checked = selectedAllergies.includes(item.value);
                  return (
                    <label
                      key={item.value}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border-2 px-3.5 py-3 text-sm font-semibold transition ${
                        checked
                          ? 'border-[#EA580C] bg-[#FFF1E6] text-[#C2410C]'
                          : 'border-[#E8E0D5] bg-[#FAF7F2] text-[#1F1D1A] hover:border-[#D4C8B8]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAllergy(item.value)}
                        className="h-4 w-4 rounded accent-[#EA580C]"
                      />
                      <span>{item.label}</span>
                    </label>
                  );
                })}

                <label
                  className={`flex cursor-pointer items-center gap-2.5 rounded-2xl border-2 px-3.5 py-3 text-sm font-semibold transition ${
                    otherChecked
                      ? 'border-[#EA580C] bg-[#FFF1E6] text-[#C2410C]'
                      : 'border-[#E8E0D5] bg-[#FAF7F2] text-[#1F1D1A] hover:border-[#D4C8B8]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={otherChecked}
                    onChange={toggleOther}
                    className="h-4 w-4 rounded accent-[#EA580C]"
                  />
                  <span>Other</span>
                </label>

                <label
                  className={`col-span-2 flex cursor-pointer items-center gap-2.5 rounded-2xl border-2 px-3.5 py-3 text-sm font-semibold transition sm:col-span-3 ${
                    noneSelected
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-[#E8E0D5] bg-[#FAF7F2] text-[#1F1D1A] hover:border-[#D4C8B8]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={noneSelected}
                    onChange={toggleNone}
                    className="h-4 w-4 rounded accent-emerald-600"
                  />
                  <span>None — I have no known food allergies</span>
                </label>
              </div>

              {otherChecked ? (
                <div className="mt-4">
                  <label
                    htmlFor="other-allergies"
                    className="mb-1.5 block text-xs font-semibold text-[#1F1D1A]"
                  >
                    Specify other allergy/allergies (comma-separated)
                  </label>
                  <input
                    id="other-allergies"
                    type="text"
                    value={otherText}
                    onChange={(e) => setOtherText(e.target.value)}
                    placeholder="e.g., sesame, mustard"
                    className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-4 py-2.5 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                  />
                </div>
              ) : null}
            </fieldset>
          ) : null}

          {/* Step: Budget */}
          {currentStep.id === 'budget' ? (
            <fieldset>
              <div className="mb-5 flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF1E6] text-[#EA580C]">
                  <Wallet className="h-5 w-5" />
                </div>
                <div>
                  <legend className="text-lg font-bold text-[#1F1D1A]">
                    What is your preferred food budget?
                  </legend>
                  <p className="text-xs text-[#5C564E]">
                    Pick a preset or enter your exact per-order budget in ₹.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                {BUDGET_PRESETS.map((amount) => {
                  const active = budget === amount;
                  return (
                    <label
                      key={amount}
                      className={`flex cursor-pointer items-center justify-center rounded-xl border-2 px-2 py-2.5 text-xs font-bold transition ${
                        active
                          ? 'border-[#EA580C] bg-[#FFF1E6] text-[#C2410C]'
                          : 'border-[#E8E0D5] bg-[#FAF7F2] text-[#1F1D1A] hover:border-[#D4C8B8]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="budgetPreset"
                        value={amount}
                        checked={active}
                        onChange={() => setBudget(amount)}
                        className="sr-only"
                      />
                      {formatInr(amount)}
                    </label>
                  );
                })}
              </div>

              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="onboard-budget-input"
                    className="text-xs font-semibold text-[#1F1D1A]"
                  >
                    Custom Budget (₹)
                  </label>
                  <span className="rounded-lg bg-[#FFF1E6] px-2.5 py-0.5 text-sm font-bold text-[#C2410C]">
                    {formatInr(budget || 0)}
                  </span>
                </div>
                <input
                  id="onboard-budget-input"
                  type="number"
                  min={100}
                  max={20000}
                  step={50}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-4 py-2.5 text-sm font-semibold text-[#1F1D1A] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                />
                <input
                  type="range"
                  min={100}
                  max={3000}
                  step={50}
                  value={Math.min(3000, Math.max(100, budget || 500))}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="mt-3 w-full accent-[#EA580C]"
                  aria-label="Budget slider"
                />
              </div>

              {/* Compact Summary */}
              <div className="mt-5 rounded-2xl border border-[#E8E0D5] bg-[#FAF7F2] p-4 text-xs text-[#5C564E]">
                <p className="font-bold text-[#1F1D1A]">Summary</p>
                <p className="mt-1">
                  <strong>{city}</strong>
                  {address.trim() ? ` (${address.trim()})` : ''} ·{' '}
                  <strong className="capitalize">{diet}</strong> · Allergies:{' '}
                  <strong>
                    {buildAllergensList().length > 0
                      ? buildAllergensList().join(', ')
                      : 'None'}
                  </strong>{' '}
                  · Budget: <strong>{formatInr(budget || 0)}</strong>
                </p>
              </div>
            </fieldset>
          ) : null}

          {stepError || error ? (
            <div
              className="mt-5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
              role="alert"
            >
              {stepError || error}
            </div>
          ) : null}

          {/* Navigation Buttons */}
          <div className="mt-6 flex items-center gap-3">
            {stepIndex > 0 ? (
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-[#E8E0D5] bg-white px-5 py-3 text-sm font-semibold text-[#5C564E] transition hover:bg-[#FAF7F2]"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#EA580C] px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-orange-600/20 transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                'Saving preferences...'
              ) : isLastStep ? (
                <>
                  <Check className="h-4 w-4" />
                  Save Preferences
                </>
              ) : (
                <>
                  Continue
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
