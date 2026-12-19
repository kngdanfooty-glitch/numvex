'use client';

import { useState } from 'react';
import type { CredentialFieldView, CredentialGroupView } from '@numvexs/shared';
import { NeedSuper } from '@/components/admin/admin-shell';
import { BTN_DANGER, BTN_GHOST, BTN_PRIMARY, Badge, Card, FIELD, Note, PageHeader, errorOf } from '@/components/admin/ui';
import { revealCredential, useCredentials, useRemoveCredential, useSaveCredential } from '@/lib/admin-hooks';

export default function Page() {
  return (
    <NeedSuper>
      <Credentials />
    </NeedSuper>
  );
}

function Credentials() {
  const q = useCredentials();
  if (q.isPending) return <Note>Loading…</Note>;
  if (q.isError) return <Note tone="error">{errorOf(q.error)}</Note>;
  const areas = [...new Set(q.data.groups.map((g) => g.area))];
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        title="Credentials"
        hint="The logins for every provider. A saved value is encrypted, takes effect within seconds (no restart), and is used instead of the server's .env value. Secrets show only their last 4 characters; to copy one in full, confirm your password."
      />
      {areas.map((area) => (
        <div key={area} className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted">{area}</h2>
          {q.data.groups.filter((g) => g.area === area).map((g) => <Group key={g.id} group={g} />)}
        </div>
      ))}
    </div>
  );
}

function Group({ group }: { group: CredentialGroupView }) {
  return (
    <Card title={group.label}>
      <div className="space-y-4">
        {group.fields.map((f) => <Field key={f.name} field={f} />)}
      </div>
    </Card>
  );
}

function Field({ field }: { field: CredentialFieldView }) {
  const save = useSaveCredential();
  const remove = useRemoveCredential();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [password, setPassword] = useState('');
  const close = () => { setOpen(false); setValue(''); setPassword(''); save.reset(); remove.reset(); };
  const status =
    field.source === 'admin' ? 'Saved here' : field.source === 'env' ? 'From server settings' : field.optional ? 'Default' : 'Not set';
  const error = save.isError ? errorOf(save.error) : remove.isError ? errorOf(remove.error) : null;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">{field.label}</span>
        <Badge>{status}</Badge>
        {field.preview ? <code className="text-xs text-muted">{field.preview}</code> : null}
        {!open ? (
          <div className="ml-auto flex items-center gap-2">
            {field.isSet ? <CopyValue field={field} /> : null}
            <button className={BTN_GHOST} onClick={() => setOpen(true)}>{field.isSet ? 'Change' : 'Add'}</button>
          </div>
        ) : null}
      </div>
      {open ? (
        <form
          className="mt-2 space-y-2 rounded-lg bg-surface-2 p-3"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate({ name: field.name, value, password }, { onSuccess: close });
          }}
        >
          <input className={FIELD} type={field.secret ? 'password' : 'text'} autoComplete="off" placeholder={field.secret ? 'Paste the new value' : 'New value'} value={value} onChange={(e) => setValue(e.target.value)} />
          <input className={FIELD} type="password" autoComplete="current-password" placeholder="Your password, to confirm" value={password} onChange={(e) => setPassword(e.target.value)} />
          {error ? <p className="text-xs text-danger">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={BTN_PRIMARY} disabled={!value.trim() || !password || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
            <button type="button" className={BTN_GHOST} onClick={close}>Cancel</button>
            {field.source === 'admin' ? (
              <button
                type="button"
                className={`${BTN_DANGER} ml-auto`}
                disabled={!password || remove.isPending}
                title="Enter your password above first"
                onClick={() => remove.mutate({ name: field.name, password }, { onSuccess: close })}
              >
                {remove.isPending ? 'Removing…' : 'Remove saved value'}
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** Plain values copy at once. A secret asks for the password, fetches that one value, and copies it. */
function CopyValue({ field }: { field: CredentialFieldView }) {
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  const [value, setValue] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = () => { setAsking(false); setPassword(''); setValue(''); setError(''); };

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      close();
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Some browsers refuse to copy after a network wait: show the value so it can be copied by hand.
      setValue(text);
      setAsking(true);
      setError('Your browser blocked copying. Select the value, or press Copy again.');
    }
  }

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await copy((await revealCredential({ name: field.name, password })).value);
    } catch (err) {
      setError(errorOf(err));
    } finally {
      setBusy(false);
    }
  }

  if (!asking) {
    return (
      <button
        type="button"
        className="grid size-7 shrink-0 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-text"
        title={copied ? 'Copied' : 'Copy'}
        aria-label={copied ? 'Copied' : `Copy ${field.label}`}
        onClick={() => (field.secret ? setAsking(true) : copy(field.preview ?? ''))}
      >
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {copied ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>}
        </svg>
      </button>
    );
  }
  return (
    <form className="flex flex-wrap items-center justify-end gap-2" autoComplete="off" onSubmit={unlock}>
      {value ? (
        <input className={FIELD} readOnly value={value} onFocus={(e) => e.target.select()} />
      ) : (
        <input className={FIELD} type="password" autoFocus autoComplete="current-password" placeholder="Your password, to copy" value={password} onChange={(e) => setPassword(e.target.value)} />
      )}
      {value ? (
        <button type="button" className={BTN_PRIMARY} onClick={() => copy(value)}>Copy</button>
      ) : (
        <button type="submit" className={BTN_PRIMARY} disabled={!password || busy}>{busy ? 'Copying…' : 'Copy'}</button>
      )}
      <button type="button" className={BTN_GHOST} onClick={close}>Cancel</button>
      {error ? <p className="w-full text-right text-xs text-danger">{error}</p> : null}
    </form>
  );
}
