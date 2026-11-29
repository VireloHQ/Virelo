import { useEffect, useState } from 'react';
import { LibrarySettingMessage } from '@virelo/web-ui/components/LibrarySettingsItem.tsx';
import { t, useLocale } from '../i18n';
import type { LibraryMetadataProgress as Progress } from '../library-metadata';
import './LibraryMetadataProgress.css';

export function LibraryMetadataProgress({libraryName,progress}:{libraryName:string; progress:Progress}) {
  const locale = useLocale();
  const numbers = new Intl.NumberFormat(locale);
  const {phase,checked,matched,total,retryAt} = progress;
  const error = phase==='unavailable' || phase==='not-configured';
  const label = phase==='queued' ? t("Waiting to check titles…")
    : phase==='preparing' ? t("Preparing titles…")
    : phase==='rate-limited' ? t("Temporarily paused")
    : phase==='not-configured' ? t("Online metadata is not set up on this site.")
    : phase==='unavailable' ? t("Online metadata is unavailable. Try scanning again later.")
    : phase==='complete' ? (total ? t("Metadata lookup complete") : t("No new titles to check"))
    : t("Matching titles…");
  const checkedText = numbers.format(checked), totalText = numbers.format(total);
  return <div className="library-metadata-progress" data-phase={phase}>
    <div className="library-metadata-progress-head">
      <LibrarySettingMessage warning={error}>{label}</LibrarySettingMessage>
      {total>0&&<small className="library-metadata-progress-count" aria-hidden="true">{checkedText} / {totalText}</small>}
    </div>
    {total>0&&<div className="library-metadata-progress-track" role="progressbar"
      aria-label={t("Metadata progress for {value0}",{value0:libraryName})}
      aria-valuemin={0} aria-valuemax={total} aria-valuenow={checked}
      aria-valuetext={t("{value0} of {value1} titles checked",{value0:checkedText,value1:totalText})}>
      <div style={{transform:`scaleX(${checked/total})`}}/>
    </div>}
    {phase==='rate-limited'&&retryAt!==undefined&&<RetryCountdown key={retryAt} retryAt={retryAt}/>}
    {phase==='complete'&&total>0&&<small className="library-metadata-progress-note">
      {t("Matches found: {value0}",{value0:numbers.format(matched)})}
    </small>}
  </div>;
}

const secondsUntil = (time:number) => Math.max(0,Math.ceil((time-Date.now())/1000));
function RetryCountdown({retryAt}:{retryAt:number}) {
  const locale = useLocale();
  const [seconds,setSeconds] = useState(()=>secondsUntil(retryAt));
  useEffect(()=>{
    const timer = window.setInterval(()=>setSeconds(secondsUntil(retryAt)),1000);
    return ()=>window.clearInterval(timer);
  },[retryAt]);
  return <small className="library-metadata-progress-note">{seconds>0
    ? t("Resumes in about {value0} s",{value0:new Intl.NumberFormat(locale).format(seconds)})
    : t("Resuming title lookup…")}</small>;
}
