import express from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import routes from './routes/index.js';
import { logger } from './middleware/logger.js';
import { errorHandler, AppError } from './middleware/errorHandler.js';
import { securityHeaders, compressResponses, apiLimiter } from './middleware/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const swaggerDocument = JSON.parse(readFileSync(path.join(__dirname, 'docs', 'swagger.json'), 'utf-8'));

/**
 * The configured Express application (middleware, routes, Swagger UI, error handling).
 */
const app = express();

// Behind a reverse proxy (nginx, Render, Heroku...) set TRUST_PROXY=1 so rate limiting sees the real client IP.
if (process.env.TRUST_PROXY) {
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
}

app.use(securityHeaders);
app.use(compressResponses);
app.use(logger);
app.use(express.json({ limit: '1mb' }));
// preflightContinue: CORS headers are added, but OPTIONS requests continue to the routes instead of
// being answered here, so protected URLs (e.g. /users/:username) apply their authentication gate to
// OPTIONS too. Express answers OPTIONS for public routes automatically (200 with an Allow header).
app.use(cors({ preflightContinue: true }));

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

app.use('/', apiLimiter, routes);

app.use((req, res, next) => {
  next(new AppError(`Route ${req.originalUrl} not found.`, 404, 'NOT_FOUND'));
});

app.use(errorHandler);

export default app;
