# panhgyrtzhs.gr backend

Node.js / Express API for **panhgyrtzhs.gr**, a platform for finding Greek festivals (panigyria):
users search events, reserve and pay for tickets, rate past events; providers publish events;
admins approve providers, events and accounts.

| | |
|---|---|
| Live API | https://panhgyrtzhs-gr-backend.onrender.com |
| API docs (Swagger UI) | `/api-docs` locally (disabled in production) |
| Frontend repo | [panhgyrtzhs.gr-frontend](https://github.com/antrikospap/panhgyrtzhs.gr-frontend) |

Data is **hardcoded mock data held in memory** (`data/`). Nothing is stored permanently: every restart or
deploy resets users, sessions, reservations and payments to the seed data.

## Requirements

- Node.js **22 or newer** (CI and Render use 22) and npm 10+.

## Run it locally

```bash
npm install
cp .env.example .env     # on Windows PowerShell: Copy-Item .env.example .env
```

Open `.env` and set `BETTER_AUTH_SECRET` to a random string of at least 32 characters. Generate one with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Never commit `.env` (it is in `.gitignore`) and never share the secret. Every developer uses their own.
The other values in `.env.example` already work for local development.
If you already have an older `.env`, add `FRONTEND_URL=http://localhost:5173`: the server does not start
without it, because every email link opens a frontend page.

```bash
npm run dev      # development, restarts on file changes
npm start        # plain start
```

The API listens on http://localhost:3000 and Swagger UI is at http://localhost:3000/api-docs.
To run the whole app, start this backend first and then the frontend (it expects `http://localhost:3000`
and the backend trusts `http://localhost:5173` by default).

### Test accounts

The mock users in `data/users.js` are seeded at startup (their passwords are in that file):

| Role | Usernames |
|---|---|
| ADMIN | `admin_maria` |
| USER | `giannis_k`, `eleni_p`, `kostas_d`, `sofia_m` (`nikos_b` is banned) |
| PROVIDER | `dimos_thessalonikis`, `politistikos_syllogos_larisas`, `panigyri_patras` (`paralia_events` is banned) |

Log in with `POST /login` (`username` or `email`, plus `password`). The session is a cookie.
Verification and password-reset emails are printed to the console in development.

## Tests

```bash
npm test                                                      # all tests
node --test --experimental-test-coverage --test-coverage-exclude="tests/**" "tests/**/*.test.js"   # with coverage
```

Tests use Node's built-in runner and call the API over HTTP against `app.listen(0)`. They need no
`.env` and no running server. Current coverage is about **98% of lines** (the assignment requires 80%);
CI fails if lines drop below 80%.

## API overview

The full contract is `docs/swagger.json`, served at `/api-docs`. Groups:

| Area | Endpoints |
|---|---|
| Public events | `GET /events`, `GET /events/{eventid}`, `GET /best-events`, `GET /recommendations/events` |
| Accounts | `POST /login`, `POST /logout`, `POST /usersignup`, `POST /providersignup`, `/password-reset`, `/users/{username}` (GET/PUT/DELETE), sessions, `GET /email-change` |
| User actions | `/users/{userid}/my-events`, `.../events/{eventid}` (interest), `.../reservation`, `.../payment`, `.../past-events/{eventid}` (rating), `.../recommendations/events` |
| Providers | `/providers/{providerid}`, `.../events` (create, edit, delete), `.../subscription`, deletion requests |
| Admin | `GET /users`, `PUT /users/{userid}/status`, provider registration requests, `GET /events/pending`, `PUT /events/{eventid}/status`, deletion requests |

All responses use the envelope `{ "success": bool, "data": ..., "error": ..., "message": "..." }`.

## Project structure

```
config/        constants, auth (Better Auth), allowed origins, proxy settings
controllers/   request/response handling
data/          hardcoded mock data (users, events, reservations, payments, ...)
docs/          swagger.json
middleware/    auth, validation, error handling, logging, security
routes/        Express routers
services/      business logic
tests/         integration tests (npm test)
utils/         helpers and validators
app.js         Express app          server.js   entry point
```

Layering is routes → controllers → services → data. Project rules are in `CLAUDE.md`.

## CI/CD and deployment

`.github/workflows/ci-cd.yml`:

1. On every pull request to `main` or `dev`, and on every push to `main`: install, run all tests and
   require at least 80% line coverage.
2. On a push to `main` only, and only if step 1 passed: call the Render **deploy hook**
   (GitHub secret `RENDER_DEPLOY_HOOK`).

Render's Auto-Deploy is turned off, so this workflow is the only way a deploy starts.
Production settings (environment variables, cookies, known limits) are in [DEPLOYMENT.md](DEPLOYMENT.md).

## Branches

`main` is the production branch. Everyone works on their own branch and opens a pull request into `dev`;
`dev` is merged into `main` when it is green. Never commit `.env` or `node_modules/`.
