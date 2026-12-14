import { hostingInvitation } from '../web/src/hosting/sharing-policy.ts';

const [, , action, rawInvitation] = process.argv;
if (!['block', 'unblock'].includes(action) || !rawInvitation) {
  console.error('Usage: node apps/web/scripts/moderate-webrtc.mjs block|unblock <share URL or host code>');
  process.exitCode = 1;
} else {
  const invitation = hostingInvitation(rawInvitation);
  const token = process.env.VIRELO_WEBRTC_MODERATION_TOKEN;
  if (!invitation || !/^[a-f0-9]{64}$/.test(token ?? '')) {
    console.error('Use an official Virelo invitation and set VIRELO_WEBRTC_MODERATION_TOKEN in this shell.');
    process.exitCode = 1;
  } else {
    try {
      const response = await fetch(new URL('/api/rtc/moderation/'+invitation.room,invitation.origin), {
        method:action==='block'?'POST':'DELETE',
        headers:{Authorization:'Bearer '+token},
        redirect:'error',
        signal:AbortSignal.timeout(10_000)
      });
      if (response.status===204) console.log(action==='block'?'Invitation blocked.':'Invitation unblocked.');
      else {
        console.error('The operation was not confirmed. HTTP status',response.status);
        process.exitCode=1;
      }
    } catch {
      console.error('The operation was not confirmed. Check the network and try again.');
      process.exitCode=1;
    }
  }
}
