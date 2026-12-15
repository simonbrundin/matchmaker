# Matchmaker - Development Notes

## Package Manager

**This project uses `bun` as the package manager.** Do NOT use npm or pnpm.

### Commands

- `bun install` - Install dependencies
- `bun add <package>` - Add a package
- `bun remove <package>` - Remove a package
- `bun run <script>` - Run a script

### Why Bun?

- Faster installation than npm/pnpm
- Native TypeScript support
- SQLite support via better-sqlite3

## Database

This project uses **PostgreSQL** for data storage, not Supabase.

- Dev: postgres i Kind-klustret `dev` (namespace `matchmaker`), schemat
  initieras från `environments/prod/db/schema.sql`
- Prod: CloudNativePG-kluster `matchmaker-db` + AtlasSchema, appen läser
  `DATABASE_URL` ur det CNPG-skapade secretet `matchmaker-db-app`
- Connection via `DATABASE_URL` environment variable

## Development

- Dev körs i det delade Kind-klustret (`~/repos/devenv/dev.sh`):
  `cd environments/dev && tilt up` (eller `simon dev`)
- Appen: http://localhost:3200, postgres port-forwardas på 5432
- Inget docker compose-läge - bara Kubernetes (samma mönster som plan/stk/repo-template)
- Prod: https://matchmaker.simonbrundin.com, push till main -> CI bygger
  arm64-image till ghcr + uppdaterar prod-taggen -> Flux deployar
  (`environments/prod`, Flux-app i infrastructure-repot)

<!-- wiki:start -->
## Kunskaps-wiki

Det här repot delar en gemensam kunskaps-wiki med alla andra repor.
Wikin ligger i `~/wiki` och är en persistent kunskapsgraf som
agenterna underhåller - kunskapen härleds inte om vid varje fråga.

**Fem regler:**

1. **Läs wikin innan du frågar användaren.** Svaret finns ofta redan
   dokumenterat - leta först.
2. **Skriv en not i wikin inbox när något stort händer.** Incident, beslut,
   ny feature eller en icke-obvious bugg.
3. **Lägg in råkällor** du lär dig av med `wikictl source add`.
   De är immutabla och ger spårbarhet.
4. **Håll wikin aktuell.** Ett påstående som en ny källa motsäger ska
   ändras, inte ligga kvar. `wikictl lint` hittar trasiga länkar,
   ödelappar och föråldrad info.
5. **Fila tillbaka värdefulla svar** som sidor, så att de inte försvinner
   i chatthistoriken.

```bash
wikictl search "bigram"                  # sök i hela wikin
wikictl search "fel" --project <repo>    # sök inom ett projekt
wikictl note --title "Rubrik" --tags "bug" --body "Vad som hände och varför."
wikictl page --type concept --title "Rubrik" --body "..."   # skriv en sida
wikictl link --from concepts/a --to concepts/b               # korslänka
wikictl source add --file kalla.md --title "Rubrik"         # råkälla
wikictl ingest                          # flytta inboxen in i grafen
wikictl lint                            # hälsa
```

Anteckningar taggas automatiskt med `projekt:<repo>`.
Schemat för wikin står i `~/wiki/AGENTS.md`.
<!-- wiki:end -->
