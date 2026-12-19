import argon2 from 'argon2';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/mailer.js', () => ({ sendCodeEmail: async () => {} }));

import { buildApp } from '../app.js';
import { AdminAction } from '../models/AdminAction.js';
import { Credential } from '../models/Credential.js';
import { User } from '../models/User.js';
import { ACCESS_COOKIE, signAccessToken } from '../lib/tokens.js';
import { cred, decryptValue, encryptValue } from '../services/credentials.service.js';

const app = buildApp();
let n = 0;
async function admin(opts: { adminRole?: string; adminPermissions?: string[] } = {}) {
  n++;
  const u = await User.create({ email: `cr${n}@example.com`, username: `cr${n}`, usernameLower: `cr${n}`, passwordHash: await argon2.hash('Passw0rd!x'), isVerified: true, role: 'admin', ...opts });
  return `${ACCESS_COOKIE}=${signAccessToken(String(u._id), 'admin')}`;
}
const put = (c: string, body: object) => request(app).put('/api/v1/admin/credentials').set('Cookie', c).send(body);

describe('provider credentials from the admin panel', () => {
  it('encrypts and decrypts, and the stored text is not the secret', () => {
    const stored = encryptValue('sk-secret-1234');
    expect(stored).not.toContain('secret');
    expect(decryptValue(stored)).toBe('sk-secret-1234');
  });

  it('saves in production with no CREDENTIALS_ENCRYPTION_KEY (the JWT secret is used)', async () => {
    const { env } = await import('../config/env.js');
    const saved = { node: env.NODE_ENV, key: env.CREDENTIALS_ENCRYPTION_KEY };
    env.NODE_ENV = 'production';
    env.CREDENTIALS_ENCRYPTION_KEY = undefined;
    try {
      expect(decryptValue(encryptValue('works-without-a-key'))).toBe('works-without-a-key');
    } finally {
      env.NODE_ENV = saved.node;
      env.CREDENTIALS_ENCRYPTION_KEY = saved.key;
    }
  });

  it('a login saved or set under the old DaisySMS name still works as DARASMS_API_KEY', async () => {
    process.env.DAISYSMS_API_KEY = 'old-name-key';
    delete process.env.DARASMS_API_KEY;
    expect(cred('DARASMS_API_KEY')).toBe('old-name-key');
    process.env.DARASMS_API_KEY = 'new-name-key';
    expect(cred('DARASMS_API_KEY')).toBe('new-name-key');
    delete process.env.DAISYSMS_API_KEY;
    delete process.env.DARASMS_API_KEY;
  });

  it('saves encrypted, never returns the secret, and the server uses it over .env', async () => {
    const c = await admin();
    process.env.PEAKERR_API_KEY = 'from-env-0000';
    const res = await put(c, { name: 'PEAKERR_API_KEY', value: 'super-secret-a9f2', password: 'Passw0rd!x' });
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('super-secret');
    const f = res.body.groups.flatMap((g: any) => g.fields).find((x: any) => x.name === 'PEAKERR_API_KEY');
    expect(f).toMatchObject({ isSet: true, source: 'admin', preview: '••••a9f2' });
    expect(cred('PEAKERR_API_KEY')).toBe('super-secret-a9f2');
    const row = await Credential.findOne({ name: 'PEAKERR_API_KEY' });
    expect(row!.value).not.toContain('super-secret');
    const log = await AdminAction.findOne({ action: 'credential_save' });
    expect(JSON.stringify(log)).not.toContain('super-secret');

    // removing it falls back to .env
    const del = await request(app).delete('/api/v1/admin/credentials').set('Cookie', c).send({ name: 'PEAKERR_API_KEY', password: 'Passw0rd!x' });
    expect(del.status).toBe(200);
    expect(cred('PEAKERR_API_KEY')).toBe('from-env-0000');
    delete process.env.PEAKERR_API_KEY;
  });

  it('lets a super admin copy one value with their password, and logs it without the value', async () => {
    const c = await admin();
    const reveal = (cookie: string, password: string) => request(app).post('/api/v1/admin/credentials/reveal').set('Cookie', cookie).send({ name: 'PEAKERR_API_KEY', password });
    await put(c, { name: 'PEAKERR_API_KEY', value: 'copy-me-7777', password: 'Passw0rd!x' });

    expect((await reveal(c, 'wrong')).status).toBe(400);
    expect((await reveal(await admin({ adminRole: 'finance_officer' }), 'Passw0rd!x')).status).toBe(403);
    const ok = await reveal(c, 'Passw0rd!x');
    expect(ok.body).toEqual({ value: 'copy-me-7777' });
    expect(ok.headers['cache-control']).toBe('no-store');
    const log = await AdminAction.findOne({ action: 'credential_copy' });
    expect(log).toBeTruthy();
    expect(JSON.stringify(log)).not.toContain('copy-me');
  });

  it('needs the right password and a known name', async () => {
    const c = await admin();
    const bad = await put(c, { name: 'PEAKERR_API_KEY', value: 'x', password: 'wrong' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('invalid_current_password');
    expect((await put(c, { name: 'JWT_ACCESS_SECRET', value: 'x', password: 'Passw0rd!x' })).status).toBe(400);
  });

  it('is for super admins only', async () => {
    const c = await admin({ adminRole: 'finance_officer' });
    expect((await request(app).get('/api/v1/admin/credentials').set('Cookie', c)).status).toBe(403);
    expect((await put(c, { name: 'PEAKERR_API_KEY', value: 'x', password: 'Passw0rd!x' })).status).toBe(403);
  });
});
