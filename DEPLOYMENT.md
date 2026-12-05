# Deployment guide: panhgyrtzhs.gr backend on Render

> **Status: placeholder / working checklist.** Fill in every `<placeholder>` as decisions are made,
> and tick the boxes as you go. Items marked **BLOCKER** must be solved before real users sign up.

Placeholders used below:

| Placeholder | Meaning | Example |
|---|---|---|
| `<api-url>` | Public https URL of this API | `https://api.panhgyrtzhs.gr` or `https://panhgyrtzhs-api.onrender.com` |
| `<frontend-origin>` | Origin of the frontend (scheme + host, no path) | `https://panhgyrtzhs.gr` or `https://panhgyrtzhs.onrender.com` |
| `<sender>` | The "From" address of the emails | `panhgyrtzhs.gr <noreply@panhgyrtzhs.gr>` |

---

## 0. Read first: blockers on Render today

These are not configuration mistakes you can fix in the dashboard. Each one needs a decision.

- [x] **Solved: HTTPS email API transports (`resend` / `brevo`) work on Render's free tier.**
  Render's free web services block outbound SMTP ports 25, 465 and 587, so `EMAIL_TRANSPORT=smtp`
  needs a paid instance. `services/emailService.js` now also supports `EMAIL_TRANSPORT=resend`
  (`RESEND_API_KEY` + `EMAIL_FROM`) and `EMAIL_TRANSPORT=brevo` (`BREVO_API_KEY` + `EMAIL_FROM`),
  which send over outbound HTTPS (port 443) and work on the free instance without extra packages.
- [ ] **BLOCKER: all data lives in memory.** Users, sessions, events, reservations and rate-limit
  counters are lost whenever the process restarts: every deploy, every crash and, on the free
  instance, every spin-down after 15 minutes without traffic. Everyone who signed up is then gone and
  everyone is logged out. Options: accept it for a demo, use a paid instance (no spin-down, but data is
  still lost on each deploy), or move to a database (a large code change). Decision: `<demo only | database>`
- [ ] **BLOCKER: the mock accounts are seeded in production with known passwords.** The server
  seeds the users of `data/users.js` at startup, including the admin `admin_maria`. Their plaintext
  passwords are in `data/users.js`, which is committed. If the repository is public, or shared with
  anyone who should not be an admin, **anyone can log in as admin on the live site**. Before deploying:
  - remove the plaintext `password` fields from `data/users.js` (keep them only in a gitignored file
    read by `scripts/hash-passwords.js`), and
  - regenerate `data/users_cred.js` with new strong passwords, or do not seed mock users in production.
- [x] **Solved: email links open the frontend.** Every link opens a frontend page under
  `FRONTEND_URL` (`/verify-email`, `/reset-password`, `/email-change`). The verification and
  email-change pages show a **Confirm** button that sends `POST /usersignup/verify` /
  `POST /email-change`; the old `GET` link URLs answer 405, so mail scanners never consume a token.
  `FRONTEND_URL` is **required**: the server refuses to start without it (section 4).

---

## 1. Decide how the frontend reaches the API

`onrender.com` is on the Public Suffix List, so `myapp.onrender.com` and `myapi.onrender.com` are
**different sites** for the browser. The default login cookie (`SameSite=Lax`) is never sent with a
request from one to the other. Pick one setup and write it here: `<A | B | C>`

| Setup | How | `CROSS_SITE_COOKIES` | Browsers |
|---|---|---|---|
| **A. Custom domains (recommended)** | Frontend on `panhgyrtzhs.gr`, API on `api.panhgyrtzhs.gr` | `false` | All |
| **B. Rewrite proxy** | The frontend static site forwards `/api/*` to the API, so the browser only sees the frontend's host | `false` | All |
| **C. Two `onrender.com` hosts** | Frontend and API keep their `onrender.com` names | `true` | Chrome, Firefox, Edge, Safari 26.2 or later. Older Safari may refuse the cookie, so login fails there |

With **C** the session cookie becomes `SameSite=None; Secure; Partitioned`. "Partitioned" means the
browser only sends it while the frontend is the page in the address bar, so other websites can never
use it.

With **B**, `<api-url>` is the frontend's own URL plus the proxied prefix. `BETTER_AUTH_URL` must be the
URL the browser actually uses, otherwise email links and cookie security break. Check how the prefix
interacts with the API's routes, which have no `/api` prefix, before choosing B.

---

## 2. Prepare the repository

- [ ] Solve the mock-account blocker in section 0 (no plaintext passwords in the repository).
- [ ] Confirm `.env` is not committed (`.gitignore` already excludes it). Secrets go only in the Render dashboard.
- [ ] Pin the Node.js version Render should use, to match local development (Node 24 locally). Add
  `"engines": { "node": "24.x" }` to `package.json`, or set the `NODE_VERSION` environment variable on Render.
- [ ] Commit `package-lock.json` (it exists) so `npm ci` installs the exact tested versions.
- [ ] Run `npm test` and `npm audit` and push only a green build.
- [ ] Decide whether Swagger UI (`/api-docs`) stays public in production. It documents every endpoint
  and is harmless if the API is secure, but it is easy to restrict later. Decision: `<public | hidden>`

---

## 3. Create the API web service on Render

- [ ] **New → Web Service**, connect the GitHub repository.
- [ ] **Root directory**: `panhgyrtzhs.gr-backend` (if the repository contains more than the backend).
- [ ] **Runtime**: Node. **Build command**: `npm ci`. **Start command**: `npm start`.
- [ ] **Instance type**: `<free | starter | …>`. See section 0: email and data both depend on this.
- [ ] **Region**: `<closest to Greece, e.g. Frankfurt>`. Put the frontend in the same region.
- [ ] **Health check path**: `/best-events` (public, cheap, returns 200). There is no dedicated
  `/health` endpoint yet; adding one is a small to-do.
- [ ] **Instances: exactly one.** Rate limits and sessions are per process (in memory), so a second
  instance would split them and break logins.
- [ ] Do **not** set `PORT`: Render provides it and `server.js` reads it.
- [ ] Keep **auto-deploy** on, but remember that every deploy wipes the in-memory data (section 0).

---

## 4. Environment variables

Set these in **Environment** on the API service. The server **refuses to start** when a required
value is missing or unsafe; section 9 lists the error messages.

| Variable | Value | Required |
|---|---|---|
| `NODE_ENV` | `production` | Yes |
| `BETTER_AUTH_SECRET` | 32+ random characters, generated once: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Never reuse the development secret | Yes |
| `BETTER_AUTH_URL` | `<api-url>` (https, exactly the URL users' browsers use; update it when a custom domain is added) | Yes |
| `TRUST_PROXY` | `1` (Render runs one proxy in front of the app; verify it in section 8) | Yes |
| `TRUSTED_ORIGINS` | `<frontend-origin>`; comma-separate several, e.g. a custom domain and the onrender.com name | Yes |
| `FRONTEND_URL` | `<frontend-url>` (https; the frontend's public base URL, with its sub-folder if any). Every email link opens one of its pages | Yes |
| `CROSS_SITE_COOKIES` | `false` for setups A and B, `true` for setup C | Yes (explicit) |
| `EMAIL_TRANSPORT` | `resend`, `brevo`, or `smtp` (only transports that deliver in production; `resend`/`brevo` work on free tier) | Yes |
| `RESEND_API_KEY` | Resend API key (mark as secret) | With `resend` |
| `BREVO_API_KEY` | Brevo API key (mark as secret) | With `brevo` |
| `SMTP_HOST` | Provider's SMTP host (never `sandbox.smtp.mailtrap.io`: refused in production) | With `smtp` |
| `SMTP_PORT` | `587` (STARTTLS) or `465` (TLS) | With `smtp` |
| `SMTP_USER` / `SMTP_PASS` | Provider credentials (mark as secret) | With `smtp` |
| `EMAIL_FROM` | `<sender>` (must be verified at the provider; shared by `resend`, `brevo`, `smtp`) | With `resend`/`brevo`/`smtp` |
| `RATE_LIMIT_*`, `*_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_WINDOW_MS` | Optional. The defaults suit production; see `.env.example` | No |

- [ ] All values set. **Changing `BETTER_AUTH_SECRET` later logs every user out** and invalidates every emailed link.

---

## 5. Email delivery

- [ ] Choose a provider: `<provider>`. Decision from section 0 first (paid instance + SMTP, or HTTP API).
- [ ] Verify the sending domain at the provider and add its DNS records at your DNS host:
  - **SPF** (TXT): authorizes the provider to send for the domain.
  - **DKIM** (TXT or CNAME): signs the emails.
  - **DMARC** (TXT `_dmarc`): start with `v=DMARC1; p=none; rua=mailto:<you>`, tighten later.
  Without these, verification and reset emails land in spam or are rejected.
- [ ] Set `EMAIL_FROM` to an address on that verified domain.
- [ ] After deploying, check the log line `[email] SMTP connected to <host>:<port>.` A line
  `SMTP connection check failed` means wrong credentials, a blocked port, or a wrong host.
- [ ] Send yourself each email once: sign-up verification, password reset, email change (both steps),
  password-changed notice, account-deleted notice.

---

## 6. Frontend

- [ ] Deploy the frontend (Render Static Site or another host). Its origin is `<frontend-origin>`.
- [ ] Every API call sends the cookie and JSON:
  ```js
  fetch(`${API_URL}/login`, {
    method: 'POST',
    credentials: 'include',            // send and receive the session cookie
    headers: { 'Content-Type': 'application/json' },  // the only request header the API allows
    body: JSON.stringify({ email, password }),
  });
  ```
- [ ] Login answers `303` with a `Location`; read `data.redirectTo` from the JSON body instead of
  following the redirect with fetch.
- [ ] Build the three link pages from section 0 (verify email, reset password, email change).
- [ ] Setup B only: add the rewrite rule on the static site and test it before go-live.
- [ ] Set a Content-Security-Policy on the frontend. The API cannot protect users from cross-site
  scripting in the frontend itself: injected script runs as the user.

---

## 7. Custom domains and TLS (setups A and B)

- [ ] Add the custom domain to each Render service (**Settings → Custom Domains**).
- [ ] Create the DNS records Render shows (CNAME for subdomains, A/ALIAS for the apex).
- [ ] Wait for Render's certificate to be issued (https only; the API refuses http in production).
- [ ] Update `BETTER_AUTH_URL` and `TRUSTED_ORIGINS` to the custom domains and redeploy.

---

## 8. Verify after the first deploy

Run these from your own computer. Replace the placeholders.

- [ ] **TLS and headers**: `curl -sI <api-url>/best-events` shows `200` and a
  `strict-transport-security` header.
- [ ] **CORS allows the frontend**:
  ```sh
  curl -si <api-url>/best-events -H "Origin: <frontend-origin>" | grep -i access-control
  ```
  Expect `access-control-allow-origin: <frontend-origin>` and `access-control-allow-credentials: true`.
- [ ] **CORS ignores other sites**: the same command with `-H "Origin: https://evil.example"` prints no
  `access-control-allow-origin` line.
- [ ] **CSRF origin check**:
  ```sh
  curl -si -X POST <api-url>/login -H "Origin: https://evil.example" -H "Content-Type: application/json" -d "{}"
  ```
  Expect `403` with `"error":"INVALID_ORIGIN"`.
- [ ] **Session cookie**: log in from the frontend, then open the browser's developer tools →
  Application → Cookies. Expect `__Secure-better-auth.session_token` with `HttpOnly`, `Secure` and
  `SameSite=Lax` (setups A and B) or `SameSite=None` + `Partitioned` (setup C).
- [ ] **Trust proxy is right** (rate limits per user, not shared): run
  `curl -si <api-url>/best-events | grep -i "^ratelimit:"` twice from your computer, then once from a
  phone on mobile data. The remaining count must drop on your computer but start fresh on the phone.
  If the phone continues your computer's count, every user shares one IP: fix `TRUST_PROXY`.
- [ ] **Full user flow** in the browser: sign up → verification email → verify → log in → change
  username → change password (other devices logged out) → email change (two links) → list sessions →
  log out another device → log out → password reset → delete the account.
- [ ] **Safari** (setup C only): test login on Safari/iOS. If it fails, move to setup A or B.

---

## 9. Startup errors and what they mean

The server stops at startup on unsafe settings. Find the message in Render's logs:

| Message starts with | Fix |
|---|---|
| `BETTER_AUTH_SECRET is not set` / `is too weak` | Set a new 32+ character random secret |
| `BETTER_AUTH_URL must be set in production` / `must use https://` | Set the public https URL |
| `TRUST_PROXY must be set in production` | Set `TRUST_PROXY=1` |
| `TRUST_PROXY=true trusts any X-Forwarded-For` | Use `1`, never `true` |
| `TRUSTED_ORIGINS must use https:// in production` / `without a path` / `wildcards` | Use exact https origins like `https://panhgyrtzhs.gr` |
| `FRONTEND_URL is not set` / `FRONTEND_URL must use https:// in production` | Set the frontend's public https URL |
| `CROSS_SITE_COOKIES=true requires TRUSTED_ORIGINS` | Add the frontend origin, or set `CROSS_SITE_COOKIES=false` |
| `EMAIL_TRANSPORT="console" is not allowed in production` | Set `EMAIL_TRANSPORT=resend`, `brevo`, or `smtp` (or `disabled` while testing) |
| `EMAIL_TRANSPORT=resend requires these environment variables` | Set `RESEND_API_KEY` and `EMAIL_FROM` (without placeholders) |
| `EMAIL_TRANSPORT=brevo requires these environment variables` | Set `BREVO_API_KEY` and `EMAIL_FROM` (without placeholders) |
| `EMAIL_TRANSPORT=smtp requires these environment variables` | Set the listed SMTP variables |
| `SMTP_HOST="sandbox.smtp.mailtrap.io" is a testing sandbox` | Use a real provider |

---

## 10. Running it

- [ ] **Logs**: request lines show method, path, status and time. Tokens in links are redacted. Watch
  for `[email] Failed to send` and `[auth]` lines.
- [ ] **Deploys and restarts wipe all data** while the store is in memory: announce them to testers.
- [ ] **Dependencies**: run `npm audit` regularly and redeploy after updates.
- [ ] **Secret rotation**: only rotate `BETTER_AUTH_SECRET` when it may have leaked (it logs everyone out).
- [ ] **Accounts**: if a mock admin password ever leaked, change it immediately (section 0).

---

## Known limitations to track

- In-memory storage (users, sessions, events, rate limits): lost on restart, one instance only.
- No dedicated `/health` endpoint.
- Existing users cannot apply as providers yet (only guests through `POST /providersignup`).
- Uploaded verification documents are links (`verificationFiles`); there is no file upload storage.
