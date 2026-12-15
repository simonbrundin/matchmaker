---
title: Cron-jobb
description: Schema och konfiguration av automatiska jobb
---

# Cron-jobb

Schemaläggningen startas av `server/plugins/cron.ts` i produktionsprocessen
(hoppar över i `NODE_ENV=development` och under Nuxt-prerender) och
registreras i `server/lib/scheduler/index.ts` med `node-cron`. Tiderna är
svensk lokaltid (`Europe/Stockholm`).

## Översikt

| Tid | Dagar | Jobb | Fil |
|-----|-------|------|-----|
| 08:00 | alla dagar | Värdinbjudningar (skapar bokning) + spelarinbjudningar (runda 3) | `scheduler/host-confirmations.ts`, `scheduler/player-invites.ts` |
| 12:30 | mån–tor | Spelarinbjudningar (runda 4) | `scheduler/player-invites.ts` |
| 17:00 | mån–tor | Spelarinbjudningar (runda 5) | `scheduler/player-invites.ts` |
| 13:00 | alla dagar | Värdpåminnelser | `scheduler/host-confirmations.ts` |

## Samordning mellan replikor

Prod kör två replikor av appen och varje pod startar cron-planeraren. Varje
jobb tar därför en Postgres advisory lock (`pg_try_advisory_lock`, id
`851236`) i `runJob()` i `server/lib/scheduler/index.ts` så att bara en
replika kör jobbet åt gången. En lokal `isRunning`-flagga förhindrar
dessutom att jobb överlappar inom samma process.

## Värdinbjudningar (08:00)

Hämtar `weekly_times` för dagen `HOST_DAYS_AHEAD` (5) dagar framåt
(`server/lib/config.ts`), skapar bokningen om den inte redan finns och
skickar en förfrågan till värden (spelaren som har veckotiden) om hallen är
bokningsbar.

## Spelarinbjudningar (08:00, 12:30, 17:00)

Skickas för bokningar som värden har bekräftat och som inte är
fullbemannade. `PLAYER_DAYS_AHEAD` är 4 dagar. Rundorna styr hur många
kandidater som kontaktas: runda 3 på morgonen (08:00), runda 4 mitt på dagen
(12:30) och runda 5 på eftermiddagen (17:00). De två senare körs bara
måndag–torsdag.

## Värdpåminnelser (13:00)

Påminner värdar som inte har svarat, för de närmaste 5 dagarna.

## Manuella endpoints

`POST /api/cron/create-bookings` och `POST /api/cron/process-followups` finns
kvar som HTTP-endpoints för manuella körningar, men anropas inte av
schemaläggaren (bokningar skapas numera i värdinflödet).
