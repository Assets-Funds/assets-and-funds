window.fmtEUR = function (n, d) { return n.toLocaleString('es-ES', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }) + ' €'; };
window.DATA = (function () {
  var seed = 7; function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
  var series = []; var v = 2400000;
  for (var i = 0; i < 260; i++) { v = v * (1 + (rnd() - 0.46) * 0.012); series.push(v); }
  var scale = 2847315.42 / series[series.length - 1];
  series = series.map(function (x) { return x * scale; });
  return {
    client: { name: 'Elena Marín Soler', first: 'Elena', initials: 'EM', profile: 'Moderado', advisor: 'Javier Ortega' },
    total: 2847315.42, ytd: 6.84, sinceInception: 41.27, cash: 96200.00,
    series: series,
    allocation: [
      { label: 'Renta variable', pct: 38.4, color: 'var(--chart-5)' },
      { label: 'Renta fija', pct: 32.1, color: 'var(--chart-4)' },
      { label: 'Alternativos', pct: 14.6, color: 'var(--chart-3)' },
      { label: 'Inmobiliario', pct: 11.5, color: 'var(--chart-2)' },
      { label: 'Liquidez', pct: 3.4, color: 'var(--chart-1)' },
    ],
    holdings: [
      { isin: 'ES0110407097', name: 'Global Equilibrado FI', cls: 'rv', type: 'Mixto', units: 8412.33, nav: 121.76, value: 1024310.55, ytd: 4.12, risk: 4 },
      { isin: 'LU1681043599', name: 'Renta Fija Europa', cls: 'rf', type: 'Renta fija', units: 6120.0, nav: 121.38, value: 742880.10, ytd: -0.38, risk: 2 },
      { isin: 'IE00B4L5Y983', name: 'Acciones Calidad Global', cls: 'rv', type: 'Renta variable', units: 5104.0, nav: 100.31, value: 512004.00, ytd: 9.71, risk: 5 },
      { isin: 'LU0996182563', name: 'Infraestructuras Europeas', cls: 'alt', type: 'Alternativo', units: 2780.5, nav: 149.52, value: 415740.32, ytd: 3.05, risk: 4 },
      { isin: 'ES0175316001', name: 'Monetario Euro', cls: 'liq', type: 'Liquidez', units: 940.0, nav: 102.34, value: 96200.00, ytd: 2.61, risk: 1 },
      { isin: 'FR0010315770', name: 'Pequeñas Compañías Europa', cls: 'rv', type: 'Renta variable', units: 410.0, nav: 136.65, value: 56180.45, ytd: -2.14, risk: 6 },
    ],
    movements: [
      { id: 1, date: '04 dic 2026', concept: 'Suscripción · Global Equilibrado FI', amount: 25000, status: 'Liquidada' },
      { id: 2, date: '28 nov 2026', concept: 'Cupón · Renta Fija Europa', amount: 3120.40, status: 'Liquidada' },
      { id: 3, date: '21 nov 2026', concept: 'Reembolso · Pequeñas Compañías Europa', amount: -12000, status: 'Liquidada' },
      { id: 4, date: '08 dic 2026', concept: 'Suscripción · Infraestructuras Europeas', amount: 15000, status: 'Pendiente' },
    ],
  };
})();
