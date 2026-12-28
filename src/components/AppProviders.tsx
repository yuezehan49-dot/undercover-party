'use client';

import React from 'react';
import { PreferencesProvider } from './PreferencesProvider';
import { GameProvider } from './GameProvider';
import { ToastViewport } from './StateFeedback';

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <PreferencesProvider>
      <GameProvider>
        <ToastViewport />
        {children}
      </GameProvider>
    </PreferencesProvider>
  );
}
