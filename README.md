# Panhgyrtzhs BACKEND

Node.js / Express backend for the panhgyrtzhs.gr project.

> Project description, setup instructions and API documentation will be added as the project develops.

## Project Structure

```
panhgyrtzhs.gr-backend/
├── config/        # Configuration (database.js, constants.js, ...)
├── controllers/   # Controller functions (handle requests/responses)
├── middleware/    # auth.js, validation.js, errorHandler.js, logger.js
├── models/        # Data models (Mongoose schemas if MongoDB is used)
├── routes/        # Express routers for each resource
├── services/      # Business logic layer
├── utils/         # responses.js, validators.js, helpers.js
├── app.js         # Express app setup (to be added)
├── server.js      # Entry point - starts the server (to be added)
├── package.json   # Dependencies (to be added)
├── .env.example   # Example environment variables (to be added)
└── .gitignore     # Git ignore rules
```

## Notes for Contributors

- Never commit `.env` or `node_modules/`. They are already listed in `.gitignore`.
- Add any new environment variable to `.env.example` (without real secret values) so others know it exists.
- The `.gitkeep` files only exist so Git tracks empty folders. Delete a folder's `.gitkeep` once real files are added to it.
