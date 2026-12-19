import { Schema, model } from 'mongoose';

/* One provider login saved from the admin panel. `value` is ENCRYPTED (AES-256-GCM); the plain text is never stored. */
const credentialSchema = new Schema(
  {
    name: { type: String, required: true, unique: true },
    value: { type: String, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

export const Credential = model('Credential', credentialSchema);
