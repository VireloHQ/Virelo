// The private key is structured-cloned by IndexedDB and cannot be exported.
// Only its public half and a fresh signature cross the peer connection.
const algorithm = {name:'ECDSA',namedCurve:'P-256'};
const signature = {name:'ECDSA',hash:'SHA-256'};
const decode = (value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const encode = (data:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(data)));
const challenge = (room:string,nonce:string)=>new TextEncoder().encode('virelo-resume-v1/'+room+'/'+nonce);

export async function createDeviceKey() {
  const pair = await crypto.subtle.generateKey(algorithm,false,['sign','verify']);
  const publicKey = encode(await crypto.subtle.exportKey('raw',pair.publicKey));
  return {privateKey:pair.privateKey,publicKey};
}

export function importDeviceKey(value:string) {
  return crypto.subtle.importKey('raw',decode(value),algorithm,false,['verify']);
}

export async function signResume(key:CryptoKey,room:string,nonce:string) {
  return encode(await crypto.subtle.sign(signature,key,challenge(room,nonce)));
}

export async function verifyResume(publicKey:string,room:string,nonce:string,proof:string) {
  const key = await importDeviceKey(publicKey);
  return crypto.subtle.verify(signature,key,decode(proof),challenge(room,nonce));
}

export type DeviceLogin = Awaited<ReturnType<typeof createDeviceKey>> & {
  token:string;
  name:string;
  expires:number;
};

function openLogins() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('virelo-device-logins',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('logins');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
}

export interface SavedHost {
  room: string;
  name: string;
  expires: number;
}

// Project only display data from remembered sign-ins. Typing a code alone
// never creates history, and opening this list makes no network requests.
export async function savedHosts(): Promise<SavedHost[]> {
  const db=await openLogins();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('logins','readonly');
      const request=tx.objectStore('logins').openCursor();
      const hosts:SavedHost[]=[];
      request.onsuccess=()=>{
        const cursor=request.result;
        if (!cursor) return;
        const room=cursor.key;
        const record:DeviceLogin=cursor.value;
        if (typeof room==='string' && /^[a-f0-9]{32}$/.test(room) &&
            typeof record?.name==='string' && record.expires>Date.now()) {
          hosts.push({room,name:record.name,expires:record.expires});
        }
        cursor.continue();
      };
      tx.oncomplete=()=>resolve(hosts.sort((a,b)=>b.expires-a.expires));
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}

// Compare before replacing or deleting so a delayed disconnect from one tab
// cannot remove a newer login established by another tab.
export async function deviceLogin(room:string, change?:{previous?:string;next?:DeviceLogin}) {
  const db=await openLogins();
  try {
    return await new Promise<DeviceLogin|undefined>((resolve,reject)=>{
      const tx=db.transaction('logins','readwrite');
      const store=tx.objectStore('logins');
      const request=store.get(room);
      let result:DeviceLogin|undefined;
      request.onsuccess=()=>{
        result=request.result;
        if (result && !(result.expires>Date.now())) {
          store.delete(room);
          result=undefined;
        }
        if (change && result?.token===change.previous) {
          if (change.next) store.put(change.next,room);
          else store.delete(room);
          result=change.next;
        }
      };
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error);
    });
  } finally { db.close(); }
}
