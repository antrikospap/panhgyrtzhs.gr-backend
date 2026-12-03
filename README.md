# Panhgyrtzhs BACKEND

Node.js / Express backend for the panhgyrtzhs.gr project.

> Project description, setup instructions and API documentation will be added as the project develops.

## Project Structure

```
panhgyrtzhs.gr-backend/
├── config/        # Configuration (constants.js, auth.js, origins.js, proxy.js)
├── controllers/   # Controller functions (handle requests/responses)
├── data/          # Hardcoded mock data (users, events, reservations, ...)
├── docs/          # swagger.json (served at /api-docs)
├── middleware/    # auth.js, validation.js, errorHandler.js, logger.js, security.js
├── routes/        # Express routers for each resource
├── scripts/       # One-off dev scripts (hash-passwords.js)
├── services/      # Business logic layer
├── tests/         # Integration tests (npm test)
├── utils/         # responses.js, validators.js, helpers.js, ...
├── app.js         # Express app setup
├── server.js      # Entry point - starts the server
├── package.json   # Dependencies and scripts
├── .env.example   # Example environment variables
└── .gitignore     # Git ignore rules
```

## Notes for Contributors

- Never commit `.env` or `node_modules/`. They are already listed in `.gitignore`.
- Add any new environment variable to `.env.example` (without real secret values) so others know it exists.
- The `.gitkeep` files only exist so Git tracks empty folders. Delete a folder's `.gitkeep` once real files are added to it.

## Deploying on Render

The full step-by-step checklist, including the blockers to solve first, is in [DEPLOYMENT.md](DEPLOYMENT.md).

Set these environment variables on the API's Render web service (see `.env.example` for details):

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `BETTER_AUTH_SECRET` | 32+ random characters |
| `BETTER_AUTH_URL` | the API's public https:// URL |
| `TRUST_PROXY` | `1` (Render runs one proxy in front of the app) |
| `TRUSTED_ORIGINS` | the frontend's https:// origin |
| `FRONTEND_URL` | the frontend's public https:// URL (email links open its pages; required) |
| `CROSS_SITE_COOKIES` | see below |
| `EMAIL_TRANSPORT` + `SMTP_*` + `EMAIL_FROM` | a real SMTP provider |

`onrender.com` is a public suffix: `myapp.onrender.com` and `myapi.onrender.com` are **different sites**
for the browser, so the default `SameSite=Lax` session cookie is not sent with the frontend's requests.
Pick one setup:

1. **Recommended: one domain.** Put custom domains on both services (e.g. `panhgyrtzhs.gr` and
   `api.panhgyrtzhs.gr`), or proxy `/api/*` through a rewrite rule of the frontend's static site.
   Keep `CROSS_SITE_COOKIES=false`. This works in every browser.
2. **Two `onrender.com` hosts.** Set `CROSS_SITE_COOKIES=true`. The cookie becomes
   `SameSite=None; Secure; Partitioned`, which only the frontend's pages can use. Safari versions
   before 26.2 may refuse it, so logging in can fail there.

The frontend must call the API with credentials (`fetch(url, { credentials: 'include' })`) and send JSON
(`Content-Type: application/json`).
