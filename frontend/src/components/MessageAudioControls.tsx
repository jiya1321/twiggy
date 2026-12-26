import { Pause, Play, Square } from 'lucide-react';
import type { TtsStatus } from '../hooks/useVoice';

interface MessageAudioControlsProps {
  messageId: string;
  isActive: boolean;
  status: TtsStatus;
  onListen: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
}

/**
 * Minimal ChatGPT-style audio player controls displayed below every Genie reply.
 * Exposes Listen, Pause, Resume, and Stop with clear active-state highlighting.
 */
export function MessageAudioControls({
  isActive,
  status,
  onListen,
  onPause,
  onResume,
  onStop,
}: MessageAudioControlsProps) {
  const isPlaying = isActive && status === 'playing';
  const isPaused = isActive && status === 'paused';

  return (
    <div
      className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[#E8E0D5] bg-[#FAF7F2] px-1.5 py-0.5"
      role="group"
      aria-label="Message audio controls"
    >
      {isActive ? (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
            isPlaying ? 'text-[#C2410C]' : 'text-[#8C847A]'
          }`}
          aria-live="polite"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isPlaying ? 'animate-pulse bg-[#EA580C]' : 'bg-[#B8AFA3]'
            }`}
            aria-hidden="true"
          />
          {isPlaying ? 'Playing' : 'Paused'}
        </span>
      ) : null}

      <button
        type="button"
        onClick={onListen}
        title={isActive ? 'Restart reading from beginning' : 'Listen to this reply'}
        aria-label="Listen"
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
          !isActive
            ? 'text-[#5C564E] hover:bg-white hover:text-[#EA580C]'
            : 'text-[#6E675E] hover:bg-white hover:text-[#1F1D1A]'
        }`}
      >
        <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
        Listen
      </button>

      <button
        type="button"
        onClick={onPause}
        disabled={!isPlaying}
        title="Pause speech"
        aria-label="Pause"
        aria-pressed={isPlaying}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-35 ${
          isPlaying
            ? 'bg-[#EA580C] text-white shadow-xs hover:bg-[#C2410C]'
            : 'text-[#5C564E] hover:bg-white hover:text-[#1F1D1A]'
        }`}
      >
        <Pause className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
        Pause
      </button>

      <button
        type="button"
        onClick={onResume}
        disabled={!isPaused}
        title="Resume speech from paused position"
        aria-label="Resume"
        aria-pressed={isPaused}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-35 ${
          isPaused
            ? 'bg-[#EA580C] text-white shadow-xs hover:bg-[#C2410C]'
            : 'text-[#5C564E] hover:bg-white hover:text-[#1F1D1A]'
        }`}
      >
        <Play className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
        Resume
      </button>

      <button
        type="button"
        onClick={onStop}
        disabled={!isActive}
        title="Stop speech"
        aria-label="Stop"
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-[#5C564E] transition hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-35"
      >
        <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
        Stop
      </button>
    </div>
  );
}
