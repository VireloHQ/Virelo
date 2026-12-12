import type { ReactNode } from 'react';
import { Switch } from '@heroui/react';
import { FolderSimple, Trash, WarningCircle } from '@phosphor-icons/react';
import { t, useLocale } from '@edition/i18n';
import { ConfirmationDialog } from './ConfirmationDialog';
import './LibrarySettingsItem.css';

export function LibrarySettingsList({children,metadata=true,canRemove=true,visibilityLabel}:{
  children:ReactNode; metadata?:boolean; canRemove?:boolean; visibilityLabel?:string;
}) {
  useLocale();
  return <div className="library-settings-list">
    <div className="library-settings-frame" data-metadata={metadata} data-can-remove={canRemove}>
      <div className="library-settings-head" aria-hidden="true">
        <span>{t("Folders")}</span>
        <div className="library-settings-head-options">
          <span>{visibilityLabel??t("Show on Home")}</span>
          {metadata&&<span>{t("Online metadata")}</span>}
        </div>
      </div>
      <div className="library-settings-rows" role="list">{children}</div>
    </div>
  </div>;
}

export function LibrarySettingsItem({label,details,recovery,actions,children}:{
  label:string; details?:ReactNode; recovery?:ReactNode; actions?:ReactNode; children:ReactNode;
}) {
  return <div className="library-settings-item" role="listitem">
    <div className="library-settings-item-identity">
      <div className="library-settings-item-icon"><FolderSimple aria-hidden="true"/></div>
      <div className="library-settings-item-name">
        <strong>{label}</strong>
        {details&&<div className="library-settings-item-details">{details}</div>}
        {recovery&&<div className="library-settings-item-recovery">{recovery}</div>}
      </div>
    </div>
    <div className="library-settings-item-controls">{children}</div>
    {actions&&<div className="library-settings-item-actions">{actions}</div>}
  </div>;
}

export function RemoveLibraryButton({label,note,onRemove}:{label:string;note?:string;onRemove:()=>Promise<unknown>}) {
  useLocale();
  const removeLabel=t("Remove {value0}",{value0:label});
  return <ConfirmationDialog triggerLabel={removeLabel} title={removeLabel} triggerIcon={<Trash aria-hidden="true"/>}
    triggerIconOnly triggerVariant="ghost" confirmLabel={t("Remove from Virelo")} onConfirm={async()=>{
      await onRemove();
      requestAnimationFrame(()=>document.getElementById('settings-title-libraries')?.focus({preventScroll:true}));
    }}>
    <p>{t("This removes the folder from Virelo. Your video files will not be deleted.")}</p>
    {note&&<p>{note}</p>}
  </ConfirmationDialog>;
}

export function LibrarySettingSwitch({label,accessibleLabel,describedBy,selected,disabled,onChange}:{
  label:string; accessibleLabel:string; describedBy?:string; selected:boolean; disabled?:boolean; onChange:(selected:boolean)=>void;
}) {
  return <Switch className="library-setting-switch" isSelected={selected} isDisabled={disabled}
    aria-label={accessibleLabel} aria-describedby={describedBy} onChange={onChange}>
    <Switch.Content><span className="library-setting-label">{label}</span><Switch.Control><Switch.Thumb/></Switch.Control></Switch.Content>
  </Switch>;
}

export function LibrarySettingMessage({children,error=false,warning=false}:{
  children:ReactNode; error?:boolean; warning?:boolean;
}) {
  return <p className="library-setting-message" role={error?'alert':'status'}>
    {(error||warning)&&<WarningCircle aria-hidden="true"/>}
    {children}
  </p>;
}
