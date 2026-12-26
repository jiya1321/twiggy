import { Flame, Leaf } from 'lucide-react';
import type { VegType } from '../types/api';

export function VegBadge({ vegType }: { vegType: VegType }) {
  const config =
    vegType === 'veg'
      ? { border: 'border-emerald-700', dot: 'bg-emerald-700', label: 'Veg', text: 'text-emerald-800', bg: 'bg-emerald-50' }
      : vegType === 'egg'
        ? { border: 'border-amber-600', dot: 'bg-amber-600', label: 'Egg', text: 'text-amber-800', bg: 'bg-amber-50' }
        : { border: 'border-red-700', dot: 'bg-red-700', label: 'Non-veg', text: 'text-red-800', bg: 'bg-red-50' };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${config.bg} ${config.text}`}
    >
      <span
        className={`flex h-3 w-3 items-center justify-center rounded-[3px] border ${config.border}`}
        aria-hidden="true"
      >
        <span className={`h-1.5 w-1.5 rounded-full ${config.dot}`} />
      </span>
      {config.label}
    </span>
  );
}

export function JainBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800">
      <Leaf className="h-3 w-3" aria-hidden="true" />
      Jain
    </span>
  );
}

export function SpiceLevel({ level }: { level: number }) {
  const clamped = Math.max(1, Math.min(5, Math.round(level)));
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={`Spice level ${clamped} out of 5`}
      title={`Spice level ${clamped}/5`}
    >
      {Array.from({ length: 5 }, (_, idx) => (
        <Flame
          key={idx}
          className={`h-3 w-3 ${idx < clamped ? 'fill-orange-500 text-orange-500' : 'text-[#DED5C8]'}`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}
