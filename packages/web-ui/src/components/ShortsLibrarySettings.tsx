import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { t, useLocale } from '@edition/i18n';
import { LibrarySettingsItem, LibrarySettingsList, LibrarySettingMessage, LibrarySettingSwitch } from './LibrarySettingsItem';

type Library = {id:number;label:string;path:string;hideInShorts?:boolean};
type Save = (id:number,hidden:boolean)=>Promise<unknown>;

export function ShortsLibrarySettings({load,save}:{load:()=>Promise<Library[]>;save:Save}) {
  useLocale();
  const libraries=useQuery({queryKey:['libraries'],queryFn:load});
  const visibilityLabel=t("Show in Shorts");
  return <section className="library-group shorts-library-settings" aria-labelledby="shorts-libraries-title">
    <h3 id="shorts-libraries-title">{t("Libraries in Shorts")}</h3>
    <p>{t("Choose which libraries appear in the Shorts feed and on the Home Shorts shelf.")}</p>
    {libraries.isError ? <LibrarySettingMessage error>{t("Could not load libraries. {value0}",{value0:t(libraries.error.message)})}</LibrarySettingMessage>
      : libraries.isPending ? <LibrarySettingMessage>{t("Loading…")}</LibrarySettingMessage>
      : libraries.data.length ? <LibrarySettingsList metadata={false} canRemove={false} visibilityLabel={visibilityLabel}>
          {libraries.data.map(library=><ShortsLibraryRow key={library.id} library={library} save={save} visibilityLabel={visibilityLabel}/>)}
        </LibrarySettingsList>
      : <p className="settings-empty-copy">{t("No folders selected.")}</p>}
  </section>;
}

function ShortsLibraryRow({library,save,visibilityLabel}:{library:Library;save:Save;visibilityLabel:string}) {
  const client=useQueryClient();
  const mutation=useMutation({
    mutationFn:(hidden:boolean)=>save(library.id,hidden),
    onSuccess:async(_,hidden)=>{
      client.setQueryData<Library[]>(['libraries'],items=>items?.map(item=>item.id===library.id?{...item,hideInShorts:hidden}:item));
      await client.invalidateQueries({queryKey:['shorts']});
    }
  });
  return <LibrarySettingsItem label={library.label}
    details={library.path!==library.label&&<span className="library-settings-item-path" title={library.path}>{library.path}</span>}>
    <div>
      <LibrarySettingSwitch label={visibilityLabel} accessibleLabel={t("Show {value0} in Shorts",{value0:library.label})}
        selected={!(mutation.isPending?mutation.variables:library.hideInShorts)} disabled={mutation.isPending} onChange={shown=>mutation.mutate(!shown)}/>
      {mutation.isError&&<LibrarySettingMessage error>{t("Could not save Shorts visibility.")}</LibrarySettingMessage>}
    </div>
  </LibrarySettingsItem>;
}
