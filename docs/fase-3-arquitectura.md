# Fase 3 — Arquitectura

> **Alcance:** diagramas y decisiones de arquitectura de Assets & Funds (A&F) para la v1 (uso personal, solo lectura hacia los proveedores), con los puntos de extensión hacia el multiusuario. Parte de la [fase 1](fase-1-fuentes-de-datos-principales.md) (canales y adaptadores) y la [fase 2](fase-2-datos-secundarios.md) (datos secundarios, Radiografía A&F y criptomonedas).
> **Fecha:** diciembre de 2026. Los diagramas están en Mermaid y se ven directamente en GitHub.

---

## 1. Decisiones de arquitectura

| # | Decisión | Motivo |
|---|---|---|
| 1 | **Monolito modular** en Python (FastAPI) con capas router → service → repository → adapter | Un solo usuario y un solo equipo: no hacen falta microservicios. Las capas permiten separar después si hace falta. |
| 2 | **Planificador dentro del mismo proceso** (APScheduler) para el *snapshot* diario | Evita una cola y un segundo despliegue. Si el multiusuario lo exige, se pasa a ARQ con Redis sin tocar servicios. |
| 3 | **PostgreSQL** con SQLAlchemy 2.0 y Alembic | `NUMERIC` exacto para importes (`Decimal`), JSON para datos crudos del proveedor y el mismo motor en local y en producción. |
| 4 | **Solo lectura hacia los proveedores** (invariante): ningún adaptador puede construir una petición de escritura | Requisito de la v1 y medida de seguridad (fase 1, §7). |
| 5 | **API de datos solo `GET`**; las acciones sobre el propio A&F (subir un fichero, alta de conexión, refresco) van por **CLI** en la v1 (§7) | Mantiene la API de la v1 estrictamente de lectura, como pide el encargo. |
| 6 | **`backend/openapi.json` versionado** como contrato; el frontend genera su cliente y sus esquemas Zod desde él | Un único origen de los tipos para Python y TypeScript. |
| 7 | **Frontend Next.js** (Bun, shadcn/ui, Tailwind, `next-intl`) que solo habla con el backend a través del cliente generado; en la v1 funciona con **datos mock** detrás de la misma interfaz | Permite construir y probar la interfaz antes que el backend. |
| 8 | **Secretos cifrados** (tokens de sesión y de consentimiento, claves de API) y nunca contraseñas cuando el proveedor lo permite | Fase 1, §7. |
| 9 | **Observabilidad con OpenTelemetry** en el backend (logs estructurados, trazas); el frontend no la necesita por ahora | Skill `python-conventions`, §8. |
| 10 | **Documentos generados** desde una única plantilla HTML y CSS con los *tokens* del mock, en castellano o inglés | Fase 2, §7. |

---

## 2. Contexto

Quién usa A&F y con qué sistemas externos habla.

```mermaid
flowchart LR
    user(["Usuario<br/>(titular de las cuentas)"])
    af["Assets & Funds<br/>(A&F)"]

    subgraph banks["Bancos y neobancos"]
        bbva["BBVA · Santander · Abanca<br/>Revolut · MyInvestor · TR (efectivo)"]
    end
    subgraph brokers["Brókers y plataformas"]
        t212["Trading 212<br/>(API oficial)"]
        tr["Trade Republic<br/>(pytr)"]
        mi["MyInvestor<br/>(API privada)"]
    end
    subgraph crypto["Cripto"]
        ex["Exchanges<br/>(ccxt, claves de lectura)"]
        chain["Cadenas<br/>(Etherscan, xpub)"]
    end
    subgraph ref["Datos de referencia"]
        prices["Precios y VL<br/>(EODHD)"]
        fx["Tipos de cambio<br/>(BCE)"]
        comp["Composición de fondos<br/>(EODHD, gestoras)"]
        cg["Precios cripto<br/>(CoinGecko)"]
    end
    agg["Agregador PSD2<br/>(Enable Banking)"]
    files[/"Ficheros exportados<br/>(CSV · XLSX · PDF)"/]

    user -- "consulta (navegador)" --> af
    user -- "descarga y sube" --> files
    files --> af
    af -- "AIS (solo lectura)" --> agg --> banks
    af -- "solo lectura" --> brokers
    af -- "solo lectura" --> crypto
    af -- "solo lectura" --> ref
```

---

## 3. Contenedores

Las piezas que se despliegan y cómo se comunican. En la v1 todo corre en la máquina del usuario (o un servidor propio) con Docker Compose.

```mermaid
flowchart TB
    browser["Navegador"]

    subgraph fe["Frontend · Next.js (Bun)"]
        ui["Pantallas<br/>Resumen · Cartera · Operaciones · Documentos<br/>búsqueda · notificaciones · tema · privacidad · idioma"]
        client["Cliente generado<br/>(desde openapi.json) + Zod"]
        mock["Datos mock<br/>(misma interfaz)"]
        ui --> client
        client -.->|"v1 sin backend"| mock
    end

    subgraph be["Backend · FastAPI (uv)"]
        api["API REST (solo GET)"]
        sched["Planificador<br/>(APScheduler)"]
        cli["CLI de administración<br/>(importar, conectar, refrescar)"]
        core["Servicios · repositorios · adaptadores"]
        api --> core
        sched --> core
        cli --> core
    end

    db[("PostgreSQL")]
    files[("Almacén de ficheros<br/>subidas y documentos")]
    secrets[("Secretos cifrados<br/>llavero del sistema o KMS")]
    otel["Colector OpenTelemetry<br/>(opcional)"]
    ext["Servicios externos<br/>(§2)"]

    browser --> ui
    client -- "HTTPS · JSON" --> api
    core --> db
    core --> files
    core --> secrets
    core -- "solo lectura" --> ext
    be -.->|"OTLP"| otel
```

---

## 4. Componentes del backend

```mermaid
flowchart LR
    subgraph routers["Routers (solo GET)"]
        r1["/summary · /portfolio<br/>/positions · /accounts"]
        r2["/movements · /orders<br/>/withholdings · /realized-gains"]
        r3["/documents · /xray<br/>/connections · /search"]
    end

    subgraph services["Servicios"]
        sync["sync<br/>(snapshot y refresco)"]
        merge["merge<br/>(fusión y deduplicación)"]
        recon["reconciliation<br/>(órdenes ↔ movimientos,<br/>traspasos, pendientes)"]
        gains["gains<br/>(FIFO)"]
        xray["xray<br/>(Radiografía A&F)"]
        val["valuation<br/>(precios y divisas)"]
        imp["import<br/>(ficheros)"]
        docs["documents<br/>(plantilla única)"]
    end

    subgraph repos["Repositorios (SQLAlchemy)"]
        repo["providers · connections · accounts<br/>instruments · positions · snapshots<br/>movements · orders · gains · documents"]
    end

    subgraph adapters["Adaptadores (solo lectura)"]
        reg["Registro de adaptadores<br/>(manifiestos)"]
        a1["official-api<br/>(Trading 212)"]
        a2["psd2<br/>(Enable Banking)"]
        a3["private-api<br/>(pytr, MyInvestor)"]
        a4["exchange-api<br/>(ccxt)"]
        a5["onchain<br/>(Etherscan, xpub)"]
        a6["file-import<br/>(un parser por formato)"]
        a7["referencia<br/>(precios, BCE, composición)"]
    end

    routers --> services
    sync --> reg
    imp --> a6
    val --> a7
    xray --> a7
    reg --> a1 & a2 & a3 & a4 & a5
    services --> repos
```

**Reglas de dependencia**
- Los routers no contienen lógica: validan parámetros y llaman a un servicio.
- Solo los repositorios hablan con la base de datos; solo los adaptadores hablan con el exterior.
- Los adaptadores devuelven **modelos canónicos** (Pydantic) y no conocen la base de datos.
- Cada adaptador declara su `ProviderAdapterManifest` (canal, capacidades, autenticación, formatos de fichero); el registro elige qué adaptadores ejecutar para cada conexión.

---

## 5. Modelo de datos canónico

Entidades principales y sus relaciones (los campos completos están en la fase 1, §8, y en la fase 2, §2 y §7.2).

```mermaid
erDiagram
    PROVIDER ||--o{ CONNECTION : "tiene"
    CONNECTION ||--o{ ACCOUNT : "da acceso a"
    CONNECTION ||--o{ SYNC_RUN : "registra"
    ACCOUNT ||--o{ POSITION : "contiene"
    ACCOUNT ||--o{ CASH_MOVEMENT : "registra"
    ACCOUNT ||--o{ ORDER : "registra"
    INSTRUMENT ||--o{ POSITION : "es"
    INSTRUMENT ||--o{ ORDER : "sobre"
    INSTRUMENT ||--o{ PRICE : "cotiza"
    INSTRUMENT ||--o{ INSTRUMENT_BREAKDOWN : "se compone de"
    ORDER ||--o| CASH_MOVEMENT : "liquida"
    ORDER ||--o{ TAX_WITHHOLDING : "soporta"
    CASH_MOVEMENT ||--o{ TAX_WITHHOLDING : "soporta"
    ORDER ||--o{ REALIZED_GAIN : "realiza"
    SNAPSHOT ||--o{ POSITION : "fija"
    SNAPSHOT ||--o| PORTFOLIO_XRAY : "resume"
    PROVIDER ||--o{ DOCUMENT : "emite"
    IMPORT_FILE ||--o{ CASH_MOVEMENT : "aporta"

    CONNECTION {
        string channel
        string status
        datetime consent_expires_at
        string secret_ref
    }
    POSITION {
        decimal quantity
        decimal avg_cost
        decimal value_eur
        string source
    }
    CASH_MOVEMENT {
        date booking_date
        decimal amount
        string currency
        string kind
        string status
        string external_id
    }
```

**Invariantes**
- Todo dato lleva `source` (proveedor y canal) y, si viene de un fichero, la referencia a `IMPORT_FILE`.
- Importes en `NUMERIC` con su divisa; fechas en UTC.
- `SNAPSHOT` es inmutable: guarda la foto diaria (posiciones, valoración y radiografía) para ver la evolución sin recalcular.

---

## 6. Flujos principales

### 6.1 *Snapshot* diario

```mermaid
sequenceDiagram
    autonumber
    participant S as Planificador
    participant Sy as Servicio sync
    participant R as Registro de adaptadores
    participant A as Adaptador (por conexión)
    participant P as Proveedor
    participant V as Servicios valuation y xray
    participant DB as PostgreSQL

    S->>Sy: ejecutar (00:00 UTC)
    Sy->>DB: conexiones activas
    loop cada conexión
        Sy->>R: adaptadores para la conexión
        R-->>Sy: lista según manifiesto
        Sy->>A: get_cash / get_positions / movimientos
        A->>P: GET (solo lectura, con timeout y reintentos)
        alt respuesta válida
            P-->>A: datos del proveedor
            A-->>Sy: modelos canónicos
            Sy->>DB: fusionar y deduplicar (estado ok)
        else consentimiento o 2FA caducados
            A-->>Sy: ReauthRequired
            Sy->>DB: estado needs-reauth (aviso)
        else formato inesperado o caída
            A-->>Sy: ParseError / ProviderUnavailable
            Sy->>DB: estado degraded o error (ofrece subida manual)
        end
    end
    Sy->>V: valorar en EUR y calcular radiografía
    V->>DB: guardar SNAPSHOT y PORTFOLIO_XRAY
```

### 6.2 Importación manual de un fichero

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant C as CLI de administración
    participant I as Servicio import
    participant F as Parser (proveedor y formato)
    participant M as Servicios merge y reconciliation
    participant DB as PostgreSQL

    U->>C: importar fichero (proveedor, ruta)
    C->>I: fichero
    I->>DB: ¿hash ya importado?
    alt ya importado
        I-->>C: sin cambios (idempotente)
    else nuevo o solapado
        I->>F: parsear
        F-->>I: modelos canónicos + periodo cubierto
        I->>M: fusionar con lo existente
        M->>DB: insertar solo lo nuevo (clave natural)
        I-->>C: resumen (nuevos, duplicados, avisos)
    end
```

### 6.3 Estado de una conexión

```mermaid
stateDiagram-v2
    [*] --> ok: alta y primera lectura correcta
    ok --> needs_reauth: consentimiento PSD2 o sesión caducados
    ok --> degraded: formato cambiado o canal caído (se usa fichero)
    ok --> error: fallo persistente
    needs_reauth --> ok: el usuario renueva el consentimiento o la sesión
    degraded --> ok: el canal vuelve a responder
    degraded --> error: sin datos durante varios días
    error --> ok: corrección y lectura correcta
```

### 6.4 Contrato entre backend y frontend

```mermaid
flowchart LR
    pyd["Esquemas Pydantic<br/>(response_model)"] --> fa["FastAPI<br/>app.openapi()"]
    fa --> spec[["backend/openapi.json<br/>(versionado)"]]
    spec --> gen["orval o @hey-api/openapi-ts"]
    gen --> tsc["Cliente TypeScript + Zod"]
    tsc --> ui["Pantallas Next.js"]
    tsc -.-> mock["Mock con la misma interfaz"]
    spec -.->|"pre-commit: regenerar y comparar"| fa
```

---

## 7. La v1 como «solo lectura»: qué pasa con las escrituras propias

El encargo pide **solo `GET`** en la v1. Hay operaciones que modifican el **estado del propio A&F** (no de los proveedores): subir un fichero, dar de alta una conexión, renovar un consentimiento PSD2 o forzar un refresco.

- **Decisión propuesta para la v1:** la API web queda **estrictamente en `GET`**. Esas operaciones van por una **CLI de administración** (`uv run` + comando) que llama a los mismos servicios. Para un único usuario es suficiente y no abre superficie de escritura en la API.
- **El consentimiento PSD2** necesita una redirección del navegador al banco y una URL de retorno. La CLI abre el enlace del agregador y un **callback `GET`** recoge el código; sigue siendo una lectura desde el punto de vista HTTP.
- **Después de la v1:** cuando la interfaz deba permitir subir ficheros o conectar cuentas, se añaden endpoints de escritura **solo sobre el estado de A&F**, con autenticación. La invariante de solo lectura **hacia los proveedores** no cambia nunca.

---

## 8. Seguridad

```mermaid
flowchart LR
    subgraph trust["Zona de confianza (backend)"]
        core["Servicios y adaptadores"]
        vault[("Secretos cifrados")]
    end
    ext["Proveedores"]
    fe["Frontend"]

    fe -- "HTTPS · sesión del usuario" --> core
    core -- "lee el secreto en memoria<br/>y lo descarta" --> vault
    core -- "solo lectura · timeout · reintentos" --> ext
```

- **Secretos:** cifrados en reposo (llavero del sistema en local, KMS en servidor), envueltos en `SecretStr`, nunca en logs, ficheros versionados ni fixtures. Se guardan tokens, no contraseñas, siempre que el proveedor lo permita.
- **Solo lectura por construcción:** cada adaptador expone una lista blanca de operaciones de lectura; no existe código de escritura hacia los proveedores.
- **Acceso:** en la v1 A&F escucha solo en `localhost` o detrás de una VPN o proxy con autenticación. El multiusuario añadirá autenticación propia y aislamiento de datos por usuario.
- **APIs privadas:** desactivables por proveedor y fuera del multiusuario salvo revisión legal (fase 1, §7).
- **Datos sensibles en el frontend:** el modo privacidad oculta importes en pantalla y en documentos generados.

---

## 9. Despliegue (v1)

```mermaid
flowchart TB
    subgraph host["Máquina del usuario o servidor propio"]
        subgraph compose["Docker Compose"]
            web["frontend<br/>(Next.js, Bun)"]
            api["backend<br/>(FastAPI + planificador)"]
            pg[("postgres")]
            col["otel-collector<br/>(opcional)"]
        end
        vol[("Volúmenes:<br/>datos, ficheros, documentos")]
    end
    web --> api --> pg
    api -.-> col
    pg --- vol
    api --- vol
```

- Un único `docker compose up` levanta todo; las migraciones de Alembic se aplican al arrancar el backend.
- Copias de seguridad: volcado diario de PostgreSQL y de los volúmenes de ficheros, cifradas.

---

## 10. Estructura del repositorio

```text
assets-and-funds/
├── backend/
│   ├── pyproject.toml · uv.lock
│   ├── openapi.json                # contrato versionado
│   ├── alembic/                    # migraciones
│   ├── src/assets_and_funds/
│   │   ├── routers/                # solo GET
│   │   ├── services/               # sync, merge, reconciliation, gains, xray, valuation, import, documents
│   │   ├── repositories/
│   │   ├── models/                 # ORM (SQLAlchemy)
│   │   ├── schemas/                # Pydantic (API y modelos canónicos)
│   │   ├── adapters/
│   │   │   ├── trading212/ · trade_republic/ · myinvestor/ · revolut/ · psd2/ · crypto/ · reference/
│   │   │   └── registry.py         # manifiestos
│   │   ├── documents/              # plantilla única (tokens del mock)
│   │   ├── cli.py                  # administración (importar, conectar, refrescar)
│   │   └── telemetry.py            # OpenTelemetry y formato de log
│   └── tests/                      # unitarios y de contrato (fixtures anonimizadas)
├── frontend/
│   ├── package.json · bun.lock
│   ├── messages/es.json · en.json
│   └── src/ (app/, components/ui/ de shadcn, lib/api/ generado, mocks/)
├── mock/                           # sistema de diseño de referencia
├── docs/
└── docker-compose.yml
```

---

## 11. Evolución hacia el multiusuario

| Aspecto | v1 (personal) | Multiusuario |
|---|---|---|
| PSD2 | Modo restringido de Enable Banking (cuentas propias) | Contrato con el agregador bajo su licencia (fase 1, §7) |
| APIs privadas | Activadas por decisión del titular | Desactivadas por defecto; solo importación y APIs oficiales |
| Usuarios | Uno, sin autenticación propia (acceso local o VPN) | Autenticación, `user_id` en todas las tablas y aislamiento por fila |
| Escrituras propias | CLI | Endpoints autenticados de subida y conexión |
| Planificador | APScheduler en proceso | ARQ con Redis y trabajadores separados |
| Datos de referencia | Licencias de uso personal | Revisar licencias de redistribución (EODHD, gestoras) |

---

## 12. Preguntas abiertas

- [ ] Confirmar la decisión de §7 (CLI en la v1 frente a endpoints de escritura propios).
- [ ] Confirmar PostgreSQL frente a SQLite para la v1 (SQLite simplifica, pero sin `NUMERIC` exacto nativo).
- [ ] Dónde se ejecuta la v1: solo local o servidor propio accesible por VPN.
