import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MANPASIKJUK AI | 재난관리 시스템',
  description: '실시간 재난 상황 모니터링 및 자원 관리 플랫폼',
  keywords: ['재난관리', '홍수', '실시간', '대피', '서울'],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ko" className="dark">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@300;400;500;700;900&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-gray-950 text-gray-100 antialiased overflow-hidden">
        {children}
      </body>
    </html>
  );
}
