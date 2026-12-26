import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CloudRain,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Sun,
  User as UserIcon,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import type {
  ChatMessage,
  Dish,
  User,
  UserMemorySummary,
  WeatherRecommendationResponse,
} from '../types/api';
import { formatTime } from '../lib/format';
import { useVoice } from '../hooks/useVoice';
import { ChatResultCards } from './ChatResultCards';
import { MessageAudioControls } from './MessageAudioControls';

interface ChatViewProps {
  user: User;
  conversationId?: string | null;
  messages: ChatMessage[];
  sending: boolean;
  liveStatus: string | null;
  memory: UserMemorySummary | null;
  weather: WeatherRecommendationResponse | null;
  busyDishId: string | null;
  onSend: (text: string) => void;
  onQuickExplore: () => void;
  onAddToCart: (dish: Dish) => void;
  onViewMenu: (restaurantId: string) => void;
  onOpenOrders: () => void;
}

export function ChatView({
  user,
  conversationId,
  messages,
  sending,
  liveStatus,
  memory,
  weather,
  busyDishId,
  onSend,
  onQuickExplore,
  onAddToCart,
  onViewMenu,
  onOpenOrders,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const lastSeenAssistantIdRef = useRef<string | null>(null);
  const wasSendingRef = useRef(false);
  const prevConvIdRef = useRef<string | null | undefined>(conversationId);

  const voice = useVoice({
    onTranscript: (transcript) => {
      setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    },
  });

  const { autoSpeak, speak, stopSpeaking } = voice;

  // Stop any playing/paused speech when switching conversations or clicking New Chat.
  // Skip stopping when a temporary local conversation ID upgrades to the server ID during a reply.
  useEffect(() => {
    const changed = prevConvIdRef.current !== conversationId;
    prevConvIdRef.current = conversationId;
    if (changed && !sending && !wasSendingRef.current) {
      stopSpeaking();
    }
  }, [conversationId, sending, stopSpeaking]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  // Only auto-read a genuinely new Genie reply that just finished streaming/sending.
  // Never speaks historical messages on mount, conversation switch, or toggling Auto-read ON.
  useEffect(() => {
    const lastAssistant = [...messages]
      .reverse()
      .find((m) => m.role === 'assistant');

    const justFinishedSending = wasSendingRef.current && !sending;
    wasSendingRef.current = sending;

    if (!lastAssistant) {
      lastSeenAssistantIdRef.current = null;
      if (!sending) stopSpeaking();
      return;
    }

    const isNewReply = lastAssistant.id !== lastSeenAssistantIdRef.current;
    lastSeenAssistantIdRef.current = lastAssistant.id;

    if (justFinishedSending && isNewReply && autoSpeak) {
      speak(lastAssistant.text, lastAssistant.id, { isAuto: true });
    }
  }, [messages, sending, autoSpeak, speak, stopSpeaking]);

  const suggestedPrompts = [
    `mujhe ${user.city} mein ${user.diet} food chahiye`,
    `Find ${user.diet} restaurants in ${user.city} under ₹${user.budget}`,
    ...(memory?.lastOrder
      ? ['Same as last time']
      : ['Show the menu of a top-rated restaurant']),
    weather?.weather
      ? `Suggest something for today's ${weather.weather.condition.toLowerCase()} weather`
      : 'What is currently in my cart?',
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    if (voice.listening) voice.stopListening();
    setInput('');
    onSend(trimmed);
  };

  const weatherIcon =
    weather?.weather?.category === 'rainy' ? (
      <CloudRain className="h-4 w-4 text-sky-600" />
    ) : weather?.weather?.category === 'hot' || weather?.weather?.category === 'warm' ? (
      <Sun className="h-4 w-4 text-amber-500" />
    ) : (
      <Wind className="h-4 w-4 text-[#EA580C]" />
    );

  return (
    <div className="flex h-full flex-col">
      {/* Message area */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        <div className="mx-auto max-w-3xl">
          {messages.length === 0 ? (
            <div className="py-8 text-center sm:py-12">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-md shadow-orange-600/20">
                <Sparkles className="h-7 w-7" aria-hidden="true" />
              </div>
              <h1
                className="text-3xl font-bold tracking-tight text-[#1F1D1A] sm:text-4xl"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Namaste{user.name ? `, ${user.name.split(' ')[0]}` : ''}! What are you craving?
              </h1>
              <p className="mx-auto mt-2.5 max-w-lg text-sm leading-relaxed text-[#5C564E]">
                Type or speak in English, Hindi, or Hinglish. I remember your{' '}
                <strong className="font-semibold capitalize text-[#1F1D1A]">{user.diet}</strong>{' '}
                preference in <strong className="font-semibold text-[#1F1D1A]">{user.city}</strong>
                {user.allergens.length > 0
                  ? ` and avoid ${user.allergens.join(', ')}.`
                  : '.'}
              </p>

              {/* Weather-based recommendation banner */}
              {weather ? (
                <div className="mx-auto mt-6 max-w-2xl rounded-2xl border border-[#E8E0D5] bg-white p-4 text-left shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF1E6] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#C2410C]">
                      {weatherIcon}
                      Weather-based recommendation
                    </span>
                    {weather.weather ? (
                      <span className="text-xs font-semibold text-[#5C564E]">
                        {weather.weather.city}: {weather.weather.temperatureC}°C ·{' '}
                        {weather.weather.condition}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-sm font-bold text-[#1F1D1A]">{weather.headline}</p>
                  <p className="mt-0.5 text-xs text-[#5C564E]">{weather.suggestionNote}</p>
                  {weather.recommendedDishes.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {weather.recommendedDishes.slice(0, 3).map((rec) => (
                        <button
                          key={rec.dish.id}
                          type="button"
                          onClick={() =>
                            onSend(
                              `Tell me about ${rec.dish.name} from ${rec.restaurant.name}`
                            )
                          }
                          className="rounded-xl border border-[#E8E0D5] bg-[#FAF7F2] px-3 py-1.5 text-[11px] font-semibold text-[#1F1D1A] transition hover:border-[#EA580C]/50 hover:bg-[#FFF1E6]"
                        >
                          {rec.dish.name} · ₹{rec.dish.price}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Suggested prompts */}
              <div className="mx-auto mt-6 grid max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                {suggestedPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onSend(prompt)}
                    disabled={sending}
                    className="rounded-2xl border border-[#E8E0D5] bg-white px-4 py-3 text-left text-sm font-medium text-[#1F1D1A] shadow-xs transition hover:border-[#EA580C]/50 hover:bg-[#FFF1E6]/60 disabled:opacity-60"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onQuickExplore}
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#EA580C] hover:text-[#C2410C]"
              >
                Or browse all restaurants visually →
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {messages.map((msg) => {
                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end gap-2.5">
                      <div className="max-w-[82%] sm:max-w-[75%]">
                        <div className="rounded-2xl rounded-tr-md bg-[#EA580C] px-4 py-3 text-sm leading-relaxed text-white shadow-sm">
                          {msg.text}
                        </div>
                        <p className="mt-1 text-right text-[10px] text-[#8C847A]">
                          {formatTime(msg.timestamp)}
                        </p>
                      </div>
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F4EFE6] text-[#5C564E]">
                        <UserIcon className="h-4 w-4" aria-hidden="true" />
                      </div>
                    </div>
                  );
                }

                if (msg.role === 'error') {
                  return (
                    <div key={msg.id} className="flex items-start gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="max-w-[85%] rounded-2xl rounded-tl-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                        <p className="font-semibold">Unable to complete request</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-red-700">{msg.text}</p>
                      </div>
                    </div>
                  );
                }

                const isActiveAudio = voice.speakingId === msg.id && voice.ttsStatus !== 'idle';

                return (
                  <div key={msg.id} className="flex items-start gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-xs">
                      <Bot className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 max-w-[88%] flex-1 sm:max-w-[82%]">
                      <div
                        className={`rounded-2xl rounded-tl-md border bg-white px-4 py-3 text-sm leading-relaxed text-[#1F1D1A] shadow-xs transition ${
                          isActiveAudio
                            ? 'border-[#EA580C]/45 ring-2 ring-orange-500/10'
                            : 'border-[#E8E0D5]'
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                        {msg.toolCalls && msg.toolCalls.length > 0 ? (
                          <ChatResultCards
                            user={user}
                            toolCalls={msg.toolCalls}
                            busyDishId={busyDishId}
                            onAddToCart={onAddToCart}
                            onViewMenu={onViewMenu}
                            onOpenOrders={onOpenOrders}
                          />
                        ) : null}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-[#8C847A]">
                        <span>Genie · {formatTime(msg.timestamp)}</span>
                        {voice.ttsSupported ? (
                          <MessageAudioControls
                            messageId={msg.id}
                            isActive={isActiveAudio}
                            status={isActiveAudio ? voice.ttsStatus : 'idle'}
                            onListen={() => voice.speak(msg.text, msg.id, { isAuto: false })}
                            onPause={() => voice.pauseSpeaking(msg.id)}
                            onResume={() => voice.resumeSpeaking(msg.id)}
                            onStop={() => voice.stopSpeaking()}
                          />
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Natural customer-friendly loading indicator */}
              {sending ? (
                <div
                  className="flex items-start gap-2.5"
                  aria-live="polite"
                  aria-label="Genie is preparing a response"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-orange-500 to-amber-600 text-white">
                    <Bot className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-[#E8E0D5] bg-white px-4 py-3 shadow-xs">
                    <span className="typing-dot h-2 w-2 rounded-full bg-[#EA580C]" />
                    <span className="typing-dot h-2 w-2 rounded-full bg-[#EA580C]" />
                    <span className="typing-dot h-2 w-2 rounded-full bg-[#EA580C]" />
                    <span className="ml-1 text-xs font-medium text-[#5C564E]">
                      {liveStatus ?? 'Finding the best options for you...'}
                    </span>
                  </div>
                </div>
              ) : null}

              <div ref={endRef} />
            </div>
          )}
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-[#E8E0D5] bg-[#FAF7F2]/95 px-4 py-3 backdrop-blur-sm sm:px-6">
        <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
          {voice.voiceError ? (
            <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
              <span>{voice.voiceError}</span>
              <button
                type="button"
                onClick={voice.clearVoiceError}
                className="font-bold hover:underline"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          <div className="flex items-center gap-1.5 rounded-2xl border border-[#DDD4C7] bg-white p-1.5 pl-3 shadow-sm focus-within:border-[#EA580C] focus-within:ring-2 focus-within:ring-orange-500/15">
            <button
              type="button"
              onClick={() =>
                voice.setVoiceLang(voice.voiceLang === 'en-IN' ? 'hi-IN' : 'en-IN')
              }
              className="shrink-0 rounded-lg bg-[#FAF7F2] px-2 py-1 text-[10px] font-bold text-[#5C564E] transition hover:bg-[#FFF1E6] hover:text-[#C2410C]"
              title="Switch voice language between English and Hindi/Hinglish"
              aria-label="Toggle voice language"
            >
              {voice.voiceLang === 'en-IN' ? 'EN' : 'HI'}
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                voice.listening
                  ? `Listening (${voice.voiceLang === 'en-IN' ? 'English' : 'Hindi/Hinglish'})...`
                  : 'Ask in English, Hindi, or Hinglish... (e.g., mujhe veg food chahiye)'
              }
              className="w-full bg-transparent py-2 text-sm text-[#1F1D1A] placeholder:text-[#9A9186] focus:outline-none"
              aria-label="Message Twiggy Genie"
              disabled={sending}
            />

            <button
              type="button"
              onClick={() =>
                voice.listening ? voice.stopListening() : voice.startListening()
              }
              disabled={sending}
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition disabled:opacity-45 ${
                voice.listening
                  ? 'animate-pulse bg-red-600 text-white'
                  : 'bg-[#F4EFE6] text-[#5C564E] hover:bg-[#FFF1E6] hover:text-[#EA580C]'
              }`}
              title={
                voice.sttSupported
                  ? voice.listening
                    ? 'Stop listening'
                    : 'Tap to speak'
                  : 'Voice input unavailable in this browser'
              }
              aria-label={voice.listening ? 'Stop voice input' : 'Start voice input'}
            >
              {voice.listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>

            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EA580C] text-white transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-45"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#8C847A]">
            <span>We always ask before placing your order.</span>
            {voice.ttsSupported ? (
              <button
                type="button"
                role="switch"
                aria-checked={voice.autoSpeak}
                onClick={() => voice.setAutoSpeak(!voice.autoSpeak)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                  voice.autoSpeak
                    ? 'border-[#EA580C]/40 bg-[#FFF1E6] text-[#C2410C]'
                    : 'border-[#E8E0D5] bg-white text-[#5C564E] hover:bg-[#FAF7F2]'
                }`}
                title="Automatically read new Genie replies aloud"
              >
                {voice.autoSpeak ? (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Auto-read replies: {voice.autoSpeak ? 'ON' : 'OFF'}</span>
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </div>
  );
}
