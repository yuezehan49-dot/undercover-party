'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export type SoundEffect = 'deal' | 'turn' | 'vote' | 'out' | 'win' | 'violation';

export interface ToastItem {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

interface PreferencesContextValue {
  elderlyMode: boolean;
  toggleElderlyMode: () => void;
  setElderlyMode: (enabled: boolean) => void;
  soundMuted: boolean;
  toggleSoundMuted: () => void;
  playSound: (effect: SoundEffect) => void;
  toasts: ToastItem[];
  showToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: number) => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

const ELDERLY_KEY = 'undercover_elderly';
const MUTE_KEY = 'undercover_muted';

export function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [elderlyMode, setElderlyState] = useState(false);
  const [soundMuted, setSoundMuted] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);
  const audioCacheRef = useRef<Partial<Record<SoundEffect, HTMLAudioElement>>>({});

  // Hydrate persisted user preferences
  useEffect(() => {
    try {
      const savedElderly = localStorage.getItem(ELDERLY_KEY) === '1';
      setElderlyState(savedElderly);
      document.documentElement.setAttribute('data-elderly', savedElderly ? 'true' : 'false');

      const savedMuted = localStorage.getItem(MUTE_KEY) === '1';
      setSoundMuted(savedMuted);
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, []);

  const setElderlyMode = useCallback((enabled: boolean) => {
    setElderlyState(enabled);
    try {
      localStorage.setItem(ELDERLY_KEY, enabled ? '1' : '0');
    } catch {
      // ignore
    }
    document.documentElement.setAttribute('data-elderly', enabled ? 'true' : 'false');
  }, []);

  const toggleElderlyMode = useCallback(() => {
    setElderlyMode(!elderlyMode);
  }, [elderlyMode, setElderlyMode]);

  const toggleSoundMuted = useCallback(() => {
    setSoundMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(MUTE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const playSound = useCallback(
    (effect: SoundEffect) => {
      if (soundMuted || typeof window === 'undefined') return;
      try {
        let audio = audioCacheRef.current[effect];
        if (!audio) {
          audio = new Audio(`/sounds/${effect}.wav`);
          audio.preload = 'auto';
          audioCacheRef.current[effect] = audio;
        }
        audio.currentTime = 0;
        audio.volume = effect === 'win' ? 0.65 : 0.55;
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {
            // Silently ignore autoplay blocks before user gesture
          });
        }
      } catch {
        // Never break gameplay due to audio error
      }
    },
    [soundMuted]
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, tone: ToastItem['tone'] = 'info') => {
    const id = toastIdRef.current++;
    setToasts([{ id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2600);
  }, []);

  return (
    <PreferencesContext.Provider
      value={{
        elderlyMode,
        toggleElderlyMode,
        setElderlyMode,
        soundMuted,
        toggleSoundMuted,
        playSound,
        toasts,
        showToast,
        dismissToast,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }
  return ctx;
}
