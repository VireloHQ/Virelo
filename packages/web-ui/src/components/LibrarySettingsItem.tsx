import type { ReactNode } from 'react';
import { Switch } from '@heroui/react';
import { FolderSimple, WarningCircle } from '@phosphor-icons/react';
import './LibrarySettingsItem.css';

export function LibrarySettingsItem({label,details,actions,children}:{
  label:string; details?:ReactNode; actions?:ReactNode; children:ReactNode;
}) {
  return <div className="library-settings-item">
    <div className="library-settings-item-identity">
      <div className="library-settings-item-icon"><FolderSimple aria-hidden="true"/></div>
      <div className="library-settings-item-name">
        <strong>{label}</strong>
        {details&&<div className="library-settings-item-details">{details}</div>}
      </div>
    </div>
    <div className="library-settings-item-controls">{children}</div>
    {actions&&<div className="library-settings-item-actions">{actions}</div>}
  </div>;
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
