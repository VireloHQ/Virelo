import { useMutation, useQueryClient } from '@tanstack/react-query';
import { t, useLocale } from '@edition/i18n';
import { LibrarySettingMessage, LibrarySettingSwitch } from './LibrarySettingsItem';

type LibraryVisibility = { id:number; label:string; hideOnHome?:boolean };

export function HomeVisibilitySwitch({library,save}:{library:LibraryVisibility;save:(id:number,hidden:boolean)=>Promise<unknown>}) {
  useLocale();
  const client=useQueryClient();
  const mutation=useMutation({
    mutationFn:(hidden:boolean)=>save(library.id,hidden),
    onSuccess:async(_,hidden)=>{
      client.setQueryData<LibraryVisibility[]>(['libraries'],items=>items?.map(item=>item.id===library.id?{...item,hideOnHome:hidden}:item));
      await Promise.all([
        client.invalidateQueries({queryKey:['libraries']}),
        client.invalidateQueries({queryKey:['home']}),
        client.invalidateQueries({queryKey:['shorts','row']})
      ]);
    }
  });
  return <div className="home-visibility">
    <LibrarySettingSwitch selected={!(mutation.isPending?mutation.variables:library.hideOnHome)} disabled={mutation.isPending}
      label={t("Show on Home")} onChange={shown=>mutation.mutate(!shown)}
      accessibleLabel={t("Show {value0} on Home",{value0:library.label})}/>
    {mutation.isError&&<LibrarySettingMessage error>{t("Could not save Home visibility.")}</LibrarySettingMessage>}
  </div>;
}
