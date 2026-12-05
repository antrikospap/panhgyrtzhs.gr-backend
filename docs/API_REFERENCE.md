# panhgyrtzhs.gr API: every HTTP verb and endpoint

A readable companion to the interactive Swagger UI (`http://localhost:3000/api-docs`, from
[`docs/swagger.json`](swagger.json)). It lists **every URL the backend answers, and every HTTP verb
each one accepts**, with who may call it, what to send and what comes back.

Base URL in local development: `http://localhost:3000`.

---

## 1. The HTTP verbs this API uses

| Verb | Meaning here | Changes data? | Needs an allowed `Origin`? | Body |
|---|---|---|---|---|
| **GET** | Read something (a page, a list, one item). | Never | No | None (filters go in the query string) |
| **HEAD** | Same as GET but without the body. Works on **every** GET URL automatically. | Never | No | None |
| **POST** | Create something, or perform an action (log in, sign up, confirm a link, pay). | Yes | Yes (see 2.3) | JSON |
| **PUT** | Change an existing thing (account, event, status, subscription). | Yes | Yes | JSON |
| **DELETE** | Remove something (an event, the account, a session). | Yes | Yes | JSON only where noted (`DELETE /users/{username}` needs `current_password`) |
| **OPTIONS** | CORS preflight, sent automatically by browsers before a cross-origin PUT/DELETE/JSON POST. Answered `204` by the CORS layer. You never call it yourself. | Never | No | None |
| **PATCH** | **Not used anywhere.** Every PATCH gets `405` (private URLs) or `404`. Use PUT. | n/a | n/a | n/a |

What a wrong verb gets:

- **Private URLs** (accounts, my-events, provider and admin areas, the email-link endpoints) check
  the session first for **every** verb, then answer **`405 METHOD_NOT_ALLOWED`** with an `Allow`
  header listing the verbs that work. So a guest who tries any verb there gets `401`.
- **Public URLs** (`/events…`, `/best-events`, `/login`, `/logout`, `/password-reset…`,
  `/providersignup`, `/usersignup/resend-verification`) answer an unsupported verb with
  **`404 NOT_FOUND`**.

---

## 2. Rules that apply to every request

### 2.1 Response shape
Every JSON response has the same envelope:

```json
{ "success": true,  "data": { "…": "…" }, "error": null,               "message": "…" }
{ "success": false, "data": null,         "error": "VALIDATION_ERROR", "message": "…" }
```

`error` is a stable machine-readable code (list in section 9); `message` is for humans.

### 2.2 Authentication (session cookie)
- `POST /login` sets an **HttpOnly session cookie** (`better-auth.session_token`, or
  `__Secure-better-auth.session_token` over https). Every later request must send it:
  `fetch(url, { credentials: 'include' })` in the browser, a cookie jar (`-c`/`-b`) with curl.
- Roles: **USER** (attendee), **PROVIDER** (event organizer), **ADMIN**. A guest has no cookie.
- A **banned** account is refused everywhere (`403 ACCOUNT_BANNED`) and cannot log in.
- Sessions last 7 days and slide (refreshed daily while used).

### 2.3 Cross-site protection (Origin check)
POST, PUT, PATCH and DELETE coming from a browser page whose `Origin` is **not** in `TRUSTED_ORIGINS`
(or the API itself) are refused: **`403 INVALID_ORIGIN`**. Requests **without** an `Origin` header
(curl, Postman, scripts) are allowed. GET/HEAD/OPTIONS are never origin-checked, which is why **no GET
ever changes data**.

### 2.4 Bodies
- Send JSON with `Content-Type: application/json`, at most **1 MB** (`413 PAYLOAD_TOO_LARGE`).
- Malformed JSON gets `400 INVALID_JSON`.
- **Unknown fields are refused** (`400 VALIDATION_ERROR`, or `400 UNKNOWN_FIELD` for event bodies).
  A misspelled field is never silently ignored.
- Numbers must be JSON numbers (`"numberOfTickets": 2`, not `"2"`).
- Route ids (`{eventid}`, `{userid}`…) must be positive integers, otherwise `400 VALIDATION_ERROR`.

### 2.5 Rate limits (`429 TOO_MANY_REQUESTS`)
| Limit | Default | Counted per |
|---|---|---|
| Every API request (`RATE_LIMIT_MAX`) | 1000 / 15 min | IP |
| Event images, `/images/events/…` (`IMAGE_RATE_LIMIT_MAX`) | 2000 / 15 min | IP |
| Failed logins | 10 / 15 min IP, 5 / 15 min per email or username | IP, account |
| Sign-ups (`/usersignup`, `/providersignup`) | 5 / 15 min | IP |
| Requests that send an email | 5 / 15 min IP, 3 / 15 min per target email | IP, recipient |
| Link checks/confirmations (`/usersignup/verify`, `/email-change`, `/password-reset…`) | 20 / 15 min | IP |
| Wrong current passwords (account change/delete) | 5 / 15 min | user |
| Accepted email-change requests | 3 / 15 min | user |

`POST /logout` is only under the global limit (logging out must always work).

### 2.6 Caching
Every response of a private URL is `Cache-Control: no-store`. Public lists may be cached.

---

## 3. All endpoints at a glance

Legend for **Who**: 🌐 anyone (guest ok) · 👤 USER (own account) · 🏷 PROVIDER (own id) or ADMIN ·
🛡 ADMIN only · 🔑 any logged-in account (own account only).

| # | Verb | Path | Who | What it does |
|---|---|---|---|---|
| 1 | GET | `/events` | 🌐 | Search published events by place and date |
| 2 | GET | `/events/{eventid}` | 🌐 | One event (unpublished: owner provider / admin only) |
| 3 | GET | `/best-events` | 🌐 | Best-rated events of the last week |
| 4 | GET | `/recommendations/events` | 🌐 | Upcoming published events |
| 5 | POST | `/usersignup` | 🌐 | Sign up as a user |
| 6 | POST | `/usersignup/verify` | 🌐 | Confirm the email (from the verification link) |
| 7 | POST | `/usersignup/resend-verification` | 🌐 | Send a new verification link |
| 8 | POST | `/providersignup` | 🌐 | Apply as a provider |
| 9 | POST | `/login` | 🌐 | Log in (email or username) |
| 10 | POST | `/logout` | 🌐 | Log out this device |
| 11 | POST | `/password-reset` | 🌐 | Email a password-reset link |
| 12 | GET | `/password-reset?token=` | 🌐 | Check that a reset link is still valid |
| 13 | POST | `/password-reset/confirm` | 🌐 | Set the new password |
| 14 | POST | `/email-change` | 🌐 | Confirm one step of an email change (from the link) |
| 15 | GET | `/users/{username}` | 🔑 / 🛡 | The account page (owner, or an admin) |
| 16 | PUT | `/users/{username}` | 🔑 | Change username, email or password |
| 17 | DELETE | `/users/{username}` | 🔑 | Delete the account |
| 18 | GET | `/users/{username}/sessions` | 🔑 | List my logged-in devices |
| 19 | DELETE | `/users/{username}/sessions` | 🔑 | Log out all my other devices |
| 20 | DELETE | `/users/{username}/sessions/{sessionid}` | 🔑 | Log out one other device |
| 21 | GET | `/users/{userid}/my-events` | 👤 | My events (interested / reserved / purchased) |
| 22 | POST | `/users/{userid}/my-events` | 👤 | Add an event to my list |
| 23 | PUT | `/users/{userid}/events/{eventid}` | 👤 | Declare / withdraw interest |
| 24 | POST | `/users/{userid}/events/{eventid}/reservation` | 👤 | Reserve seats (48 h hold) |
| 25 | POST | `/users/{userid}/events/{eventid}/payment` | 👤 | Buy tickets |
| 26 | PUT | `/users/{userid}/past-events/{eventid}` | 👤 | Rate a past event |
| 27 | GET | `/users/{userid}/recommendations/events` | 👤 | Events picked for me |
| 28 | GET | `/providers/{providerid}` | 🏷 | Provider landing page (placeholder) |
| 29 | GET | `/providers/{providerid}/events` | 🏷 | The provider's events, every status |
| 30 | POST | `/providers/{providerid}/events` | 🏷 | Create an event (PENDING) |
| 31 | PUT | `/providers/{providerid}/events/{eventid}` | 🏷 | Edit an event |
| 32 | DELETE | `/providers/{providerid}/events/{eventid}` | 🏷 | Delete an event |
| 33 | POST | `/providers/{providerid}/events/{eventid}/deletion-requests` | 🏷 | Ask an admin to delete a published event |
| 34 | GET | `/providers/{providerid}/deletion-requests` | 🏷 | The provider's deletion requests |
| 35 | POST | `/providers/{providerid}/subscription` | 🏷 | Pay for a monthly subscription |
| 36 | PUT | `/providers/{providerid}/subscription` | 🏷 | Cancel / reactivate the subscription |
| 37 | GET | `/admin` | 🛡 | Admin landing page (placeholder) |
| 38 | GET | `/users` | 🛡 | All accounts, with filters |
| 39 | PUT | `/users/{userid}/status` | 🛡 | Ban / unban an account |
| 40 | GET | `/events/pending` | 🛡 | Events awaiting approval |
| 41 | PUT | `/events/{eventid}/status` | 🛡 | Approve / reject an event |
| 42 | GET | `/events/deletion-requests` | 🛡 | Deletion requests (filter by status) |
| 43 | GET | `/events/deletion-requests/{requestid}` | 🛡 | One deletion request, full review data |
| 44 | PUT | `/events/deletion-requests/{requestid}/status` | 🛡 | Approve / reject a deletion request |
| 45 | GET | `/providers/registration-requests` | 🛡 | Provider applications (filter by status) |
| 46 | GET | `/providers/registration-requests/{requestid}/documents` | 🛡 | An application's documents |
| 47 | PUT | `/providers/registration-requests/{requestid}/status` | 🛡 | Approve / reject an application |
| — | GET | `/api-docs` | 🌐 | Swagger UI (interactive documentation) |

Every GET above also answers **HEAD**.

---

## 4. Public: events (🌐)

### `GET /events` — search
Query (all strings):

| Param | Required | Rule |
|---|---|---|
| `location` | yes | 1-100 characters; matched (case-insensitive, substring) against the event's location **or** region |
| `date` | yes | a real calendar date `YYYY-MM-DD` |
| `category` | no | `MUSIC`, `FOOD`, `TRADITIONAL`, `CULTURAL`, `OTHER` |
| `maxPrice` | no | non-negative, at most 2 decimals (`15`, `12.50`) |

An invalid or repeated parameter is a `400`, never ignored. Returns **published (APPROVED) events only**.
→ `200` `data: Event[]`.

### `GET /events/{eventid}` — one event
Published events: everyone. PENDING / REJECTED events: only the provider who owns it and admins;
everyone else gets `404` (unpublished events are never revealed). → `200` `data: Event`.

### `GET /best-events` · `GET /recommendations/events`
Best-rated published events of the previous week (up to 5) · upcoming published events, soonest first
(up to 5). → `200` `data: Event[]`.

**Event object:** `eventID, eventTitle, providerId, provider, description, date (YYYY-MM-DD), time
(HH:MM, Greek time), imgEvent (https URL or /images/events/<filename>, may be empty), location, region, price, capacity, ticketsSold, rating
(0-5), category, status (PENDING|APPROVED|REJECTED)`.

---

## 5. Sign-up, login and account recovery (🌐)

All email links open **frontend pages** (`FRONTEND_URL`): `/verify-email`, `/reset-password`,
`/email-change`. Those pages call the endpoints below.

### `POST /usersignup` — sign up
Body: `{ "username": "3-30 chars: letters, digits, _ or .", "email": "…", "password": "8-128 chars" }`
→ `201` `data: { username, email, emailVerified: false }` and a verification email.
- The **same 201** is returned when the email is already registered (verified or pending): nothing is
  created or replaced and the owner is emailed instead. Nobody can find out which emails exist.
- The account cannot log in until the email is verified. Unverified accounts are deleted after 24 h.
- Errors: `400 VALIDATION_ERROR`, `400 USERNAME_IS_ALREADY_TAKEN`, `429`.

### `POST /usersignup/verify` — confirm the email
Body: `{ "token": "…from the link…" }` → `200` `data: { emailVerified: true }`. Idempotent.
Errors: `400 INVALID_TOKEN` / `TOKEN_EXPIRED` (links last 1 h), `403 INVALID_ORIGIN`, `429`.
`GET /usersignup?token=` (the old link) answers `405`.

### `POST /usersignup/resend-verification`
Body: `{ "email": "…" }` → `200` always (same answer for any email). A new link is sent only to a
registered, still-unverified address.

### `POST /providersignup` — apply as a provider
Body:
```json
{
  "fullName": "contact person, ≤100",
  "organization": "≤200 (the username is generated from it, Greek transliterated)",
  "email": "…", "phone": "7-20 digits/spaces/+-()", "area": "≤100",
  "password": "8-128 chars",
  "verificationFiles": ["https://… 1 to 5 document links"]
}
```
→ `201` `data: { email, status: "PENDING" }`. Creates a **USER** account plus a PENDING application;
an admin approves it after the email is verified, and the account then becomes PROVIDER. Same 201 for
an already registered email.

### `POST /login`
Body: **exactly one** of `email` / `username`, plus `password`:
`{ "username": "giannis_k", "password": "…" }`.
- Success: **`303 See Other`** with `Set-Cookie` (the session) and `Location` = the role's landing
  page: USER `/users/{username}`, PROVIDER `/providers/{id}`, ADMIN `/admin`. The body repeats
  `{ username, role, redirectTo }`. Browsers' `fetch` follows the 303 automatically.
- Every rejection (unknown account, wrong password, unverified email, banned) is the same
  **`401 INVALID_CREDENTIALS`**.

### `POST /logout`
No body → `200`, clears the cookie. Works (and is harmless) without a session.

### `POST /password-reset` → `GET /password-reset?token=` → `POST /password-reset/confirm`
1. `POST /password-reset` `{ "email": "…" }` → `200` always; emails a link (valid 1 h, single use)
   if the account exists.
2. `GET /password-reset?token=…` → `200 { tokenValid: true }` or `400 INVALID_TOKEN`. Read-only check.
3. `POST /password-reset/confirm` `{ "token": "…", "newPassword": "8-128 chars" }` → `200`.
   **Logs the account out on every device** and marks the email verified.

### `POST /email-change` — confirm an email-change step
Body: `{ "token": "…" }` → `200` `data: { step: "approved" | "changed", newEmail, emailChanged }`.
1st link (to the current inbox) approves and sends the 2nd link to the new address; the 2nd link
replaces the email. Works without a session, but refuses a browser logged in to a different account
(`403 WRONG_ACCOUNT`). Also `400 INVALID_TOKEN`/`TOKEN_EXPIRED`, `409 EMAIL_UNAVAILABLE` (the address
was registered meanwhile). `GET /email-change` answers `405`.

---

## 6. My account (🔑 owner only; admins may only READ another account)

### `GET /users/{username}` — account page
Owner or an admin. → `200` `data: { id, username, email, role, organization?, phone?, area? }`.

### `PUT /users/{username}` — change username, email and/or password
**Owner only** (admins get 403 on other accounts). Body: at least one change, plus
`current_password`, which is **required for every change**:
```json
{ "new_username": "…", "new_email": "…", "new_password": "…", "current_password": "…" }
```
- All checks run before anything is applied (a wrong password changes nothing).
- `new_username`: applied at once; the account URL changes (`Location` header).
- `new_email`: **two steps**: an approval link goes to the current address, then a confirmation link
  to the new one (see `POST /email-change`). Same response if the new address is taken.
- `new_password`: applied at once; **all other devices are logged out**; this device gets a new cookie.
→ `200` `data: { …profile, accountUrl, changes: { usernameChanged, emailChangeRequested, passwordChanged } }`.
Errors: `400 VALIDATION_ERROR` (missing `current_password`…), `400 EMAIL_UNCHANGED` /
`PASSWORD_UNCHANGED` / `USERNAME_IS_ALREADY_TAKEN`, `403 INVALID_PASSWORD`, `429`.

### `DELETE /users/{username}` — delete the account
Body: `{ "current_password": "…" }` → `200`; logged out everywhere. Reservations and interests are
released; payments and ratings stay as history. Refused with `409 ACCOUNT_HAS_EVENTS` (a provider
with events) and `409 LAST_ADMIN`.

### Sessions (devices)
- `GET /users/{username}/sessions` → `200` `data: [{ id, current, createdAt, lastActiveAt, expiresAt, ipAddress, userAgent }]` (tokens never returned).
- `DELETE /users/{username}/sessions` → `200 { revoked: n }`: logs out every **other** device.
- `DELETE /users/{username}/sessions/{sessionid}` → `200 { revoked: 1 }`. The current session →
  `400 CURRENT_SESSION` (use `POST /logout`); unknown → `404 SESSION_NOT_FOUND`.

---

## 7. My events (👤 USER, own numeric id only)

`{userid}` must be **your own id** (from `GET /users/{username}` or the login response page); providers
and admins get `403` here.

| Verb + path | Body | Result |
|---|---|---|
| `GET /users/{userid}/my-events` | — | `200` published events with `myEventStatus`: `INTERESTED`, `RESERVED` or `PURCHASED` |
| `POST /users/{userid}/my-events` | `{ "eventId": 102, "status": "INTERESTED" \| "RESERVED" \| "PURCHASED" }` | `201` (RESERVED / PURCHASED need an existing reservation / payment) |
| `PUT /users/{userid}/events/{eventid}` | `{ "interest": true \| false }` | `200` |
| `POST /users/{userid}/events/{eventid}/reservation` | `{ "numberOfTickets": 1-10 }` | `201` `{ id, userId, eventId, numberOfTickets, reservedAt, expiresAt }` |
| `POST /users/{userid}/events/{eventid}/payment` | `{ "numberOfTickets": 1-10, "paymentMethod": "CARD" \| "PAYPAL" \| "BANK_TRANSFER" }` | `201` `{ …, amount, qrCode, paidAt }` |
| `PUT /users/{userid}/past-events/{eventid}` | `{ "rating": 1-5 }` (integer) | `200` `{ …, averageRating }` |
| `GET /users/{userid}/recommendations/events` | — | `200` up to 5 upcoming events, your favourite categories first |

Rules:
- **A reservation is a seat hold**: it must be paid within **48 h** (or before the event starts,
  if sooner). Unpaid, it lapses: the seats are freed and it stops showing as RESERVED.
- At most **10 tickets per user per event**, and one reservation or payment per user per event
  (`409 CONFLICT` otherwise). Not enough seats → `409`. A past event → `400`.
- Paying turns your reservation into tickets.
- Rating needs a **payment or declared interest** for that event, and the event must be in the past.

---

## 8. Provider area (🏷 the provider itself, or an admin) and admin area (🛡)

### Provider: events
| Verb + path | Body | Notes |
|---|---|---|
| `GET /providers/{providerid}` | — | Landing page after login (placeholder: the profile) |
| `GET /providers/{providerid}/events` | — | Every event of the provider, every status |
| `POST /providers/{providerid}/events` | EventInput (below) | `201`, created **PENDING** (an admin publishes it) |
| `PUT /providers/{providerid}/events/{eventid}` | any EventInput fields | Providers: only while **PENDING** (`409 EVENT_NOT_EDITABLE` after review); the event stays PENDING for re-review |
| `DELETE /providers/{providerid}/events/{eventid}` | — | Providers: PENDING/REJECTED only. A published event → `409 DELETION_REQUEST_REQUIRED` |
| `POST /providers/{providerid}/events/{eventid}/deletion-requests` | `{ "reason": "≤1000 chars" }` | `201`; published events only (`409 DELETION_REQUEST_NOT_NEEDED` / `DELETION_ALREADY_REQUESTED`) |
| `GET /providers/{providerid}/deletion-requests` | — | The provider's requests and their outcome |
| `POST /providers/{providerid}/event-images` | `multipart/form-data`, field `image` | `201` `data: { url, key }`; pass `url` as `imgEvent`. JPEG, PNG or WebP up to 5 MB (`400 INVALID_IMAGE`, `413 PAYLOAD_TOO_LARGE`); `503 IMAGE_UPLOAD_UNAVAILABLE` when uploads are disabled (production without `IMAGE_STORAGE=r2`) |

**EventInput:** `eventTitle` (≤150), `date` (`YYYY-MM-DD`, not in the past), `time` (`HH:MM`),
`imgEvent` (optional; https URL or `/images/events/<filename>`), `location` (≤150), `region` (≤100),
`price` (number ≥ 0), `capacity` (integer ≥ 1), `category` (enum), `description` (optional, ≤2000).
On create every field except `imgEvent` and `description` is required.
- `status`, `providerId`, `provider`, `ticketsSold` and `rating` are **admin-only**
  (`403 FORBIDDEN_FIELD` for a provider).
- `eventID` can never be set (`400 IMMUTABLE_FIELD`), and any other field gets `400 UNKNOWN_FIELD`.

Deleting an event releases its reservations and interests; payments and ratings stay. Event ids are
never reused.

### Provider: subscription
- `POST /providers/{providerid}/subscription` `{ "paymentMethod": "CARD" | "PAYPAL" | "BANK_TRANSFER" }`
  → `201` (9.99 / month). `409 SUBSCRIPTION_ALREADY_ACTIVE` if one is active.
- `PUT /providers/{providerid}/subscription` `{ "isActive": false | true }` → `200` cancel / reactivate.
- There is **no GET** for the subscription yet.

### Admin
| Verb + path | Query / body | Notes |
|---|---|---|
| `GET /admin` | — | Landing page after login (placeholder) |
| `GET /users` | `?role=USER\|PROVIDER\|ADMIN&isBanned=true\|false&search=text` | All accounts: `id, username, email, role, isBanned, emailVerified, createdAt` |
| `PUT /users/{userid}/status` | `{ "isBanned": true \| false }` | Ban logs the user out everywhere and emails them. Admins can't be banned (`403 CANNOT_BAN_ADMIN`; yourself `403 FORBIDDEN`). Same value again → `changed: false` |
| `GET /events/pending` | — | Events awaiting approval |
| `PUT /events/{eventid}/status` | `{ "status": "APPROVED" \| "REJECTED" }` | Publishes or rejects (`PENDING` is refused) |
| `GET /events/deletion-requests` | `?status=PENDING\|APPROVED\|REJECTED` | With provider data, event data and its activity (sales, reservations, ratings) |
| `GET /events/deletion-requests/{requestid}` | — | One request, same review data |
| `PUT /events/deletion-requests/{requestid}/status` | `{ "status": "APPROVED" \| "REJECTED", "adminNote": "…" }` | APPROVED deletes the event (snapshot kept); REJECTED needs `adminNote`. Reviewed once (`409 REQUEST_ALREADY_REVIEWED`) |
| `GET /providers/registration-requests` | `?status=PENDING\|APPROVED\|REJECTED` | Provider applications with the applicant's account state |
| `GET /providers/registration-requests/{requestid}/documents` | — | The submitted document links |
| `PUT /providers/registration-requests/{requestid}/status` | `{ "status": "APPROVED" \| "REJECTED", "adminNote": "…" }` | APPROVED makes the account a PROVIDER (verified, non-banned accounts only: `409 EMAIL_NOT_VERIFIED` / `ACCOUNT_BANNED` / `ACCOUNT_MISSING`); REJECTED needs `adminNote`. The applicant is emailed |

---

## 9. Error codes

| Status | `error` | Meaning |
|---|---|---|
| 400 | `VALIDATION_ERROR` | A field, query parameter or id is missing, malformed, or unknown |
| 400 | `INVALID_JSON` | The body is not valid JSON |
| 400 | `UNKNOWN_FIELD` / `IMMUTABLE_FIELD` | Event body: unknown field / `eventID` sent |
| 400 | `INVALID_TOKEN` / `TOKEN_EXPIRED` | An email link token is wrong, used or expired |
| 400 | `EMAIL_UNCHANGED` / `PASSWORD_UNCHANGED` | The "new" value equals the current one |
| 400 | `USERNAME_IS_ALREADY_TAKEN` | Pick another username |
| 400 | `CURRENT_SESSION` | Use `POST /logout` for this device |
| 401 | `UNAUTHORIZED` | No valid session: log in |
| 401 | `INVALID_CREDENTIALS` | Login rejected (always the same message) |
| 403 | `FORBIDDEN` | Wrong role, or another account's URL |
| 403 | `ACCOUNT_BANNED` | The account is banned |
| 403 | `INVALID_ORIGIN` | A state-changing request from a page that is not an allowed origin |
| 403 | `INVALID_PASSWORD` | `current_password` is wrong |
| 403 | `FORBIDDEN_FIELD` | A provider sent an admin-only event field |
| 403 | `WRONG_ACCOUNT` | An email-change link opened while logged in to another account |
| 403 | `CANNOT_BAN_ADMIN` | Admins can't be banned |
| 404 | `NOT_FOUND` | No such item (or not visible to you), or no such URL/verb |
| 404 | `SESSION_NOT_FOUND` | That device is already logged out |
| 405 | `METHOD_NOT_ALLOWED` | Wrong verb on a private URL; see the `Allow` header |
| 409 | `CONFLICT` | Already reserved/paid, or not enough seats |
| 409 | `EVENT_NOT_EDITABLE` | The event was already reviewed |
| 409 | `DELETION_REQUEST_REQUIRED` / `DELETION_REQUEST_NOT_NEEDED` / `DELETION_ALREADY_REQUESTED` | Event deletion rules |
| 409 | `REQUEST_ALREADY_REVIEWED` | A request can be reviewed once |
| 409 | `ACCOUNT_HAS_EVENTS` / `LAST_ADMIN` | The account can't be deleted |
| 409 | `EMAIL_UNAVAILABLE` | The new email was registered meanwhile |
| 409 | `SUBSCRIPTION_ALREADY_ACTIVE` | Cancel it first |
| 409 | `EMAIL_NOT_VERIFIED` / `ACCOUNT_BANNED` / `ACCOUNT_MISSING` | A provider application can't be approved yet |
| 409 | `USERNAME_UNAVAILABLE` | No free username could be generated for the organization |
| 413 | `PAYLOAD_TOO_LARGE` | Body over 1 MB |
| 429 | `TOO_MANY_REQUESTS` | A rate limit was hit; see `Retry-After` |
| 500 | `INTERNAL_ERROR` | Unexpected server error (details only in the server log) |

---

## 10. Trying it with curl

curl sends no `Origin` header, so the origin check lets it through. Keep the session in a cookie jar:

```bash
# Log in (303 + Set-Cookie). -c saves the cookie, -b sends it later.
curl -i -c jar.txt -X POST http://localhost:3000/login \
  -H "Content-Type: application/json" -d '{"username":"giannis_k","password":"<password>"}'

# Read my account page with the session
curl -b jar.txt http://localhost:3000/users/giannis_k

# Search events
curl "http://localhost:3000/events?location=Θεσσαλονίκη&date=2026-12-20"

# Reserve 2 seats (user id 2 = giannis_k, event 105)
curl -b jar.txt -X POST http://localhost:3000/users/2/events/105/reservation \
  -H "Content-Type: application/json" -d '{"numberOfTickets":2}'

# Log out
curl -b jar.txt -c jar.txt -X POST http://localhost:3000/logout
```

The mock accounts' passwords are in `data/dev-passwords.local.md` (local only, never committed).
All data lives in memory: **every server restart resets it** (sign-ups, sessions, events, bookings).
