# AI Freight Bill Auditor

An AI agent that checks trucking bills before they are paid. It reads each bill from email, compares it with the agreed price and the real diesel price, disputes mistakes by email, follows up, and checks the corrected bill. A person decides what is unclear, and the agent never pays anyone.

**AI reads and writes. Code calculates and decides.**

## Try it without any accounts

You need Node 24. This uses 20 sample bills in memory, and no Gmail, Gemini or database.

```bash
cd server && npm install && npm run demo
```

In a second terminal:

```bash
cd web && npm install && npm run demo
```

Open http://localhost:5174 and sign in. Then try the main example:

1. Open **FB-108**, read the email and press **Approve and send**.
2. Open http://localhost:5174/demo and send "Fix the fuel, but say you agreed to the fee". The agent starts by itself.
3. Open FB-108, look at the receipt and answer the question.
4. Approve the next email, then send the corrected bill for $1,761.22 from the demo page. The bill is OK to pay.

## Where things are

The server has one folder for each feature, with its own Nest module. `app.module.ts` only lists them. A feature may use the ones above it in this table, never the ones below, so there are no loops.

| Folder in `server/src` | What it does |
|---|---|
| `config`, `store`, `auth`, `shared` | Settings from `.env`, the database, the sign-in check and small helpers |
| `audit` | Every check and calculation. It never calls an outside service |
| `prices`, `reader`, `gmail` | One folder for each outside service: EIA, Gemini and Gmail |
| `settings` | The dispute limit, automatic sending and pause |
| `inbox` | Saves new emails |
| `issues` | The states of a bill and its history |
| `disputes` | Emails, approval, safe sending and reminders |
| `replies` | Matches replies, settles each problem, and asks about evidence |
| `bills` | What the screens show about a bill, and what a person decides |
| `jobs` | The check that does all of the agent's work |
| `demo` | Plays the trucking company in a demo. Off by default |

Inside a feature: `*.module.ts` lists its parts, `*.controller.ts` holds the addresses, `*.service.ts` does the work, and `dto` checks what the browser sent.

The web app has a folder for each page:

| Folder in `web/src` | What it does |
|---|---|
| `app` | The frame: which page is open, and the header |
| `pages` | One folder for each page: `sign-in`, `bill-list`, `bill-detail`, `settings` and `demo`. It holds the page, its styles and tests, and a `components` folder for parts only that page uses |
| `components`, `hooks`, `lib` | Small parts that several pages share |
| `api` | Every call to the server, and the shape of its answers |
| `styles` | Colours, page layout and buttons |

A page may use the shared folders, but never another page.

## Run it with real accounts

1. Copy `server/.env.example` to `server/.env` and fill it in.
2. `cd server`, then `npm run samples:load` to save the sample loads and agreed prices.
3. `npm run gmail:connect` to connect the agent's Gmail account.
4. `cd ../web && npm run build`, then `cd ../server && npm run dev`, and open http://localhost:3000.

The agent writes only to the address in `TRUCKING_COMPANY_EMAIL`. Every email needs approval until automatic sending is turned on in Settings.

### Play the trucking company

With `DEMO_EMAILS=on`, the page at `/demo` sends prepared bills and replies with one click, and the agent then starts by itself. Connect the test trucking Gmail there once. The emails are real, but they only go from that account to the agent. Each prepared bill works once, because the agent recognises a bill it has already seen. **Start over** on that page permanently deletes the agent's bills, emails and history, so they can all be sent again.

## Put it online

1. Create a Render Blueprint from this repository. `render.yaml` lists the values to enter.
2. Set `GOOGLE_REDIRECT_URI` to `https://<your address>/api/gmail/callback`, and add the same address to the Google OAuth client.
3. In Firebase Authentication, add the Render address to the authorized domains.
4. In GitHub, add the repository secrets `APP_URL` and `JOB_SECRET`. `.github/workflows/check.yml` then runs a check every 30 minutes.

## Tests

```bash
cd server && npm run typecheck && npm test
```

```bash
cd web && npm run typecheck && npm test
```

The tests use saved Gemini answers, so they need no keys and use no free limit. A test of one part is beside it in `server/src`, ending in `.spec.ts`. Tests of a whole story, or of the whole server, are in `server/test`.

## Limits of this version

- Scanned bills are held for a person. There is no text recognition (OCR).
- Public holidays count as working days for reminders.
- Sample companies, loads and bills are invented. Diesel prices are real.
- Google's free Gemini tier may use what it is sent to improve products, so use test data only.
