import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.join(__dirname, '../../.env') });

import express from 'express';
import { logger } from './logger';
import uploadRouter from './routes/upload';
import recordingsRouter from './routes/recordings';
import { startStitchWorker } from './workers/stitch';

const app = express();
const PORT = process.env.PORT || 4009;

app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'recording-service' }));
app.use('/upload', uploadRouter);
app.use('/recordings', recordingsRouter);

startStitchWorker().catch((err) => logger.error('Stitch worker failed to start', { err }));

app.listen(PORT, () => {
  logger.info(`Recording service listening on port ${PORT}`);
});

export default app;
