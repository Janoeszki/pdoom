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

## Lokaal draaien
```bash
npm test                 # alle tests
npm run serve:static     # open http://localhost:8080/massimoDeNittis/
npm run serve            # volledige app met API op http://127.0.0.1:3030 (keys in wesleyVaes/.env, zie .env.example)
```
