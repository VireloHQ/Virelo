import { Choice } from './Choice';
import { useState } from 'react';
import { useQueueLayout } from '@virelo/web-ui/hooks/useQueueLayout.ts';
import { usePreviewEnabled } from '@virelo/web-ui/hooks/usePreviewEnabled.ts';
import { savePreviewEnabled } from '@virelo/web-ui/utils/preview-preference.ts';
import { languages, setLocale, type Locale, msg, useLocale } from './i18n';
import { ArrowSquareOut, ArrowsClockwise, FilmStrip, FolderPlus, Trash } from '@phosphor-icons/react';
import { type Folder } from './model';
import { invoke } from './bridge';
import './servers.css';
import { CONTROLLER_STYLES, type Appearance } from '../../../server/src/appearance';

const platform = navigator.userAgent.includes('Windows')
  ? 'windows'
  : navigator.userAgent.includes('Macintosh')
    ? 'mac'
    : 'linux';
type Props = {
  full: () => void;
  folders: Folder[];
  add: () => void;
  remove: (folder: Folder) => void;
  clear: () => void;
  error: (e: unknown) => void;
  appearance: Appearance;
  setAppearance: (value: Appearance) => void;
};
export function Preferences({ folders, add, remove, clear, error, appearance, setAppearance, full }: Props) {
  const locale = useLocale();
  const { layout, setLayout } = useQueueLayout();
  const [advance, setAdvance] = useState(() => localStorage.getItem('virelo.desktop.advance') ?? 'auto');
  const [resume, setResume] = useState(() => localStorage.getItem('virelo.desktop.resume-queue') === 'yes');
  const previews = usePreviewEnabled();
  const [landscape, setLandscape] = useState(
    () => localStorage.getItem('virelo.desktop.shorts-landscape') === 'yes'
  );
  const [resumeShorts, setResumeShorts] = useState(
    () => localStorage.getItem('virelo.desktop.resume-shorts') === 'yes'
  );
  return (
    <section className="settings-view prefs">
      <h1>{msg('Settings')}</h1>
      <div className="row">
        <h2>{msg('Interface')}</h2>
        <button className="btn" onClick={full}>
          {msg('Full Virelo')}
        </button>
      </div>
      <div className="form-section">
        <h2>{msg('Default video player')}</h2>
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
      <div className="form-section">
        <h2>{msg('Appearance')}</h2>
        <div className="fields">
          <label>
            {msg('Language')}
            <Choice
              label={msg('Language')}
              value={locale}
              onChange={v => void setLocale(v as Locale)}
              options={languages.map(l => [l.value, l.label])}
            />
          </label>
          <label>
            {msg('Player style')}
            <Choice
              label={msg('Player style')}
              value={appearance.controllerStyle}
              onChange={v =>
                setAppearance({ ...appearance, controllerStyle: v as Appearance['controllerStyle'] })
              }
              options={CONTROLLER_STYLES.map((v, i) => [
                v,
                msg(['Classic', 'Streamline', 'Theater', 'Center stage'][i])
              ])}
            />
          </label>
        </div>
        <div className="row swatches">
          <span>{msg('Accent color')}</span>
          <div className="actions">
            {['#c3a6ff', '#9cbcff', '#9adfcd', '#ffc297', '#f2a9c5', '#ececf0'].map(color => (
              <button
                key={color}
                aria-label={color}
                aria-pressed={appearance.accentColor === color}
                style={{ backgroundColor: color }}
                onClick={() => setAppearance({ ...appearance, accentColor: color })}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="form-section">
        <h2>{msg('Playback')}</h2>
        <div className="fields">
          <label>
            {msg('Queue advance')}
            <Choice
              label={msg('Queue advance')}
              value={advance}
              options={[
                ['auto', msg('Auto next, stop at end')],
                ['loop', msg('Auto next, loop folder')],
                ['manual', msg('Manual next only')]
              ]}
              onChange={value => {
                setAdvance(value);
                localStorage.setItem('virelo.desktop.advance', value);
              }}
            />
          </label>
          <label>
            {msg('Queue')}
            <Choice
              label={msg('Queue')}
              value={layout}
              options={[
                ['horizontal', msg('Horizontal queue')],
                ['vertical', msg('Vertical queue')]
              ]}
              onChange={value => setLayout(value === 'vertical' ? 'vertical' : 'horizontal')}
            />
          </label>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={resume}
            onChange={e => {
              setResume(e.target.checked);
              localStorage.setItem('virelo.desktop.resume-queue', e.target.checked ? 'yes' : 'no');
            }}
          />
          {msg('Resume watched positions during autoplay')}
        </label>
      </div>
      <div className="form-section">
        <label className="check">
          <input type="checkbox" checked={previews} onChange={e => savePreviewEnabled(e.target.checked)} />
          {msg('Video previews')}
        </label>
        <h2>{msg('Shorts')}</h2>
        <label className="check">
          <input
            type="checkbox"
            checked={landscape}
            onChange={e => {
              setLandscape(e.target.checked);
              localStorage.setItem('virelo.desktop.shorts-landscape', e.target.checked ? 'yes' : 'no');
            }}
          />
          {msg('Include landscape videos')}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={resumeShorts}
            onChange={e => {
              setResumeShorts(e.target.checked);
              localStorage.setItem('virelo.desktop.resume-shorts', e.target.checked ? 'yes' : 'no');
            }}
          />
          {msg('Resume videos in Shorts')}
        </label>
      </div>
      <div className="form-section">
        <h2>{msg('Local folders')}</h2>
        <p>
          {msg(
            'Only folders you add here are remembered. Opening individual files does not share them or add them to the library.'
          )}
        </p>
        {folders.map(f => (
          <div key={f.id} className="row">
            <span>
              <strong>{f.name}</strong>
              <small className="path">{f.path}</small>
              {f.missing && <small>{msg('Folder unavailable')}</small>}
            </span>
            <button className="icon" aria-label={msg('Remove')} onClick={() => remove(f)}>
              <Trash />
            </button>
          </div>
        ))}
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
      <div className="form-section">
        <h2>{msg('Keyboard shortcuts')}</h2>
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
      <div className="form-section">
        <h2>Virelo Desktop</h2>
        <small>AGPL-3.0-only · Tauri · libmpv · FFmpeg</small>
      </div>
    </section>
  );
}
