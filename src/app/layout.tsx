import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AppProviders } from '@/components/AppProviders';

export const metadata: Metadata = {
  title: '卧底派对 Undercover Party — 一句话，让你露出马脚',
  description:
    'AI 当主持、AI 当陪玩、AI 当侦探的网页版「谁是卧底」——零安装，一个人点开链接就能玩完整局，结案时 AI 侦探当庭引用你的原话，点破卧底是怎么露馅的。支持长辈大字适老化模式。',
  icons: {
    icon: '/icons/logo-mark.svg',
  },
  openGraph: {
    title: '卧底派对 Undercover Party — 一句话，让你露出马脚',
    description:
      'AI 主持 + AI 陪玩 + AI 侦探结案卷宗，零安装 1 键开玩「谁是卧底」！',
    type: 'website',
    locale: 'zh_CN',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: '#0e0b1a',
};

const elderlyBootScript = `
(function(){
  try {
    if (localStorage.getItem('undercover_elderly') === '1') {
      document.documentElement.setAttribute('data-elderly', 'true');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: elderlyBootScript }} />
      </head>
      <body className="party-backdrop min-h-dvh">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
