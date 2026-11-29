import type { Metadata } from 'next';
import { JetBrains_Mono, Lora, Plus_Jakarta_Sans } from 'next/font/google';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AppProvider } from '@/components/AppProvider';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const lora = Lora({
  subsets: ['latin', 'vietnamese'],
  weight: ['500', '600', '700'],
  variable: '--font-serif',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Thư Quán · Đọc truyện tranh tối giản',
  description:
    'Web đọc truyện tranh tối giản hiện đại với chế độ tối bảo vệ mắt, đánh dấu trang và đồng bộ lịch sử đọc.',
  openGraph: {
    title: 'Thư Quán · Đọc truyện tranh tối giản',
    description:
      'Web đọc truyện tranh tối giản hiện đại với chế độ tối bảo vệ mắt, đánh dấu trang và đồng bộ lịch sử đọc.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Thư Quán · Đọc truyện tranh tối giản',
    description:
      'Web đọc truyện tranh tối giản hiện đại với chế độ tối bảo vệ mắt, đánh dấu trang và đồng bộ lịch sử đọc.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="vi"
      className={`dark ${plusJakarta.variable} ${lora.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body suppressHydrationWarning>
        <ErrorBoundary>
          <AppProvider>{children}</AppProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
