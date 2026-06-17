// Mock DB for unit tests — returns empty results by default
export const db = {
  query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
};
