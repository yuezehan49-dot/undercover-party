import React from 'react';
import { RoomClientShell } from '@/components/RoomClientShell';

export default async function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <RoomClientShell code={decodeURIComponent(code)} />;
}
