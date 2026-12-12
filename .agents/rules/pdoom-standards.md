---
description: Projectstandaarden, SyntraPXL-huisstijl, wiskundige invarianten en stackregels voor p-doom.be.
---

# p-doom.be Projectstandaarden & Werkafspraken

## 1. Techstack & Repo-structuur

- **Runtime & Backend**: Node.js 24 ESM (via `{"type": "module"}` in `src/package.json` en `tests/package.json`, zodat het CommonJS-cursistenarchief in `jeroen/` en `wesleyVaes/` rechtstreeks blijft werken), Express, en ingebouwde `node:sqlite` (`DatabaseSync`) met `PRAGMA journal_mode = WAL;` en `PRAGMA foreign_keys = ON;`.
- **Zoekengine**: SQLite `FTS5` virtuele tabel (`events_fts`) als primaire offline-first full-text zoeklaag, met optionele uitbreiding naar Meilisearch via `MEILISEARCH_URL` en `MEILISEARCH_API_KEY`.
- **Frontend & Visualisatie**: Vite (`dist/` output), Three.js en Chart.js.
- **Offline-first & LLM-upgrade**: De volledige applicatie, seeded databank, simulator en Bayesiaanse stem-engine werken volledig lokaal zonder externe API-sleutels. Zodra `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` of `MEILISEARCH_URL` zijn geconfigureerd, schakelt de pipeline over naar live LLM-classificatie en externe zoekindexering binnen het ingestelde dagbudget (`DAILY_LLM_BUDGET_USD`).
- **Cursistenarchief intact laten**: De oorspronkelijke cursistenmappen `wesleyVaes/`, `jeroen/` en `massimoDeNittis/` zijn referentie-archieven en mogen **nooit** gewijzigd of verwijderd worden. Nieuwe productiecode leeft onder `src/` en testen onder `tests/`.
- **Geen rommelbestanden committen**: Commit nooit `.DS_Store`, `node_modules/`, `dist/`, `.env` of `data/*.sqlite*`.

## 2. SyntraPXL Huisstijl & Copywriting

- **Strict SyntraPXL-kleurenpalet (geen paars)**: Gebruik uitsluitend kleuren uit het SyntraPXL-palet:
  - Oppervlakken & donkere blokken: `#FFFFFF`, `#F6F6F6`, `#E9EBEE`, `#22262D`, `#1A1D22`
  - Merkaccenten & risico: `#FF3521` (Signaalrood, `p(doom)`), `#920000` (Karmozijn), `#FF6253` (Hover koraal)
  - Scenario-kleuren: `#009B48` (Groen, Menselijke Regie), `#FBBA00` (Amber, `p(zoo)`), `#4E5460` (Antraciet, De Mierenhoop), `#FF3521` (Signaalrood, `p(doom)`)
  - Gebruik **nooit** paarse kleurcodes in UI, CSS, grafieken of thema-accenten.
- **Geen em dashes (`U+2014`)**: Gebruik nooit het em-dash teken (`U+2014`) in code, commentaar, documentatie, regels of UI-teksten. Gebruik `-`, `:` of `·`.
- **Taal & Opleidingsvermelding**: Alle publieke teksten, meldingen en domeinlabels zijn in verzorgd Vlaams/Nederlands geschreven en vermelden het initiatief van de cursisten van de opleiding **SyntraPXL Full stack & AI automation developer**.

## 3. Wiskundige Invarianten

- **Tijdshorizon & Baseline**:
  - `H = 10` jaar (`2026-2036`), baseline overlevingskans `P_0(regie) = 0.35`, verliesaandelen `zoo: 22/65`, `mier: 18/65`, `doom: 25/65`.
  - Baseline bij `z = { gov: 0, zoo: 0, mier: 0, doom: 0 }`: `35.0%` Regie, `22.0%` `p(zoo)`, `18.0%` Mierenhoop, `25.0%` `p(doom)`, `T50 = 6.60` jaar en governance-status **ORANJE**.
  - Cox-hellingen: `betaK = 0.25`, `betaG = 0.20`, prior-gewicht `priorN0 = 50`.
- **Kolmogorov-som**: De som van de 4 scenario-kansen (`regie + zoo + mier + doom`) moet voor elke driver-vector en na elke Bayes-update exact `1.0` zijn (binnen `+-1e-9`).
- **Exacte 90% Beta-geloofwaardigheidsintervallen**: Bereken `[q05, q95]` via de exacte geregulariseerde onvolledige bètafunctie en bisectie (`betaCDF` / `betaQuantile` / `betaInterval90`), nooit met een ruwe normaalbenadering.
- **Twee-lagen driver-aggregatie**:
  - Laag 1: blijvende mijlpalen (`milestones`, `d_*` begrensd).
  - Laag 2: nieuwsgebeurtenissen in een 90-dagenvenster met halfwaardetijd 30 dagen, `sigmaMin = 1.5`, totale drivers begrensd op `[-3.5, +3.5]`.
- **3-run LLM-classificatie & 5-tier bronweging**:
  - Elke gebeurtenis krijgt 3 onafhankelijke LLM-runs; de definitieve driver-score is de exacte mediaan.
  - Overeenstemming (`confidence`): `1.00` (3/3 gelijk), `0.67` (2/3 gelijk en max spreiding 1), `0.33` (sterkere spreiding).
  - Vaste 5-tier bronweging (`SOURCE_WEIGHTS`): `official_policy` (`1.0`), `research` (`0.9`), `quality_press` (`0.8`), `newsletter_blog` (`0.5`), `social_media` (`0.2`).

## 4. Verificatie voor elke commit

- Voer voor elke commit de volledige test- en buildcontrole uit:
  - `npm test`
  - `npm run build`
  - Controleer dat de referentietests (`node jeroen/test-engine.js` en `node wesleyVaes/tests/pipeline-api.test.js`) blijven slagen.
- Werk altijd met **atomaire conventionele commits** (1 duidelijke, samenhangende wijziging per commit zoals `chore(rules): ...`, `feat(foundation): ...`, `fix(...)`, `test(...)`).
