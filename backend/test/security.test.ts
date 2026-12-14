import { describe, it, expect, afterEach } from 'vitest';
import { api } from './helpers';

afterEach(() => {
  delete process.env.AUTH_RATE_LIMIT;
  delete process.env.CORS_ORIGINS;
  process.env.NODE_ENV = 'test';
});

describe('security middleware', () => {
  it('rate-limits login attempts', async () => {
    process.env.AUTH_RATE_LIMIT = '3';
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await api().post('/api/auth/login').send({ email: 'nobody@x.test', password: 'nope' })).status);
    expect(codes.slice(0, 3)).toEqual([401, 401, 401]);
    expect(codes[3]).toBe(429);
  });

  it('CORS allow-list: listed origin allowed, others not', async () => {
    process.env.CORS_ORIGINS = 'https://admin.golink.test';
    const ok = await api().get('/health').set('Origin', 'https://admin.golink.test');
    expect(ok.headers['access-control-allow-origin']).toBe('https://admin.golink.test');
    const bad = await api().get('/health').set('Origin', 'https://evil.test');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('production with no allow-list rejects cross-origin browsers; native apps (no Origin) still work', async () => {
    process.env.NODE_ENV = 'production';
    const bad = await api().get('/health').set('Origin', 'https://evil.test');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    const native = await api().get('/health');
    expect(native.status).toBe(200);
  });

  it('sets security headers', async () => {
    const r = await api().get('/health');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
  });
});
