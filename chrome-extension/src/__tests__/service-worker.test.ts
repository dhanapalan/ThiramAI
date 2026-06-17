const mockTabs = {
  onActivated: { addListener: jest.fn() },
  onCreated: { addListener: jest.fn() },
  onRemoved: { addListener: jest.fn() },
  update: jest.fn().mockResolvedValue({}),
  remove: jest.fn().mockResolvedValue({}),
  sendMessage: jest.fn().mockResolvedValue({}),
};

const mockAlarms = {
  create: jest.fn(),
  clear: jest.fn(),
  onAlarm: { addListener: jest.fn() },
};

const mockStorage = {
  session: {
    set: jest.fn(),
    get: jest.fn().mockImplementation((_key: string, cb: any) => cb({})),
    remove: jest.fn(),
  },
};

const mockRuntime = {
  onMessage: { addListener: jest.fn() },
  onMessageExternal: { addListener: jest.fn() },
  getManifest: jest.fn().mockReturnValue({ version: '1.0.0' }),
};

(global as any).chrome = {
  tabs: mockTabs,
  alarms: mockAlarms,
  storage: mockStorage,
  runtime: mockRuntime,
};

// Mock fetch
(global as any).fetch = jest.fn().mockResolvedValue({ ok: true });

describe('Service worker', () => {
  it('registers all chrome event listeners', () => {
    // Import triggers listener registration
    jest.isolateModules(() => {
      require('../background/service-worker');
    });
    expect(mockRuntime.onMessage.addListener).toHaveBeenCalled();
    expect(mockTabs.onActivated.addListener).toHaveBeenCalled();
    expect(mockTabs.onCreated.addListener).toHaveBeenCalled();
    expect(mockTabs.onRemoved.addListener).toHaveBeenCalled();
    expect(mockAlarms.onAlarm.addListener).toHaveBeenCalled();
  });
});
