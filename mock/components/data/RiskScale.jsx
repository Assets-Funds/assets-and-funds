import React from 'react';

export function RiskScale({ level = 4, showLabels = true, size = 'md', style }) {
  const box = size === 'sm' ? 20 : 28;
  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 6, fontFamily: 'var(--font-sans)', ...style }}>
      <div style={{ display: 'flex', gap: 3 }} aria-label={'Indicador de riesgo ' + level + ' de 7'}>
        {[1, 2, 3, 4, 5, 6, 7].map((n) => {
          const active = n === level;
          return (
            <span key={n} style={{
              width: box, height: box, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              fontSize: size === 'sm' ? 11 : 13, fontWeight: 500, fontVariantNumeric: 'tabular-nums',
              background: active ? 'var(--foreground)' : 'transparent', color: active ? 'var(--background)' : 'var(--muted-foreground)',
              border: '1px solid ' + (active ? 'var(--foreground)' : 'var(--border)'),
            }}>{n}</span>
          );
        })}
      </div>
      {showLabels && (
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted-foreground)' }}>
          <span>Menor riesgo</span><span>Mayor riesgo</span>
        </div>
      )}
    </div>
  );
}
