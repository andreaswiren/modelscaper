'use client';

import React from 'react';
import dynamic from 'next/dynamic';

const StudioApp = dynamic(() => import('../App').then((mod) => mod.App), {
  ssr: false,
  loading: () => (
    <div
      style={{
        width: '100vw',
        height: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#09090b',
        color: '#a1a1aa',
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          style={{
            width: 10,
            height: 10,
            borderRadius: 999,
            background: '#7c3aed',
            boxShadow: '0 0 18px #7c3aed'
          }}
        />
        <span style={{ fontSize: 13.5, fontWeight: 500, letterSpacing: '0.01em', color: '#e4e4e7' }}>
          Initializing Studio Workspace…
        </span>
      </div>
    </div>
  )
});

export default function StudioPage() {
  return <StudioApp />;
}
