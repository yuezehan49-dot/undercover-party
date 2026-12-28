import React, { Suspense } from 'react';
import { LandingView } from '@/components/LandingView';
import { LoadingCard } from '@/components/StateFeedback';

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <main className="party-shell py-10">
          <LoadingCard title="正在加载卧底派对…" subtitle="准备就绪，马上开局" />
        </main>
      }
    >
      <LandingView />
    </Suspense>
  );
}
