import { Button, Switch } from '@heroui/react';
import { AboutSettings } from '@virelo/web-ui/components/AboutSettings.tsx';
import { StartupSplashSetting } from '@virelo/web-ui/components/StartupSplashSetting.tsx';
import { LibraryContentsSetting } from '@virelo/web-ui/components/LibraryContentsSetting.tsx';
import { SettingsNavigation, settingsItems } from '@virelo/web-ui/components/SettingsNavigation.tsx';
import {
  LibrarySettingsItem, LibrarySettingsList, LibrarySettingSwitch
} from '@virelo/web-ui/components/LibrarySettingsItem.tsx';
import { ArrowCounterClockwise, Keyboard, Check, Play, MonitorPlay, Power, SidebarSimple } from '@phosphor-icons/react';
import { NavigationOrderList } from '@virelo/web-ui/components/NavigationOrderList.tsx';
import { useLibraryLayout } from '@virelo/web-ui/hooks/useLibraryLayout.ts';
import { moveHeaderItem } from '@virelo/web-ui/utils/header-navigation.ts';
import { t } from '@edition/i18n';
import './preferences.css';
import { Choice } from './Choice';
import { useEffect, useState } from 'react';
import { closeToTray, configureTray } from './integration';
import { useQueueLayout } from '@virelo/web-ui/hooks/useQueueLayout.ts';
import { usePreviewEnabled } from '@virelo/web-ui/hooks/usePreviewEnabled.ts';
import { savePreviewEnabled } from '@virelo/web-ui/utils/preview-preference.ts';
import { languages, setLocale, type Locale, msg, useLocale } from './i18n';
import { ArrowSquareOut, ArrowsClockwise, FilmStrip, FolderPlus, Trash } from '@phosphor-icons/react';
import { type Folder, type VisibilitySurface, visibilityField } from './model';
import { defaultSidebar, sidebarEntries, type SidebarPreferences } from './sidebar';
import { invoke } from './bridge';
import './servers.css';
import { CONTROLLER_STYLES, type Appearance } from '../../../server/src/appearance';
import aboutIcon from '../../../server/web/public/virelo-icon-512.png';
import type { useDesktopUpdates } from './useDesktopUpdates';
import { version } from '../../package.json';

const platform = navigator.userAgent.includes('Windows')
  ? 'windows'
  : navigator.userAgent.includes('Macintosh')
    ? 'mac'
    : 'linux';
type Props = {
  initialSection: string;
  updates: ReturnType<typeof useDesktopUpdates>;
  folders: Folder[];
  add: () => void;
  remove: (folder: Folder) => void;
  clear: () => void;
  error: (e: unknown) => void;
  appearance: Appearance;
  setAppearance: (value: Appearance) => void;
  hideSidebarOnPlayback: boolean;
  setHideSidebarOnPlayback: (enabled: boolean) => void;
  landscapeShorts: boolean;
  setLandscapeShorts: (enabled: boolean) => void;
  sidebar: SidebarPreferences;
  setSidebar: (value: SidebarPreferences) => void;
  setFolderVisibility: (id: number, surface: VisibilitySurface, hidden: boolean) => Promise<void>;
};
function Toggle({
  label,
  value,
  disabled,
  change,
  description
}: {
  label: string;
  value: boolean;
  disabled?: boolean;
  description?: string;
  change: (value: boolean) => void;
}) {
  return (
    <div className="pref-line">
      <span>{label}{description && <small className="pref-description">{description}</small>}</span>
      <Switch aria-label={label} isSelected={value} isDisabled={disabled} onChange={change}>
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Content>
      </Switch>
    </div>
  );
}
function StartupSettings({ error }: Pick<Props, 'error'>) {
  const [startup, setStartup] = useState<boolean>();
  const [tray, setTray] = useState(closeToTray);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void invoke<boolean>('login_startup').then(value => {
        if (active) setStartup(value);
      }).catch(error);
    };
    if (!saving) refresh();
    if (!saving) window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [error, saving]);
  return (
    <div className="form-section">
      <Toggle
        label={msg(platform === 'windows' ? 'Start Virelo with Windows' : 'Start Virelo at login')}
        value={startup === true}
        disabled={saving || startup === undefined}
        change={enabled => {
          setSaving(true);
          void invoke<boolean>('login_startup', { enabled }).then(setStartup).catch(error)
            .finally(() => setSaving(false));
        }}
      />
      <Toggle
        label={msg(platform === 'mac' ? 'Keep Virelo in the menu bar when closed' : 'Close to the system tray')}
        value={tray}
        disabled={saving}
        change={enabled => {
          setSaving(true);
          void configureTray(enabled).then(() => setTray(enabled)).catch(error)
            .finally(() => setSaving(false));
        }}
      />
      <p>{msg('Use the Virelo icon to reopen the window or quit the app.')}</p>
    </div>
  );
}
function FolderVisibility({
  folder, surface, save, error
}: {
  folder: Folder;
  surface: VisibilitySurface;
  save: Props['setFolderVisibility'];
  error: Props['error'];
}) {
  const [pending, setPending] = useState(false);
  return (
    <LibrarySettingSwitch
      label={msg(surface === 'home' ? 'Show on Home' : 'Show in Shorts')}
      accessibleLabel={t(surface === 'home' ? 'Show {value0} on Home' : 'Show {value0} in Shorts', {
        value0: folder.name
      })}
      selected={!folder[visibilityField[surface]]}
      disabled={pending}
      onChange={shown => {
        setPending(true);
        void save(folder.id, surface, !shown).catch(error).finally(() => setPending(false));
      }}
    />
  );
}

function FolderSettings({
  folders, surface, save, error, remove
}: {
  folders: Folder[];
  surface: VisibilitySurface;
  save: Props['setFolderVisibility'];
  error: Props['error'];
  remove?: Props['remove'];
}) {
  return (
    <LibrarySettingsList
      metadata={false}
      canRemove={!!remove}
      visibilityLabel={msg(surface === 'home' ? 'Show on Home' : 'Show in Shorts')}
    >
      {folders.map(folder => (
        <LibrarySettingsItem
          key={folder.id}
          label={folder.name}
          details={
            <>
              <span className="library-settings-item-path" title={folder.path}>{folder.path}</span>
              {folder.missing && <span>{msg('Folder unavailable')}</span>}
            </>
          }
          actions={remove && (
            <button className="icon" aria-label={t('Remove {value0}', { value0: folder.name })}
              onClick={() => remove(folder)}>
              <Trash />
            </button>
          )}
        >
          <FolderVisibility folder={folder} surface={surface} save={save} error={error} />
        </LibrarySettingsItem>
      ))}
    </LibrarySettingsList>
  );
}

function DesktopUpdates({ updates, error }: Pick<Props, 'updates' | 'error'>) {
  const { automatic, toggle, available, checking, installing, percent, failure } = updates;
  const busy = checking || installing;
  return (
    <section className="desktop-update-settings" aria-labelledby="desktop-update-heading">
      <h3 id="desktop-update-heading">{msg('Updates')}</h3>
      <p>Virelo Desktop {version}</p>
      <Toggle label={msg('Automatically check for updates')} value={automatic} change={toggle} />
      <div className="actions">
        {available && <Button isDisabled={busy} isPending={installing} onPress={() => void updates.install()}>
          {msg('Install and restart')}
        </Button>}
        <Button variant="secondary" isPending={checking} isDisabled={busy} onPress={() => void updates.check()}>
          {msg('Check for updates')}
        </Button>
        {available && <Button variant="secondary" onPress={() => {
          void invoke('open_desktop_release', { tag: available.tag }).catch(error);
        }}>{msg('Open release page')}</Button>}
      </div>
      {failure ? <p role="alert">{msg(failure)}</p> :
        <p role="status">{percent === 100 ? msg('Installing update…') :
          percent !== undefined ? msg('Downloading and verifying…') + ' ' + percent + '%' :
          available ? msg('Update available') + ' · ' + available.version :
          available === null ? msg('No newer release found.') : null}</p>}
    </section>
  );
}

export function Preferences({
  initialSection,
  updates,
  folders,
  add,
  remove,
  clear,
  error,
  appearance,
  setAppearance,
  hideSidebarOnPlayback,
  setHideSidebarOnPlayback,
  landscapeShorts,
  setLandscapeShorts,
  sidebar,
  setSidebar,
  setFolderVisibility
}: Props) {
  const locale = useLocale();
  const libraryLayout = useLibraryLayout(state => state.layout);
  const setLibraryLayout = useLibraryLayout(state => state.setLayout);
  const { layout, setLayout } = useQueueLayout();
  const [advance, setAdvance] = useState(() => localStorage.getItem('virelo.desktop.advance') ?? 'auto');
  const [resume, setResume] = useState(() => localStorage.getItem('virelo.desktop.resume-queue') === 'yes');
  const previews = usePreviewEnabled();
  const [resumeShorts, setResumeShorts] = useState(
    () => localStorage.getItem('virelo.desktop.resume-shorts') === 'yes'
  );

  const sections = [
    settingsItems.appearance,
    { id: 'sidebar', label: msg('Sidebar'), icon: SidebarSimple, description: '' },
    settingsItems.playback,
    settingsItems.shorts,
    { ...settingsItems.libraries, label: msg('Local folders') },
    { id: 'startup', label: msg('Startup and close'), icon: Power, description: '' },
    { id: 'system', label: msg('Default video player'), icon: MonitorPlay, description: '' },
    { id: 'keys', label: msg('Keyboard shortcuts'), icon: Keyboard, description: '' },
    settingsItems.about
  ].map(s => ({ ...s, group: undefined, description: '' }));
  const [section, setSection] = useState(initialSection);
  const [multipleWindows, setMultipleWindows] = useState<boolean>();
  const [savingWindows, setSavingWindows] = useState(false);
  useEffect(() => {
    if (section !== 'playback' || savingWindows) return;
    let active = true;
    const refresh = () => {
      void invoke<boolean>('multiple_windows').then(value => {
        if (active) setMultipleWindows(value);
      }).catch(error);
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [section, error, savingWindows]);
  useEffect(() => {
    if (initialSection === 'about') {
      document.getElementById('desktop-update-heading')?.closest('section')?.scrollIntoView({ block: 'nearest' });
    }
  }, [initialSection]);
  const customizedSidebar = !sidebar.showFolders ||
    sidebar.items.some((item, index) => !item.visible || item.id !== defaultSidebar.items[index]?.id);
  const [hex, setHex] = useState(appearance.accentColor);
  const valid = /^#[0-9a-f]{6}$/i.test(hex);
  function color(value: string) {
    setHex(value);
    if (/^#[0-9a-f]{6}$/i.test(value)) setAppearance({ ...appearance, accentColor: value.toLowerCase() });
  }
  return (
    <section className="settings-view prefs">
      <div className="prefs-heading">
        <h1>{msg('Settings')}</h1>
      </div>
      <div className="prefs-grid">
        <SettingsNavigation
          sections={sections}
          activeSection={section}
          detailOpen
          onSelect={id => {
            setSection(id);
            document.querySelector('.workspace .content')?.scrollTo(0, 0);
          }}
        />
        <div className="settings-content">
          <section id={section === 'about' ? undefined : 'settings-panel-' + section} className="settings-section">
            {section !== 'about' && <h2>{msg(sections.find(s => s.id === section)!.label)}</h2>}
            {section === 'about' && (
              <>
              <AboutSettings
                iconSrc={aboutIcon}
                onOpenLink={link => void invoke('open_about_link', { link }).catch(error)}
              >
                Virelo Desktop · AGPL-3.0-only · Tauri · libmpv · FFmpeg
              </AboutSettings>
              <DesktopUpdates updates={updates} error={error} />
              </>
            )}
            {section === 'appearance' && (
              <>
                <div className="pref-line">
                  <span>{msg('Language')}</span>
                  <Choice
                    label={msg('Language')}
                    value={locale}
                    onChange={v => void setLocale(v as Locale)}
                    options={languages.map(l => [l.value, l.label])}
                  />
                </div>
                <div className="pref-line">
                  <span>{msg('Library view')}</span>
                  <Choice
                    label={msg('Library view')} value={libraryLayout}
                    onChange={value => setLibraryLayout(value === 'explorer' ? 'explorer' : 'grid')}
                    options={[
                      ['grid', msg('Grid view')],
                      ['explorer', msg('Explorer view')]
                    ]}
                  />
                </div>
                <StartupSplashSetting desktop />
                <fieldset className="pref-block">
                  <legend>{msg('Player style')}</legend>
                  <div className="appearance-styles">
                    {CONTROLLER_STYLES.map((style, i) => (
                      <label
                        className="appearance-style"
                        data-selected={appearance.controllerStyle === style}
                        key={style}
                      >
                        <input
                          type="radio"
                          name="style"
                          value={style}
                          checked={appearance.controllerStyle === style}
                          onChange={() => setAppearance({ ...appearance, controllerStyle: style })}
                        />
                        <span className="appearance-mini" data-style={style} aria-hidden="true">
                          <span className="appearance-mini-seek" />
                          <span className="appearance-mini-transport">
                            <i />
                            <Play weight="fill" />
                            <i />
                          </span>
                          <span className="appearance-mini-tools">
                            <i />
                            <i />
                            <i />
                          </span>
                        </span>
                        <span className="appearance-style-label">
                          <strong>{msg(['Classic', 'Streamline', 'Theater', 'Center stage'][i])}</strong>
                          {appearance.controllerStyle === style && <Check />}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <div className="pref-block">
                  <strong>{msg('Accent color')}</strong>
                  <div className="appearance-color-fields">
                    <input
                      className="appearance-hex"
                      type="text"
                      spellCheck={false}
                      aria-label={msg('Accent color hex code')}
                      value={hex}
                      maxLength={7}
                      aria-invalid={!valid}
                      onChange={e => color(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Escape') setHex(appearance.accentColor);
                      }}
                    />
                    <div className="appearance-swatches">
                      {['#c3a6ff', '#79b8ff', '#72d6ae', '#efc06a', '#ef9381', '#e69abb', '#e8e8ec'].map(
                        v => (
                          <button
                            key={v}
                            style={{ backgroundColor: v }}
                            aria-label={v}
                            aria-pressed={appearance.accentColor === v}
                            onClick={() => color(v)}
                          >
                            {appearance.accentColor === v && <Check />}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                  {!valid && <p role="alert">{msg('Use a six-digit hex color, such as #79b8ff.')}</p>}
                </div>
                <button
                  className="btn"
                  onClick={() => {
                    setHex('#c3a6ff');
                    setAppearance({ accentColor: '#c3a6ff', controllerStyle: 'classic' });
                  }}
                >
                  {msg('Reset to default')}
                </button>
              </>
            )}
            {section === 'playback' && (
              <>
                <Toggle
                  label={msg('Open files in a new window during playback')}
                  value={multipleWindows ?? true}
                  disabled={savingWindows || multipleWindows === undefined}
                  change={enabled => {
                    setSavingWindows(true);
                    void invoke<boolean>('multiple_windows', { enabled }).then(setMultipleWindows).catch(error)
                      .finally(() => setSavingWindows(false));
                  }}
                />
                <Toggle
                  label={msg('Hide sidebar when playback starts')}
                  value={hideSidebarOnPlayback}
                  change={setHideSidebarOnPlayback}
                />
                <div className="pref-line">
                  <span>{msg('Queue advance')}</span>
                  <Choice
                    label={msg('Queue advance')}
                    value={advance}
                    options={[
                      ['auto', msg('Auto next, stop at end')],
                      ['loop', msg('Auto next, loop folder')],
                      ['manual', msg('Manual next only')]
                    ]}
                    onChange={v => {
                      setAdvance(v);
                      localStorage.setItem('virelo.desktop.advance', v);
                    }}
                  />
                </div>
                <div className="pref-line">
                  <span>{msg('Queue')}</span>
                  <Choice
                    label={msg('Queue')}
                    value={layout}
                    options={[
                      ['horizontal', msg('Horizontal queue')],
                      ['vertical', msg('Vertical queue')]
                    ]}
                    onChange={v => setLayout(v === 'vertical' ? 'vertical' : 'horizontal')}
                  />
                </div>
                <Toggle
                  label={msg('Resume videos when switching queue items')}
                  description={msg("Use the saved position when the queue advances or you switch videos. Turn off to start each video at 0:00.")}
                  value={resume}
                  change={v => {
                    setResume(v);
                    localStorage.setItem('virelo.desktop.resume-queue', v ? 'yes' : 'no');
                  }}
                />
                <Toggle label={msg('Video previews')} value={previews} change={savePreviewEnabled} />
              </>
            )}
            {section === 'sidebar' && (
              <div className="sidebar-preferences">
                <Toggle label={msg('Show folders')} value={sidebar.showFolders}
                  change={showFolders => setSidebar({ ...sidebar, showFolders })} />
                <section className="header-setup sidebar-setup" aria-labelledby="sidebar-items-heading">
                  <header className="sidebar-setup-toolbar">
                    <div>
                      <h3 id="sidebar-items-heading">{msg('Sidebar items')}</h3>
                      <p>{msg('Drag to reorder')}</p>
                    </div>
                    <Button variant="secondary" isDisabled={!customizedSidebar}
                      onPress={() => setSidebar(defaultSidebar)}>
                      <ArrowCounterClockwise aria-hidden="true" />{msg('Reset to default')}
                    </Button>
                  </header>
                  <NavigationOrderList
                    label={msg('Sidebar items')}
                    items={sidebar.items.map(item => {
                      const [name, Icon] = sidebarEntries[item.id];
                      const label = msg(name);
                      return { ...item, label, content: <><Icon className="header-nav-icon" aria-hidden="true" />{label}</> };
                    })}
                    onMove={(from, to) => setSidebar({ ...sidebar, items: moveHeaderItem(sidebar.items, from, to) })}
                    onShow={(id, visible) => setSidebar({
                      ...sidebar, items: sidebar.items.map(item => item.id === id ? { ...item, visible } : item)
                    })}
                  />
                </section>
              </div>
            )}
            {section === 'shorts' && (
              <>
                <Toggle
                  label={msg('Include landscape videos')}
                  value={landscapeShorts}
                  change={setLandscapeShorts}
                />
                <Toggle
                  label={msg('Resume videos in Shorts')}
                  value={resumeShorts}
                  change={v => {
                    setResumeShorts(v);
                    localStorage.setItem('virelo.desktop.resume-shorts', v ? 'yes' : 'no');
                  }}
                />
                <section className="library-group shorts-library-settings" aria-labelledby="shorts-libraries-title">
                  <h3 id="shorts-libraries-title">{msg('Libraries in Shorts')}</h3>
                  <p>{msg('Choose which libraries appear in the Shorts feed and on the Home Shorts shelf.')}</p>
                  {folders.length ? (
                    <FolderSettings folders={folders} surface="shorts" save={setFolderVisibility} error={error} />
                  ) : <p>{msg('No folders selected.')}</p>}
                </section>
              </>
            )}
            {section === 'startup' && <StartupSettings error={error} />}
            {section === 'system' && (
              <div className="form-section">
                <p>
                  {msg(
                    platform === 'windows'
                      ? 'Choose Virelo for the video formats you want to open. Windows keeps control of the choice.'
                      : platform === 'mac'
                        ? 'Choose a video in Finder. Open Get Info, select Virelo under Open with, then choose Change All.'
                        : 'Select Virelo as your video player in Default Applications, or use Open With in your file manager.'
                  )}
                </p>
                <button className="btn" onClick={() => void invoke('open_defaults').catch(error)}>
                  <FilmStrip />
                  {msg(platform === 'mac' ? 'Select video in Finder' : 'Open default app settings')}
                  <ArrowSquareOut />
                </button>
                {platform === 'windows' && (
                  <small>
                    {msg(
                      'The installer keeps existing Explorer thumbnail and preview handlers. For missing previews, check File Explorer options and installed codecs.'
                    )}
                  </small>
                )}
              </div>
            )}
            {section === 'libraries' && (
              <div className="form-section">
                <LibraryContentsSetting />
                <p>
                  {msg(
                    'Only folders you add here are remembered. Opening individual files does not share them or add them to the library.'
                  )}
                </p>
                {folders.length > 0 && (
                  <FolderSettings folders={folders} surface="home" save={setFolderVisibility} error={error} remove={remove} />
                )}
                <div className="actions">
                  <button className="btn" onClick={add}>
                    <FolderPlus />
                    {msg('Add folder')}
                  </button>
                  <button
                    className="btn"
                    onClick={() => void invoke('rescan').catch(error)}
                    disabled={!folders.length}
                  >
                    <ArrowsClockwise />
                    {msg('Scan now')}
                  </button>
                  <button className="link" onClick={clear}>
                    {msg('Clear watch history')}
                  </button>
                </div>
              </div>
            )}
            {section === 'keys' && (
              <div className="keys">
                {[
                  ['Open file', 'Ctrl / ⌘ + O'],
                  ['Add folder', 'Ctrl / ⌘ + Shift + O'],
                  ['Search', 'Ctrl / ⌘ + F'],
                  ['Play / Pause', 'Space · K'],
                  ['Seek', '← / → · J / L · 0–9'],
                  ['Volume', '↑ / ↓ · M'],
                  ['Fullscreen', 'F · Enter'],
                  ['Miniplayer', 'D'],
                  ['Previous / Next', 'P / N'],
                  ['Frame by frame', ', / .'],
                  ['Playback speed', '[ / ]'],
                  ['Audio and subtitles', 'C'],
                  ['Queue', 'Q'],
                  ['Video information', 'I'],
                  ['Back', 'Esc']
                ].map(([label, key]) => (
                  <div className="shortcut" key={key}>
                    <span>{msg(label)}</span>
                    <kbd>{key}</kbd>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
