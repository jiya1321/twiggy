import { Sparkles } from 'lucide-react';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  subtitle?: string;
}

export function Logo({ size = 'md', subtitle }: LogoProps) {
  const iconBox =
    size === 'sm' ? 'h-8 w-8 rounded-xl' : size === 'lg' ? 'h-12 w-12 rounded-2xl' : 'h-10 w-10 rounded-xl';
  const iconSize = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-6 w-6' : 'h-5 w-5';
  const textSize = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-3xl' : 'text-xl';

  return (
    <div className="flex items-center gap-3">
      <div
        className={`${iconBox} flex shrink-0 items-center justify-center bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-sm shadow-orange-600/25`}
      >
        <Sparkles className={iconSize} aria-hidden="true" />
      </div>
      <div className="leading-tight">
        <span
          className={`${textSize} block font-bold tracking-tight text-[#1F1D1A]`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Twiggy <span className="text-[#EA580C]">Genie</span>
        </span>
        {subtitle ? (
          <span className="block text-[11px] font-medium text-[#8C847A]">{subtitle}</span>
        ) : null}
      </div>
    </div>
  );
}
