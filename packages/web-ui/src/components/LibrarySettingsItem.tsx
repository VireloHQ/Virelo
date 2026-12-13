import type { ReactNode } from 'react';
import { Switch } from '@heroui/react';
import { FolderSimple, Trash, WarningCircle } from '@phosphor-icons/react';
import { t, useLocale } from '@edition/i18n';
import { ConfirmationDialog } from './ConfirmationDialog';
import './LibrarySettingsItem.css';

export function LibraryGroups<T extends {persistent:boolean|number}>({
  libraries,renderList,temporaryNote,savedNote,showEmptySaved=false
}:{
  libraries:T[];renderList:(items:T[],temporary:boolean)=>ReactNode;
  temporaryNote?:string;savedNote?:string;showEmptySaved?:boolean;
}) {
  useLocale();
  const temporary=libraries.filter(item=>!item.persistent);
  const saved=libraries.filter(item=>item.persistent);
  return <>
    {temporary.length>0&&<section className="library-group" aria-labelledby="temporary-libraries-title">
      <h3 id="temporary-libraries-title">{t("Temporary folders")}</h3>
      {temporaryNote&&<p>{temporaryNote}</p>}
      {renderList(temporary,true)}
    </section>}
    {(saved.length>0||showEmptySaved)&&<section className="library-group" aria-labelledby="saved-libraries-title">
      <h3 id="saved-libraries-title">{t("Saved libraries")}</h3>
      {savedNote&&<p>{savedNote}</p>}
      {saved.length ? renderList(saved,false) : <p className="account-notice">{t("No saved libraries yet.")}</p>}
    </section>}
  </>;
}

export function LibrarySettingsList({children,metadata=true,canRemove=true,visibilityLabel,sharingLabel}:{
  children:ReactNode; metadata?:boolean; canRemove?:boolean; visibilityLabel?:string; sharingLabel?:string;
}) {
  useLocale();
  return <div className="library-settings-list">
    <div className="library-settings-frame" data-metadata={metadata} data-can-remove={canRemove} data-sharing={!!sharingLabel}>
      <div className="library-settings-head" aria-hidden="true">
        <span>{t("Folders")}</span>
        <div className="library-settings-head-options">
          <span>{visibilityLabel??t("Show on Home")}</span>
          {metadata&&<span>{t("Online metadata")}</span>}
          {sharingLabel&&<span>{sharingLabel}</span>}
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
