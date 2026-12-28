'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useGame } from './GameProvider';
import { TopBar } from './TopBar';
import { EmptyCard, ErrorBanner, LoadingCard, ReconnectBanner } from './StateFeedback';
import { LobbyView } from './LobbyView';
import { GameTableView } from './GameTableView';
import { GameOverView } from './GameOverView';

export function RoomClientShell({ code }: { code: string }) {
  const router = useRouter();
  const {
    room,
    mySeat,
    myPlayer,
    loading,
    actionPending,
    error,
    isOffline,
    reconnecting,
    lastEliminatedSeats,
    clearError,
    ensureRoomLoaded,
    updateLobbyPlayers,
    startGame,
    submitDescription,
    castVote,
    playAgain,
    refreshState,
    leaveRoom,
  } = useGame();

  useEffect(() => {
    void ensureRoomLoaded(code);
  }, [code, ensureRoomLoaded]);

  const handleLeave = () => {
    leaveRoom();
    router.push('/');
  };

  const handlePlayAgain = async () => {
    const nextRoom = await playAgain(true);
    if (nextRoom && nextRoom.roomCode !== code) {
      router.replace(`/room/${nextRoom.roomCode}`);
    }
  };

  const handleChangePlayerCount = async (count: number) => {
    const updated = await updateLobbyPlayers(count);
    if (updated && updated.roomCode !== code) {
      router.replace(`/room/${updated.roomCode}`);
    }
  };

  return (
    <div className="min-h-dvh">
      <TopBar
        roomCode={room?.roomCode ?? code}
        onBack={handleLeave}
        backLabel="首页"
      />

      <main className="party-shell pt-3.5">
        <ReconnectBanner
          isOffline={isOffline}
          reconnecting={reconnecting}
          onRetry={refreshState}
        />

        {error ? (
          <div className="mb-3">
            <ErrorBanner
              message={error}
              onRetry={error.includes('房间不存在') ? undefined : () => ensureRoomLoaded(code)}
              onDismiss={clearError}
            />
          </div>
        ) : null}

        {loading ? (
          <LoadingCard
            title={`正在进入房间 ${code}…`}
            subtitle="正在同步牌桌座位与秘密词"
          />
        ) : !room ? (
          <EmptyCard
            icon="🔍"
            title={error?.includes('房间不存在') ? '旧房已失效或不存在' : '未找到该房间'}
            description="房间码可能输错了、服务已重启或对局已结束。点击下方按钮退出旧局，返回首页即可重新开一局和 AI 玩！"
            action={
              <button type="button" onClick={handleLeave} className="party-btn party-btn-primary">
                🎭 退出旧局，返回首页开新局
              </button>
            }
          />
        ) : room.phase === 'lobby' ? (
          <LobbyView
            room={room}
            mySeat={mySeat}
            actionPending={actionPending}
            onChangePlayerCount={handleChangePlayerCount}
            onStartGame={startGame}
          />
        ) : room.phase === 'game_over' ? (
          <GameOverView
            room={room}
            mySeat={mySeat}
            actionPending={actionPending}
            onPlayAgain={handlePlayAgain}
            onBackHome={handleLeave}
          />
        ) : (
          <GameTableView
            room={room}
            mySeat={mySeat}
            myPlayer={myPlayer}
            actionPending={actionPending}
            lastEliminatedSeats={lastEliminatedSeats}
            onSubmitDescription={submitDescription}
            onVote={castVote}
          />
        )}
      </main>
    </div>
  );
}
