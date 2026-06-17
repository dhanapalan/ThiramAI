import { Router } from 'express';
import { pool } from '../db';
import { getStorage } from '../storage';
import { authenticate } from '../middleware/auth';
import { logger } from '../logger';

const router = Router();

// GET / — list recordings for a session
router.get('/', authenticate, async (req, res) => {
  const { sessionId, kind } = req.query;
  if (!sessionId) return res.status(400).json({ error: 'sessionId required' });

  try {
    const params: any[] = [sessionId];
    let q = `SELECT id, session_id, kind, status, storage_key, mime_type, file_size_bytes, duration_seconds, created_at FROM session_recordings WHERE session_id = $1`;
    if (kind) { q += ` AND kind = $2`; params.push(kind); }
    q += ` ORDER BY created_at DESC`;
    const { rows } = await pool.query(q, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Internal error' });
  }
});

// GET /:id — get single recording metadata
router.get('/:id', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM session_recordings WHERE id = $1`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Internal error' });
  }
});

// GET /:id/stream — stream the stitched recording
router.get('/:id/stream', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT storage_key, mime_type, file_size_bytes FROM session_recordings WHERE id = $1 AND status = 'ready'`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Recording not ready' });

    const { storage_key, mime_type, file_size_bytes } = rows[0];
    const storage = await getStorage();

    res.setHeader('Content-Type', mime_type || 'video/mp4');
    if (file_size_bytes) res.setHeader('Content-Length', file_size_bytes);
    res.setHeader('Accept-Ranges', 'bytes');

    // Try signed URL first (S3)
    if ((storage as any).getSignedUrl) {
      const url = await (storage as any).getSignedUrl(storage_key, 3600);
      return res.redirect(url);
    }

    const stream = await storage.read(storage_key);
    (stream as NodeJS.ReadableStream).pipe(res);
  } catch (err) {
    logger.error('stream error', { err });
    res.status(500).json({ error: 'Internal error' });
  }
});

// DELETE /:id
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `DELETE FROM session_recordings WHERE id = $1 RETURNING storage_key`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ error: 'Not found' });

    if (rows[0].storage_key) {
      const storage = await getStorage();
      await storage.delete(rows[0].storage_key).catch(() => {});
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Internal error' });
  }
});

export default router;
