import { S3Client, DeleteObjectCommand, HeadObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Readable } from 'stream';
import { StorageDriver } from './index';

const BUCKET = process.env.S3_BUCKET || 'recordings';
const s3 = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  endpoint: process.env.S3_ENDPOINT,
  forcePathStyle: !!process.env.S3_ENDPOINT,
});

export class S3Storage implements StorageDriver {
  async save(key: string, data: Buffer | NodeJS.ReadableStream): Promise<void> {
    const Body = Buffer.isBuffer(data) ? data : Readable.from(data as any);
    const upload = new Upload({ client: s3, params: { Bucket: BUCKET, Key: key, Body } });
    await upload.done();
  }

  async read(key: string): Promise<NodeJS.ReadableStream> {
    const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    return res.Body as NodeJS.ReadableStream;
  }

  async delete(key: string): Promise<void> {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
  }

  async exists(key: string): Promise<boolean> {
    try {
      await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
      return true;
    } catch {
      return false;
    }
  }

  async getSignedUrl(key: string, expiresIn = 3600): Promise<string> {
    return getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn });
  }
}
