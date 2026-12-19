# CompostIQ

Smart-bin composting, traceable batches, QR compost passports and a built-in compost shop for housing societies.

- **Client:** React 18 + Vite + Tailwind + Recharts + Lucide + framer-motion (`client/`)
- **Server:** Node.js + Express + MongoDB (`server/`)
- **Firmware:** ESP32 Arduino sketch (`firmware/compostiq_bin/`)

The Express server serves the API on port **5001**, and also serves the built client (`client/dist`) on the same port. During development Vite serves the client on port **5174** and proxies `/api` to 5001.

---

## Quick start

### 1. Requirements

- Node.js **20 or newer**
- A running **MongoDB** instance (default `mongodb://127.0.0.1:27017/compostiq`)

### 2. Server

```powershell
cd server
npm install
copy .env.example .env   # then edit .env and set a long random JWT_ACCESS_SECRET
npm run seed             # optional: load the seeded demo data (AUTO_SEED=true does this at startup)
npm start                # API + built client on http://localhost:5001
```

Generate a secret for `JWT_ACCESS_SECRET`:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Health check: `GET http://localhost:5001/api/health` returns
`{"ok":true,"service":"compostiq-api","time":"...","demoMode":true}`.

### 3. Client

```powershell
cd client
npm install
npm run dev              # Vite dev server on http://localhost:5174 (proxies /api -> 5001)
```

Or build once and let Express serve it:

```powershell
cd client
npm run build            # outputs client/dist
# open http://localhost:5001
```

There is also a preview server with the same `/api` proxy on port 5174:

```powershell
npm run build
node node_modules/vite/bin/vite.js preview --host 127.0.0.1
```

> **Windows note:** on this build machine, `npm run dev` failed with
> `ERR_DLOPEN_FAILED` — "An Application Control policy has blocked this file"
> for `node_modules/@rollup/rollup-win32-x64-msvc/rollup.win32-x64-msvc.node`.
> That is a local Windows Application Control policy, not an app error. Use the
> built client on port 5001 or the `vite preview` command above; if you need
> HMR, allow that binary in your organisation's policy or reinstall dependencies
> on a machine without the block.

### Seeded demo data

`npm run seed` (or `node src/seed.js --force` to reset) creates two demo societies
(Green Meadows Residency — `GREENMEADOWS`, and Lakeview Heights — `LAKEVIEW`),
households, 4 devices (2 simulated, 2 hardware records), batches, deposits,
readings, listings, orders, reviews and reuse records. Everything created by the
seed is marked `seededDemo` and shown as **Demo data** in the UI.

Reset to pristine demo state at any time:

```powershell
cd server
node src/seed.js --force
```

---

## Environment variables (`server/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode (`production` enables secure cookies by default and stricter caching). |
| `PORT` | `5001` | API / static server port. |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/compostiq` | MongoDB connection string. Tests use `compostiq_test`. |
| `JWT_ACCESS_SECRET` | **required** | Secret for short-lived access tokens. The server fails closed if unset; no hard-coded fallback. |
| `CORS_ORIGINS` | `http://localhost:5174,http://localhost:5001` | Comma-separated browser origins allowed to call the API with cookies. |
| `CLIENT_URL` | `http://localhost:5174` | Base URL used in links (e.g. passport links in notifications). |
| `DEMO_MODE` | `false` (example: `true`) | Enables demo login buttons and demo tooling. **Set `false` in production.** |
| `ENABLE_SIMULATOR` | `false` (example: `true`) | Runs the simulator that feeds readings for simulated demo devices. |
| `AUTO_SEED` | `false` (example: `true`) | Seeds demo data on first startup when the database is empty. |
| `COOKIE_SECURE` | `NODE_ENV === 'production'` | Set `true` only when served over HTTPS. |
| `AUTH_RATE_LIMIT_MAX` | `40` | Rate-limit ceiling for login/register/reset endpoints. |
| `ACCESS_TOKEN_TTL` | `15m` | Access token lifetime. |
| `REFRESH_TOKEN_DAYS` | `7` | Refresh cookie lifetime in days. |
| `SIMULATION_INTERVAL_MS` | `5000` | Simulator tick interval. |
| `AUTO_STIR_INTERVAL_MS` | `60000` | How often the server checks for due automatic stirrings in societies where the Society Administrator has Auto-stir ON. |
| `SEED_DEMO_PASSWORD` | `Demo@1234` | Password for seeded demo accounts. Change it before sharing a demo. |
| `GROQ_API_KEY` | empty (assistant disabled) | Server-side key for the role-based in-app assistant. Leave empty to show the assistant as unavailable. Never commit it. |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Chat model on the OpenAI-compatible Groq endpoint. |
| `GROQ_BASE_URL` | `https://api.groq.com/openai/v1` | Base URL of the OpenAI-compatible chat completions endpoint. |
| `ASSISTANT_RATE_LIMIT_MAX` | `30` | Per-user assistant requests allowed per 10 minutes. |

No ESP32 keys belong in `.env`. Each device gets its own key, shown once on
registration/rotation in **Platform Admin → Network**, and stored only as a
SHA-256 hash server-side.

---

## Demo accounts (`DEMO_MODE=true` only)

Password for all seeded accounts: **`Demo@1234`** (or `SEED_DEMO_PASSWORD`).
Demo login buttons are rendered only while `DEMO_MODE` is on. You can also type
a phone number or demo e-mail on the login form.

| Role | Name | Phone | E-mail |
| --- | --- | --- | --- |
| Resident | Asha Rao (HH-001) | 9876500001 | asha.rao@demo.compostiq.local |
| Resident | Vikram Mehta (HH-002) | 9876500002 | — |
| Resident | Neha Shah (HH-003) | 9876500003 | — |
| Resident | Suresh Iyer (HH-004) | 9876500004 | — |
| Resident | Farida Khan (HH-005) | 9876500005 | — |
| Resident (deactivated) | Deepak Joshi (HH-006) | 9876500006 | — |
| Processing Operator | Rahul Patil (Green Meadows) | 9876500010 | rahul.patil@demo.compostiq.local |
| Society Administrator | Meera Kulkarni (Green Meadows) | 9876500020 | meera.kulkarni@demo.compostiq.local |
| Buyer | Kisan Nursery | 9876500030 | — |
| Buyer | GreenLeaf Landscaping | 9876500031 | — |
| Platform Administrator | CompostIQ Admin | 9876500040 | admin@demo.compostiq.local |
| Operator (Lakeview Heights) | Karan Deshmukh | 9876500011 | — |
| Society Admin (Lakeview Heights) | Anjali Nair | 9876500021 | — |

Accounts shown with “—” have no demo e-mail; sign in with their phone number.

### Roles and tabs

- **Resident** — Home, Deposits, Shop, Dry Waste
- **Processing Operator** — Dashboard, Controls, Deposits, Batches
- **Society Administrator** — Overview, Unit Monitor, Residents, Store and Inventory, Orders
- **Buyer** — Shop, Orders, Profile
- **Platform Administrator** — Overview, Network, Users, Marketplace, System

Role checks and society isolation are enforced on the server for every route,
not only hidden in the UI.

### Role-based assistant (Groq)

Every signed-in role has an "Ask assistant" button in the bottom-right corner
that opens a role-specific helper — Resident, Operator, Society Admin, Buyer or
Platform Admin. The chat request goes to `POST /api/assistant/chat` (auth
required, per-user rate limited, validated with zod). The server builds the
system prompt from the authenticated user's role, society name and (for
residents) household code; the browser cannot supply its own system message.
The provider call is made server-side with `GROQ_API_KEY`, and the key never
reaches the browser.

Guardrails in the prompt: read-only guidance (no actions or actuator control),
role-appropriate tab and button instructions, no invented live numbers or fixed
limits, predictions described as estimates, demo data labelled, no nutrient /
organic / edible-crop claims without a lab report, Fertiliser Control Order
note, and no disclosure of secrets or other users/societies. If
`GROQ_API_KEY` is empty the endpoint returns `503` and the panel shows an
"not configured" notice; provider errors are mapped to friendly `429/502/504`
messages. The model can still make mistakes, so the panel carries a short
disclaimer.

---

## Product behaviour and rules

- **Estimates** (maturity, output, CO₂, waste diverted, share-back) always carry
  an **Estimate** badge, the reason/formula and the input data.
- **Demo data** is labelled wherever shown. No invented testimonials, logos or
  certifications; no unsourced numbers on the landing page.
- **Actuators** (stir, spray) have server-side interlocks (e.g. moisture
  recheck before/after spray, per-run and daily limits, emergency stop refusal)
  and matching firmware interlocks (lid switch, motor timeout, pump flow limit,
  emergency stop).
- **Compost claims** come only from recorded data. No nutrient, organic or
  edible-crop claims are made without an attached lab report. After harvest, the
  Processing Operator can attach a structured lab report from **Batches → Lab
  report**: laboratory name, report number, report/sample dates, optional
  parameters and summary, plus a PDF, PNG or JPEG file (up to 5 MB, content
  checked on the server). Files are stored in MongoDB GridFS (`labReportFiles`
  bucket), so they survive redeploys alongside the data; report metadata and
  parameters are stored on the batch. Reports can be replaced or removed; old
  GridFS files are deleted, and attach, replace and remove each write explicit
  batch events and separate audit actions. The file is downloadable only by
  signed-in staff of that society (never public, GridFS id never exposed). If a
  GridFS file is missing, the server reports the file as unavailable and the
  operator/society UI shows a clear **Report unavailable** state instead of a
  broken link; the download route returns a clear 404. Buyer matching cites the
  report number and laboratory only when a report is attached; otherwise it says
  **Not on record** and makes no claim. Estimates remain estimates even when a
  report is attached.
- **Personal data** is minimal: households are pseudonymous (HH-001 …); the
  passport is public, read-only and contains no personal data.
- **Money and stock**: prices, stock, discounts and order totals are calculated
  on the server, and concurrent order confirmation cannot oversell stock.

### Security summary

- JWT access token kept in client memory (not localStorage); refresh token in an
  httpOnly cookie; CSRF token in a readable cookie sent as `x-csrf-token` on
  refresh/logout; refresh rotation; `tokenVersion` bump on password change /
  reset / deactivation revokes existing sessions.
- Passwords hashed with bcrypt; login/register/reset rate-limited; Helmet
  headers; CORS origin allow-list from env.
- Per-device API keys stored hashed and rotatable; no hard-coded key fallback in
  server or firmware.
- Append-only audit log for login, failed login, role changes, deactivation,
  device commands, inspections, harvest approvals, lab report attach/replace/remove,
  listings, order status and settings changes (exportable as CSV from Platform
  Admin → System).
- **Secrets:** `server/.env` and `firmware/**/secrets.h` are gitignored. If a
  secret or device key is ever committed or shared, rotate it (new
  `JWT_ACCESS_SECRET`, device key rotation from Network, new
  `SEED_DEMO_PASSWORD`); if it is already in git history, rewrite history
  yourself or use `git filter-repo` — this repository was committed fresh with
  no prior history and does not require history cleanup.

---

## Tests

```powershell
cd server
npm test
```

`server/tests/acceptance.test.mjs` runs 21 acceptance tests against the `compostiq_test`
database (MongoDB must be running): demo login and cookies/CSRF, server-side role
and society isolation, registration role restrictions, deposit flow and household
pseudonymity, moisture interlock + spray limits + e-stop, public passport privacy,
concurrent order stock reservation, inspection → harvest → packing →
passport/listing, resident share-back listing approval, device API
keys/readings/deposit sessions/commands, privacy deletion anonymisation, platform
admin user/settings/audit-export checks, automatic stirring (due, blocked with
alert, per-society switch controlled by the Society Administrator while the old
platform-wide setting is rejected), buyer matching from recorded data, reading
source/last-hardware-reading reporting, and lab report validation/upload/replace/
remove (GridFS storage, 5 MB cap, explicit replace audit, unavailable-file state)
with matching citing it only when present.

For a short speaker walkthrough, the requirement-to-tab map and the list of
hardware-only items, see [`DEMO.md`](DEMO.md).

---

## ESP32 firmware (`firmware/compostiq_bin/compostiq_bin.ino`)

Implements the deposit handshake and actuator control for a real bin:

1. Copy `firmware/compostiq_bin/secrets.h.example` → `secrets.h` and fill in
   WiFi, `API_BASE_URL` (e.g. `http://192.168.1.50:5001`), `DEVICE_ID` and the
   per-device `DEVICE_KEY`. `secrets.h` is gitignored; there is no hard-coded
   key fallback.
2. Install Arduino libraries: **ArduinoJson** (v7), **OneWire**,
   **DallasTemperature**, **HX711** (bogde).
3. Confirm the provisional pin map at the top of the sketch against your wiring
   before flashing. The repository had no earlier firmware pin mapping, so the
   defaults are a starting point and can be changed in one place:
   DS18B20 = GPIO 4, moisture ADC = GPIO 34, HX711 DT/SCK = GPIO 32/33,
   motor relay = GPIO 26, pump relay = GPIO 27, lid switch = GPIO 25,
   emergency-stop loop = GPIO 14, optional flow meter = disabled (`-1`).
4. Device API endpoints used (headers `x-device-id`, `x-device-key`):
   - `POST /api/device/heartbeat`
   - `POST /api/device/readings`
   - `GET  /api/device/deposit-session`
   - `POST /api/device/deposits`
   - `GET  /api/device/commands`
   - `POST /api/device/commands/:commandId/ack`
5. Deposit flow: poll for a session → wait for the lid switch to open and close →
   settle load cell → post `{sessionId, weightKg}`. No lid reader is required.
6. Interlocks: motor timeout (`MOTOR_HARD_MAX_MS`), per-run pump cap
   (`MAX_SPRAY_LITRES_PER_RUN`, optional pulse flow meter or time-based flow
   fallback), lid switch stops actuators mid-run, and local + remote emergency
   stop refuses and stops all actuation.

> The firmware sketch has **not** been compiled or flashed in this environment.

---

## What is complete, simulated, or needs hardware

**Complete and exercised in this build**

- Express API, MongoDB models, seeding, acceptance tests (21/21).
- Automatic stirring scheduler (shared interlocks with manual stirring, switched
  on or off per society by the Society Administrator in Unit Monitor or by the
  Platform Administrator when editing a society; alerts with the block reason
  when it cannot run), structured lab-report attachment per harvested batch
  (validated PDF/PNG/JPEG file up to 5 MB stored in MongoDB GridFS + recorded
  parameters, private download, unavailable-file message, audited attach/replace/
  remove) and buyer matching with indicative price from recorded data only,
  citing a lab report only when attached.
- Unmistakable **Live hardware** vs **Simulated** reading badges and per-device
  last hardware reading time in the Operator Dashboard/Controls and Society Unit
  Monitor; demo walkthrough in [`DEMO.md`](DEMO.md).
- React client: landing page, sign-in/register/forgot/reset, demo logins,
  all five role dashboards and tabs, shop/cart/checkout, orders, deposits,
  controls, batches, inspection/harvest/packing, QR passport, society admin,
  platform admin, audit log CSV export, dark/light theme, responsive layout.
- Server-enforced role access, society isolation, CSRF/refresh rotation,
  per-device hashed keys, rate limits, audit trail.
- Built client served from port 5001; Vite preview server on port 5174.

**Simulated (clearly labelled Demo data / Estimate)**

- Seeded demo societies, households, deposits, batches, listings, orders,
  reviews, devices and readings.
- Simulated sensor readings and simulated actuator results for demo devices
  (`ENABLE_SIMULATOR=true`, `DEMO_MODE=true`).
- Maturity, output, CO₂, waste-diverted and share-back numbers are estimates
  with visible reasons and inputs, not measurements.

**Needs hardware to verify**

- Compiling/flashing the ESP32 sketch and confirming pin map, relay polarity,
  lid switch polarity, DS18B20 and moisture calibration, HX711 scale factor and
  tare, and optional flow-meter pulses per litre.
- Real deposit weight capture from the load cell through the deposit handshake.
- Real relay timing for stir and pump, physical emergency-stop loop, and the
  physical interlocks / reservoir / tray hardware described in the spec
  (wet and dry compartments, removable finished-compost tray, motor and pump
  relays with physical interlocks).
- Real sensor ingestion (`POST /api/device/readings`), device commands and
  acknowledgements from a physical unit, and offline/stale-device behaviour on
  real hardware.
- Behaviour of the public passport QR at a printed label's physical scan target
  and any real lab testing.

---

## Known limitations and notes

- **Fertiliser Control Order note:** compost sold or distributed in India may be
  regulated under the Fertiliser (Control) Order, 1985 and applicable state
  rules. Check the current requirements (licensing, labelling, declared
  parameters) before making any nutrient, organic or edible-crop claims or
  selling compost. CompostIQ makes no nutrient/organic claims unless a lab
  report is attached to the batch/listing, and the seeded demo listings are
  demonstration data only.
- **npm audit (re-checked 2026-12-19):** `server/` reports 3 advisories —
  1 high in `zod` and 2 critical via the MongoDB driver pulled by `mongoose` —
  and `client/` reports 2 advisories (1 high, 1 moderate in `react-router` via
  `react-router-dom`). `npm audit fix --dry-run` offers **no non-breaking fix**;
  the only fixes are semver-major upgrades (`mongoose@9`, `zod@4`,
  `react-router-dom@7`), so none were applied without approval. Re-check with
  `npm audit` before production deployment.
- Seeded demo accounts, simulator and demo login buttons are intended for
  demonstration only; set `DEMO_MODE=false`, `ENABLE_SIMULATOR=false` and
  `AUTO_SEED=false` for production, and replace `SEED_DEMO_PASSWORD`.
- The public passport page is read-only and contains no personal data; the
  seeded passport samples are demo batches.
- **AI assistant:** replies come from a third-party LLM (Groq) and may be wrong
  or incomplete. The assistant is read-only, cannot see live readings, totals
  or orders, and refuses actions; it points users to the relevant tab. Set
  `GROQ_API_KEY` only in `server/.env` (or your deployment secret store). If a
  key is ever shared in chat, logs or a ticket, rotate it in the provider
  console. Requests leave the CompostIQ server to the provider with the user's
  name, role, society name, household code, current tab and chat messages —
  nothing else from the database is sent. Rate limit defaults to 30 requests
  per user per 10 minutes.
- The in-app simulator and automatic-stir scheduler each run on an in-process timer
  in the single Express server (`SIMULATION_INTERVAL_MS`, `AUTO_STIR_INTERVAL_MS`);
  for multiple server instances you would need a shared scheduler/lock.
- `client/dist` is build output and is gitignored; run `npm run build` after client changes.
