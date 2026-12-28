'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePreferences } from './PreferencesProvider';

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface VoiceInputButtonProps {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

/**
 * Web Speech API Chinese voice-to-text input for Elderly Mode & mobile convenience.
 * Silently hides itself when the browser lacks SpeechRecognition support (graceful degradation).
 */
export function VoiceInputButton({ onTranscript, disabled }: VoiceInputButtonProps) {
  const { elderlyMode, showToast } = usePreferences();
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    setSupported(Boolean(getSpeechRecognitionCtor()));
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  if (!supported) {
    return null;
  }

  const toggleListening = () => {
    if (disabled) return;

    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSupported(false);
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = 'zh-CN';
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onresult = (event) => {
        const parts: string[] = [];
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i]?.[0]?.transcript;
          if (item) parts.push(item);
        }
        const combined = parts.join('').trim();
        if (combined) {
          onTranscript(combined);
        }
      };

      recognition.onerror = (ev) => {
        setListening(false);
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          showToast('未获得麦克风权限，可直接打字输入描述', 'info');
        }
        // Other errors degrade silently to typing
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      // Silent graceful degradation to keyboard input
    }
  };

  return (
    <button
      type="button"
      onClick={toggleListening}
      disabled={disabled}
      aria-pressed={listening}
      aria-label={listening ? '停止语音输入' : '语音说描述'}
      title={listening ? '正在听你说话，点击结束' : '点击用普通话语音输入描述'}
      className={`party-btn shrink-0 ${
        listening
          ? 'party-btn-primary anim-speaker-pulse'
          : 'party-btn-secondary'
      } ${elderlyMode ? '!px-3' : '!min-w-[44px] !px-2.5'}`}
    >
      <span aria-hidden="true">{listening ? '🎙️' : '🎤'}</span>
      {listening || elderlyMode ? (
        <span className="whitespace-nowrap text-[length:var(--text-xs)]">
          {listening ? '听中' : '说话'}
        </span>
      ) : null}
    </button>
  );
}
