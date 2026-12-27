import type { ReactNode } from 'react';
import { FastForward, Pause, PictureInPicture, Play, Repeat, Rewind, SpeakerHigh, SpeakerSlash } from '@phosphor-icons/react';
import { t, useLocale } from '@edition/i18n';
import { PlayerActionMenu, type PlayerAction } from './PlayerActionMenu';
import type { ContextMenuPosition } from '../utils/context-menu';
import type { FullscreenAction } from '../hooks/useFullscreenAction';
import type { RepeatMode } from '@virelo/core/playback-repeat';

export function VideoActionMenu({position,returnFocus,onClose,playing,toggle,seekBy,muted,toggleMute,repeat,changeRepeat,
  settings,extra=[],displayFirst=false,pip,togglePip,fullscreenAction}:{
  position:ContextMenuPosition; returnFocus:HTMLElement|null; onClose:()=>void;
  playing:boolean; toggle:()=>void; seekBy:(seconds:number)=>void;
  muted:boolean; toggleMute:()=>void; repeat:RepeatMode; changeRepeat:(mode:RepeatMode)=>void;
  settings:ReactNode; extra?:PlayerAction[]; displayFirst?:boolean; pip:boolean; togglePip?:()=>void; fullscreenAction:FullscreenAction;
}) {
  useLocale();
  const display:PlayerAction[] = [
    ...(togglePip?[{label:pip?'Exit Picture in Picture':'Picture in Picture',icon:<PictureInPicture/>,action:togglePip}]:[]),
    fullscreenAction
  ];
  const settingsAction:PlayerAction = {label:t("Settings"),content:settings};
  const divider = (label:string):PlayerAction => ({label,content:<div className="player-action-menu-divider" role="separator"/>});
  return <PlayerActionMenu label={t("Video actions")} position={position} returnFocus={returnFocus} onClose={onClose}
    actions={[
      {label:playing?'Pause':'Play',icon:playing?<Pause/>:<Play/>,action:toggle},
      {label:t("Rewind 10 seconds"),icon:<Rewind/>,action:()=>seekBy(-10)},
      {label:t("Fast-forward 30 seconds"),icon:<FastForward/>,action:()=>seekBy(30)},
      {label:muted?'Unmute':'Mute',icon:muted?<SpeakerSlash/>:<SpeakerHigh/>,action:toggleMute},
      {label:t("Repeat video"),icon:<Repeat/>,checked:repeat==='one',action:()=>changeRepeat(repeat==='one'?'off':'one')},
      ...(displayFirst
        ? [divider('display-section'), ...display, settingsAction, ...(extra.length ? [divider('file-section'), ...extra] : [])]
        : [settingsAction, ...extra, ...display])
    ]}/>;
}
