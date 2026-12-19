# CompostIQ demo guide

This guide maps the problem-statement requirements to the running app, and separates what is **working software**, what is **simulated demo data**, and what is **hardware-only** (not physically built or verified in this repository).

The pilot scope is **one smart bin in one society**. Where the demo uses seeded or simulated readings/deposits, the UI labels them **Demo data** or **Simulated**. Readings posted by a physical ESP32 are labelled **Live hardware**. Predictions always carry an **Estimate** badge with the reason and data used.

---

## 1. Requirement → role/tab → reality

| Requirement | Where to see it (role → tab) | Status in this build |
| --- | --- | --- |
| Smart wet-waste bin with load cell, temperature and moisture sensing | Processing Operator → Dashboard / Controls; Society Admin → Unit Monitor | **Simulated / Live hardware** — server ingests readings; ESP32 sketch exists but is unflashed and uncalibrated. Seeded devices are simulated; a real unit is labelled **Live hardware**. |
| Physical wet and dry waste compartments | Not in the software UI | **Hardware-only** — not built in this repository. |
| Removable finished-compost collection tray | Not in the software UI | **Hardware-only** — not built in this repository. |
| Removing plastic, glass and metal at the bin | Resident → Deposits / segregation tips; Processing Operator → Deposits (contamination flag) | **Software-recorded / Hardware-only physical removal** — the app records contamination flags and segregation guidance; no automatic physical sorting or bin-level rejection mechanism is built. |
| Automatic stirring at the set interval | Society Admin → Unit Monitor (per-society Auto-stir ON/OFF switch); Platform Admin → Network → Edit society (same switch); Processing Operator → Controls / Dashboard (status and countdown) | **Working in software** — `startAutoStir` runs in-process and only checks societies whose switch is ON; simulated units stir in simulation, hardware units receive a queued `stir` command. ESP32 firmware interlocks are unverified on real hardware. |
| Manual stirring with safety limits | Processing Operator → Controls → Stir the pile | **Working in software** — daily limit, motor run timeout, e-stop, online/fault/pending-command checks; simulated result for simulated units, queued command for hardware. |
| Controlled spraying only when dry + moisture recheck | Processing Operator → Controls → Controlled spray | **Working in software** — blocked when moisture ≥ dry threshold, per-run and daily caps, rechecks moisture after simulation or on the next hardware reading; firmware pump cap is unverified on hardware. |
| Deposit tracking per household with pseudonymity | Resident → Home / Deposits; Processing Operator → Deposits | **Working in software** — household IDs are pseudonymous (`HH-001` …); weights are measured in demo by simulation or device API. |
| Alerts and corrective actions | Processing Operator → Dashboard / Controls | **Working in software** — temperature, moisture, weight anomaly, sensor fault, stirring due/blocked alerts and operator tasks. |
| Maturity, output and CO₂/waste-diverted estimates with reasons | Processing Operator → Dashboard / Batches; Society Admin → Overview | **Working in software** — each value is labelled **Estimate** with reasons and data; these are planning estimates, not measurements. |
| Compost quality, intended use and indicative price | Processing Operator → Batches; Society Admin → Store and Inventory | **Working in software** — derived only from recorded curing days, peak temperature, final moisture, contamination flags and inspection approval. No nutrient/organic/edible-crop claim is made without a lab report. Processing Operator → Batches → **Lab report** can attach a structured lab report after harvest (lab name, report number, dates, reported parameters and summary, plus a PDF/PNG/JPEG file up to 5 MB, content-checked on the server and stored in MongoDB GridFS); none is attached in the seeded demo. |
| Buyer matching and quantity recommendation | Society Admin → Store and Inventory (buyer matches under each batch price) | **Working in software** — indicative estimate from recorded order history, available stock and buyer default-address coordinates when present; missing data (e.g. no lab report, no address coordinates) is stated. A lab report number and lab name are cited only when one is attached to the batch; otherwise it says **Not on record** and makes no claim. |
| Inspection before harvest | Processing Operator → Batches → inspect | **Working in software** — checklist, minimum curing days, sensor readings required; approval/rejection is recorded and audited. |
| Harvest with measured final weight | Processing Operator → Batches → harvest | **Working in software** — requires approved inspection, minimum curing and a final sensor reading. |
| Packing into bags + QR compost passport | Processing Operator → Batches → pack; public `/passport/<token>` page | **Working in software** — bag codes, weights, intended use, QR code and public read-only passport with no personal data. |
| Society store listing / resident share-back listings + admin approval | Society Admin → Store and Inventory / Residents; Resident → Shop; Buyer → Shop | **Working in software** — server-calculated stock and prices, moderation, share-back approval; seeded listings are Demo data. |
| Buyer shop, cart, orders and order lifecycle | Buyer → Shop / Orders; Resident → Shop; Society Admin → Orders | **Working in software** — server-calculated totals and stock reservation; cash on delivery only, no real payment is taken. |
| Society overview, units, inventory, residents, orders | Society Admin → Overview / Unit Monitor / Residents / Store and Inventory / Orders | **Working in software** — read-only monitor with **Live hardware** vs **Simulated** badges and last hardware reading time. |
| Platform admin: societies, devices/keys, users, marketplace moderation, thresholds, audit | Platform Admin → Overview / Network / Users / Marketplace / System | **Working in software** — thresholds, actuator limits, per-society auto-stir when editing a society, device key rotation, CSV audit export. |
| Role-based access and society isolation | Every role → its own tabs; server middleware | **Working in software** — enforced on the server, not only hidden in the UI. |
| In-app role assistant | All roles → "Ask assistant" button | **Working software when `GROQ_API_KEY` is set** — read-only guidance; disabled with a clear notice when unset or mock-tested. |
| ESP32 firmware | `firmware/compostiq_bin/compostiq_bin.ino` | **Hardware-only / unverified** — sketch provided, not compiled, flashed or calibrated here. |

---

## 2. Environment needed for the demo

In `server/.env` (copy from `.env.example`, never commit real secrets):

| Variable | Demo value | Meaning |
| --- | --- | --- |
| `DEMO_MODE` | `true` | Shows demo login buttons and demo accounts. Set `false` in production. |
| `ENABLE_SIMULATOR` | `true` | Feeds simulated sensor readings for simulated devices every `SIMULATION_INTERVAL_MS` (default 5000 ms). |
| `AUTO_SEED` | `true` | Seeds demo societies, users, devices, batches, listings and orders when empty. Set `false` in production. |
| `AUTO_STIR_INTERVAL_MS` | `60000` | How often the automatic stirring scheduler checks due batches. Default 60000 ms. |
| `JWT_ACCESS_SECRET` | long random value | Required; generate locally and keep private. |
| `GROQ_API_KEY` | empty or your own key | Optional assistant. Never commit or print it. |

For production set `DEMO_MODE=false`, `ENABLE_SIMULATOR=false`, `AUTO_SEED=false`, change `SEED_DEMO_PASSWORD`, and use HTTPS with `COOKIE_SECURE=true`.

Demo accounts use password **`Demo@1234`** (or `SEED_DEMO_PASSWORD`). Main accounts: Resident Asha Rao, Processing Operator Rahul Patil, Society Administrator Meera Kulkarni, Buyer Kisan Nursery, Platform Administrator CompostIQ Admin. Demo login buttons only appear while `DEMO_MODE=true`.

---

## 3. Short exact demo steps

1. **Start** the server (`cd server; npm start`) and open `http://localhost:5001` (or the preview URL). Go to **Login** and confirm the five demo-role buttons are visible.
2. **Platform Administrator** → **System → Thresholds & limits**: show the stirring interval, per-run/daily spray and stir limits. (Automatic stirring itself is a per-society switch owned by each Society Administrator, shown in step 9.)
3. **Processing Operator** → **Dashboard**: pick a unit. Point out **Simulated** or **Live hardware** on every gauge, the last hardware reading time, the Estimate cards with reasons/data, the society's Auto-stir ON/OFF status and next auto-stir countdown.
4. **Processing Operator** → **Controls**: show the stir limits and the society Auto-stir status. Click **Stir now** and confirm the simulated stir or queued hardware command is recorded in the batch log and audit trail.
5. **Spray with moisture recheck**: on **Controls**, if moisture is below the dry threshold, open **Spray water…**, keep within the recommended litres and submit. Show the before → after moisture and the improved/not-improved verdict. If moisture is at/above the threshold, show that spraying is blocked.
6. **Resident** (Asha Rao) → **Deposits**: start a deposit session on a simulated unit and log a simulated weight (or let the device API post a measured weight). Confirm the household appears only as a pseudonymous code and the weight is pending operator verification.
7. **Processing Operator** → **Deposits**: verify the pending deposit or flag contamination with a reason. Then open **Batches**: show the inspection checklist, approve the batch at **Ready for Harvest**, record the measured **harvest** weight, and **pack** bags to generate QR labels. On a harvested batch, open the **Lab report** card: with no report it states that no nutrient, organic or edible-crop claim is made. Optionally attach a sample lab report (any small demo PDF/PNG/JPEG, labelled as test/demo data), then check **Store and Inventory → Buyer matches** cites its report number and lab name; remove it to return to **Not on record**. Uploaded files are downloadable only by signed-in staff of that society; if a stored file is missing, the card shows **Report unavailable** instead of a broken download link.
8. **Passport QR**: open a packed bag's passport link (or scan the QR code shown after packing). Confirm the public page is read-only and has no personal data.
9. **Society Administrator** → **Store and Inventory**: show the harvested batch, indicative price with **Estimate**, and **Buyer matches** with reasons and data used. Create or publish a store listing for stock.
10. **Buyer** (Kisan Nursery) → **Shop**: add the listing to cart and place an order (cash on delivery; no real payment). Then show **Orders** for the order lifecycle. **Society Administrator** → **Orders** can confirm/dispatch/deliver and show stock is reserved/sold server-side.
11. **Society Administrator** → **Unit Monitor**: show the per-society **Automatic stirring** switch (ON by default; switch OFF then ON and confirm the badge/state updates). Then open **Overview**: show KPIs, impact estimates with reasons, **Live hardware** vs **Simulated** badges on units and charts, and the last hardware reading time.

---

## 4. What could not be verified here

- ESP32 flashing, wiring pin map, DS18B20/moisture calibration, HX711 scale factor/tare, relay polarity, lid switch, flow meter and emergency-stop loop on physical hardware.
- Real physical bin structure: wet/dry compartments, removable finished-compost tray, and manual or automatic removal of plastic/glass/metal at the bin.
- Real relay timing for motor and pump, and firmware enforcement of lid-closed and flow limits on a real unit.
- Any lab analysis, nutrient/organic/edible-crop claim, or Fertiliser Control Order compliance for real compost. No lab report is attached in the seeded demo; a demo/test file can be attached through the UI, but that is not a real lab analysis.
- Real payment collection (demo uses cash on delivery only).
- A production multi-instance scheduler (simulator and auto-stir currently run in-process in the single Express server).
