import ffmpeg from 'fluent-ffmpeg';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { pool } from '../db';
import { getStorage } from '../storage';
import { getRedis } from '../redis';
import { logger } from '../logger';

async function stitchRecording(recordingId: string): Promise<void> {
  logger.info('Stitching recording', { recordingId });

  const { rows: chunks } = await pool.query(
    `SELECT chunk_index, storage_key FROM recording_chunks WHERE recording_id = $1 ORDER BY chunk_index ASC`,
    [recordingId]
  );

  if (!chunks.length) {
    await pool.query(`UPDATE session_recordings SET status = 'failed' WHERE id = $1`, [recordingId]);
    return;
  }

  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'recording-'));
  const outputPath = path.join(tmpDir, 'output.mp4');
  const concatListPath = path.join(tmpDir, 'concat.txt');

  try {
    const storage = await getStorage();
    const chunkPaths: string[] = [];

    // Download all chunks
    for (const chunk of chunks) {
      const chunkPath = path.join(tmpDir, `chunk_${chunk.chunk_index}.webm`);
      const stream = await storage.read(chunk.storage_key);
      await new Promise<void>((resolve, reject) => {
        const ws = fs.createWriteStream(chunkPath);
        (stream as NodeJS.ReadableStream).pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
      });
      chunkPaths.push(chunkPath);
    }

    // Build concat list
    const listContent = chunkPaths.map((p) => `file '${p}'`).join('\n');
    await fs.promises.writeFile(concatListPath, listContent);

    // Run FFmpeg
    await new Promise<void>((resolve, reject) => {
      ffmpeg()
        .input(concatListPath)
        .inputOptions(['-f', 'concat', '-safe', '0'])
        .outputOptions(['-c:v', 'libx264', '-c:a', 'aac', '-movflags', '+faststart'])
        .output(outputPath)
        .on('end', () => resolve())
        .on('error', (err: Error) => reject(err))
        .run();
    });

    // Read output and save to storage
    const outputBuffer = await fs.promises.readFile(outputPath);
    const storageKey = `recordings/${recordingId}/output.mp4`;
    await storage.save(storageKey, outputBuffer);

    const stats = await fs.promises.stat(outputPath);

    await pool.query(
      `UPDATE session_recordings
       SET status = 'ready', storage_key = $1, file_size_bytes = $2, updated_at = NOW()
       WHERE id = $3`,
      [storageKey, stats.size, recordingId]
    );

    logger.info('Recording stitched successfully', { recordingId, storageKey });
  } catch (err) {
    logger.error('Stitch failed', { recordingId, err });
    await pool.query(`UPDATE session_recordings SET status = 'failed', updated_at = NOW() WHERE id = $1`, [recordingId]);
  } finally {
    // Cleanup temp files
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function startStitchWorker(): Promise<void> {
  try {
    const subscriber = await getRedis();
    // Create a separate subscriber connection
    const subClient = subscriber.duplicate();
    await subClient.connect();

    await subClient.subscribe('recording.stitch', async (message) => {
      try {
        const { recordingId } = JSON.parse(message);
        if (recordingId) await stitchRecording(recordingId);
      } catch (err) {
        logger.error('Stitch worker error', { err });
      }
    });

    logger.info('Stitch worker listening on recording.stitch');
  } catch (err) {
    logger.error('Failed to start stitch worker', { err });
  }
}
