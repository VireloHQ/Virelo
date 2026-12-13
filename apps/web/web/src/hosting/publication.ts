import type { Account } from './accounts';

export const hostKey = 'virelo-web-host-identity:v1';
const sessionsKey = 'virelo-web-host-sessions:v1';

export function resetHosting(storage:Storage) {
  storage.removeItem(hostKey);
  storage.removeItem(sessionsKey);
}

export async function tokenDigest(token:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

// Retain the invitation and sign-ins without restoring a running host.
export function startPublication(storage:Storage, accounts:Account[]) {
  const previous=JSON.parse(storage.getItem(hostKey) || 'null');
  const secret = typeof previous?.secret==='string' && /^[a-f0-9]{64}$/.test(previous.secret)
    ? previous.secret : (crypto.randomUUID()+crypto.randomUUID()).replaceAll('-','');
  const publication=crypto.randomUUID();
  storage.setItem(hostKey,JSON.stringify({secret,publication}));

  // Restore token digests against current credentials and current permissions.
  type Grant = {digest:string; name:string; salt:string; expires:number};
  const records:Grant[] = JSON.parse(storage.getItem(sessionsKey) || '[]');
  const sessions = new Map<string,{account:Account;expires:number}>();
  for (const record of records) {
    const account=accounts.find(a=>a.name===record.name && a.salt===record.salt);
    if (account && record.expires>Date.now()) sessions.set(record.digest,{account,expires:record.expires});
  }
  const persist=()=>{
    if (JSON.parse(storage.getItem(hostKey)||'null')?.publication!==publication) throw new Error();
    storage.setItem(sessionsKey,JSON.stringify([...sessions].map(([digest,{account,expires}])=>
      ({digest,name:account.name,salt:account.salt,expires}))));
  };
  persist();
  return {secret,publication,sessions,persist};
}
