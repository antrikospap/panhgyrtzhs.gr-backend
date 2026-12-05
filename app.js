import express from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import routes from './routes/index.js';
import { logger } from './middleware/logger.js';
import { errorHandler, AppError } from './middleware/errorHandler.js';
import { securityHeaders, compressResponses, apiLimiter, imageLimiter, originCheck, isAllowedOrigin } from './middleware/security.js';
import { resolveTrustProxy } from './config/proxy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const swaggerDocument = JSON.parse(readFileSync(path.join(__dirname, 'docs', 'swagger.json'), 'utf-8'));

/**
 * The configured Express application (middleware, routes, Swagger UI, error handling).
 */
const app = express();

// Behind a reverse proxy (Render, nginx, Heroku...) TRUST_PROXY makes rate limiting see the real
// client IP. Required in production (config/proxy.js).
const trustProxy = resolveTrustProxy();
if (trustProxy !== false) app.set('trust proxy', trustProxy);

/**
 * CORS: only the allowed origins (TRUSTED_ORIGINS + the API itself) may send the session cookie and
 * read responses. Any other origin gets no Access-Control-Allow-Origin header, so its page can
 * neither read API responses nor send credentialed JSON/PUT/DELETE requests (the preflight fails).
 */
const corsOptions = {
  origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
  credentials: true,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type'],
  exposedHeaders: ['Location', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
  maxAge: 600,
};
// Real preflights (OPTIONS + Access-Control-Request-Method) are answered here: browsers never send
// cookies with a preflight, so letting them reach the authentication gates would answer 401 and
// block the frontend's PUT/DELETE/JSON requests to protected URLs.
const answerPreflight = cors({ ...corsOptions, preflightContinue: false, optionsSuccessStatus: 204 });
// Every other request (including a plain OPTIONS) gets the CORS headers and continues to the routes,
// so protected URLs still apply their authentication gate to it.
const addCorsHeaders = cors({ ...corsOptions, preflightContinue: true });
const corsMiddleware = (req, res, next) =>
  (req.method === 'OPTIONS' && req.get('access-control-request-method') ? answerPreflight : addCorsHeaders)(req, res, next);

app.use(securityHeaders);
app.use(compressResponses);
app.use(logger);
app.use(express.json({ limit: '1mb' }));
app.use(corsMiddleware);
// CSRF protection: state-changing requests from pages that are not an allowed origin are refused.
app.use(originCheck);

app.use(
  '/images/events',
  imageLimiter,
  express.static(path.join(__dirname, 'public', 'images', 'events'), {
    maxAge: '1d',
    dotfiles: 'deny',
    index: false,
    redirect: false,
    setHeaders: (res) => res.set('Cross-Origin-Resource-Policy', 'cross-origin'),
  }),
  (req, res, next) => next(new AppError(`Route ${req.originalUrl} not found.`, 404, 'NOT_FOUND')),
);

if (process.env.NODE_ENV !== 'production') {
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));
}

app.use('/', apiLimiter, routes);

app.use((req, res, next) => {
  next(new AppError(`Route ${req.originalUrl} not found.`, 404, 'NOT_FOUND'));
});

app.use(errorHandler);

export default app;
