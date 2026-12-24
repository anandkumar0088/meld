import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MediaVault — Universal Video & Audio Downloader',
  description:
    'Fast, privacy-respecting video and audio downloader with 4K DASH muxing, vertical Shorts detection, live telemetry, and local download history.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full dark antialiased">
      <body className="min-h-full flex flex-col bg-[#111216] text-[#f0f0f3] font-sans selection:bg-[#344F87] selection:text-white">
        {children}
      </body>
    </html>
  );
}
