import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { ensureSchema } from './db.js';
import boardRoutes from './routes/boardRoutes.js';
import cardRoutes from './routes/cardRoutes.js';
import aiRoutes from './routes/aiRoutes.js';

const app = express();
const port = Number(process.env.PORT || 5000);
const allowedOrigins = new Set(
  (process.env.CORS_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
);

app.disable('x-powered-by');

function publicErrorMessage(error, status) {
  if (status >= 500) return 'Something went wrong';
  if (status === 413) return 'Request body is too large';
  if (error.type === 'entity.parse.failed') return 'Request body must be valid JSON';
  return error.message || 'Request could not be processed';
}

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    const error = new Error('Origin is not allowed by CORS');
    error.status = 403;
    return callback(error);
  }
}));
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'kanban-ai-backend' });
});

app.use('/api/board', boardRoutes);
app.use('/api/cards', cardRoutes);
app.use('/api/ai', aiRoutes);

app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ message: publicErrorMessage(err, status) });
});

await ensureSchema();

app.listen(port, () => {
  console.log(`Backend listening on port ${port}`);
});
