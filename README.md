# Matchmaker

System för att schemalägga och organisera padelmatcher — hanterar spelare, banor, återkommande tider, bokningar och automatiserade aviseringar via SMS och Web Push.

## Tech Stack

- **Frontend:** Nuxt 4 + Vue 3 + TypeScript
- **UI:** @nuxt/ui (glassmorphism dark theme)
- **Database:** PostgreSQL (via `postgres` driver)
- **Notifications:** Web Push (VAPID + service worker), SMS (eget gateway)
- **Booking systems:** Court22, Matchi
- **Testing:** Cucumber (BDD)
- **Package manager:** bun

## Projektstruktur

```
src/nuxt/
├── app/
│   ├── components/     # Vue-komponenter (grupperade per domän)
│   │   ├── home/      # Startsida-widgets (chart, stats, sales)
│   │   ├── players/    # Spelarhantering (list, select, delete, messages)
│   │   ├── halls/     # Hallhantering (add, edit, delete, availability)
│   │   ├── weekly-times/  # Återkommande tider
│   │   ├── customers/ # Kundhantering
│   │   ├── inbox/     # Inkorg
│   │   └── ...
│   ├── composables/   # Dela Vue-logik (useDashboard, etc.)
│   ├── layouts/       # admin.vue (dark), default.vue (light)
│   ├── pages/        # Sidor (admin/*, index, poster, etc.)
│   ├── types/         # TypeScript-typer (database.ts)
│   └── utils/         # Hjälpfunktioner
├── server/
│   └── lib/           # Server-side bibliotek
│       ├── booking-systems.ts  # Court22 + Matchi integration
│       └── postgres.ts        # DB-anslutning
└── public/            # Statiska assets
environments/
├── dev/               # Tilt-overlay för Kind-klustret (devenv)
├── prod/              # Prod-overlay för cluster1
└── common/            # Delade Kubernetes-config (Dockerfile, entrypoint)
```

## Kom igång

### Förutsättningar

- [bun](https://bun.sh) (package manager)
- Kind-klustret `dev` och registryn på localhost:5000 (devenv, se
  `~/repos/devenv/README.md`)
- Tilt

### Utveckling

Allt körs i Kubernetes (Kind-klustret `dev`, namespace `matchmaker`):

```bash
cd environments/dev
tilt up
```

Appen nås på `http://localhost:3200` (Tilt port-forward). Postgres körs i
klustret och port-forwardas på `localhost:5432`. Databasschemat initieras
från `environments/prod/db/schema.sql` vid första start.

### Produktion

Körs på https://matchmaker.simonbrundin.com i kluster `cluster1` (namespace
`matchmaker`). Push till `main` bygger imagen i GitHub Actions
(`.github/workflows/ci.yaml`), uppdaterar image-taggen i
`environments/prod/kustomization.yaml`, och Flux (registrerad i
`infrastructure/infrastructure-flux/apps/matchmaker/`) deployar.
Databasen är ett CloudNativePG-kluster och schemat appliceras av Atlas
Operator.

### Tester

Cucumber-testerna är API-tester mot en körande server (`TEST_BASE_URL`,
standard `http://localhost:3000`). `package.json` ligger i `src/nuxt`:

```bash
cd src/nuxt
bun run test                        # mot TEST_BASE_URL (default :3000)
bun run test:local                  # mot Tilt-servern på :3200
bun run test:report                 # generera HTML-rapport
```

### Miljövariabler

Kopiera och fyll i:
```bash
cp src/nuxt/.env.example src/nuxt/.env
```

Variabler som behövs:
- `DATABASE_URL` — PostgreSQL-anslutningssträng
- `SMS_GATEWAY_URL`, `SMS_GATEWAY_USERNAME`, `SMS_GATEWAY_PASSWORD` — SMS-gateway
- `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, `PUSH_VAPID_SUBJECT` — Web Push
  (i prod `NUXT_PUSH_VAPID_*` i secret `matchmaker-app-env`; generera med
  `bunx web-push generate-vapid-keys`)
- `AGENTGATEWAY_URL`, `AGENTGATEWAY_MODEL` — klustrets LLM-gateway
  (agentgateway, OpenAI-kompatibel `/v1`); alla AI-anrop går via den,
  leverantörsnycklarna ligger i gatewayen. Prod använder den interna
  servicen `agentgateway-proxy.agentgateway-system:80/v1` (publika
  `agentgateway.simonbrundin.com` är OIDC-skyddad), dev LAN-LoadBalancern.

## Designbeslut

### Två layouter

Appen har två distinkta layouter:
- **`admin.vue`** — Mörk glassmorphism sidebar för admin-arbete
- **`default.vue`** — Ljus, enkel navbar för publikt gränssnitt

### Bokningssystem

Matchmaker stödjer två externa bokningssystem (Court22 och Matchi). Båda kontrolleras via `server/lib/booking-systems.ts` som förenar dem bakom ett gemensamt API. Om en hall inte har något system kopplat skickas SMS ändå (ingen verifiering).

### Spelargenerering

Spelare genereras med ELO-rating och hanteras genom admin-interfacet. ELO används för att para ihop jämnbördiga spelare.

## Scripts

| Kommando | Beskrivning |
|----------|-------------|
| `bun run dev` | Starta dev-server |
| `bun run build` | Bygg för produktion |
| `bun run generate` | Generera statisk site |
| `bun run preview` | Förhandsvisa produktion |
| `bun test` | Kör BDD-tester |

## Licens

Privat projekt.
