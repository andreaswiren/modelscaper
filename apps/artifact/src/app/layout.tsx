import type { Metadata, Viewport } from 'next';
import '../styles.css';

export const metadata: Metadata = {
  title: 'ModelScaper Studio — AI 3D Character, Motion & World Pipeline',
  description:
    'Layer-grade 3D Asset & Node Workflow Studio powered by Next.js 16 & shadcn/ui: AI 3D Character Pipeline, Humanoit v1.4, NVIDIA Kimodo Text-to-Motion, TreeGen Studio, Sculta CAD Forge, and Multi-Agent Critique.'
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#09090b'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="bg-[#09090b] text-[#fafafa] antialiased selection:bg-violet-500/30">{children}</body>
    </html>
  );
}
