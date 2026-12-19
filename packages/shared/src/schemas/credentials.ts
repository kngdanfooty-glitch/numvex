import { z } from 'zod';

/*
 * Every provider login the server needs, in one list. The admin panel draws its Credentials page from this, and the API only
 * accepts names that appear here. `name` is the .env variable of the same name: a value saved in the admin panel wins, and the
 * .env value is used when nothing is saved. `secret: false` fields (usernames, ids, addresses) are shown in full; secrets never are.
 */
export interface CredentialField {
  name: string;
  label: string;
  secret: boolean;
  optional?: boolean;
}
export interface CredentialGroup {
  id: string;
  label: string;
  area: 'Numbers' | 'eSIM' | 'Boost' | 'Telegram' | 'Deposits';
  fields: CredentialField[];
}

const key = (name: string, label = 'API key'): CredentialField => ({ name, label, secret: true });
const plain = (name: string, label: string, optional = false): CredentialField => ({ name, label, secret: false, optional });

export const CREDENTIAL_GROUPS: CredentialGroup[] = [
  { id: 'daisysms', label: 'DaisySMS', area: 'Numbers', fields: [key('DAISYSMS_API_KEY')] },
  { id: 'textverified', label: 'TextVerified', area: 'Numbers', fields: [key('TEXTVERIFIED_API_KEY'), plain('TEXTVERIFIED_USERNAME', 'Account email / username')] },
  { id: 'smspool', label: 'SMSPool (numbers)', area: 'Numbers', fields: [key('SMSPOOL_API_KEY')] },
  { id: 'herosms', label: 'HeroSMS', area: 'Numbers', fields: [key('HEROSMS_API_KEY')] },
  { id: 'fivesim', label: '5sim', area: 'Numbers', fields: [key('FIVESIM_API_KEY')] },
  { id: 'juicysms', label: 'JuicySMS', area: 'Numbers', fields: [key('JUICYSMS_API_KEY')] },
  { id: 'smsbower', label: 'SMSBower', area: 'Numbers', fields: [key('SMSBOWER_API_KEY')] },
  { id: 'manesms', label: 'ManeSMS', area: 'Numbers', fields: [key('MANESMS_API_KEY')] },
  { id: 'pikasim', label: 'PikaSim (eSIM)', area: 'eSIM', fields: [key('PIKASIM_API_KEY')] },
  { id: 'morethanpanel', label: 'MoreThanPanel', area: 'Boost', fields: [key('MORETHANPANEL_API_KEY')] },
  { id: 'peakerr', label: 'Peakerr', area: 'Boost', fields: [key('PEAKERR_API_KEY')] },
  { id: 'resellersmm', label: 'ResellerSMM', area: 'Boost', fields: [key('RESELLERSMM_API_KEY')] },
  { id: 'gramsubs', label: 'GramSubs (Telegram)', area: 'Telegram', fields: [key('GRAMSUBS_SECRET_KEY', 'Secret key')] },
  {
    id: 'pocketfi',
    label: 'PocketFi (bank-transfer deposits)',
    area: 'Deposits',
    fields: [key('POCKETFI_API_TOKEN', 'API token'), plain('POCKETFI_BUSINESS_ID', 'Business ID'), key('POCKETFI_WEBHOOK_SECRET', 'Webhook secret')],
  },
];

export const CREDENTIAL_NAMES = CREDENTIAL_GROUPS.flatMap((g) => g.fields.map((f) => f.name));
export const findCredentialField = (name: string) => CREDENTIAL_GROUPS.flatMap((g) => g.fields).find((f) => f.name === name);

/** What the panel is told about one field. A secret is only ever a masked ending here (copying it is a separate, password-checked call). */
export interface CredentialFieldView extends CredentialField {
  isSet: boolean;
  /** 'admin' = saved in the panel; 'env' = coming from the server's .env; 'none' = not set anywhere. */
  source: 'admin' | 'env' | 'none';
  /** Last 4 characters for a secret ("••••a9f2"), the whole value for a plain field. */
  preview: string | null;
  updatedAt: string | null;
}
export interface CredentialGroupView extends Omit<CredentialGroup, 'fields'> {
  fields: CredentialFieldView[];
}

export const saveCredentialSchema = z.object({
  name: z.string().refine((n) => CREDENTIAL_NAMES.includes(n), 'Unknown credential.'),
  value: z.string().trim().min(1, 'Paste the value.').max(500, 'That value is too long.'),
  password: z.string().min(1, 'Enter your password to confirm.'),
});
export type SaveCredentialBody = z.infer<typeof saveCredentialSchema>;

export const removeCredentialSchema = z.object({
  name: z.string().refine((n) => CREDENTIAL_NAMES.includes(n), 'Unknown credential.'),
  password: z.string().min(1, 'Enter your password to confirm.'),
});
export type RemoveCredentialBody = z.infer<typeof removeCredentialSchema>;

/** Copying a value asks for the same things as removing one: which one, and the admin's password. */
export const revealCredentialSchema = removeCredentialSchema;
export type RevealCredentialBody = z.infer<typeof revealCredentialSchema>;
