# Frontend de Assets & Funds

Next.js (App Router) con Bun, shadcn/ui y Tailwind. La v1 es de solo lectura y trabaja con datos mock detrás de la misma interfaz que usará el backend. Plan: [`docs/fase-5-plan-frontend.md`](../docs/fase-5-plan-frontend.md).

```bash
bun install
bun run dev        # http://localhost:3000
bun run test       # Vitest
bun run lint && bun run format:check && bun run typecheck
```

## Estado

Hitos 0 y 3 del plan, el marco del hito 2 (barra lateral, cabecera, idioma, tema y modo privacidad) y la pantalla **Cartera** (`/cartera`) con filtros, pestañas por clase, búsqueda y orden por URL. Los saldos de canal `psd2` muestran la hora de su última lectura y un aviso de que pueden diferir del banco.

Con el modo privacidad activo el HTML llega sin importes ni cantidades (cookie `privacy`). El idioma va en la cookie `locale` y el tema lo guarda `next-themes`.

`bun run generate` regenera `src/lib/api/generated/` desde `../backend/openapi.json`; hay que repetirlo cuando ese fichero cambie.
