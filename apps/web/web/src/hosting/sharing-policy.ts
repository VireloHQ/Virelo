const termsVersion = '1';
const termsKey = 'virelo-web-hosting-terms';
const skipGuideKey = 'virelo-web-hosting-skip-guide';
const officialHosts = new Set(['https://app.virelo.dev','https://virelo.riyo.me']);
const roomCode = /^[a-f0-9]{32}$/;
export const abuseAddress = 'abuse@virelo.dev';

let acceptedInTab = false;
let guideInTab: boolean | undefined;

export function acceptedHostingTerms() {
  if (acceptedInTab) return true;
  try { return localStorage.getItem(termsKey) === termsVersion; }
  catch { return false; }
}

export function acceptHostingTerms() {
  acceptedInTab=true;
  try { localStorage.setItem(termsKey,termsVersion); }
  catch { /* The choice may only last until the tab closes. */ }
}

export function skipHostingGuide() {
  if (guideInTab !== undefined) return guideInTab;
  try { return localStorage.getItem(skipGuideKey) === '1'; }
  catch { return false; }
}

export function saveHostingGuideChoice(skip: boolean) {
  guideInTab=skip;
  try { localStorage.setItem(skipGuideKey,skip?'1':'0'); }
  catch { /* The choice may only last until the tab closes. */ }
}

// Also used by the operator CLI. Never send an operator token to an origin from untrusted mail.
export function hostingInvitation(value: string) {
  const input=value.trim();
  const code=input.replace(/[\s-]/g,'').toLowerCase();
  if (roomCode.test(code)) return {origin:'https://app.virelo.dev',room:code};
  try {
    const url=new URL(input);
    const share=/^#share=([a-f0-9]{32})(?:\/[1-9]\d*)?$/.exec(url.hash.toLowerCase());
    if (!url.username && !url.password && officialHosts.has(url.origin) && share) {
      return {origin:url.origin,room:share[1]};
    }
  } catch { /* The user can paste a full invitation or a code. */ }
  return null;
}

export function reportedInvitation(origin: string, room: string) {
  return officialHosts.has(origin) && roomCode.test(room) ? origin+'/#share='+room : '';
}
