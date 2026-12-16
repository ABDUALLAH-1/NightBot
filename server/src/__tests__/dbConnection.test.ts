import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  resolveNightbotDbOptions,
  ensureNightbotDbName,
  applyDnsFallbackIfNeeded,
} from '../db/connection.js';

describe('MongoDB isolated connection', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('always binds an isolated database name defaulting to nightbot', () => {
    expect(ensureNightbotDbName(undefined)).toBe('nightbot');
    expect(ensureNightbotDbName('')).toBe('nightbot');
    expect(ensureNightbotDbName('  nightbot_prod  ')).toBe('nightbot_prod');
  });

  it('constructs mongoose ConnectOptions with isolated dbName and safe pool limits', () => {
    const opts = resolveNightbotDbOptions('nightbot');
    expect(opts.dbName).toBe('nightbot');
    expect(opts.maxPoolSize).toBeGreaterThanOrEqual(5);
    expect(opts.serverSelectionTimeoutMS).toBeGreaterThanOrEqual(5000);
  });

  it('configures DNS servers when SRV resolution fails with ECONNREFUSED', async () => {
    const setServers = vi.fn();
    const retryConnect = vi.fn().mockResolvedValue('connected');
    const err = Object.assign(new Error('querySrv ECONNREFUSED _mongodb._tcp.cluster.mongodb.net'), {
      code: 'ECONNREFUSED',
    });

    const result = await applyDnsFallbackIfNeeded(err, ['1.1.1.1', '8.8.8.8'], {
      setServers,
      retryConnect,
    });

    expect(setServers).toHaveBeenCalledWith(['1.1.1.1', '8.8.8.8']);
    expect(retryConnect).toHaveBeenCalledTimes(1);
    expect(result).toBe('connected');
  });

  it('rethrows non-SRV errors without mutating DNS servers', async () => {
    const setServers = vi.fn();
    const retryConnect = vi.fn();
    const err = new Error('Authentication failed');

    await expect(
      applyDnsFallbackIfNeeded(err, ['1.1.1.1'], { setServers, retryConnect })
    ).rejects.toThrow('Authentication failed');

    expect(setServers).not.toHaveBeenCalled();
    expect(retryConnect).not.toHaveBeenCalled();
  });
});
