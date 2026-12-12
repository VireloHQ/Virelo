import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { t, useLocale } from '@edition/i18n';
import { LibrarySettingMessage, LibrarySettingSwitch } from './LibrarySettingsItem';
import './ShortsLibrarySettings.css';

type Library = {id:number;label:string;hideInShorts?:boolean};
type Save = (id:number,hidden:boolean)=>Promise<unknown>;

export function ShortsLibrarySettings({load,save}:{load:()=>Promise<Library[]>;save:Save}) {
  useLocale();
  const libraries=useQuery({queryKey:['libraries'],queryFn:load});
  return <section className="shorts-library-settings" aria-label={t("Libraries in Shorts")}>
    <div className="shorts-library-heading">
      <h3>{t("Libraries in Shorts")}</h3>
      <p>{t("Choose which libraries appear in the Shorts feed and on the Home Shorts shelf.")}</p>
    </div>
    {libraries.isError ? <LibrarySettingMessage error>{t("Could not load libraries. {value0}",{value0:t(libraries.error.message)})}</LibrarySettingMessage>
      : libraries.isPending ? <LibrarySettingMessage>{t("Loading…")}</LibrarySettingMessage>
      : libraries.data.length ? libraries.data.map(library=><ShortsLibraryRow key={library.id} library={library} save={save}/>)
      : <p className="settings-empty-copy">{t("No folders selected.")}</p>}
  </section>;
}

function ShortsLibraryRow({library,save}:{library:Library;save:Save}) {
  const client=useQueryClient();
  const mutation=useMutation({
    mutationFn:(hidden:boolean)=>save(library.id,hidden),
    onSuccess:async(_,hidden)=>{
      client.setQueryData<Library[]>(['libraries'],items=>items?.map(item=>item.id===library.id?{...item,hideInShorts:hidden}:item));
      await client.invalidateQueries({queryKey:['shorts']});
    }
  });
  return <div className="setting-row">
    <div className="setting-copy"><strong>{library.label}</strong>
      {mutation.isError&&<LibrarySettingMessage error>{t("Could not save Shorts visibility.")}</LibrarySettingMessage>}
    </div>
    <LibrarySettingSwitch label="" accessibleLabel={t("Show {value0} in Shorts",{value0:library.label})}
      selected={!(mutation.isPending?mutation.variables:library.hideInShorts)} disabled={mutation.isPending} onChange={shown=>mutation.mutate(!shown)}/>
  </div>;
}
