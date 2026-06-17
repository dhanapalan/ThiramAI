import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../db';
import { getStorage } from '../storage';
import { optionalAuth, AuthRequest } from '../middleware/auth';
import { getRedis } from '../redis';
import { logger } from '../logger';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// POST /upload/init
router.post('/init', optionalAuth, async (req: AuthRequest, res) => {
  const { sessionId, sessionType = 'session', mimeType = 'video/webm', totalChunks = 0 } = req.body;
  if (!sessionId) return res.status(400).json({ error: 'sessionId required' });

  try {
    const id = uuidv4();
    const kind = sessionType === 'room_scan' ? 'room_scan' : 'session';
    await pool.query(
      `INSERT INTO session_recordings (id, session_id, kind, status, mime_type, total_chunks, recording_started_at)
       VALUES ($1, $2, $3, 'uploading', $4, $5, NOW())`,
      [id, sessionId, kind, mimeType, totalChunks]
    );
    res.json({ recordingId: id });
  } catch (err) {
    logger.error('init error', { err });
    res.status(500).json({ error: 'Internal error' });
  }
});

// POST /upload/chunk
router.post('/chunk', optionalAuth, upload.single('file'), async (req: AuthRequest, res) => {
  const { recordingId, chunkIndex, total } = req.body;
  const file = req.file;

  if (!recordingId || chunkIndex === undefined || !file) {
    return res.status(400).json({ error: 'recordingId, chunkIndex, and file required' });
  }

  const idx = parseInt(chunkIndex, 10);
  const storageKey = `chunks/${recordingId}/${idx}.webm`;

  try {
    const storage = await getStorage();
    await storage.save(storageKey, file.buffer);

    await pool.query(
      `INSERT INTO recording_chunks (id, recording_id, chunk_index, storage_key, size_bytes)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (recording_id, chunk_index) DO UPDATE SET storage_key = EXCLUDED.storage_key, size_bytes = EXCLUDED.size_bytes`,
      [uuidv4(), recordingId, idx, storageKey, file.size]
    );

    await pool.query(
      `UPDATE session_recordings SET received_chunks = received_chunks + 1, updated_at = NOW()
       WHERE id = $1`,
      [recordingId]
    );

    if (total && parseInt(total, 10) > 0) {
      await pool.query(
        `UPDATE session_recordings SET total_chunks = $1 WHERE id = $2`,
        [parseInt(total, 10), recordingId]
      );
    }

    res.json({ ok: true, chunkIndex: idx });
  } catch (err) {
    logger.error('chunk upload error', { err });
    res.status(500).json({ error: 'Internal error' });
  }
});

// POST /upload/finalize
router.post('/finalize', optionalAuth, async (req: AuthRequest, res) => {
  const { recordingId } = req.body;
  if (!recordingId) return res.status(400).json({ error: 'recordingId required' });

  try {
    const { rows } = await pool.query(
      `SELECT received_chunks FROM session_recordings WHERE id = $1`,
      [recordingId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Recording not found' });

    const totalChunks = rows[0].received_chunks;
    await pool.query(
      `UPDATE session_recordings SET total_chunks = $1, status = 'stitching', recording_ended_at = NOW(), updated_at = NOW() WHERE id = $2`,
      [totalChunks, recordingId]
    );

    // Publish stitch job
    try {
      const redis = await getRedis();
      await redis.publish('recording.stitch', JSON.stringify({ recordingId }));
    } catch (redisErr) {
      logger.warn('Redis publish failed, stitch must be triggered manually', { redisErr });
    }

    res.json({ ok: true, recordingId, totalChunks });
  } catch (err) {
    logger.error('finalize error', { err });
    res.status(500).json({ error: 'Internal error' });
  }
});

// GET /upload/status/:id
router.get('/status/:id', optionalAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, session_id, kind, status, total_chunks, received_chunks, storage_key, duration_seconds, created_at, updated_at
       FROM session_recordings WHERE id = $1`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Internal error' });
  }
});

export default router;
