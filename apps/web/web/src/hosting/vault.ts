import { accountKey, createAccount, derive, randomSalt, type Account } from './accounts.ts';
import { hostKey, resetHosting, savedGrants, saveGrants, signGrant } from './publication.ts';

type HostData = { accounts: Account[]; secret: string; grantKey:string };
type Header = {
  version: 2;
  salt: string;
  iv: string;
  encrypted: string;
  profile: Pick<Account,'displayName'|'avatar'>;
  collections: string[];
};
export type UnlockedHost = HostData & { key: CryptoKey; salt: string; record: string };

const encode = new TextEncoder();
const context = encode.encode('virelo-host-v2');
const bytes = (value:string) => Uint8Array.from(atob(value), c=>c.charCodeAt(0));

function base64(buffer: ArrayBuffer) {
  const data = new Uint8Array(buffer);
  let result = '';
  for (let i=0; i<data.length; i+=16384) result+=String.fromCharCode(...data.subarray(i,i+16384));
  return btoa(result);
}

// Use a separate salt from the login proof. The vault key only lives in this tab.
async function vaultKey(password:string, salt:string) {
  const raw = await derive(password,salt);
  return crypto.subtle.importKey('raw',bytes(raw),'AES-GCM',false,['encrypt','decrypt']);
}

function parse(record:string):Header | Account[] {
  const value = JSON.parse(record);
  if (Array.isArray(value) && value[0]?.name==='admin') return value;
  if (value?.version===2 && typeof value.encrypted==='string') return value;
  throw new Error('Could not update this account.');
}

export function hostProfile(record:string|null) {
  if (!record) return undefined;
  try {
    const value = parse(record);
    return Array.isArray(value) ? {avatar:value[0].avatar,displayName:value[0].displayName} : value.profile;
  } catch { return {}; }
}

export function collectionKeys(record:string|null):string[] {
  if (!record) return [];
  const value = parse(record);
  return Array.isArray(value) ? value.slice(1).map(user=>user.collectionId ?? user.salt) : value.collections;
}

function newHostSecret() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
}

async function sealHost(storage:Storage, previous:string|null, data:HostData, key:CryptoKey, salt:string):Promise<UnlockedHost> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const {accounts,secret,grantKey} = data;
  const payload = encode.encode(JSON.stringify({accounts,secret,grantKey}));
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context},key,payload);
  const {displayName,avatar} = accounts[0];
  const header:Header = {
    version:2, salt, iv:base64(iv.buffer), encrypted:base64(encrypted),
    profile:{displayName,avatar}, collections:accounts.slice(1).map(user=>user.collectionId ?? user.salt)
  };
  const record = JSON.stringify(header);
  if (storage.getItem(accountKey)!==previous) throw new Error('This account changed elsewhere. Reload the user before saving.');
  storage.setItem(accountKey,record);
  return {accounts,secret,grantKey,key,salt,record};
}

export async function unlockHost(storage:Storage, record:string|null, password:string, avatar?:string):Promise<UnlockedHost> {
  const current = record ? parse(record) : null;
  if (current && !Array.isArray(current)) {
    const key = await vaultKey(password,current.salt);
    const decrypted = await crypto.subtle.decrypt({
      name:'AES-GCM',iv:bytes(current.iv),additionalData:context
    },key,bytes(current.encrypted));
    const {accounts,secret,grantKey}:HostData = JSON.parse(new TextDecoder().decode(decrypted));
    if (storage.getItem(accountKey)!==record || !record) throw new Error('Could not update this account.');
    return {accounts,secret,grantKey,key,salt:current.salt,record};
  }

  // Upgrade a legacy installation only after the owner has authenticated.
  if (current && await derive(password,current[0].salt)!==current[0].verifier) {
    throw new DOMException('Invalid password','OperationError');
  }
  const accounts = current ?? [{...await createAccount('admin',password,[]),avatar}];
  const old = current ? JSON.parse(storage.getItem(hostKey) ?? 'null') : null;
  const secret = /^[a-f0-9]{64}$/.test(old?.secret) ? old.secret : newHostSecret();
  const salt = randomSalt();
  const grantKey=base64(crypto.getRandomValues(new Uint8Array(32)).buffer);
  const key=await vaultKey(password,salt);
  if (current) {
    const grants=savedGrants(storage,accounts);
    for (const grant of grants) {
      const account=accounts.find(item=>item.name===grant.name)!;
      grant.signature=await signGrant(grantKey,grant.digest,{account,expires:grant.expires});
    }
    if (storage.getItem(accountKey)!==record) throw new Error('Could not update this account.');
    saveGrants(storage,grants);
  }
  const host = await sealHost(storage,record,{accounts,secret,grantKey},key,salt);
  if (old?.secret) storage.removeItem(hostKey);
  return host;
}

// Commit the new encrypted identity before discarding any usable grants.
// Rotating the signing key also invalidates copies of old login records.
export async function rotateInvitation(storage:Storage,host:UnlockedHost) {
  const next=await sealHost(storage,host.record,{
    accounts:host.accounts,
    secret:newHostSecret(),
    grantKey:base64(crypto.getRandomValues(new Uint8Array(32)).buffer)
  },host.key,host.salt);
  resetHosting(storage);
  return next;
}

export async function saveHost(storage:Storage,host:UnlockedHost,accounts:Account[],password?:string) {
  const salt = password ? randomSalt() : host.salt;
  const key = password ? await vaultKey(password,salt) : host.key;
  return sealHost(storage,host.record,{accounts,secret:host.secret,grantKey:host.grantKey},key,salt);
}
