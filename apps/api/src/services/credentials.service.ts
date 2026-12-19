import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { CREDENTIAL_GROUPS, findCredentialField, type CredentialGroupView, type RemoveCredentialBody, type RevealCredentialBody, type SaveCredentialBody } from '@numvexs/shared';
import { env } from '../config/env.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { AdminAction } from '../models/AdminAction.js';
import { Credential } from '../models/Credential.js';
import { User } from '../models/User.js';

/*
 * Provider logins saved from the admin panel.
 *  - Stored encrypted (AES-256-GCM). The key is made from CREDENTIALS_ENCRYPTION_KEY when the server has one, otherwise from the server's
 *    JWT secret, so saving works with no extra setting. Changing that secret (or adding CREDENTIALS_ENCRYPTION_KEY later) makes
 *    already-saved logins unreadable: the server then uses the .env value and logs it, and the logins must be saved again.
 *  - The rest of the code reads them with `cred('NAME')`: synchronous, from memory (refreshed at start-up, every 30 seconds, and
 *    the moment an admin saves). A value saved in the panel wins; otherwise the .env value is used, so existing setups keep working.
 *  - Secrets are never in the page list and never logged. A super admin can copy one value at a time by typing their password
 *    again; the audit log records who copied or changed which name, never the value.
 */
const cache = new Map<string, string>();
// A login that was renamed keeps working under its old name (in .env or saved in the panel): new name -> old name.
const OLD_NAMES: Record<string, string> = { DARASMS_API_KEY: 'DAISYSMS_API_KEY' };
const saved = (name: string) => cache.get(name) || (OLD_NAMES[name] ? cache.get(OLD_NAMES[name]!) : undefined);
const fromEnv = (name: string) => process.env[name] || (OLD_NAMES[name] ? process.env[OLD_NAMES[name]!] : undefined);
let loadedAt = 0;
const TTL_MS = 30_000;

const encryptionKey = () => {
  const secret = env.CREDENTIALS_ENCRYPTION_KEY ?? env.JWT_ACCESS_SECRET; // JWT_ACCESS_SECRET is always set (the server will not start without it)
  return createHash('sha256').update(secret).digest();
};

export function encryptValue(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

export function decryptValue(stored: string): string {
  const [iv, tag, data] = stored.split('.').map((p) => Buffer.from(p, 'base64'));
  const d = createDecipheriv('aes-256-gcm', encryptionKey(), iv!);
  d.setAuthTag(tag!);
  return Buffer.concat([d.update(data!), d.final()]).toString('utf8');
}

/** The value for `name`: saved in the admin panel, else from .env, else undefined. */
export function cred(name: string): string | undefined {
  if (Date.now() - loadedAt > TTL_MS) {
    loadedAt = Date.now(); // one refresh at a time
    loadCredentials().catch((err) => console.error('[credentials] refresh failed:', (err as Error).message));
  }
  return saved(name) || fromEnv(name) || (env as Record<string, unknown>)[name]?.toString() || undefined;
}

/**
 * True when every required login of a provider has a value (admin panel or .env). `provider` is a CREDENTIAL_GROUPS id,
 * which is the provider name used in lib/servers.ts ("daisysms", "pikasim", ...). A provider not in the list counts as set up.
 */
export function providerConfigured(provider: string): boolean {
  const group = CREDENTIAL_GROUPS.find((g) => g.id === provider);
  return !group || group.fields.every((f) => f.optional || Boolean(cred(f.name)));
}

export async function loadCredentials(): Promise<void> {
  const rows = await Credential.find().lean();
  const next = new Map<string, string>();
  for (const r of rows) {
    try {
      next.set(r.name, decryptValue(r.value));
    } catch {
      console.error(`[credentials] could not decrypt ${r.name} (was the encryption key changed?): using the .env value`);
    }
  }
  cache.clear();
  for (const [k, v] of next) cache.set(k, v);
  loadedAt = Date.now();
}

const mask = (v: string) => `••••${v.slice(-4)}`;

export async function credentialsView(): Promise<CredentialGroupView[]> {
  const rows = new Map((await Credential.find().lean()).map((r) => [r.name, r]));
  return CREDENTIAL_GROUPS.map((g) => ({
    ...g,
    fields: g.fields.map((f) => {
      const savedValue = saved(f.name);
      const value = savedValue || fromEnv(f.name) || undefined;
      const row = rows.get(f.name);
      return {
        ...f,
        isSet: Boolean(value),
        source: savedValue ? ('admin' as const) : value ? ('env' as const) : ('none' as const),
        preview: value ? (f.secret ? mask(value) : value) : null,
        updatedAt: row && savedValue ? (row as { updatedAt?: Date }).updatedAt?.toISOString() ?? null : null,
      };
    }),
  }));
}

/** Saving a login is sensitive: the admin proves it is really them by typing their password again. (400, not 401: a 401 would look like an expired session.) */
async function confirmPassword(adminId: string, password: string) {
  const user = await User.findById(adminId).select('passwordHash');
  if (!user) throw unauthorized('unauthenticated', 'Please sign in.');
  if (!(await argon2.verify(user.passwordHash, password))) throw badRequest('invalid_current_password', 'Your password is incorrect.');
}

export async function saveCredential(adminId: string, body: SaveCredentialBody) {
  await confirmPassword(adminId, body.password);
  const field = findCredentialField(body.name)!;
  await Credential.findOneAndUpdate({ name: body.name }, { $set: { value: encryptValue(body.value), updatedBy: adminId } }, { upsert: true });
  await loadCredentials();
  await AdminAction.create({ adminId, module: 'settings', action: 'credential_save', targetRef: body.name, details: { name: body.name, label: field.label } });
  return credentialsView();
}

/** The value in use for one login, so a super admin can copy it. Needs their password and is written to the audit log. */
export async function revealCredential(adminId: string, body: RevealCredentialBody) {
  await confirmPassword(adminId, body.password);
  const value = saved(body.name) || fromEnv(body.name);
  if (!value) throw badRequest('credential_not_set', 'Nothing is set for this one.');
  await AdminAction.create({ adminId, module: 'settings', action: 'credential_copy', targetRef: body.name, details: { name: body.name } });
  return { value };
}

/** Remove the saved value: the server goes back to the .env value (or none). */
export async function removeCredential(adminId: string, body: RemoveCredentialBody) {
  await confirmPassword(adminId, body.password);
  await Credential.deleteMany({ name: { $in: [body.name, ...(OLD_NAMES[body.name] ? [OLD_NAMES[body.name]!] : [])] } });
  await loadCredentials();
  await AdminAction.create({ adminId, module: 'settings', action: 'credential_remove', targetRef: body.name, details: { name: body.name } });
  return credentialsView();
}
