import { currentAccount, proof, type Account } from './accounts.ts';

export const hostKey = 'virelo-web-host-identity:v1';
export const sessionsKey = 'virelo-web-host-sessions:v1';

export function resetHosting(storage:Storage) {
  storage.removeItem(hostKey);
  storage.removeItem(sessionsKey);
}

export async function tokenDigest(token:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

type Grant = {
  digest:string;
  name:string;
  salt:string;
  revision?:string;
  expires:number;
  deviceKey?:string;
  signature?:string;
};
type Session = {lastIp?:string;account:Account;expires:number;deviceKey?:string;temporary?:boolean;signature?:string};

function grantMessage(digest:string,account:Account,expires:number,deviceKey?:string) {
  return JSON.stringify(['virelo-grant-v2',digest,account.name,account.salt,account.revision,expires,deviceKey]);
}

// This key is only available inside the unlocked host. The record can be
// individually removed while offline, but a changed grant cannot be resumed.
export async function signGrant(key:string,digest:string,login:Session) {
  const message=grantMessage(digest,login.account,login.expires,login.deviceKey);
  const signature=await proof(key,message);
  if (typeof signature!=='string') throw new Error('Could not update this account.');
  return signature;
}

async function verifyGrant(key:string,digest:string,login:Session) {
  if (!login.signature) return false;
  const message=grantMessage(digest,login.account,login.expires,login.deviceKey);
  return await proof(key,message,login.signature)===true;
}
export const lifetime=7*86400000;

export function savedGrants(storage:Storage,accounts:Account[]) {
  try {
    const records:Grant[]=JSON.parse(storage.getItem(sessionsKey) || '[]');
    return records.filter(record=>typeof record?.digest==='string' && Number.isSafeInteger(record.expires) &&
      record.expires>Date.now() && record.expires<=Date.now()+lifetime && currentAccount(accounts,record));
  } catch { return []; }
}

export function saveGrants(storage:Storage,records:Grant[]) {
  storage.setItem(sessionsKey,JSON.stringify(records));
  if (typeof window!=='undefined') window.dispatchEvent(new Event('virelo-logins'));
}

// One local deadline for all connections. Reads also check the wall clock
// because background tabs can suspend timers for long periods.
export function startPublication(storage:Storage, accounts:Account[], grantKey:string, disconnect:(id:string)=>void=()=>{}) {
  const publication=crypto.randomUUID();
  storage.setItem(hostKey,JSON.stringify({publication}));
  const sessions=new Map<string,Session>();
  for (const record of savedGrants(storage,accounts)) {
    const account=currentAccount(accounts,record)!;
    sessions.set(record.digest,{account,expires:record.expires,deviceKey:record.deviceKey,signature:record.signature});
  }

  function current(id:string) {
    const session=sessions.get(id);
    return session && session.expires>Date.now() ? session : undefined;
  }

  const persist=()=>{
    if (JSON.parse(storage.getItem(hostKey)||'null')?.publication!==publication) throw new Error();
    const records:Grant[]=[];
    for (const [digest,session] of sessions) {
      if (session.temporary || !current(digest)) continue;
      const {account,expires,deviceKey,signature}=session;
      records.push({digest,name:account.name,salt:account.salt,revision:account.revision,expires,deviceKey,signature});
    }
    saveGrants(storage,records);
  };

  let deadline:ReturnType<typeof setTimeout>|undefined;
  let disposed=false;
  function schedule() {
    clearTimeout(deadline);
    if (disposed || !sessions.size) return;
    let next=Infinity;
    for (const session of sessions.values()) next=Math.min(next,session.expires);
    deadline=setTimeout(expire,Math.max(0,Math.min(lifetime,next-Date.now())));
  }

  function expire() {
    if (disposed) return;
    let changed=false;
    for (const [digest,session] of sessions) {
      if (session.expires>Date.now()) continue;
      sessions.delete(digest);
      disconnect(digest);
      changed=true;
    }
    schedule();
    if (changed) {
      try { persist(); } catch { /* Expired records are rejected on every load. */ }
    }
  }

  function revoke(digest:string) {
    const saved=sessions.get(digest);
    if (!saved) return;
    sessions.delete(digest);
    try { persist(); }
    catch (error) {
      sessions.set(digest,saved);
      throw error;
    }
    disconnect(digest);
    schedule();
  }

  async function resume(digest:string) {
    const login=current(digest);
    if (!login) return;
    const verified=await verifyGrant(grantKey,digest,login).catch(()=>false);
    if (!verified || current(digest)!==login) return;
    return login;
  }

  async function register(digest:string,session:Session) {
    const previous=sessions.get(digest);
    session.signature=await signGrant(grantKey,digest,session);
    if (disposed || previous!==sessions.get(digest) || !currentAccount(accounts,session.account) ||
      session.expires<=Date.now()) throw new Error('Please sign in again.');
    if (sessions.size>=128 && !sessions.has(digest)) revoke(sessions.keys().next().value!);
    sessions.set(digest,session);
    try { persist(); }
    catch (error) {
      if (previous) sessions.set(digest,previous);
      else sessions.delete(digest);
      throw error;
    }
    schedule();
  }

  function updateAccounts(next:Account[]) {
    const revoked:string[]=[];
    for (const [digest,session] of sessions) {
      const account=currentAccount(next,session.account);
      if (account) session.account=account;
      else {
        sessions.delete(digest);
        revoked.push(digest);
        disconnect(digest);
      }
    }
    accounts=next;
    if (revoked.length) persist();
    schedule();
    return revoked;
  }
  function dispose() {
    disposed=true;
    clearTimeout(deadline);
    sessions.clear();
  }
  persist();
  schedule();
  return {publication,sessions,current,persist,resume,register,revoke,expire,dispose,updateAccounts,get accounts(){return accounts;}};
}
