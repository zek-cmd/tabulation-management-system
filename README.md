# Tabulation System

A web-based live tabulation system for competitions and pageant-style events. Administrators set up the event, judges score contestants live on their phones or tablets, and rankings, breakdowns, and printable score sheets update in real time.

The app runs under the base path **`/tabulation`** (for example, `http://localhost:3000/tabulation`).

---

## What the system does

### Event setup (admin)

- Create and edit events with an institution name, address, venue, date, logo, status (active/inactive), phases, event type, and tie-breaking strategy.
- Phases may be a single phase or multiple phases (for example, preliminary and final).
- Pageant-type events can use gender separation and manual or automatic finalist selection.
- Manage **contestants**, **judges**, and **users** from the admin dashboard and the tabs inside each event.
- Open an event to work in tabs: **Contestants, Judges, Criteria, Scores, Results, Special Awards, Penalty**.

### Criteria and scoring

- Criteria are organized as **main criteria** with **sub-criteria** under each one.
- A main criteria's **weight** is what carries into the result: it decides that piece's share of the final score. Sub-criteria weights cap how many raw points a judge may type into each sub-criteria column.
- If a main criteria has no weight, the sum of its sub-criteria weights is used as its fallback weight.
- The **Add Sub-criteria** button disables itself once the sub-criteria weights reach 100%.
- **Minimum score a judge may give:** an on/off switch beside the percentage input in the Criteria tab. Turning it off hides the input and allows scores down to 0; turning it on restores the floor.
- Judges score on a live sheet, lock/submit a contestant when done, and can be unlocked by the admin.
- When an admin unlocks a contestant, that judge's live sheet shows a toast: *"Admin has unlocked contestant #<number> for editing."*

### Final scores and rankings

The final score is calculated as:

```text
Final score = weighted score + special award points − penalty points
```

- **Weighted score** multiplies each piece's averaged score by its share of the total main-criteria weight.
- **Final Rank** sheet: ranks by final score and shows Special Award and Penalty columns.
- **Rank Per Judge** sheet: ranks by final score, shows each judge's own weighted score (the same number as that judge's raw score sheet) with their placing underneath. It no longer sums judges' places into a "Total Rank."
- **Contestant Rank** sheet: shows the breakdown that ends at Weighted Score.
- Ranks 1–3 are marked with a gold, silver, or bronze **left border** and matching rank text color on screen.

### Penalty tab

- Inside each event, after **Special Awards**, the admin manages penalties manually: a **penalty name** and its **points deduction**, assigned to selected contestants.
- Penalties subtract from the final score. There is no automatic over-time calculation, and contestant forms no longer ask for a performance length.
- Columns that used to say "Time Penalty" now say **Penalty**.

### Special Awards tab

- Optional per-event awards: the admin adds an award and assigns points to winning contestants.
- Special award points are added to the final score and shown on the Final Rank sheet.
- Events that do not use special awards simply leave this tab unused.

### Scores tab tools

- **Per-judge raw score sheets** show a **Weighted Score** column (not a raw total), and Rank follows the weighted score.
- **Reset Selected**: tick one or more judges, then reset all of their scores for the round being viewed.
- **Clear All Scores**: clears every judge's scores for that round from the main section of the tab.
- Both actions ask for confirmation first and name the judges/round involved. Clearing scores does not delete special awards or penalties.
- Unlocking and resetting a submitted contestant refresh the sheets live.

### Judge ↔ admin chat

- Judges tap the round **message button** (bottom-right) on their live scoring sheet to ask the admin a question; the first visit shows the hint *"Any questions? Inquire here."*
- The admin has the same floating message button on the dashboard and inside the opened event.
- The chat looks like Facebook/Messenger chat: bubbles, unread badges, and pop-up behavior. Clicking outside the chat window closes it.
- When a judge sends a message, the admin's badge updates live and the judge's name/number identifies who wrote.
- On the admin side, the judge list is filtered by event and shows **only judges of active events**; judges of inactive events are hidden.
- The admin sees an **online/offline dot** beside each judge's icon (green = online, grey = offline), also shown in the conversation header.
- Messages show **delivered** and **seen** ticks on both sides, with readable colors in light and dark mode.
- The admin can clear the chat log for one judge, for one specific event, or for all active events.
- Chat logs are included in the event SQL backup export/import.

### Print sheets

- Printable pages exist for judge raw score sheets, Final Rank, Rank Per Judge, and Category Rank.
- Print pages **refresh in real time** when data changes — for example institution title, address, venue, logo, judge names in the signature area, criteria, or scores — so an open print preview updates without manually reloading.
- Print pages always keep a light paper theme (black text on white) regardless of the screen's dark mode.
- On screen, the sheet modals (Raw Scores, Rank Per Judge, Contestant Rank, Final Rank) follow the admin theme: dark sheet with white text in dark mode.

### Event backup (import / export)

- Each event card has a **download** button that saves a readable `.sql` backup file containing that event and everything inside it: contestants, judges, criteria and sub-criteria, scores, submissions, special awards, penalties, chat logs, and the logo.
- **Import Backup** (next to *New Event* on the dashboard) reads such a file and restores it as a **new event copy** — it never overwrites the currently running event. The import runs as one transaction, so a bad file leaves the database unchanged.
- This is an export/import of **one event's data**, not a full-database backup. Still keep a separate whole-database backup for disaster recovery.

### Display, mobile, and dark mode

- Main screens — judge selection/entry page, admin dashboard, event page, judge live scoring sheet, and the score-sheet modals — use **90% of the device width**, adapting to phones, tablets, and laptops.
- Layouts are mobile-first: headers stack, cards go full-width, and wide tables scroll sideways instead of squeezing.
- The admin dashboard and event page have a **light/dark toggle** matching the judge sheet's switch. The choice is remembered per browser and kept separate from a judge's choice on the same device.
- Toast notifications appear at the **bottom center** of admin screens so they do not cover the chat button.
- Active-event cards use theme-aware colors with a green accent instead of a glaring fill.

### Performance notes

- Database indexes cover the hot query paths (scores by event/judge/criteria, criteria by event, submissions by event, penalties/awards by event).
- Admin live-refresh hooks share one socket connection, try WebSocket before polling, collapse bursts of change events into one refetch, and only react to changes for their own event.
- Raw-score reads ask for only the requested judge's scores instead of downloading every judge's rows for the event.
- Database query printing is off by default; set `PRISMA_LOG=1` to turn it back on for debugging.
- For event day, use the production build (`npm run build`, then `npm start`) so pages do not recompile on first open.

---

## System requirements

- **Node.js** 20 LTS or newer recommended (this workspace was verified with Node `v24.19.0` and npm `11.17.0`)
- **MySQL 8.0** or newer (Laragon works well on Windows)
- npm (comes with Node.js)
- PM2 is optional, for keeping the server running in production

## Setup

1. **Clone the repository**

   ```bash
   git clone <repository-url>
   cd tabulation
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Create the database**

   ```sql
   CREATE DATABASE tabulation_db;
   ```

4. **Configure the environment**

   Create a `.env` file in the project root (the production start falls back to `.env` when `.env.production` does not exist):

   ```env
   DATABASE_URL="mysql://username:password@localhost:3306/tabulation_db"
   NEXT_PUBLIC_BASE_PATH="/tabulation"
   NODE_ENV=development
   ```

   Optional: `PRISMA_LOG=1` to print database queries while debugging.

5. **Apply database migrations and generate the Prisma client**

   ```bash
   npx prisma migrate dev
   npx prisma generate
   ```

   On a production server use `npx prisma migrate deploy` instead of `migrate dev`.

6. **Seed the first admin (optional)**

   ```bash
   npm run db:seed
   ```

   Default seeded admin: username `admin`, password `admin123`. **Change this password immediately after first login.**

## Running the app

### Development

```bash
npm run dev
```

- App: `http://localhost:3000/tabulation`
- On your network (for judges' phones): the server prints addresses such as `http://192.168.x.x:3000/tabulation`

> During development, the tabs inside an event are the main working area: **Contestants, Judges, Criteria, Scores, Results, Special Awards, Penalty**.

### Production (recommended on event day)

Build once, then serve the finished result — no recompiling while judges are scoring:

```bash
npm run build   # a few minutes; rerun only after code changes
npm start       # serves the build on port 3000
```

Quiet server output (startup addresses still print; errors still show):

```bash
npm run start:quiet        # quiet production start
npm start -- --quiet       # equivalent
$env:QUIET=1; npm start    # PowerShell equivalent
```

Do not run the dev server and a production server at the same time — they share the same `.next` build folder.

### Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run dev:quiet` | Dev server with less console output |
| `npm run build` | Production build (Turbopack) |
| `npm start` | Serve the production build |
| `npm run start:quiet` | Production build, quiet console |
| `npm run start:dev` | Same as `npm run dev` |
| `npm run lint` | Run ESLint |
| `npm run db:seed` | Seed the initial admin user |

## Everyday workflow

1. Admin signs in and creates the event (name, institution, venue, logo, phases).
2. Admin adds contestants, judges, and criteria (main + sub-criteria, weights, optional minimum-score floor).
3. Judges open the entry page, pick the event and their name, and score live.
4. Admin watches scores arrive, answers judge chats, and unlocks/resets rows when needed.
5. Admin adds penalties and special awards if the event uses them.
6. Admin opens **Results** to check Final Rank, Rank Per Judge, and Contestant Rank sheets, then prints from the print pages.
7. Export an event `.sql` backup from the dashboard before and after the program for safekeeping.

## How it fits together

```mermaid
flowchart TD
    A("Admin creates event, criteria, judges, contestants") --> B("Judges score on live sheets")
    B --> C("Scores saved to MySQL")
    C --> D("Live socket updates admin screens, chat, and print previews")
    D --> E("Weighted score + awards − penalties")
    E --> F("Final Rank, Rank Per Judge, Contestant Rank, print sheets")
    F --> G("Optional: export event as .sql backup")
```

## API overview

All routes live under `/api/`. Main groups:

| Area | Endpoints |
|---|---|
| Events | `GET/POST /api/admin/events`, `GET/PUT/DELETE /api/admin/events/[id]`, `GET /api/admin/events/active`, `GET /api/admin/events/[id]/backup`, `POST /api/admin/events/import` |
| Contestants | `GET/POST /api/admin/contestants`, `GET/PUT/DELETE /api/admin/contestants/[id]` |
| Judges | `GET/POST /api/admin/judges`, `GET/PUT/DELETE /api/admin/judges/[id]` |
| Criteria | `GET/POST /api/admin/criteria`, `GET/PUT/DELETE /api/admin/criteria/[id]`, sub-criteria under `/api/admin/criteria/sub` |
| Scores | `GET/POST /api/score`, `/api/raw-scores`, `/api/category-scores`, submissions under `/api/score/submissions` and `/api/admin/score-submissions` |
| Score tools | `POST /api/admin/reset-scores`, `POST /api/admin/reset-contestant-scores` |
| Awards & penalties | `/api/admin/special-awards`, `/api/admin/penalties` |
| Chat | `/api/chat` (judge side), `/api/admin/chat` (admin side) |
| Admin | `/api/admin/login`, `/api/admin/change-password`, `/api/admin/users`, `/api/admin/logo`, `/api/admin/manual-finalists`, `/api/admin/talent-scores` |

Real-time updates travel over Socket.io (event rooms, judge presence, score changes, chat messages, unlock/reset notices, and print-page refreshes).

## Package versions

Installed versions in this workspace (verified with `npm ls`). `package.json` declares ranges (for example `^6.19.3`); the exact installed build is listed here. A security audit (`npm audit`) reported **0 vulnerabilities** at the time of writing.

### Runtime dependencies

| Package | Installed |
|---|---:|
| next | 15.5.29 |
| react | 19.1.0 |
| react-dom | 19.1.0 |
| @prisma/client | 6.19.3 |
| prisma | 6.19.3 |
| socket.io | 4.8.4 |
| socket.io-client | 4.8.4 |
| @radix-ui/react-alert-dialog | 1.2.4 |
| @radix-ui/react-dialog | 1.3.4 |
| @radix-ui/react-select | 2.4.4 |
| @radix-ui/react-slot | 1.5.3 |
| @radix-ui/react-switch | 1.4.4 |
| @radix-ui/react-tabs | 1.2.4 |
| bcryptjs | 3.0.3 |
| class-variance-authority | 0.7.1 |
| clsx | 2.1.1 |
| dotenv | 17.4.2 |
| lucide-react | 0.544.0 |
| sonner | 2.0.8 |
| tailwind-merge | 3.7.3 |

### Development dependencies

| Package | Installed |
|---|---:|
| typescript | 5.9.3 |
| tailwindcss | 4.3.5 |
| @tailwindcss/postcss | 4.3.5 |
| tw-animate-css | 1.4.0 |
| eslint | 9.39.5 |
| eslint-config-next | 15.5.29 |
| @eslint/eslintrc | 3.3.7 |
| tsx | 4.23.15 |
| @types/node | 20.19.43 |
| @types/react | 19.3.3 |
| @types/react-dom | 19.3.0 |
| @types/bcryptjs | 2.4.6 |

Security overrides are pinned in `package.json` for `postcss` (`^8.5.35`), `effect` (`^3.22.6`), and `deepmerge-ts` (`^8.0.2`) so patched transitive versions are used.

## Troubleshooting

- **"Field doesn't have a default value" during backup import:** update to the latest code — imports now write criteria before scores. If it persists, re-export the backup with the current build.
- **Prisma suggests resetting the database:** do not accept a reset on a live database — it erases all scores. Check `npx prisma migrate status` first; index-only drift can be recorded with a migration instead.
- **Pages feel slow on first open:** you are probably in dev mode. Run `npm run build` once, then `npm start`.
- **Judges cannot reach the server:** use the network address printed at startup (same Wi-Fi/LAN), and allow Node.js through the firewall. Port `3000` must be free.
- **Chat online dot looks wrong:** it follows the judge's live socket connection; a sleeping phone or dropped network shows as offline.
- **Database connection errors:** confirm MySQL/Laragon is running, `DATABASE_URL` in `.env` is correct, and migrations have been applied.
- **Too much server output:** start with `npm run start:quiet`.

## Notes

- The `pageant_old/` directory, if present, is an older reference version — do not modify or deploy it.
- Keep a whole-database backup in addition to per-event `.sql` exports.
- License: not specified in this repository yet.
