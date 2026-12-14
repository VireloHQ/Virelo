import { useState } from 'react';
import { Button, Modal } from '@heroui/react';
import { ArrowUpRight, Broadcast, Browser, DesktopTower, UsersThree, ShieldCheck, ArrowsLeftRight, Flag, Scroll, LockSimple } from '@phosphor-icons/react';
import { t, useLocale } from '../i18n';
import { abuseAddress, reportedInvitation, skipHostingGuide } from './sharing-policy';

export type HostingPolicyStep = 'guide' | 'terms' | 'options' | 'read';

export function ReportShareLink({room}: {room?:string}) {
  useLocale();
  const url=room ? reportedInvitation(location.origin,room) : '';
  const body=[
    t("Share URL or host code")+': '+url,
    t("Date, time and time zone")+': ',
    t("What happened (include the video title and position if known)")+': ',
    t("Public evidence link, if available")+': ',
    '',
    t("Please do not attach files or send sign-in details.")
  ].join('\r\n');
  return <a className="hosting-text-link" href={`mailto:${abuseAddress}?subject=${encodeURIComponent(t("Report a shared library"))}&body=${encodeURIComponent(body)}`}>
    <Flag aria-hidden="true"/>{t("Report a shared library")}
  </a>;
}

export function ViewerSharingPolicy({room}: {room:string}) {
  useLocale();
  const [showTerms,setShowTerms]=useState(false);
  return <div className="viewer-sharing-policy">
    <button type="button" className="hosting-text-link" onClick={()=>setShowTerms(true)}>{t("Web sharing terms")}</button>
    <ReportShareLink room={room}/>
    {showTerms && <HostingPolicyDialog step="read" onClose={()=>setShowTerms(false)}/>}
  </div>;
}

function HostingRules() {
  const locale=useLocale();
  const legalBase='https://virelo.dev'+(locale==='en'?'':'/'+locale);
  return <>
    <p>{t("These rules apply to sharing and viewing through Virelo's official Web service.")}</p>
    <ul className="hosting-rules">
      <li><UsersThree aria-hidden="true"/><span>{t("Invite only people you know and trust. Keep invitations and sign-in details private.")}</span></li>
      <li><ShieldCheck aria-hidden="true"/><span>{t("Share, save and redistribute files only when you have the right to do so. Do not use sharing to break the law, infringe rights or expose someone's private material without permission.")}</span></li>
      <li><ArrowsLeftRight aria-hidden="true"/><span>{t("Video travels directly from the host to viewers. Viewers can save original files, and a direct connection can reveal your IP address before sign-in.")}</span></li>
      <li><Flag aria-hidden="true"/><span>{t("Virelo may disable an invitation after reviewing a report. Reports should include the invitation, when it was used, and what happened. Please do not attach files or send sign-in details.")}</span></li>
    </ul>
    <div className="viewer-sharing-policy">
      <a className="hosting-text-link" href={legalBase+'/terms'} target="_blank" rel="noreferrer"><Scroll aria-hidden="true"/>{t("Full terms of service")}</a>
      <a className="hosting-text-link" href={legalBase+'/privacy'} target="_blank" rel="noreferrer"><LockSimple aria-hidden="true"/>{t("Privacy policy")}</a>
      <ReportShareLink/>
    </div>
  </>;
}

export function HostingPolicyDialog({step,onClose,onContinue,onAccept}:{
  step:HostingPolicyStep;
  onClose:()=>void;
  onContinue?:(skip:boolean)=>void;
  onAccept?:()=>void;
}) {
  const locale=useLocale();
  const [skip,setSkip]=useState(skipHostingGuide);
  const [accepted,setAccepted]=useState(false);
  const guide=step==='guide'||step==='options';
  const readOnly=step==='read';
  const title=guide?t("How would you like to host?"):t("Web sharing terms");
  const setupUrl='https://virelo.dev'+(locale==='en'?'':'/'+locale)+'/setup';
  return <Modal isOpen onOpenChange={open=>{if (!open) onClose();}}>
    <Modal.Backdrop className="virelo-confirm-backdrop" isDismissable>
      <Modal.Container className="virelo-confirm-container policy-container" placement="center" size="lg" scroll="inside">
        <Modal.Dialog className="virelo-confirm-dialog policy-dialog" aria-label={title}>
          <Modal.Header className="virelo-confirm-header">{guide?<Broadcast aria-hidden="true"/>:<ShieldCheck aria-hidden="true"/>}<Modal.Heading className="virelo-confirm-title">{title}</Modal.Heading></Modal.Header>
          <Modal.Body key={step} className="virelo-confirm-body hosting-policy-body">
            {guide ? <div className="hosting-methods">
              <div className="hosting-method">
                <Browser aria-hidden="true"/>
                <div>
                  <strong>{t("Web browser")}</strong>
                  <p>{t("For browser sharing, keep this tab open while people watch.")}</p>
                </div>
              </div>
              <div className="hosting-method">
                <DesktopTower aria-hidden="true"/>
                <div>
                  <strong>{t("Self-hosted server")}</strong>
                  <p>{t("For regular hosting, run Virelo on your computer with {value0}. The server can run while your browser is closed.",{value0:'npx virelo'})}</p>
                  <a className="hosting-text-link" href={setupUrl} target="_blank" rel="noreferrer">
                    {t("Open the self-hosting guide")} <ArrowUpRight size={14} aria-hidden="true"/>
                  </a>
                </div>
              </div>
            </div> : <HostingRules/>}
          </Modal.Body>
          {!readOnly && <label className="hosting-choice">
            <input type="checkbox" checked={guide?skip:accepted}
              onChange={event=>guide?setSkip(event.currentTarget.checked):setAccepted(event.currentTarget.checked)}/>
            {guide?t("Skip this choice next time"):t("I agree to the Web sharing terms")}
          </label>}
          <div className="host-sign-in-actions">
            {!readOnly && <Button variant="secondary" onPress={onClose}>{t("Cancel")}</Button>}
            {guide ? <Button onPress={()=>onContinue?.(skip)}>
              {step==='guide' && <Browser aria-hidden="true"/>}
              {step==='options'?t("Save"):t("Continue in browser")}
            </Button> : readOnly ? <Button onPress={onClose}>{t("Close")}</Button> :
              <Button isDisabled={!accepted} onPress={onAccept}><Broadcast/>{t("Agree and start hosting")}</Button>}
          </div>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  </Modal>;
}
