import { seal, unseal } from './smart/crypto';
export function expiredClinicalPayload(row:{session_hash:string;organization_id:string;encrypted_payload:string;expires_at:string},key:Buffer,now:number):string|null{
  const expiry=Date.parse(row.expires_at);if(!Number.isFinite(expiry)||expiry>now)return null;
  const context=`session:${row.session_hash}:${row.organization_id}`;
  const payload=unseal<Record<string,unknown>>(row.encrypted_payload,key,context);
  // Only the obsolete clinical workspace field. SMART claims/credentials, encrypted
  // submission receipts and references remain byte-equivalent after decryption.
  const {workspace:_clinicalContent,...retained}=payload;void _clinicalContent;
  return Object.hasOwn(payload,'workspace')?seal(retained,key,context):row.encrypted_payload;
}
