import request from 'supertest';
import express from 'express';
import recordingsRouter from '../routes/recordings';

jest.mock('../db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../storage', () => ({
  getStorage: jest.fn().mockResolvedValue({ read: jest.fn(), delete: jest.fn() }),
}));
jest.mock('../middleware/auth', () => ({
  authenticate: (_req: any, _res: any, next: any) => next(),
}));

import { pool } from '../db';
const mockPool = pool as jest.Mocked<typeof pool>;

const app = express();
app.use(express.json());
app.use('/recordings', recordingsRouter);

describe('Recordings routes', () => {
  beforeEach(() => jest.clearAllMocks());

  it('GET / returns list for sessionId', async () => {
    const rows = [{ id: 'r1', session_id: 's1', status: 'ready' }];
    (mockPool.query as jest.Mock).mockResolvedValueOnce({ rows });
    const res = await request(app).get('/recordings?sessionId=s1');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
  });

  it('GET / returns 400 without sessionId', async () => {
    const res = await request(app).get('/recordings');
    expect(res.status).toBe(400);
  });

  it('GET /:id returns single recording', async () => {
    (mockPool.query as jest.Mock).mockResolvedValueOnce({ rows: [{ id: 'r1' }] });
    const res = await request(app).get('/recordings/r1');
    expect(res.status).toBe(200);
    expect(res.body.id).toBe('r1');
  });

  it('GET /:id returns 404 for unknown', async () => {
    (mockPool.query as jest.Mock).mockResolvedValueOnce({ rows: [] });
    const res = await request(app).get('/recordings/unknown');
    expect(res.status).toBe(404);
  });

  it('DELETE /:id removes recording', async () => {
    (mockPool.query as jest.Mock).mockResolvedValueOnce({ rows: [{ storage_key: 'recordings/r1/output.mp4' }] });
    const res = await request(app).delete('/recordings/r1');
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});
