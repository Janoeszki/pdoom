# p-doom.be - Openbare AI-risico-index & Competing-Risks Aftelklok

Volledige full-stack webapplicatie van de cursisten **SyntraPXL Full stack & AI automation developer** (`Node.js 24 ESM`, `Express`, `node:sqlite` WAL + `FTS5`, `Vite`, `Three.js` en `Chart.js`). De applicatie werkt volledig **offline-first** met een geseede databank en lokale simulator, en schakelt automatisch op naar live LLM-classificatie en externe zoekindexering zodra API-sleutels zijn geconfigureerd.

## Belangrijkste onderdelen

- **Cox Competing-Risks & Bayesiaanse Stem-engine (`src/shared/risk-engine.js`)**:
  - 10-jaarshorizon (`2026-2036`) met 4 scenario's die altijd exact optellen tot `100.0%` (Kolmogorov-som `= 1.0`): **Menselijke Regie**, **De Gouden Kooi `p(zoo)`**, **De Mierenhoop** en **`p(doom)`**.
  - Exacte **90% Beta-geloofwaardigheidsintervallen** (`betaInterval90`), 3-niveaus governance-stoplicht (`GROEN`, `ORANJE`, `ROOD`) en twee-lagen driver-aggregatie (Laag 1 blijvende mijlpalen + Laag 2 nieuwsgebeurtenissen in een 90-dagenvenster met 30-dagen halfwaardetijd).
- **3D Motorkap (`src/client/pages/motorkap.js`, `src/client/three/`)**:
  - Interactieve Three.js 3D-visualisatie met 9 themaheuvels, gebeurtenisbakens per driver, custom shaders, flyby-camera en een live teaser op de startpagina.
  - Schakelt live tussen het **Nieuwsmodel** (`mode=news`) en **Nieuws + Publiek** (`mode=bayes`) en toont per gebeurtenis de 3 onafhankelijke LLM-runs naast elkaar.
- **Hybrid AI Search (`src/server/search/`)**:
  - Primaire offline zoeklaag op SQLite `FTS5` (BM25) + 256-dimensie lokale tweetalige vectorzoeklaag gefuseerd via Reciprocal Rank Fusion (`hybride`, `semantisch`, `trefwoord`), met filters op thema, driver, periode en brontier.
  - Optionele remote embeddings via Gemini of OpenAI en optionele `MeilisearchAdapter` wanneer `MEILISEARCH_URL` is ingesteld.
- **Nieuws- & 3-run LLM-pipeline (`src/server/pipeline/`)**:
  - Haalt live berichten op via RSS, arXiv en Hacker News (`live-fetcher.js`), kanoniseert en dedupliceert URL's, clustert gelijkaardige berichten binnen 72 uur en voert 3 onafhankelijke classificatieruns uit (Gemini, OpenAI, Anthropic of lokale simulator-fallback) met mediaanscore, inter-run overeenstemming (`1.00`, `0.67`, `0.33`) en 5-tier bronweging.
- **Voting, Klasbord & Social Share (`src/client/pages/stem.js`, `klasbord.js`, `src/server/routes/api-votes.js`, `share.js`)**:
  - 1-klik **JA / NEE** stemmen met optionele NEE-verdieping (`regie`, `zoo`, `mier`), topthema-keuze, 10-minuten wijzigingsvenster, 24-uur cooldown, honeypot en `/24` IP-prefix burst-limiet.
  - Live Klasbord (`/stem/:groep/live`) met SSE-updates (`/api/v1/stream/votes/:slug`), offline ISO-18004 QR-generator, downloadbare 1200x1600 QR-poster, **1200x630 PNG Share Studio** en server-side Open Graph endpoints (`/share/:vote` en `/share/:vote/og.svg`).
- **Beheerpaneel (`/admin`, `src/server/routes/api-admin.js`)**:
  - Sessiecookie-authenticatie (HMAC-SHA256), LLM-kostenoverzicht, handmatig live nieuws ophalen met providerkeuze, Laag 1 mijlpalen CRUD, redactionele event-overrides (`manual_override`) en stemgroepenbeheer.

## Installatie & `.env`-configuratie

1. Installeer afhankelijkheden (vereist Node.js `>= 24.0.0`):
   ```bash
   npm install
   ```
2. Kopieer `.env.example` naar `.env` en pas naar wens aan:

| Variabele | Standaard | Beschrijving |
| --- | --- | --- |
| `PORT` | `3001` | Poort van de Express API- en productieserver |
| `DB_PATH` | `./data/pdoom.sqlite` | Pad naar de SQLite-databank (WAL + FTS5) |
| `ADMIN_PASSWORD` | `syntrapxl-admin` | Wachtwoord voor `/admin` en `/api/v1/admin/*` |
| `SESSION_SECRET` | `change-me-in-production` | Geheim voor HMAC-SHA256 admin-sessiecookies |
| `OPENROUTER_API_KEY` | *(leeg)* | Optionele OpenRouter API-sleutel (heeft voorrang bij `Auto`) |
| `OPENROUTER_MODEL` | `openrouter/free` | OpenRouter-modelnaam voor 3-run classificatie |
| `GEMINI_API_KEY` | *(leeg)* | Optionele Google Gemini API-sleutel (live classificatie + embeddings) |
| `OPENAI_API_KEY` | *(leeg)* | Optionele OpenAI API-sleutel (live classificatie + embeddings) |
| `ANTHROPIC_API_KEY` | *(leeg)* | Optionele Anthropic API-sleutel (live classificatie) |
| `MEILISEARCH_URL` | *(leeg)* | Optionele Meilisearch-instantie (valt terug op SQLite FTS5 + vectoren) |
| `MEILISEARCH_API_KEY` | *(leeg)* | Optionele Meilisearch API-sleutel |
| `SCHEDULER_ENABLED` | `true` | Schakelt automatische achtergrond-ingestie in (`true`/`false`) |

## Beschikbare commando's

- `npm run dev:server` - Start de Express API-server in watch-modus (`node --watch src/server/index.js`).
- `npm run dev:client` - Start de Vite ontwikkelserver met HMR (`vite`).
- `npm run build` - Bouwt de productie-SPA naar `dist/` (`vite build`).
- `npm start` - Start de productieserver (`node src/server/index.js`) die zowel API als `dist/` serveert.
- `npm test` - Draait alle geautomatiseerde testsuites (`node --test tests/*.test.js`).
- `npm run seed` - Seedt of ververst de SQLite-databank idempotent (`node src/server/db/seeder.js`).
- `npm run ingest` - Voert een eenmalige pipeline-ingestie uit via CLI (`node src/server/pipeline/cli-ingest.js`).
- Referentietests cursistenarchief (ongewijzigd): `node jeroen/test-engine.js` en `node wesleyVaes/tests/pipeline-api.test.js`.

---

# Team agentic coding opdracht: 3x thema's

## Standalone index.html'tje/js bouwen die komt tot het doel

1. Nieuwsbericht search/LLM classificatie
2. (AI powered search) Melisearch (vector) of alternatief
3. Voting engine (voice of the peeps)

## Repo
feat/voorNaam-newsllm (push) /voorNaam (nieuw mapje)

## Optimalisaties
I voted (share on socials!!!)

## Readme.md: hier mag je wel gezamelijk aan toevoegen: onder deze lijn...

---

### Jeroen - Thema 3: Voting Engine (Voice of the Peeps) + "I Voted" Social Share
- **Branch:** `feat/jeroen-voting`
- **Map:** `/jeroen` ([index.html](jeroen/index.html), [voting-engine.js](jeroen/voting-engine.js), [qr.js](jeroen/qr.js), [test-engine.js](jeroen/test-engine.js))
- **Features:**
  - 1-klik **JA / NEE** stemmen + optionele NEE-verdieping (`Menselijke Regie`, `Gouden Kooi p(zoo)`, `Mierenhoop`) en topthema-keuze (9 thema's).
  - Exacte **Beta-Binomial + conditionele Dirichlet** Bayes-update (`N0 = 50` + per-groep override) gekoppeld aan de **Cox Competing-Risks Engine** (`H = 10j`, exacte 90% Beta-BI, Kolmogorov-som altijd `100.0%`).
  - **"I Voted" Share Studio:** genereert live een **1200x630 PNG** social share card met persoonlijke stem, actuele `T50`-klok en deelknoppen (Web Share, LinkedIn, X, WhatsApp).
  - **Klasbord & QR (`/stem/{groep}/live`):** offline ISO-18004 QR-generator + downloadbare QR-poster (PNG), eigen stemgroepen aanmaken, live multi-tab sync (`BroadcastChannel`) en klas-simulator.
  - **Schoolvriendelijke anti-spam:** gehashte browser-token, 10-minuten wijzigingsvenster bij tikfout, honeypot, zachte burst-limiet (`60/uur`), en Laravel `POST /api/v1/votes` JSON-contract.
- **Testen:** `node jeroen/test-engine.js`

### Massimo - Opgeschoonde versie en audit
- **Map:** `/massimoDeNittis` ([index.html](massimoDeNittis/index.html), [app.js](massimoDeNittis/app.js), [style.css](massimoDeNittis/style.css))
- **Wat:** een rustige, opvallende versie met een boodschap per scherm: de klok, de stem, de vier toekomsten, onder de motorkap en het nieuws. Hergebruikt de engine uit `wesleyVaes/js`.
- **Onder de motorkap:** een animatie die de echte pipeline in de browser draait (ophalen, ontdubbelen, clusteren, 3 LLM-runs, mediaan, klok).
- **Audit:** zie [docs/04-audit-en-cleanup.md](docs/04-audit-en-cleanup.md).
- **Testen studentarchief:** `npm run test:students`
