import type {CSSProperties, ReactNode} from 'react';
import {t, useLocale} from '@edition/i18n';
import { ArrowDown, PictureInPicture, Shuffle, SpeakerHigh, SpeakerSlash } from '@phosphor-icons/react';

export function ShortsTransport({current,duration,muted,pip,pipSupported,onSeek,onMute,onPip,onNext,shuffled,onShuffle,children,commitSeek,favorite}:{
  current:number; duration:number; muted:boolean; pip:boolean; pipSupported:boolean;
  onSeek:(position:number)=>void; onMute:()=>void; onPip:()=>void; onNext?:()=>void;
  shuffled?:boolean; onShuffle?:()=>void;
  children:ReactNode; favorite:ReactNode; commitSeek:(position:number)=>void;
}) {
  useLocale();
  return <div className="player-controls short-player-controls" onDoubleClick={event => event.stopPropagation()}>
    <input className="short-progress" type="range" min={0} max={Math.max(duration, 1)} step={0.1}
      value={Math.min(current, Math.max(duration, 1))} disabled={duration <= 0}
      style={{ '--progress': `${duration > 0 ? Math.min(100, current / duration * 100) : 0}%` } as CSSProperties}
      aria-label={t("Seek video")} aria-valuetext={`${Math.round(current)} seconds`}
      onChange={event => onSeek(Number(event.currentTarget.value))}
      onKeyDown={event => {
        const step = event.shiftKey ? 30 : 5;
        const position = event.key === 'ArrowLeft' ? current - step : event.key === 'ArrowRight' ? current + step
          : event.key === 'Home' ? 0 : event.key === 'End' ? duration
          : event.key === 'PageUp' ? current + duration * 0.1 : event.key === 'PageDown' ? current - duration * 0.1 : null;
        if (position !== null) { event.preventDefault(); onSeek(Math.min(duration, Math.max(0, position))); }
      }}
      onPointerUp={event => commitSeek(Number(event.currentTarget.value))}
      onKeyUp={event => {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) commitSeek(Number(event.currentTarget.value));
      }} />
    <div className="short-actions">
      <button type="button" onClick={onMute} aria-label={muted ? t("Unmute") : t("Mute")} aria-pressed={muted}>
        {muted ? <SpeakerSlash weight="fill" /> : <SpeakerHigh weight="fill" />}
        <span>{muted ? t("Unmute") : t("Mute")}</span>
      </button>
      {favorite}
      {children}
      {pipSupported && <button type="button" onClick={onPip} aria-label={pip ? t("Exit Picture in Picture") : t("Picture in Picture")} aria-pressed={pip}>
        <PictureInPicture weight={pip ? 'fill' : 'regular'} /><span>{t("PiP")}</span>
      </button>}
      {shuffled !== undefined && <button className="short-shuffle" type="button" disabled={!onShuffle}
        onClick={onShuffle} aria-label={t("Shuffle")} aria-pressed={shuffled}>
        <Shuffle weight={shuffled ? 'fill' : 'regular'} aria-hidden="true" /><span>{t("Shuffle")}</span>
      </button>}
      <button type="button" onClick={onNext} disabled={!onNext} aria-label={t("Next short")}><ArrowDown weight="bold" /><span>{t("Next")}</span></button>
    </div>
  </div>;
}
