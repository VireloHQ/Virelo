import type { ReactNode } from 'react';
import { Input } from '@heroui/react';
import { t, useLocale } from '@edition/i18n';
import { LanguageSelect } from './LanguageSettings';
import './AccountEntry.css';
import './AccountForm.css';

export function AccountEntry({home,connecting,children}:{home:string;connecting:boolean;children:ReactNode}) {
  useLocale();
  return <div className={'account-entry app-shell'+(connecting?' account-connection':'')}>
    <header className="account-entry-header">
      <a className="account-brand" href={home} aria-label={t("Virelo")}><img src="/virelo-icon-180.png?v=ribbon-3" alt=""/>{t("Virelo")}</a>
      <LanguageSelect/>
    </header>
    {children}
  </div>;
}

export function SignInFields({pending,setup,username,password,onUsername,onPassword,children,invitation=false}:{
  pending?:boolean;setup?:boolean;username?:string;password?:string;onUsername?:(text:string)=>void;
  onPassword?:(text:string)=>void;children?:ReactNode;invitation?:boolean;
}) {
  return <>
    <label htmlFor="sign-in-username">{t("Username")}</label>
    <Input id="sign-in-username" name="username" autoComplete={invitation?'off':'username'} autoCapitalize="none"
      spellCheck={false} maxLength={invitation?48:64} value={username} onChange={event=>onUsername?.(event.target.value)}
      required={invitation} disabled={pending} autoFocus={!invitation}/>
    {children}
    <label htmlFor="sign-in-password">{t("Password")}</label>
    <Input id="sign-in-password" name="password" type="password" autoComplete={invitation?'off':setup?'new-password':'current-password'}
      maxLength={256} value={password} onChange={event=>onPassword?.(event.target.value)} required={invitation} disabled={pending}/>
  </>;
}

export { AvatarPicker } from './AvatarPicker';
