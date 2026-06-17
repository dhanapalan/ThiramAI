export interface StorageDriver {
  save(key: string, data: Buffer | NodeJS.ReadableStream): Promise<void>;
  read(key: string): Promise<NodeJS.ReadableStream>;
  delete(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  getSignedUrl?(key: string, expiresIn?: number): Promise<string>;
}

const driver = process.env.STORAGE_DRIVER || 'local';

export async function getStorage(): Promise<StorageDriver> {
  if (driver === 's3') {
    const { S3Storage } = await import('./s3');
    return new S3Storage();
  }
  const { LocalStorage } = await import('./local');
  return new LocalStorage();
}
