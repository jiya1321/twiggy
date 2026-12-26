import { useEffect, useState } from 'react';
import {
  Check,
  LogOut,
  Mail,
  MapPin,
  ShieldCheck,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
import { formatAllergen, formatDateTime, formatInr } from '../lib/format';
import {
  ALL_ALLERGENS,
  DEFAULT_CITIES,
  type Diet,
  type User,
  type UserProfile,
} from '../types/api';

interface ProfileViewProps {
  user: User;
  cities: string[];
  saving: boolean;
  onSaveProfile: (profile: UserProfile) => void;
  onLogout: () => void;
}

const DIETS: Diet[] = ['veg', 'jain', 'eggetarian', 'nonveg'];

export function ProfileView({
  user,
  cities,
  saving,
  onSaveProfile,
  onLogout,
}: ProfileViewProps) {
  const cityOptions = cities.length > 0 ? cities : [...DEFAULT_CITIES];
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address ?? '');
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState<number>(user.budget);

  useEffect(() => {
    setCity(user.city);
    setAddress(user.address ?? '');
    setDiet(user.diet);
    setAllergens(user.allergens);
    setBudget(user.budget);
  }, [user.id, user.city, user.address, user.diet, user.allergens, user.budget]);

  const toggleAllergen = (item: string) => {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveProfile({
      city,
      ...(address.trim() ? { address: address.trim() } : {}),
      diet,
      allergens,
      budget: Math.max(100, Number(budget) || 500),
    });
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-2xl">
        <h1
          className="text-2xl font-bold tracking-tight text-[#1F1D1A] sm:text-3xl"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Your Profile
        </h1>
        <p className="mt-1 text-sm text-[#5C564E]">
          Manage your delivery city, food preferences, allergies, and budget.
        </p>

        <div className="mt-6 rounded-3xl border border-[#E8E0D5] bg-white p-6 shadow-xs">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#FFF1E6] text-[#EA580C]">
              <UserIcon className="h-7 w-7" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-lg font-bold text-[#1F1D1A]">
                {user.name ?? `${user.diet} Diner`}
              </p>
              {user.email ? (
                <p className="flex items-center gap-1.5 truncate text-xs font-medium text-[#5C564E]">
                  <Mail className="h-3.5 w-3.5 text-[#EA580C]" />
                  {user.email}
                </p>
              ) : null}
              <p className="mt-0.5 truncate text-[11px] text-[#8C847A]">
                Member since {formatDateTime(user.createdAt)}
              </p>
            </div>
          </div>

          <form onSubmit={handleSave} className="mt-6 space-y-5 border-t border-[#F0E9DE] pt-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="profile-city"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#5C564E]"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#EA580C]" />
                  Delivery City
                </label>
                <select
                  id="profile-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-2.5 text-sm font-medium text-[#1F1D1A] focus:border-[#EA580C] focus:outline-none"
                >
                  {cityOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="profile-budget"
                  className="mb-1.5 flex items-center justify-between text-xs font-semibold text-[#5C564E]"
                >
                  <span className="flex items-center gap-1.5">
                    <Wallet className="h-3.5 w-3.5 text-[#EA580C]" />
                    Budget
                  </span>
                  <span className="text-[#EA580C]">{formatInr(budget)}</span>
                </label>
                <input
                  id="profile-budget"
                  type="number"
                  min={100}
                  max={20000}
                  step={50}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                  className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-2.5 text-sm font-medium text-[#1F1D1A] focus:border-[#EA580C] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="profile-address"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#5C564E]"
              >
                <MapPin className="h-3.5 w-3.5 text-[#EA580C]" />
                Delivery Address <span className="font-normal text-[#8C847A]">(optional)</span>
              </label>
              <input
                id="profile-address"
                type="text"
                maxLength={240}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="e.g., Flat 302, Indiranagar 100 Feet Rd"
                className="w-full rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-2.5 text-sm font-medium text-[#1F1D1A] placeholder:text-[#9A9186] focus:border-[#EA580C] focus:outline-none"
              />
            </div>

            <div>
              <span className="mb-2 block text-xs font-semibold text-[#5C564E]">
                Dietary Preference
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {DIETS.map((d) => {
                  const active = diet === d;
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setDiet(d)}
                      className={`rounded-xl border px-3 py-2 text-xs font-semibold capitalize transition ${
                        active
                          ? 'border-[#EA580C] bg-[#FFF1E6] text-[#C2410C]'
                          : 'border-[#E8E0D5] bg-[#FAF7F2] text-[#5C564E] hover:border-[#D4C8B8]'
                      }`}
                    >
                      {d}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="mb-2 block text-xs font-semibold text-[#5C564E]">
                Allergens to Avoid
              </span>
              <div className="flex flex-wrap gap-2">
                {ALL_ALLERGENS.map((item) => {
                  const active = allergens.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleAllergen(item)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'border-[#EA580C] bg-[#EA580C] text-white'
                          : 'border-[#E8E0D5] bg-[#FAF7F2] text-[#5C564E] hover:border-[#D4C8B8]'
                      }`}
                    >
                      {formatAllergen(item)}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#C2410C] disabled:opacity-60"
            >
              <Check className="h-4 w-4" />
              {saving ? 'Saving preferences...' : 'Save Preferences'}
            </button>
          </form>

          <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
            <div>
              <p className="font-semibold">Your Preferences Are Always Protected</p>
              <p className="mt-0.5 text-emerald-800">
                Dishes that conflict with your diet or allergies are automatically filtered out. Orders above ₹2,000 ask for an extra confirmation step.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-[#E8E0D5] bg-white px-4 py-3 text-sm font-semibold text-[#1F1D1A] transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
          >
            <LogOut className="h-4 w-4" />
            Log Out
          </button>
        </div>
      </div>
    </div>
  );
}
