import { t, useLocale } from '@edition/i18n';
import './OnlineSessions.css';
import { ConfirmationDialog } from './ConfirmationDialog';

export interface OnlineSession {
  id:string;
  username:string;
  ip?:string;
  current?:boolean;
  displayName?:string;
  connectedAt:number;
  lastSeen?:number;
  state?:'idle'|'playing'|'paused';
  title?:string|null;
  mediaId?:number|null;
  position?:number;
}

export function OnlineSessions({sessions,monitoring=false,onSignOut}:{
  sessions:readonly OnlineSession[];monitoring?:boolean;onSignOut:(id:string)=>Promise<void>;
}) {
  const locale=useLocale();
  const time=(value:number)=>new Date(value).toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  return <div className="online-sessions session-table">
    <h4 aria-live="polite">{t("Online now")} <span>{sessions.length}</span></h4>
    <div className="admin-table-scroll">
      <table className="admin-table" aria-label={t("Online now")}>
        <thead><tr>
          <th scope="col">{t("User")}</th>
          <th scope="col">{t("IP address")}</th>
          <th scope="col">{t("Status")}</th>
          {monitoring && <th scope="col">{t("Video")}</th>}
          <th scope="col">{t("Connected since")}</th>
          {monitoring && <th scope="col">{t("Last seen")}</th>}
          <th scope="col" className="session-action">{t("Actions")}</th>
        </tr></thead>
        <tbody>
          {sessions.map(entry=><tr key={entry.id}>
            <th scope="row">{entry.displayName || entry.username}{entry.displayName && <small>@{entry.username}</small>}</th>
            <td data-label={t("IP address")}><bdi dir="ltr">{entry.ip || t("Unknown")}</bdi></td>
            <td data-label={t("Status")}>{entry.state==='playing'?t("Playing"):entry.state==='paused'?t("Paused"):t("Online")}</td>
            {monitoring && <td data-label={t("Video")}>{entry.title??'—'}{entry.mediaId!=null && entry.position!=null &&
              <small>{Math.floor(entry.position/60)}:{String(Math.floor(entry.position%60)).padStart(2,'0')}</small>}</td>}
            <td data-label={t("Connected since")}>{time(entry.connectedAt)}</td>
            {monitoring && <td data-label={t("Last seen")}>{entry.lastSeen!=null?time(entry.lastSeen):'—'}</td>}
            <td className="session-action">{entry.current ? t("This session") :
              <ConfirmationDialog triggerLabel={t("Sign out session")} title={t("Sign out this session?")}
                confirmLabel={t("Sign out session")} onConfirm={()=>onSignOut(entry.id)}>
                <p><strong>{entry.username}</strong> · {entry.ip || t("Unknown")} · {time(entry.connectedAt)}</p>
                <p>{t("All tabs using this login will be signed out. Other logins will stay connected.")}</p>
              </ConfirmationDialog>}
            </td>
          </tr>)}
          {!sessions.length && <tr><td colSpan={monitoring?7:5}>
            {monitoring?t("No recently active sessions. A session is shown for up to 90 seconds after its last update."):t("No viewers are connected.")}
          </td></tr>}
        </tbody>
      </table>
    </div>
  </div>;
}
