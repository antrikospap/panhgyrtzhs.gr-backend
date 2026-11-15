import express from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import routes from './routes/index.js';
import { logger } from './middleware/logger.js';
import { errorHandler, AppError } from './middleware/errorHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const swaggerDocument = JSON.parse(readFileSync(path.join(__dirname, 'docs', 'swagger.json'), 'utf-8'));

/**
 * The configured Express application (middleware, routes, Swagger UI, error handling).
 */
const app = express();

app.use(cors());
app.use(express.json());
app.use(logger);

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

app.use('/', routes);

app.use((req, res, next) => {
  next(new AppError(`Route ${req.originalUrl} not found.`, 404, 'NOT_FOUND'));
});

app.use(errorHandler);

export default app;
