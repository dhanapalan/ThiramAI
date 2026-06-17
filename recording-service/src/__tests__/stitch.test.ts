import { startStitchWorker } from '../workers/stitch';

jest.mock('../db', () => ({ pool: { query: jest.fn() } }));
jest.mock('../storage', () => ({
  getStorage: jest.fn().mockResolvedValue({
    read: jest.fn(),
    save: jest.fn().mockResolvedValue(undefined),
  }),
}));
jest.mock('../redis', () => ({
  getRedis: jest.fn().mockResolvedValue({
    duplicate: jest.fn().mockReturnValue({
      connect: jest.fn().mockResolvedValue(undefined),
      subscribe: jest.fn().mockResolvedValue(undefined),
    }),
  }),
}));
jest.mock('fluent-ffmpeg');

describe('Stitch worker', () => {
  it('starts without throwing', async () => {
    await expect(startStitchWorker()).resolves.not.toThrow();
  });
});
