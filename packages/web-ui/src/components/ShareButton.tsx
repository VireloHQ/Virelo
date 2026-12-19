import { t, useLocale } from '@edition/i18n';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, Input, Modal } from '@heroui/react';
import { Check, Copy, ShareNetwork, X } from '@phosphor-icons/react';
import { Select } from './Select';
import { shareLink } from '@edition/utils/share';
import { shareQr } from '../utils/share-qr';
import './ConfirmationDialog.css';
import './ShareButton.css';
import '@edition/components/Communication.css';

interface ShareProps { webOnly?:boolean; currentPage?:boolean; invitation?:string; addresses?:()=>Promise<Array<{url:string;name:string}>>; onSetup?:()=>void; label?:string; path?:string; }
function localAddress(origin:string) {
  const host=new URL(origin).hostname.toLowerCase();
  return ['localhost','[::1]','[::]','0.0.0.0'].includes(host)||host.endsWith('.localhost')||/^127(?:\.\d+){3}$/.test(host);
}
export function ShareButton({webOnly=false,currentPage=false,invitation,addresses,onSetup,label,path}:ShareProps) {
  const locale=useLocale();
  const title=label?t(label):currentPage?t("Share page"):t("Share Virelo");
  const [open,setOpen]=useState(false),[options,setOptions]=useState<Array<{value:string;label:string}>>([]);
  const [origin,setOrigin]=useState(location.origin),[qrImage,setQrImage]=useState({url:'',data:''}),[error,setError]=useState(''),[copied,setCopied]=useState(false);
  const [checking,setChecking]=useState(false);
  const [pageUrl,setPageUrl]=useState('');
  const pathname=path??window.location.pathname;
  const localOnly=!webOnly&&localAddress(origin);
  const url=invitation ?? (currentPage?pageUrl:localOnly?'':shareLink(origin,pathname,webOnly));
  const code=invitation?.match(/#share=([a-f0-9]{32})/)?.[1];
  const [codeCopied,setCodeCopied]=useState(false);
  useEffect(()=>{setCopied(false);setCodeCopied(false);},[url,open]);
  const qr=qrImage.url===url?qrImage.data:'';
  const changeOpen=(value:boolean)=>{
    if(value){setPageUrl(currentPage?location.href:'');setOrigin(location.origin);setOptions([]);setError('');setCopied(false);setChecking(Boolean(addresses));}
    setOpen(value);
  };
  useEffect(()=>{
    if(!open||!addresses)return;
    let cancelled=false;
    void addresses().then(values=>{
      if(cancelled)return;
      const network=values.filter(item=>item.url!==location.origin&&!localAddress(item.url)).map(item=>({value:item.url,label:item.name+' · '+item.url}));
      if(localAddress(location.origin)){setOptions(network);if(network[0])setOrigin(network[0].value);}
      else setOptions([{value:location.origin,label:t("This address")},...network]);
    }).catch(()=>{if(!cancelled)setError('Could not load network addresses.');})
      .finally(()=>{if(!cancelled)setChecking(false);});
    return()=>{cancelled=true;};
  },[open,addresses]);
  useEffect(()=>{
    let cancelled=false;
    if(open&&url)void shareQr(url).then(value=>{if(!cancelled)setQrImage({url,data:value});}).catch(()=>{if(!cancelled)setError('The QR code could not be created. Copy the link instead.');});
    return()=>{cancelled=true;};
  },[open,url]);
  return <Modal isOpen={open} onOpenChange={changeOpen}>
    <Button className="share-trigger" variant="secondary"><ShareNetwork aria-hidden="true"/>{title}</Button>
    <Modal.Backdrop className="virelo-confirm-backdrop" isDismissable>
      <Modal.Container className="virelo-confirm-container" placement="center" size="sm" scroll="inside">
        <Modal.Dialog className="virelo-confirm-dialog" aria-label={title}>
          <Modal.Header className="virelo-confirm-header communication-heading"><Modal.Heading className="virelo-confirm-title">{title}</Modal.Heading><Button isIconOnly variant="ghost" aria-label={t("Close share")} onPress={()=>setOpen(false)}><X/></Button></Modal.Header>
          <Modal.Body className="virelo-confirm-body communication-body">
            {localOnly ? <p>{checking?t("Checking network addresses…"):t("This address only works on this PC. To watch on another device, set up access on your local network.")}</p> : <>
            <p>{invitation?t("Sign-in and library access are required."):currentPage?t("This video link only works in this browser profile. Other people and devices cannot open the video from it."):webOnly?t("Share the app. Your videos stay on this device."):t("Sign-in and library access are required.")}</p>
            {options.length>1&&<Select label={t("Server address")} value={origin} options={options} onChange={value=>{setOrigin(value);setCopied(false);}}/>}
            <div className="share-qr">{qr?<img src={qr} alt={t("QR code for the share link")} width={256} height={256}/>:<p role="status">{t("Creating QR code…")}</p>}</div>
            <Input className="share-link" aria-label={t("Share link")} value={url} readOnly onFocus={event=>event.currentTarget.select()}/>
            {code && <div className="share-host-code">
              <label htmlFor="share-host-code">{t("Host code")}</label>
              <Button isIconOnly variant="secondary" aria-label={codeCopied?t("Copied"):t("Copy host code")} onPress={async()=>{
                try {await navigator.clipboard.writeText(code);setCodeCopied(true);setCopied(false);setError('');}
                catch {setError('Copy is unavailable here. Select and copy the link above.');}
              }}>{codeCopied?<Check/>:<Copy/>}</Button>
              <input id="share-host-code" readOnly value={code} onFocus={event=>event.currentTarget.select()}/>
            </div>}
            </>}
            {error&&<p className="error-copy" role="alert">{t(error)}</p>}
          </Modal.Body>
          {localOnly ? !checking && <Modal.Footer className="virelo-confirm-footer">
            {onSetup ? <Button onPress={()=>{setOpen(false);onSetup();}}>{t("Set up access from another device")}</Button>
              : <a className="button button--primary" href={`https://virelo.dev${locale==='en'?'':'/'+locale}/setup#network`} target="_blank" rel="noopener noreferrer">{t("Set up access from another device")}</a>}
          </Modal.Footer> : <Modal.Footer className="virelo-confirm-footer">
            {qr&&<a className="communication-download" href={qr} download="virelo-qr.png">{t("Save QR")}</a>}
            <Button onPress={async()=>{try{await navigator.clipboard.writeText(url);setCopied(true);setCodeCopied(false);setError('');}catch{setError('Copy is unavailable here. Select and copy the link above.');}}}>{copied?<Check/>:<Copy/>}{copied?t("Copied"):t("Copy link")}</Button>
          </Modal.Footer>}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  </Modal>;
}

export function SharingSettings({webOnly=false,addresses,onSetup,invitation,children}:ShareProps & {children?:ReactNode}){
  useLocale();
  return <section id="settings-panel-sharing" className="settings-card settings-section" aria-labelledby="settings-title-sharing">
    <div className="settings-card-head"><div><h2 id="settings-title-sharing" tabIndex={-1}>{t("Sharing")}</h2><p>{webOnly&&!invitation?t("Share the Virelo app with a link or QR code. Your local videos and libraries stay on this device."):t("Open this server on another device with a link or QR code. Existing sign-in and library permissions still apply.")}</p></div></div>
    <div className="sharing-actions">
      <ShareButton webOnly={webOnly} invitation={invitation} addresses={addresses} onSetup={onSetup}/>
      {children}
    </div>
  </section>;
}
