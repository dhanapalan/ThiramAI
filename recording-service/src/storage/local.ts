import fs from 'fs';
import path from 'path';
import { StorageDriver } from './index';

const BASE_PATH = process.env.LOCAL_STORAGE_PATH || '/data/recordings';

export class LocalStorage implements StorageDriver {
  private fullPath(key: string) {
    return path.join(BASE_PATH, key);
  }

  async save(key: string, data: Buffer | NodeJS.ReadableStream): Promise<void> {
    const p = this.fullPath(key);
    await fs.promises.mkdir(path.dirname(p), { recursive: true });
    if (Buffer.isBuffer(data)) {
      await fs.promises.writeFile(p, data);
    } else {
      await new Promise<void>((resolve, reject) => {
        const ws = fs.createWriteStream(p);
        (data as NodeJS.ReadableStream).pipe(ws);
        ws.on('finish', resolve);
        ws.on('error', reject);
      });
    }
  }

  async read(key: string): Promise<NodeJS.ReadableStream> {
    return fs.createReadStream(this.fullPath(key));
  }

  async delete(key: string): Promise<void> {
    await fs.promises.unlink(this.fullPath(key)).catch(() => {});
  }

  async exists(key: string): Promise<boolean> {
    try {
      await fs.promises.access(this.fullPath(key));
      return true;
    } catch {
      return false;
    }
  }
}
