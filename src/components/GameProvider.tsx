'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  consumeRoomExpiry,
  gameClient,
  type PlayerState,
  type RoomConfig,
  type RoomState,
} from '@/lib/game-client';
import { usePreferences } from './PreferencesProvider';

const SESSION_KEY = 'undercover_session_v1';
const SEAT_KEY = 'undercover-party:seat';

function hasLiveSeatForRoom(code: string): boolean {
  try {
    for (const k of [`${SEAT_KEY}:${code}`, SEAT_KEY]) {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { code?: unknown; token?: unknown } | null;
      if (
        parsed &&
        parsed.code === code &&
        typeof parsed.token === 'string' &&
        parsed.token.length > 0
      ) {
        return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

function clearSessionIfMatches(expectedRoomCode: string, expectedPlayerName?: string) {
  try {
    // Never delete UI auxiliary session if a live seat token still exists for this room code
    // (e.g. another tab replaced this room code with a fresh seat).
    if (hasLiveSeatForRoom(expectedRoomCode)) return;
    const current = readSession();
    if (
      current &&
      current.roomCode === expectedRoomCode &&
      (!expectedPlayerName || current.playerName === expectedPlayerName)
    ) {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

const DEFAULT_NAMES = [
  '热心市民',
  '侦探阿杰',
  '小鱼干',
  '机智橘猫',
  '派对达人',
  '谜语大师',
  '福尔摩斯王',
  '快乐阿福',
];

export function pickRandomName(): string {
  return DEFAULT_NAMES[Math.floor(Math.random() * DEFAULT_NAMES.length)];
}

export function findMySeat(room: RoomState | null, preferredName?: string): number {
  if (!room || room.players.length === 0) return 0;
  // §6/§7 perspective masking: only "me" has `word !== undefined` (even "" in lobby)
  const withWord = room.players.filter((p) => p.word !== undefined);
  if (withWord.length === 1) {
    return withWord[0].seat;
  }
  if (preferredName) {
    const byName = room.players.find((p) => !p.isBot && p.name === preferredName);
    if (byName) return byName.seat;
  }
  const human = room.players.find((p) => !p.isBot);
  return human ? human.seat : 0;
}

interface StoredSession {
  roomCode: string;
  playerName: string;
}

function readSession(): StoredSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (parsed.roomCode && parsed.playerName) {
      return { roomCode: parsed.roomCode, playerName: parsed.playerName };
    }
  } catch {
    // ignore
  }
  return null;
}

function writeSession(session: StoredSession | null) {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
    } else {
      localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore
  }
}

interface GameContextValue {
  room: RoomState | null;
  mySeat: number;
  myPlayer: PlayerState | null;
  playerName: string;
  setPlayerName: (name: string) => void;
  loading: boolean;
  actionPending: boolean;
  error: string | null;
  isOffline: boolean;
  reconnecting: boolean;
  lastEliminatedSeats: number[];
  passiveExpiredRoom: string | null;
  dismissPassiveExpiredRoom: () => void;
  checkPassiveReturn: () => void;
  clearError: () => void;
  quickPlayWithAI: (name?: string, totalPlayers?: number) => Promise<RoomState | null>;
  createLobbyRoom: (name?: string, totalPlayers?: number) => Promise<RoomState | null>;
  updateLobbyPlayers: (totalPlayers: number) => Promise<RoomState | null>;
  joinRoomByCode: (code: string, name?: string) => Promise<RoomState | null>;
  ensureRoomLoaded: (code: string) => Promise<void>;
  startGame: () => Promise<void>;
  submitDescription: (content: string) => Promise<void>;
  castVote: (targetSeat: number) => Promise<void>;
  playAgain: (startImmediately?: boolean) => Promise<RoomState | null>;
  refreshState: () => Promise<void>;
  leaveRoom: () => void;
}

const GameContext = createContext<GameContextValue | null>(null);

export function GameProvider({ children }: { children: React.ReactNode }) {
  const { playSound, showToast } = usePreferences();

  const [room, setRoom] = useState<RoomState | null>(null);
  const [playerName, setPlayerNameState] = useState<string>('小鱼干');
  const [loading, setLoading] = useState<boolean>(false);
  const [actionPending, setActionPending] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [reconnecting, setReconnecting] = useState<boolean>(false);
  const [lastEliminatedSeats, setLastEliminatedSeats] = useState<number[]>([]);
  const [passiveExpiredRoom, setPassiveExpiredRoom] = useState<string | null>(null);

  const prevRoomRef = useRef<RoomState | null>(null);
  const playerNameRef = useRef<string>(playerName);
  playerNameRef.current = playerName;

  // Restore saved nickname on mount
  useEffect(() => {
    const saved = readSession();
    if (saved?.playerName) {
      setPlayerNameState(saved.playerName);
    } else {
      setPlayerNameState(pickRandomName());
    }
  }, []);

  const setPlayerName = useCallback((name: string) => {
    setPlayerNameState(name);
  }, []);

  const applyRoomUpdate = useCallback(
    (next: RoomState) => {
      const prev = prevRoomRef.current;
      const mySeatNow = findMySeat(next, playerNameRef.current);

      if (prev && prev.roomCode === next.roomCode) {
        // Detect newly eliminated players
        const newlyOut = next.players
          .filter((p) => !p.alive && prev.players.some((old) => old.seat === p.seat && old.alive))
          .map((p) => p.seat);
        if (newlyOut.length > 0) {
          setLastEliminatedSeats(newlyOut);
        } else if (next.phase === 'describing' && prev.phase !== 'describing') {
          setLastEliminatedSeats([]);
        }

        // Sound effects on key phase/event transitions
        if (prev.phase === 'lobby' && (next.phase === 'dealing' || next.phase === 'describing')) {
          playSound('deal');
        } else if (
          next.phase === 'describing' &&
          next.currentPlayerSeat === mySeatNow &&
          (prev.phase !== 'describing' || prev.currentPlayerSeat !== mySeatNow)
        ) {
          playSound('turn');
        } else if (prev.phase !== 'round_result' && next.phase === 'round_result') {
          playSound('out');
        } else if (prev.phase !== 'game_over' && next.phase === 'game_over') {
          playSound('win');
        } else if (next.descriptions.length > prev.descriptions.length) {
          const latest = next.descriptions[next.descriptions.length - 1];
          if (latest?.violation) {
            playSound('violation');
          }
        }
      } else {
        setLastEliminatedSeats([]);
      }

      prevRoomRef.current = next;
      setRoom(next);
      setError(null);
      writeSession({ roomCode: next.roomCode, playerName: playerNameRef.current || '小鱼干' });
    },
    [playSound]
  );

  // Subscribe to gameClient updates
  useEffect(() => {
    const unsubscribe = gameClient.subscribe((nextState) => {
      applyRoomUpdate(nextState);
    });
    return unsubscribe;
  }, [applyRoomUpdate]);

  // Monitor browser online/offline reconnection status
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOffline(!navigator.onLine);

    const handleOffline = () => {
      setIsOffline(true);
      showToast('网络已断开，恢复后将自动重连房间', 'warning');
    };

    const handleOnline = async () => {
      setIsOffline(false);
      if (!prevRoomRef.current) return;
      setReconnecting(true);
      try {
        const latest = await gameClient.getState();
        applyRoomUpdate(latest);
        showToast('已重新连接房间', 'success');
      } catch {
        setError('重连失败，请点击重试刷新对局状态');
      } finally {
        setReconnecting(false);
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [applyRoomUpdate, showToast]);

  const clearError = useCallback(() => setError(null), []);
  const dismissPassiveExpiredRoom = useCallback(() => setPassiveExpiredRoom(null), []);

  const checkPassiveReturn = useCallback(() => {
    const expiredCode = consumeRoomExpiry();
    if (!expiredCode) return;

    // Clear auxiliary UI session only when it matches the expired room and no replacement seat exists.
    clearSessionIfMatches(expiredCode);
    setPassiveExpiredRoom(expiredCode);
    showToast('旧房间已失效，已为你返回首页', 'warning');
  }, [showToast]);

  const sanitizeName = (name?: string) => {
    const trimmed = (name ?? playerNameRef.current).trim();
    return trimmed.slice(0, 12) || pickRandomName();
  };

  const buildConfig = (totalPlayers = 6): Partial<RoomConfig> => {
    const clamped = Math.min(8, Math.max(4, totalPlayers));
    return {
      totalPlayers: clamped,
      undercoverCount: clamped >= 8 ? 2 : 1,
      describeSeconds: 45,
      voteSeconds: 30,
    };
  };

  const quickPlayWithAI = useCallback(
    async (name?: string, totalPlayers = 6): Promise<RoomState | null> => {
      const finalName = sanitizeName(name);
      setPlayerNameState(finalName);
      playerNameRef.current = finalName;
      setActionPending(true);
      setError(null);
      setPassiveExpiredRoom(null);
      try {
        await gameClient.createRoom(finalName, buildConfig(totalPlayers));
        const started = await gameClient.startGame();
        applyRoomUpdate(started);
        playSound('deal');
        return started;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '开局失败，请稍后重试';
        setError(msg);
        showToast(msg, 'error');
        return null;
      } finally {
        setActionPending(false);
      }
    },
    [applyRoomUpdate, playSound, showToast]
  );

  const createLobbyRoom = useCallback(
    async (name?: string, totalPlayers = 6): Promise<RoomState | null> => {
      const finalName = sanitizeName(name);
      setPlayerNameState(finalName);
      playerNameRef.current = finalName;
      setActionPending(true);
      setError(null);
      setPassiveExpiredRoom(null);
      try {
        const created = await gameClient.createRoom(finalName, buildConfig(totalPlayers));
        applyRoomUpdate(created);
        return created;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '创建房间失败，请稍后重试';
        setError(msg);
        showToast(msg, 'error');
        return null;
      } finally {
        setActionPending(false);
      }
    },
    [applyRoomUpdate, showToast]
  );

  const updateLobbyPlayers = useCallback(
    async (totalPlayers: number): Promise<RoomState | null> => {
      setActionPending(true);
      setError(null);
      try {
        const updated = await gameClient.createRoom(
          sanitizeName(playerNameRef.current),
          buildConfig(totalPlayers)
        );
        applyRoomUpdate(updated);
        return updated;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '调整人数失败';
        setError(msg);
        return null;
      } finally {
        setActionPending(false);
      }
    },
    [applyRoomUpdate]
  );

  const joinRoomByCode = useCallback(
    async (code: string, name?: string): Promise<RoomState | null> => {
      const cleanedCode = code.trim().replace(/\s+/g, '');
      if (!/^\d{6}$/.test(cleanedCode)) {
        const msg = '房间码需要是 6 位数字（例如 482916）';
        setError(msg);
        showToast(msg, 'warning');
        return null;
      }
      if (prevRoomRef.current && prevRoomRef.current.roomCode === cleanedCode) {
        showToast(`你已在房间 ${cleanedCode} 中`, 'info');
        return prevRoomRef.current;
      }
      const finalName = sanitizeName(name);
      setPlayerNameState(finalName);
      playerNameRef.current = finalName;
      setActionPending(true);
      setError(null);
      setPassiveExpiredRoom(null);
      try {
        const joined = await gameClient.joinRoom(cleanedCode, finalName);
        applyRoomUpdate(joined);
        return joined;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '加入房间失败，请检查房间码是否正确';
        setError(msg);
        showToast(msg, 'error');
        return null;
      } finally {
        setActionPending(false);
      }
    },
    [applyRoomUpdate, showToast]
  );

  const ensureRoomLoaded = useCallback(
    async (code: string) => {
      const cleaned = code.trim();
      if (!/^\d{6}$/.test(cleaned)) {
        setError('房间码格式无效，请确认 6 位数字房间码');
        setRoom(null);
        return;
      }
      if (prevRoomRef.current && prevRoomRef.current.roomCode === cleaned) {
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const savedUiSession = readSession();
        // 1. Try recovering existing session via token + /state (page refresh)
        try {
          const current = await gameClient.getState();
          if (current && current.roomCode === cleaned) {
            applyRoomUpdate(current);
            return;
          }
        } catch (stateErr) {
          const msg = stateErr instanceof Error ? stateErr.message : '';
          const missingSession = msg.includes('请先加入房间') || msg.includes('无效');
          // If we already belong to this room and hit a transient network/server error, do NOT re-join
          if (!missingSession && savedUiSession?.roomCode === cleaned) {
            throw stateErr;
          }
        }

        // 2. Join room via invite link (HttpGameClient also restores by per-room token safely)
        const fallbackName = savedUiSession?.playerName || playerNameRef.current || pickRandomName();
        const joined = await gameClient.joinRoom(cleaned, fallbackName);
        applyRoomUpdate(joined);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '无法加载该房间，可能已过期或房间码有误';
        if (msg.includes('房间不存在')) {
          prevRoomRef.current = null;
          setRoom(null);
          setLastEliminatedSeats([]);
          clearSessionIfMatches(cleaned);
        }
        setError(msg);
      } finally {
        setLoading(false);
      }
    },
    [applyRoomUpdate]
  );

  const handleRoomError = useCallback(
    (err: unknown, fallback: string, notifyToast = true) => {
      const msg = err instanceof Error ? err.message : fallback;
      if (msg.includes('房间不存在')) {
        const expiredCode = prevRoomRef.current?.roomCode;
        prevRoomRef.current = null;
        setRoom(null);
        setLastEliminatedSeats([]);
        if (expiredCode) clearSessionIfMatches(expiredCode, playerNameRef.current);
      }
      setError(msg);
      if (notifyToast) showToast(msg, 'error');
    },
    [showToast]
  );

  const startGame = useCallback(async () => {
    setActionPending(true);
    setError(null);
    try {
      const started = await gameClient.startGame();
      applyRoomUpdate(started);
      playSound('deal');
    } catch (err) {
      handleRoomError(err, '开局失败，请重试');
    } finally {
      setActionPending(false);
    }
  }, [applyRoomUpdate, handleRoomError, playSound]);

  const submitDescription = useCallback(
    async (content: string) => {
      const trimmed = content.trim();
      if (!trimmed) {
        showToast('先写一句话描述你的词再发送哦', 'warning');
        return;
      }
      setActionPending(true);
      setError(null);
      try {
        const updated = await gameClient.submitDescription(trimmed);
        applyRoomUpdate(updated);
      } catch (err) {
        handleRoomError(err, '发送描述失败，请重试');
      } finally {
        setActionPending(false);
      }
    },
    [applyRoomUpdate, handleRoomError, showToast]
  );

  const castVote = useCallback(
    async (targetSeat: number) => {
      setActionPending(true);
      setError(null);
      try {
        playSound('vote');
        const updated = await gameClient.vote(targetSeat);
        applyRoomUpdate(updated);
      } catch (err) {
        handleRoomError(err, '投票失败，请重试');
      } finally {
        setActionPending(false);
      }
    },
    [applyRoomUpdate, handleRoomError, playSound]
  );

  const playAgain = useCallback(
    async (startImmediately = true): Promise<RoomState | null> => {
      const total = prevRoomRef.current?.config.totalPlayers ?? 6;
      if (startImmediately) {
        return quickPlayWithAI(playerNameRef.current, total);
      }
      return createLobbyRoom(playerNameRef.current, total);
    },
    [createLobbyRoom, quickPlayWithAI]
  );

  const refreshState = useCallback(async () => {
    setReconnecting(true);
    setError(null);
    try {
      const latest = await gameClient.getState();
      applyRoomUpdate(latest);
      showToast('已同步最新牌桌状态', 'success');
    } catch (err) {
      handleRoomError(err, '同步状态失败', false);
    } finally {
      setReconnecting(false);
    }
  }, [applyRoomUpdate, handleRoomError, showToast]);

  const leaveRoom = useCallback(() => {
    const leavingCode = prevRoomRef.current?.roomCode;
    prevRoomRef.current = null;
    setRoom(null);
    setError(null);
    setLastEliminatedSeats([]);
    // Preserve valid active sessions if user simply exited the view via header button.
    if (leavingCode && !hasLiveSeatForRoom(leavingCode)) {
      clearSessionIfMatches(leavingCode, playerNameRef.current);
    }
  }, []);

  const mySeat = useMemo(() => findMySeat(room, playerName), [room, playerName]);
  const myPlayer = useMemo(
    () => room?.players.find((p) => p.seat === mySeat) ?? null,
    [room, mySeat]
  );

  return (
    <GameContext.Provider
      value={{
        room,
        mySeat,
        myPlayer,
        playerName,
        setPlayerName,
        loading,
        actionPending,
        error,
        isOffline,
        reconnecting,
        lastEliminatedSeats,
        passiveExpiredRoom,
        dismissPassiveExpiredRoom,
        checkPassiveReturn,
        clearError,
        quickPlayWithAI,
        createLobbyRoom,
        updateLobbyPlayers,
        joinRoomByCode,
        ensureRoomLoaded,
        startGame,
        submitDescription,
        castVote,
        playAgain,
        refreshState,
        leaveRoom,
      }}
    >
      {children}
    </GameContext.Provider>
  );
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) {
    throw new Error('useGame must be used within GameProvider');
  }
  return ctx;
}
