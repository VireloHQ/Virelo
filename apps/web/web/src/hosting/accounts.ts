export const accountKey = 'virelo-web-host-accounts:v1';
export const disabledKey = 'virelo-web-host-disabled:v1';
export interface Account {
  collectionId?: string;
  name: string;
  displayName?:string;
  avatar?:string;
  enabled?:boolean;
  allLibraries?:boolean;
  revision?:string;
  salt: string;
  verifier: string;
  libraries: string[];
}

// Earlier hosting accounts had no explicit status, revision or all-libraries flag.
export function allLibraries(account:Account) {
  return account.allLibraries ?? account.name==='admin';
}

export function canView(account:Account,key:string) {
  return account.enabled!==false && (allLibraries(account) || account.libraries.includes(key));
}

export function currentAccount(accounts:Account[],saved:Pick<Account,'name'|'salt'|'revision'>) {
  return accounts.find(a=>a.enabled!==false && a.name===saved.name && a.salt===saved.salt && a.revision===saved.revision);
}

export function libraryKey(library: {id:number; created_at:number}) {
  return library.id + '/' + library.created_at;
}

const encode = (value:string) => new TextEncoder().encode(value);
const base64 = (bytes:ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode = (value:string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));

export async function derive(password:string, salt:string) {
  const key = await crypto.subtle.importKey('raw',encode(password),'PBKDF2',false,['deriveBits']);
  return base64(await crypto.subtle.deriveBits({
    name:'PBKDF2',hash:'SHA-256',iterations:600_000,salt:decode(salt)
  },key,256));
}

export function randomSalt() {
  return base64(crypto.getRandomValues(new Uint8Array(16)).buffer);
}

export async function createAccount(name:string, password:string, libraries:string[]):Promise<Account> {
  const salt = randomSalt();
  return {name,salt,verifier:await derive(password,salt),libraries};
}

// Prove knowledge of the derived key once, without sending a password or a reusable verifier.
export async function proof(verifier:string, challenge:string, signature?:string) {
  const key = await crypto.subtle.importKey('raw',decode(verifier),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
  if (signature !== undefined) return crypto.subtle.verify('HMAC',key,decode(signature),encode(challenge));
  return base64(await crypto.subtle.sign('HMAC',key,encode(challenge)));
}

export function attemptLimit() {
  const recent:number[] = [];
  return (now=Date.now()) => {
    while (recent.length && recent[0] <= now-60_000) recent.shift();
    if (recent.length >= 12) return false;
    recent.push(now);
    return true;
  };
}
