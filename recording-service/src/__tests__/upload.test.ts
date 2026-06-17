import request from 'supertest';
import express from 'express';
import uploadRouter from '../routes/upload';

// Mock dependencies
jest.mock('../db', () => ({
  pool: { query: jest.fn() },
}));
jest.mock('../storage', () => ({
  getStorage: jest.fn().mockResolvedValue({
    save: jest.fn().mockResolvedValue(undefined),
  }),
}));
jest.mock('../redis', () => ({
  getRedis: jest.fn().mockResolvedValue({ publish: jest.fn().mockResolvedValue(1) }),
}));
jest.mock('../middleware/auth', () => ({
  authenticate: (_req: any, _res: any, next: any) => next(),
  optionalAuth: (_req: any, _res: any, next: any) => next(),
}));
jest.mock('uuid', () => ({ v4: jest.fn(() => 'test-uuid-1234') }));

import { pool } from '../db';
const mockPool = pool as jest.Mocked<typeof pool>;

const app = express();
app.use(express.json());
app.use('/upload', uploadRouter);

describe('Upload routes', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('POST /upload/init', () => {
    it('returns recordingId on success', async () => {
      (mockPool.query as jest.Mock).mockResolvedValueOnce({ rows: [], rowCount: 1 });
      const res = await request(app)
        .post('/upload/init')
        .send({ sessionId: 'session-1', sessionType: 'session' });
      expect(res.status).toBe(200);
      expect(res.body.recordingId).toBe('test-uuid-1234');
    });

    it('returns 400 when sessionId missing', async () => {
      const res = await request(app).post('/upload/init').send({});
      expect(res.status).toBe(400);
    });
  });

  describe('POST /upload/finalize', () => {
    it('publishes stitch job and returns ok', async () => {
      (mockPool.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [{ received_chunks: 5 }] })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });
      const res = await request(app)
        .post('/upload/finalize')
        .send({ recordingId: 'test-uuid-1234' });
      expect(res.status).toBe(200);
      expect(res.body.ok).toBe(true);
      expect(res.body.totalChunks).toBe(5);
    });

    it('returns 400 when recordingId missing', async () => {
      const res = await request(app).post('/upload/finalize').send({});
      expect(res.status).toBe(400);
    });
  });

  describe('GET /upload/status/:id', () => {
    it('returns recording data', async () => {
      const row = { id: 'test-uuid-1234', status: 'uploading', received_chunks: 3, total_chunks: 5 };
      (mockPool.query as jest.Mock).mockResolvedValueOnce({ rows: [row] });
      const res = await request(app).get('/upload/status/test-uuid-1234');
      expect(res.status).toBe(200);
      expect(res.body.id).toBe('test-uuid-1234');
    });

    it('returns 404 for unknown id', async () => {
      (mockPool.query as jest.Mock).mockResolvedValueOnce({ rows: [] });
      const res = await request(app).get('/upload/status/unknown');
      expect(res.status).toBe(404);
    });
  });
});
