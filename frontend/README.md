# Frontend de Assets & Funds

Next.js (App Router) con Bun, shadcn/ui y Tailwind. La v1 es de solo lectura y trabaja con datos mock detrás de la misma interfaz que usará el backend. Plan: [`docs/fase-5-plan-frontend.md`](../docs/fase-5-plan-frontend.md).

```bash
bun install
bun run dev        # http://localhost:3000
bun run test       # Vitest
bun run lint && bun run format:check && bun run typecheck
```

## Estado

Hito 0 (andamiaje) y 3 (cliente generado, fixtures y `ApiClient` con implementación mock) del plan, más la primera pantalla: **Cartera** en `/cartera` (posiciones y cuentas de efectivo). Los saldos de canal `psd2` muestran la hora de su última lectura y un aviso de que pueden diferir del banco.

`bun run generate` regenera `src/lib/api/generated/` desde `../backend/openapi.json`; hay que repetirlo cuando ese fichero cambie.
