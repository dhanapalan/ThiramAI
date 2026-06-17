import { createClient } from 'redis';
import { logger } from './logger';

const client = createClient({ url: process.env.REDIS_URL || 'redis://localhost:6379' });
client.on('error', (err) => logger.error('Redis error', { err }));

export async function getRedis() {
  if (!client.isOpen) await client.connect();
  return client;
}
