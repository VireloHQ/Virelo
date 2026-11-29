import { useRef, useState, useSyncExternalStore } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ConfirmationDialog } from '@virelo/web-ui/components/ConfirmationDialog.tsx';
import { LibrarySettingMessage, LibrarySettingSwitch } from '@virelo/web-ui/components/LibrarySettingsItem.tsx';
import { Trans } from '@virelo/web-ui/i18n/Trans.tsx';
import { t } from '../i18n';
import { cancelLibraryMetadata, getLibraryMetadataState, subscribeLibraryMetadata } from '../library-metadata';
import { setLibraryMetadataEnabled } from '../local-library';
import type { Library } from '../types';
import { LibraryMetadataProgress } from './LibraryMetadataProgress';

export function LibraryMetadataSwitch({library}:{library:Library}) {
  const client = useQueryClient();
  const control = useRef<HTMLDivElement>(null);
  const [confirm,setConfirm] = useState(false);
  const id = library.id;
  const progress = useSyncExternalStore(subscribeLibraryMetadata,()=>getLibraryMetadataState(id));
  const save = useMutation({
    mutationFn:(enabled:boolean)=>setLibraryMetadataEnabled(id,enabled),
    onSuccess:()=>client.invalidateQueries({queryKey:['libraries']})
  });
  const enabled = library.metadataEnabled===true;
  return <div className="library-metadata-switch" ref={control}>
    <LibrarySettingSwitch selected={enabled} disabled={save.isPending} describedBy="library-metadata-help"
      label={t("Online metadata")} accessibleLabel={t("Online metadata for {value0}",{value0:library.label})}
      onChange={value=>{
        if (value) setConfirm(true);
        else { cancelLibraryMetadata(id); save.mutate(false); }
      }}/>
    {enabled&&progress&&<LibraryMetadataProgress libraryName={library.label} progress={progress}/>}
    {save.isError&&!confirm&&<LibrarySettingMessage error>{t("Could not save this library setting.")}</LibrarySettingMessage>}
    {confirm&&<ConfirmationDialog initialOpen="keyboard" confirmVariant="primary"
      triggerLabel={t("Online metadata")} title={t("Enable online metadata?")}
      confirmLabel={t("Enable for this library")} onConfirm={()=>save.mutateAsync(true)}
      onAfterClose={()=>{
        setConfirm(false);
        requestAnimationFrame(()=>control.current?.querySelector<HTMLElement>('input')?.focus({preventScroll:true}));
      }}>
      <p><Trans message="Virelo will send search titles derived from video filenames in {value0} to TMDB, along with your display language. Only this library is included."
        values={{value0:<strong>{library.label}</strong>}}/></p>
      <p>{t("Videos, folder paths and original filenames aren't uploaded. Turn this off at any time to stop lookups and remove the matches.")}</p>
    </ConfirmationDialog>}
  </div>;
}
