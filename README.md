# Secure Internship Application App

**EdVyro · Full Stack Development · Task 4 – Secure Application Integration**

An internship board **frontend** connected to a **secure Node.js + Express + SQLite API**. Visitors can search and filter internships, then apply through a form that is validated in the browser **and** on the server.

## Run it

Requires **Node.js 22.13+**.

```bash
npm install
npm start          # http://localhost:3000  (frontend + API on the same server)
npm test           # 10 automated tests (node:test, no extra packages)
```

The database `data.sqlite` is created and seeded on first run (3 records from `db/seed.json`).

### Use the full EdVyro records
1. Download the supplied JSON from EdVyro.
2. Save it as `db/internship-records.json` **before the first run** (delete `data.sqlite*` if it already exists), **or** run `npm run import -- path/to/records.json`.

IDs are preserved. Accepted shape: `{ "internships": [ { id, title, domain, mode, location, skills[], openings } ] }`.

## Checklist coverage

### 1. Load and render API data with visible loading and failure states
`public/app.js` calls `GET /api/internships` and renders cards.
- **Loading:** spinner + "Loading internships…" (`role="status"`, `aria-busy` on the list).
- **Failure:** red error panel with the reason (network / timeout / server message) and a **Try again** button.
- **Empty:** "No internships match your search".
- Search (debounced), domain and work-mode filters, pagination, keyboard-accessible controls, stale requests cancelled with `AbortController`, 10 s timeout.

### 2. Application form validated on client and server
- **Client** (`public/app.js`): name, email, phone (optional), message (optional, 500 chars), consent checkbox. Errors are shown next to the field (`aria-invalid`, `aria-describedby`), focus moves to the first error.
- **Server** (`src/validate.js`): the same rules are enforced again, because the client can be bypassed. Server errors come back as `400` with per-field `details`, which the form shows next to the right field.
- Also: `409` for duplicate application or closed internship, `415` for wrong content type, `413` for oversized body, `404` for unknown internship.

### 3. API protection
| Protection | Where | How |
|---|---|---|
| Rate limits | `src/app.js` (`express-rate-limit`) | 300 requests / 15 min per IP on `/api`; **10 applications / 15 min** per IP. Blocked requests get `429` + `Retry-After`. |
| Secure headers | `src/app.js` (`helmet`) | CSP (`script-src 'self'`), `X-Content-Type-Options: nosniff`, frame protection, `Referrer-Policy`, no `X-Powered-By`. |
| Parameterized queries | `src/routes/internships.js`, `src/db.js` | Every user value is bound with `?`. Only whitelisted column names (`sort`) are placed in SQL text. `LIKE` wildcards in search are escaped. |
| Input limits | `src/app.js` | JSON body limited to 10 KB. |
| XSS | `public/app.js` | All dynamic text uses `textContent`, never `innerHTML`. CSP blocks inline scripts. |
| Safe errors | `src/app.js` | One JSON error shape; stack traces are never sent. |
| Privacy | applications route | The created application response does not echo email or phone. |

## API

All responses: `{ "success": true, "data": ..., "meta": ... }` or `{ "success": false, "error": { "code", "message", "details?" } }`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/internships` | `page`, `limit` (max 50), `q`, `domain`, `mode`, `sort`, `order` |
| GET | `/api/internships/filters` | distinct domains and modes |
| GET | `/api/internships/:id` | detail, 404 if missing |
| POST | `/api/internships/:id/applications` | body: `applicant_name`, `applicant_email`, `phone?`, `message?`, `consent: true` |

Write endpoints for managing internships (Task 2) are intentionally **not exposed** here: a public app should not let anonymous visitors edit or delete records.

Example:
```bash
curl -X POST http://localhost:3000/api/internships/INT-101/applications \
  -H "Content-Type: application/json" \
  -d '{"applicant_name":"Vedant Raval","applicant_email":"vedant@example.com","consent":true}'
```
More requests are in `api-requests.http`.

## Tests (`npm test`)
Successful application (201), duplicate (409), validation failures per field (400), closed/unknown/wrong content-type/bad JSON/oversized body, **SQL-injection payloads**, **secure headers**, **rate limit 429** on both the application and general limiters, pagination/filter/search, and the frontend being served.

## Structure
```
public/         index.html, styles.css, app.js   (frontend)
src/app.js      helmet, rate limits, error handler
src/routes/     internships + applications
src/validate.js server-side validation
src/db.js       SQLite + importer
db/             schema.sql, seed.json
scripts/import.js
test/api.test.js
```

## Notes
- Production behind a proxy: set `TRUST_PROXY=1` so rate limits use the real client IP.
- Rate-limit counters are kept in memory (fine for one server; use a shared store such as Redis for several).


## Performance (Lighthouse)

Lighthouse 13, desktop, run against the local server (http://localhost:3000).

| Category       | Score |
|----------------|-------|
| Performance    | 100*  |
| Accessibility  | 100   |
| Best Practices | 100   |
| SEO            | 100   |

*Note: the Performance score could only be recorded while helmet's
`Cross-Origin-Opener-Policy` header was temporarily disabled for the test
(`helmet({ crossOriginOpenerPolicy: false })`). With helmet's secure default,
Lighthouse reports `NO_NAVSTART` ("Something went wrong with recording the
trace"). This is a Lighthouse measurement limitation, not a slow page. The
submitted code keeps the secure default header. Accessibility, Best Practices
and SEO score 100 in both cases.

Screenshot of the 100 result: docs/lighthouse-100.png