# Runbook: matchmaker

System för att schemalägga och organisera padelmatcher - spelare, banor,
återkommande tider, bokningar samt SMS- och Web Push-aviseringar.

| | |
|---|---|
| URL | <https://matchmaker.simonbrundin.com> |
| Namespace | `matchmaker` |
| Flux-kustomization | `matchmaker` i `flux-system` (källa: `github.com/simonbrundin/matchmaker`) |
| Manifests | `environments/prod` (bas i `environments/common`) |
| CI | `.github/workflows/ci.yaml` |

## Vad tjänsten gör

Nuxt-appen kör som deployment `matchmaker` (2 replikor) på port 3000 med health
på `/api/health`. Service `matchmaker-service:80` bakom HTTPRoute `app` via
`simons-gateway` i namespace `envoy`. Inloggning sker med OIDC mot Zitadel
(SecurityPolicy `matchmaker-oidc`), åtkomst styrs av roller i Zitadel-projektet
`matchmaker` (rollen `viewer` är tilldelad `simonbrundin`).

Appen skickar aviseringar via Web Push och en egen SMS-gateway. Externa
bokningssystem (Court22, Matchi) integreras i `src/nuxt/server/lib/booking-systems.ts`.

Deploymenten har `nodeSelector: kubernetes.io/arch: arm64` eftersom CI bygger
en arm64-image - en podd på `worker-9` (amd64) ger `no match for platform`.

## Deploy

Push till `main` triggar `.github/workflows/ci.yaml` som bygger och publicerar
`ghcr.io/simonbrundin/matchmaker` (linux/arm64) och sedan committar ny image-tagg
i `environments/prod/kustomization.yaml` (`images[].newTag`) till `main`. Flux
deployar ändringen.

```bash
flux get kustomization matchmaker --context admin@cluster1
kubectl --context admin@cluster1 -n matchmaker get deploy,pods
kubectl --context admin@cluster1 -n matchmaker logs deploy/matchmaker --tail=100
```

Efter manuell manifeständring:

```bash
flux reconcile kustomization matchmaker --with-source --context admin@cluster1
```

Flux-kustomizationen beror på `bootstrap` eftersom den behöver CRD:er från
CloudNativePG, Atlas Operator och Gateway API.

## Notiser (Web Push)

Admin får push-notiser i webbläsaren (Web Push med VAPID + service worker
`public/sw.js`) i stället för Telegram. Prenumerationerna sparas i tabellen
`push_subscriptions` (AtlasSchema), en rad per enhet. Slå på/av per enhet och
skicka testnotis under `/admin/notiser`; på iPhone krävs att appen ligger på
hemskärmen (iOS 16.4+). Nycklarna ligger i secret `matchmaker-app-env` som
`NUXT_PUSH_VAPID_PUBLIC_KEY`, `NUXT_PUSH_VAPID_PRIVATE_KEY` och
`NUXT_PUSH_VAPID_SUBJECT`. Den publika nyckeln ges ut via
`GET /api/admin/push/status`.

## Rollback

Rulla tillbaka image-taggen i `environments/prod/kustomization.yaml` (eller
`git revert` av bot-committen) och merga till `main`. Flux applicerar den
föregående taggen och rullar deploymenten.

## Databas och backup

- CloudNativePG-kluster `matchmaker-db` i namespace `matchmaker`, 1 instans,
  `storageClass: cnpg`, 2 Gi. Databas/ägare `matchmaker`.
- Anslutningssträng: secret `matchmaker-db-app` (CNPG skapar den, nyckeln `uri`);
  appen läser `DATABASE_URL` därifrån.
- Schema och data: `environments/prod/db/schema.sql` appliceras av AtlasSchema;
  `triggers.sql` och `seeds.sql` ingår i `matchmaker-db-schema`. Seed-jobbet
  `db-seeds` kör SQL:en som Job.
- Backup: `ObjectStore` `matchmaker-db-backups` -> `s3://plan-backups/matchmaker-db`
  (R2, 30 dagar). `ScheduledBackup` `matchmaker-db-daily` 02:45
  (`"0 45 2 * * *"`), WAL arkiveras kontinuerligt. Nycklarna ligger i secret
  `matchmaker-db-backup`.
- Återställning: se `infrastructure/docs/backup-och-aterstallning.md`.

```bash
kubectl --context admin@cluster1 -n matchmaker get clusters.postgresql.cnpg.io
kubectl --context admin@cluster1 -n matchmaker get jobs
kubectl --context admin@cluster1 -n matchmaker get objectstores,scheduledbackups
```

## Hemligheter

SOPS-krypterade filer i `environments/prod/secrets/` (Flux dekrypterar med
`sops-age`). Klartext ligger i 1Password.

| Secret | Innehåll (namn) |
|---|---|
| `ghcr-secret` | image-pull-credentials till GHCR |
| `oidc` | Zitadel-klientens client-id/hemlighet (secret `matchmaker-oidc-client`) |
| `db-backup` | `ACCESS_KEY_ID`, `ACCESS_SECRET_KEY` för R2 |
| `app-env` | SMS-gateway- och Web Push-inställningar (`NUXT_*`), läses via `envFrom` som `matchmaker-app-env` |

Dekrypt: `sops --decrypt environments/prod/secrets/<fil>.enc.yaml`.

## Kontantkort och påfyllning (TankaLyca)

Admin-sidan **Kontantkort** (`/admin/cashcard`) visar saldo, kan skicka
saldo-/paketförfrågningar och innehåller nu korts **Fyll på med TankaLyca**:

1. Knapparna öppnar TankaLyca (Swish-betalning): Fast Pris 59 kr (fria samtal &
   SMS, 30 dagar), 4 GB 85 kr, saldo 50 kr (365 dagar) eller alla paket. Betalar
   man med Swish skickar TankaLyca PIN-koden via SMS till Swish-numret.
2. PIN-koden klistras in i appen och `POST /api/admin/cashcard/topup` skickar
   `TOPUP <PIN>` till shortcoden i `cashcard_config` (3535) via SMS-gatewayens
   telefon. Appen skickar sedan en saldokontroll och uppdaterar saldot när
   svaret kommer via `/api/webhook/sms`.

Lyca bytte 1 december SMS-självhjälpskoder (USSD fungerar inte efter 2G/3G-
avstängningen): `BAL` = saldo, `TOPUP <PIN>` = värdekod, `BUNDLE` = paket,
`<Bundle Code>` = aktivera paket, allt till 3535. `cashcard_config.check_command`
är `SALDO` sedan tidigare; byt till `BAL` i inställningarna om saldosvaret
uteblir. Voucher-koden loggas bara maskerad (sista 4 tecken).

### Paketstatus (fria SMS / dagar kvar)

När man köpt ett paket (t.ex. Fast Pris Nationell 59 kr) är kontantsaldot 0 kr –
pengarna ligger i paketet. Admin-sidan visar därför ett **Aktivt paket – fria
SMS**-kort med antal dagar kvar och giltigt t.o.m.-datum:

- Knappen **Hämta paketstatus** anropar `POST /api/admin/cashcard/package`,
  som skickar SMS `Paket` till 3535. När Lycas meny-SMS kommer in
  (`...choose a Bundle from the list...`) svarar webhooken automatiskt `2`
  (National Unlimited) via SMS-gatewayen. Klienten pollar i upp till ~40 s
  eftersom Lycas svar kan ta 10–20 s.
- Lyca svarar t.ex. `Paketnamn: National Unlimited` / `Nationella minuter &
  SMS: Unlimited` / `Giltig till : 20-01-2027 .`. Webhooken parsar svaret
  (`parseLycaPackageStatus`), sparar det i `app_settings` under
  `cashcard_package_status` och skickar en push-notis.
- `GET /api/admin/cashcard/balance` returnerar `package` med `daysRemaining`
  (svensk kalenderdag, inklusive idag). Topup-flödet begär paketstatus
  automatiskt när saldot uppdaterats.
- Gamla 0/1/2-knapparna och kommandot `PAKET 2` är borttagna.

## Felsökning

- **Podd fastnar i Pending / ImagePull:** kontrollera `nodeSelector` (arm64) och
  `kubernetes.io/arch` på noderna; `worker-9` är amd64.
- **`/api/health` failar:** readiness/liveness mot `/api/health` på port 3000.
  Kontrollera DB-anslutningen (`matchmaker-db-app`) och Atlas-jobbet.
- **Saknade scheman eller kopplingar:** `kubectl -n matchmaker get jobs` visar
  `db-seeds`; kör om Atlas-synken via
  `flux reconcile kustomization matchmaker --with-source`.
- **OIDC-loop eller 401:** redirect-URL är
  `https://matchmaker.simonbrundin.com/oauth2/callback`, issuer
  `https://auth.simonbrundin.com`. Kontrollera klienten i Zitadel och secret
  `oidc`.
- **SMS/push uteblir:** kontrollera `matchmaker-app-env` och loggarna;
  SMS-gatewayens uppsättning beskrivs i `docs/sms-gateway-setup.md`.
  Push-notiser kräver att minst en enhet slagit på notiser under
  `/admin/notiser` (på iPhone: appen på hemskärmen, iOS 16.4+) samt
  `NUXT_PUSH_VAPID_PUBLIC_KEY`, `NUXT_PUSH_VAPID_PRIVATE_KEY` och
  `NUXT_PUSH_VAPID_SUBJECT` i `matchmaker-app-env`. Testa via
  `/api/admin/push/status` och `POST /api/admin/push/test`.
- **Inkommande SMS når inte appen:** `/api/webhook/sms` har en egen publik
  HTTPRoute (`app-webhook` i `environments/prod/httproute-webhook.yaml`) utan
  OIDC – SecurityPolicy `matchmaker-oidc` gäller bara HTTPRoute `app`. Kolla att
  webhooken är registrerad hos leverantören (`GET /3rdparty/v1/webhooks`).
- **"Kolla saldo" ger inget nytt saldo / SMS fastnar som Pending:** SMS-gateway-
  telefonen (HUAWEI/FIG-LX1) måste ha en levande SSE-anslutning. `state: Active`
  och gammal `lastSeen` betyder inte offline – `lastSeen` uppdateras bara när
  enheten hanterar SMS. Appen räknar som offline först när ett SMS legat kvar
  som `Pending` längre än 15 s och visar då en varning på Kontantkort-sidan.
  Öppna SMS Gateway-appen på telefonen (Cloud Server, SSE Only + Online) så
  skickas köade SMS (inkl. `TOPUP <PIN>` och `SALDO`). Kolla statusen med
  `GET /api/admin/sms/status` (innehåller `pendingMessages`, `gatewayOnline`,
  `oldestPendingAt`, `device.state`, `device.lastSeen`). Lycas nya SMS-koder är
  `BAL` (saldo), `TOPUP <PIN>` (värdekod), `BUNDLE` och `<Bundle Code>` till
  3535; om `SALDO` inte ger svar kan kommandot bytas till `BAL` i
  inställningarna.

## Eskalering

Ägare: `simonbrundin`. Tier: 2. Se tjänstens sida i katalogen för status och
beroenden.
