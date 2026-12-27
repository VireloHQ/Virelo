import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { lstatSync, realpathSync } from 'node:fs';
import { parseMediaName } from './scanner.js';
import { buildHome } from './home.js';
import type { CatalogScope } from './auth-types.js';
import type { AppSettings, FolderEntry, Library, MediaRecord, MediaKind, ShortsFeed, ShortsItem, SortKey } from './types.js';
import { DEFAULT_SETTINGS, isSettingValue, validateSettingsPatch } from './settings.js';
import { canonicalMediaPath } from './media-files.js';

const SORT_ORDER: Record<SortKey, string> = {
  title: 'm.sort_title COLLATE NOCASE ASC, m.id ASC',
  newest: 'm.added_at DESC, m.id DESC',
  oldest: 'm.added_at ASC, m.id ASC',
  year: 'm.year IS NULL, m.year DESC, m.sort_title COLLATE NOCASE ASC, m.id ASC',
  duration: 'm.duration IS NULL, m.duration DESC, m.sort_title COLLATE NOCASE ASC, m.id ASC',
  random: 'RANDOM()'
};
const MEDIA_ALIASES=`SELECT id FROM media WHERE path=(SELECT path FROM media WHERE id=?) ${process.platform==='win32'?'COLLATE NOCASE':''}`;

export class VireloDB {
  readonly db: DatabaseSync;
  private sessionPinned = new Set<number>();

  constructor(dataDir: string) {
    this.db = new DatabaseSync(resolve(dataDir, 'virelo.db'));
    try {
      this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
      this.migrate();
      this.db.function('shorts_rank', { deterministic: true }, (id, seed) => shortsRank(Number(id), Number(seed)));
      // SQLite NOCASE only folds ASCII; use the same Unicode rules as Home and the browser.
      this.db.function('series_title_key', { deterministic: true }, title => typeof title === 'string' ? title.trim().toLowerCase() : null);
    } catch(error) { this.db.close();throw error; }
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS libraries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS library_folder_names (
        library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
        folder TEXT NOT NULL,
        label TEXT NOT NULL,
        PRIMARY KEY (library_id, folder)
      );
      CREATE TABLE IF NOT EXISTS home_hidden_libraries (
        user_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        library_id INTEGER NOT NULL REFERENCES libraries(id) ON DELETE CASCADE,
        PRIMARY KEY (user_id,library_id)
      );
      CREATE TABLE IF NOT EXISTS media (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        library_id INTEGER NOT NULL,
        path TEXT NOT NULL UNIQUE,
        filename TEXT NOT NULL,
        title TEXT NOT NULL,
        sort_title TEXT NOT NULL,
        kind TEXT NOT NULL,
        series_title TEXT,
        season INTEGER,
        episode INTEGER,
        year INTEGER,
        duration REAL,
        width INTEGER,
        height INTEGER,
        video_codec TEXT,
        audio_codec TEXT,
        container TEXT,
        folder TEXT NOT NULL DEFAULT '',
        size INTEGER NOT NULL,
        mtime INTEGER NOT NULL,
        thumbnail_path TEXT,
        poster_path TEXT,
        backdrop_path TEXT,
        overview TEXT,
        genres TEXT,
        external_id TEXT,
        added_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY(library_id) REFERENCES libraries(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_media_library ON media(library_id);
      CREATE INDEX IF NOT EXISTS idx_media_kind ON media(kind);
      CREATE INDEX IF NOT EXISTS idx_media_title ON media(sort_title);
      CREATE INDEX IF NOT EXISTS idx_media_added ON media(added_at DESC);
      CREATE INDEX IF NOT EXISTS idx_media_filename ON media(filename COLLATE NOCASE);
      CREATE TABLE IF NOT EXISTS progress (
        media_id INTEGER PRIMARY KEY,
        position REAL NOT NULL DEFAULT 0,
        duration REAL NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY(media_id) REFERENCES media(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS likes (
        media_id INTEGER PRIMARY KEY,
        created_at INTEGER NOT NULL,
        FOREIGN KEY(media_id) REFERENCES media(id) ON DELETE CASCADE
      );
    `);
    const columns = this.db.prepare('PRAGMA table_info(media)').all() as Array<{name: string}>;
    if(!columns.some(column=>column.name==='audio_loudness'))this.db.exec('ALTER TABLE media ADD COLUMN audio_loudness TEXT');
    for (const name of ['metadata_blocked', 'metadata_revision']) {
      if (!columns.some((column) => column.name === name)) this.db.exec(`ALTER TABLE media ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`);
    }
    if(process.platform==='win32')this.db.exec('CREATE INDEX IF NOT EXISTS idx_media_path_nocase ON media(path COLLATE NOCASE)');
    this.migrateFolderColumn();
    const libraryColumns = this.db.prepare('PRAGMA table_info(libraries)').all() as Array<{name:string}>;
    if (!libraryColumns.some(column => column.name === 'persistent'))
      this.db.exec('ALTER TABLE libraries ADD COLUMN persistent INTEGER NOT NULL DEFAULT 0');
    if (!libraryColumns.some(column => column.name === 'metadata_enabled'))
      this.db.exec('ALTER TABLE libraries ADD COLUMN metadata_enabled INTEGER NOT NULL DEFAULT 1 CHECK(metadata_enabled IN (0,1))');
    if (!libraryColumns.some(column => column.name === 'hide_in_shorts'))
      this.db.exec('ALTER TABLE libraries ADD COLUMN hide_in_shorts INTEGER NOT NULL DEFAULT 0 CHECK(hide_in_shorts IN (0,1))');
    this.mergeLibraryAliases();
  }

  private pathKey(path: string) {
    const absolute = resolve(path);
    return process.platform === 'win32' ? absolute.toLowerCase() : absolute;
  }

  private directoryKey(path:string) {
    try { return this.pathKey(realpathSync.native(path)); }
    catch { return this.pathKey(path); }
  }

  private unverifiedLibrary(id:number,allowMissing=false){
    const root=this.db.prepare('SELECT path FROM libraries WHERE id=?').get(id) as {path:string}|undefined;
    try{return !root||!lstatSync(root.path).isDirectory();}
    catch(error){return !allowMissing||(error as NodeJS.ErrnoException).code!=='ENOENT';}
  }

  private mergeLibraryAliases() {
    if (process.platform !== 'win32') return;
    const canonical = new Map<string, Library>();
    const hasGrants = Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_libraries'").get());
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const library of this.listLibraries()) {
        const key = this.pathKey(library.path), previous = canonical.get(key);
        if (!previous) { canonical.set(key, library); continue; }
        this.db.prepare('UPDATE media SET library_id=? WHERE library_id=?').run(previous.id, library.id);
        if (hasGrants) {
          this.db.prepare('INSERT OR IGNORE INTO account_libraries(user_id,library_id) SELECT user_id,? FROM account_libraries WHERE library_id=?').run(previous.id, library.id);
        }
        this.db.prepare('UPDATE libraries SET persistent=MAX(persistent,?),metadata_enabled=MIN(metadata_enabled,?),hide_in_shorts=MAX(hide_in_shorts,?) WHERE id=?')
          .run(library.persistent,library.metadata_enabled,library.hide_in_shorts,previous.id);
        if (!this.isLibraryMetadataEnabled(previous.id)) this.clearLibraryMetadata(previous.id);
        this.db.prepare('DELETE FROM libraries WHERE id=?').run(library.id);
      }
      this.db.exec('COMMIT');
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  private migrateFolderColumn() {
    const columns = this.db.prepare('PRAGMA table_info(media)').all() as Array<{ name: string }>;
    if (!columns.some((c) => c.name === 'folder')) {
      this.db.exec(`ALTER TABLE media ADD COLUMN folder TEXT NOT NULL DEFAULT ''`);
    }
    const pending = this.db.prepare(`
      SELECT m.id, m.path, l.path AS library_path FROM media m JOIN libraries l ON l.id=m.library_id WHERE m.folder='' AND m.path != l.path
    `).all() as Array<{ id: number; path: string; library_path: string }>;
    if (!pending.length) return;
    const update = this.db.prepare('UPDATE media SET folder=? WHERE id=?');
    for (const row of pending) {
      const parent = dirname(row.path);
      let folder: string;
      try { folder = relative(row.library_path, parent).replaceAll('\\', '/'); } catch { folder = ''; }
      if (!folder || folder.startsWith('..')) folder = '';
      update.run(folder, row.id);
    }
  }

  close() { this.db.close(); }

  getSettings(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{key: string; value: string}>;
    const result: AppSettings = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      try {
        const value: unknown = JSON.parse(row.value);
        if (isSettingValue(row.key, value)) (result as unknown as Record<string, unknown>)[row.key] = value;
      } catch { /* Ignore corrupt settings and keep the default. */ }
    }
    return result;
  }

  updateSettings(patch: Partial<AppSettings>) {
    validateSettingsPatch(patch);
    const allowed = new Set(Object.keys(DEFAULT_SETTINGS));
    const stmt = this.db.prepare(`INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
    this.db.exec('BEGIN');
    try {
      for (const [key, value] of Object.entries(patch)) {
        if (allowed.has(key)) stmt.run(key, JSON.stringify(value));
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  listLibraries(): Library[] {
    return this.db.prepare('SELECT * FROM libraries ORDER BY created_at ASC').all() as unknown as Library[];
  }

  isLibraryMetadataEnabled(id: number) {
    const row = this.db.prepare('SELECT metadata_enabled FROM libraries WHERE id=?').get(id);
    return row?.metadata_enabled === 1;
  }

  setLibraryMetadataEnabled(id: number, enabled: boolean) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const changed = this.db.prepare('UPDATE libraries SET metadata_enabled=? WHERE id=? AND metadata_enabled!=?')
        .run(Number(enabled),id,Number(enabled)).changes;
      if (changed && !enabled) this.clearLibraryMetadata(id);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  visibleLibraries(scope?: CatalogScope): Library[] {
    return this.listLibraries().filter(l => (l.persistent === 1 || this.sessionPinned.has(l.id))
      && (!scope || scope.libraryIds === null || scope.libraryIds.includes(l.id)));
  }

  previousLibraries(): Library[] {
    return this.listLibraries().filter(l => !l.persistent && !this.sessionPinned.has(l.id));
  }

  libraryForPath(path: string): Library | undefined {
    return this.ownerForPath(path,this.visibleLibraries());
  }

  private ownerForPath(path: string,libraries: readonly Library[]): Library | undefined {
    path=canonicalMediaPath(path);
    let owner: Library | undefined;
    for (const library of libraries) {
      const rest=relative(library.path,path);
      if (rest!=='..'&&!rest.startsWith('..'+sep)&&!isAbsolute(rest)&&(!owner||library.path.length>owner.path.length)) owner=library;
    }
    return owner;
  }

  private reassignMedia() {
    const libraries=this.visibleLibraries();
    const rows=this.db.prepare('SELECT id,path,library_id FROM media').all() as Array<{id:number;path:string;library_id:number}>;
    const update=this.db.prepare('UPDATE media SET library_id=?,folder=?,metadata_revision=metadata_revision+1 WHERE id=?');
    const clear=this.resetExternalMetadataStatement('id=?');
    for (const row of rows) {
      if(this.unverifiedLibrary(row.library_id))continue;
      const path=canonicalMediaPath(row.path),owner=this.ownerForPath(path,libraries);
      if (owner&&owner.id!==row.library_id&&!this.unverifiedLibrary(owner.id)) {
        update.run(owner.id,relative(owner.path,dirname(path)).replaceAll('\\','/'),row.id);
        if (!owner.metadata_enabled) {
          const parsed=parseMediaName(path);
          clear.run(parsed.title,parsed.title.toLowerCase(),parsed.year,0,Date.now(),row.id);
        }
      }
    }
  }

  private visibleIdClause(scope?: CatalogScope): { sql: string; params: SQLInputValue[] } {
    const ids = this.visibleLibraries(scope).map((l) => l.id);
    return ids.length
      ? { sql: `m.library_id IN (${ids.map(() => '?').join(',')})`, params: ids }
      : { sql: '0=1', params: [] };
  }

  private catalogClause(scope?: CatalogScope) {
    const visible=this.visibleIdClause(scope);
    if(process.platform!=='win32')return visible;
    // Hide case aliases only in collections; historical IDs still resolve individually.
    return {sql:`${visible.sql} AND m.id=(SELECT MIN(alias.id) FROM media alias WHERE alias.path=m.path COLLATE NOCASE AND ${visible.sql.replaceAll('m.','alias.')})`,params:[...visible.params,...visible.params]};
  }

  addLibrary(path: string, label: string, persistent = true): Library {
    path = canonicalMediaPath(path);
    const now = Date.now();
    const libraries=this.listLibraries();
    const pathMatch=libraries.find(library=>this.pathKey(library.path)===this.pathKey(path));
    const directory=pathMatch?null:this.directoryKey(path);
    const existing=pathMatch??libraries.find(library=>{
      try{return !lstatSync(library.path).isSymbolicLink()&&this.directoryKey(library.path)===directory;}catch{return false;}
    });
    if (existing) {
      // Explicit re-registration repairs ancestor aliases, never a legacy root junction's grant.
      if(this.pathKey(existing.path)!==this.pathKey(path))this.db.prepare('UPDATE libraries SET path=? WHERE id=?').run(path,existing.id);
      if (persistent) this.db.prepare('UPDATE libraries SET persistent=1 WHERE id=?').run(existing.id);
    } else {
      this.db.prepare('INSERT INTO libraries(path,label,created_at,persistent) VALUES(?,?,?,?)').run(path, label, now, Number(persistent));
    }
    const library = (existing?this.db.prepare('SELECT * FROM libraries WHERE id=?').get(existing.id):this.db.prepare('SELECT * FROM libraries WHERE path=?').get(path)) as unknown as Library;
    this.sessionPinned.add(library.id);
    this.reassignMedia();
    return library;
  }

  folderLabels(id: number): Record<string,string> {
    const rows = this.db.prepare('SELECT folder,label FROM library_folder_names WHERE library_id=?').all(id) as Array<{folder:string;label:string}>;
    return Object.fromEntries(rows.map(row => [row.folder,row.label]));
  }

  renameLibrary(id: number, label: string, folder = '') {
    if (!folder) this.db.prepare('UPDATE libraries SET label=? WHERE id=?').run(label,id);
    else this.db.prepare('INSERT INTO library_folder_names(library_id,folder,label) VALUES(?,?,?) ON CONFLICT(library_id,folder) DO UPDATE SET label=excluded.label').run(id,folder,label);
  }

  removeLibrary(id: number) {
    this.db.prepare('UPDATE libraries SET persistent=0 WHERE id=?').run(id);
    this.sessionPinned.delete(id);
    this.reassignMedia();
  }

  getMediaByPath(path: string): MediaRecord | undefined {
    const absolute=resolve(path),canonical=canonicalMediaPath(path);
    // Missing roots retain exact DB-only lookups, but cannot establish alias identity.
    const row=(this.db.prepare(`SELECT * FROM media WHERE path ${process.platform==='win32'?'COLLATE NOCASE':''} IN (?,?) ORDER BY id`).all(absolute,canonical) as unknown as MediaRecord[]).find(item=>!this.unverifiedLibrary(item.library_id,true));
    if(row)return row;
    // Indexed basename candidates recover older alias spellings without an all-files filesystem walk.
    const candidates=this.db.prepare('SELECT * FROM media WHERE filename COLLATE NOCASE IN (?,?) ORDER BY id').all(basename(absolute),basename(canonical)) as unknown as MediaRecord[];
    return candidates.find(item=>!this.unverifiedLibrary(item.library_id)&&this.pathKey(canonicalMediaPath(item.path))===this.pathKey(canonical));
  }

  private personalJoins(scope?: CatalogScope) {
    if(process.platform==='win32'){
      const progress=scope?'user_progress':'progress',likes=scope?'user_likes':'likes';
      const user=scope?'AND history.user_id=?':'';
      return {sql:`LEFT JOIN ${progress} p ON p.media_id=(
        SELECT history.media_id FROM media alias JOIN ${progress} history ON history.media_id=alias.id ${user}
        WHERE alias.path=m.path COLLATE NOCASE ORDER BY history.updated_at DESC,history.media_id DESC LIMIT 1)
        ${scope?'AND p.user_id=?':''}
        LEFT JOIN ${likes} l ON l.media_id=(
        SELECT history.media_id FROM media alias JOIN ${likes} history ON history.media_id=alias.id ${user}
        WHERE alias.path=m.path COLLATE NOCASE ORDER BY history.created_at DESC,history.media_id DESC LIMIT 1)
        ${scope?'AND l.user_id=?':''}`,params:scope?[scope.userId,scope.userId,scope.userId,scope.userId]:[]};
    }
    return scope ? { sql: 'LEFT JOIN user_progress p ON p.media_id=m.id AND p.user_id=? LEFT JOIN user_likes l ON l.media_id=m.id AND l.user_id=?', params: [scope.userId, scope.userId] }
      : { sql: 'LEFT JOIN progress p ON p.media_id=m.id LEFT JOIN likes l ON l.media_id=m.id', params: [] };
  }

  getMedia(id: number, scope?: CatalogScope): MediaRecord | undefined {
    const joins = this.personalJoins(scope), visible = scope ? this.visibleIdClause(scope) : { sql: '1=1', params: [] };
    const canonical=process.platform==='win32'
      ? {sql:`(SELECT MIN(alias.id) FROM media alias WHERE alias.path=m.path COLLATE NOCASE AND ${visible.sql.replaceAll('m.','alias.')})`,params:visible.params}
      : {sql:'m.id',params:[]};
    return this.db.prepare(`
      SELECT m.*,${canonical.sql} AS canonical_id, p.position AS progress_position, p.duration AS progress_duration, p.completed AS progress_completed,
        (l.media_id IS NOT NULL) AS liked,l.created_at AS liked_at
      FROM media m
      ${joins.sql}
      WHERE m.id=? AND ${visible.sql}
    `).get(...canonical.params,...joins.params, id, ...visible.params) as unknown as MediaRecord | undefined;
  }

  getMediaByIds(ids: number[], scope: CatalogScope): MediaRecord[] {
    if (!ids.length) return [];
    const joins = this.personalJoins(scope), visible = this.visibleIdClause(scope);
    const canonical = process.platform === 'win32'
      ? { sql: `(SELECT MIN(alias.id) FROM media alias WHERE alias.path=m.path COLLATE NOCASE AND ${visible.sql.replaceAll('m.', 'alias.')})`, params: visible.params }
      : { sql: 'm.id', params: [] };
    const rows = this.db.prepare(`SELECT m.*,${canonical.sql} AS canonical_id,
      p.position AS progress_position,p.duration AS progress_duration,p.completed AS progress_completed,(l.media_id IS NOT NULL) AS liked,l.created_at AS liked_at
      FROM media m ${joins.sql} WHERE m.id IN (SELECT value FROM json_each(?)) AND ${visible.sql}`)
      .all(...canonical.params, ...joins.params, JSON.stringify(ids), ...visible.params) as unknown as MediaRecord[];
    const byId = new Map(rows.map(item => [item.id, item]));
    return ids.flatMap(id => { const item = byId.get(id); return item ? [item] : []; });
  }

  upsertMedia(input: Omit<MediaRecord, 'id' | 'added_at' | 'updated_at'>): MediaRecord {
    const existing=this.getMediaByPath(input.path);
    input={...input,path:existing?.path??canonicalMediaPath(input.path)};
    const owner=this.libraryForPath(input.path);
    if (owner&&owner.id!==input.library_id)
      input={...input,library_id:owner.id,folder:relative(owner.path,dirname(canonicalMediaPath(input.path))).replaceAll('\\','/')};
    // Offline DB-only updates may retain an ID, never transfer it between unverified roots.
    const conflicts=this.db.prepare(`SELECT library_id FROM media WHERE path=? ${process.platform==='win32'?'COLLATE NOCASE':''}`).all(input.path) as {library_id:number}[];
    if(conflicts.some(row=>{
      const sameLibrary=row.library_id===input.library_id;
      return this.unverifiedLibrary(row.library_id,sameLibrary)||(!sameLibrary&&this.unverifiedLibrary(input.library_id));
    }))throw Error('Media file not found');
    const metadataEnabled = owner ? !!owner.metadata_enabled : this.isLibraryMetadataEnabled(input.library_id);
    if (!metadataEnabled) {
      const parsed = parseMediaName(input.path);
      input = {...input,title:parsed.title,sort_title:parsed.title.toLowerCase(),year:parsed.year,
        overview:null,genres:null,poster_path:null,backdrop_path:null,external_id:null};
    }
    const now = Date.now();
    this.db.prepare(`
      INSERT INTO media(
        library_id,path,filename,title,sort_title,kind,series_title,season,episode,year,duration,width,height,
        video_codec,audio_codec,container,folder,size,mtime,thumbnail_path,poster_path,backdrop_path,overview,genres,external_id,added_at,updated_at
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(path) DO UPDATE SET
        metadata_revision=media.metadata_revision+(media.library_id!=excluded.library_id),
        library_id=excluded.library_id, filename=excluded.filename, title=excluded.title, sort_title=excluded.sort_title,
        kind=excluded.kind, series_title=excluded.series_title, season=excluded.season, episode=excluded.episode, year=excluded.year,
        duration=CASE WHEN media.size!=excluded.size OR media.mtime!=excluded.mtime THEN excluded.duration ELSE COALESCE(excluded.duration,media.duration) END,
        width=CASE WHEN media.size!=excluded.size OR media.mtime!=excluded.mtime THEN excluded.width ELSE COALESCE(excluded.width,media.width) END,
        height=CASE WHEN media.size!=excluded.size OR media.mtime!=excluded.mtime THEN excluded.height ELSE COALESCE(excluded.height,media.height) END,
        video_codec=CASE WHEN media.size!=excluded.size OR media.mtime!=excluded.mtime THEN excluded.video_codec ELSE COALESCE(excluded.video_codec,media.video_codec) END,
        audio_codec=CASE WHEN media.size!=excluded.size OR media.mtime!=excluded.mtime THEN excluded.audio_codec ELSE COALESCE(excluded.audio_codec,media.audio_codec) END,
        audio_loudness=CASE WHEN media.size!=excluded.size OR media.mtime!=excluded.mtime THEN NULL ELSE media.audio_loudness END,
        container=COALESCE(excluded.container,media.container), folder=excluded.folder, size=excluded.size, mtime=excluded.mtime,
        thumbnail_path=COALESCE(excluded.thumbnail_path,media.thumbnail_path), poster_path=COALESCE(media.poster_path,excluded.poster_path),
        backdrop_path=COALESCE(media.backdrop_path,excluded.backdrop_path), overview=COALESCE(media.overview,excluded.overview),
        genres=COALESCE(media.genres,excluded.genres), external_id=COALESCE(media.external_id,excluded.external_id), updated_at=excluded.updated_at
    `).run(
      input.library_id,input.path,input.filename,input.title,input.sort_title,input.kind,input.series_title,input.season,input.episode,input.year,
      input.duration,input.width,input.height,input.video_codec,input.audio_codec,input.container,input.folder ?? '',input.size,input.mtime,input.thumbnail_path,
      input.poster_path,input.backdrop_path,input.overview,input.genres,input.external_id,now,now
    );
    const record=this.getMediaByPath(input.path)!;
    if(process.platform==='win32')this.db.prepare(`UPDATE media SET metadata_revision=metadata_revision+(library_id!=?),library_id=?,folder=?,size=?,mtime=?,duration=?,width=?,height=?,video_codec=?,audio_codec=?,container=?,updated_at=? WHERE id IN (${MEDIA_ALIASES}) AND id!=?`)
      .run(record.library_id,record.library_id,record.folder,record.size,record.mtime,record.duration,record.width,record.height,record.video_codec,record.audio_codec,record.container,now,record.id,record.id);
    if (!metadataEnabled && existing && (conflicts.some(row=>row.library_id!==record.library_id) || record.external_id || record.overview || record.genres || record.poster_path || record.backdrop_path)) {
      this.resetExternalMetadataStatement().run(input.title,input.sort_title,input.year,0,now,record.id);
      return this.getMedia(record.id)!;
    }
    return record;
  }

  updateTechnicalMetadata(id: number, data: Partial<Pick<MediaRecord,'duration'|'width'|'height'|'video_codec'|'audio_codec'|'container'|'thumbnail_path'>>) {
    this.db.prepare(`UPDATE media SET duration=COALESCE(?,duration),width=COALESCE(?,width),height=COALESCE(?,height),video_codec=COALESCE(?,video_codec),audio_codec=COALESCE(?,audio_codec),container=COALESCE(?,container),thumbnail_path=COALESCE(?,thumbnail_path),metadata_revision=metadata_revision+?,updated_at=? WHERE id IN (${MEDIA_ALIASES})`)
      .run(data.duration ?? null,data.width ?? null,data.height ?? null,data.video_codec ?? null,data.audio_codec ?? null,data.container ?? null,data.thumbnail_path ?? null,Number(Boolean(data.thumbnail_path)),Date.now(),id);
  }

  shareThumbnail(path:string,thumbnail:string|null,invalidate=false){
    // Keep historical media IDs valid for progress, favorites and saved links.
    return Number(this.db.prepare(`UPDATE media SET thumbnail_path=?,metadata_revision=metadata_revision+1,updated_at=?
      WHERE path=? ${process.platform==='win32'?'COLLATE NOCASE':''} AND (?=1 OR thumbnail_path IS NOT ?)`)
      .run(thumbnail,Date.now(),path,Number(invalidate),thumbnail).changes);
  }

  clearMissingArtwork(id:number,poster:boolean,backdrop:boolean){
    this.db.prepare(`UPDATE media SET poster_path=CASE WHEN ? THEN NULL ELSE poster_path END,backdrop_path=CASE WHEN ? THEN NULL ELSE backdrop_path END,metadata_revision=metadata_revision+1,updated_at=? WHERE id=?`)
      .run(Number(poster),Number(backdrop),Date.now(),id);
  }

  updateExternalMetadata(id: number, data: Partial<Pick<MediaRecord,'title'|'overview'|'genres'|'poster_path'|'backdrop_path'|'external_id'|'year'>>, expectedRevision?: number) {
    const current = this.getMedia(id);
    if (!current || !this.isLibraryMetadataEnabled(current.library_id) || (expectedRevision !== undefined && current.metadata_revision !== expectedRevision)) return;
    this.db.prepare(`UPDATE media SET metadata_blocked=0,metadata_revision=metadata_revision+1,title=?,sort_title=?,overview=?,genres=?,poster_path=?,backdrop_path=?,external_id=?,year=?,updated_at=? WHERE id IN (${MEDIA_ALIASES}) AND library_id IN (SELECT id FROM libraries WHERE metadata_enabled=1)`)
      .run(data.title ?? current.title,(data.title ?? current.title).toLowerCase(),data.overview ?? current.overview,data.genres ?? current.genres,data.poster_path ?? current.poster_path,data.backdrop_path ?? current.backdrop_path,data.external_id ?? current.external_id,data.year ?? current.year,Date.now(),id);
  }

  private resetExternalMetadataStatement(where = `id IN (${MEDIA_ALIASES})`) {
    return this.db.prepare(`UPDATE media SET title=?,sort_title=?,year=?,overview=NULL,genres=NULL,poster_path=NULL,backdrop_path=NULL,external_id=NULL,
      metadata_blocked=MAX(metadata_blocked,?),metadata_revision=metadata_revision+1,updated_at=? WHERE ${where}`);
  }

  private clearLibraryMetadata(libraryId: number) {
    const rows = this.db.prepare('SELECT id,path FROM media WHERE library_id=?').all(libraryId) as Array<{id:number;path:string}>;
    const clear = this.resetExternalMetadataStatement('id=?');
    const now = Date.now();
    for (const {id,path} of rows) {
      const parsed = parseMediaName(path);
      clear.run(parsed.title,parsed.title.toLowerCase(),parsed.year,0,now,id);
    }
  }

  clearExternalMetadata(id: number, parsed: {title: string; year: number|null}) {
    this.resetExternalMetadataStatement().run(parsed.title, parsed.title.toLowerCase(), parsed.year, 1, Date.now(), id);
    return this.getMedia(id);
  }

  clearAllExternalMetadata() {
    const rows = this.db.prepare(`SELECT MIN(id) AS id,path FROM media GROUP BY path ${process.platform==='win32'?'COLLATE NOCASE':''}`).all() as Array<{id:number;path:string}>;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const row of rows) this.clearExternalMetadata(row.id, parseMediaName(row.path));
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return { cleared: rows.length };
  }

  deleteMissingForLibrary(libraryId: number, existingPaths: Set<string>) {
    if(this.unverifiedLibrary(libraryId))return;
    const paths = new Set([...existingPaths].map(path => this.pathKey(canonicalMediaPath(path))));
    const rows = this.db.prepare('SELECT id,path FROM media WHERE library_id=?').all(libraryId) as Array<{id:number;path:string}>;
    const del = this.db.prepare('DELETE FROM media WHERE id=?');
    for (const row of rows) if (!paths.has(this.pathKey(canonicalMediaPath(row.path)))) del.run(row.id);
  }

  listMedia(options: { search?: string; kind?: MediaKind; seriesTitle?: string; limit?: number; offset?: number; libraryId?: number; folder?: string; recursive?: boolean; sort?: SortKey; seed?:number; includeTotal?:boolean; liked?: boolean } = {}, scope?: CatalogScope) {
    const clauses: string[] = [];
    const params: SQLInputValue[] = [];
    const visible = this.catalogClause(scope), joins = this.personalJoins(scope);
    clauses.push(visible.sql);
    params.push(...visible.params);
    if (options.search) {
      clauses.push(`(m.title LIKE ? ESCAPE '!' OR m.filename LIKE ? ESCAPE '!' OR m.series_title LIKE ? ESCAPE '!' OR m.folder LIKE ? ESCAPE '!')`);
      const q = `%${options.search.replace(/[!%_]/g,'!$&')}%`; params.push(q,q,q,q);
    }
    if (options.kind) { clauses.push('m.kind=?'); params.push(options.kind); }
    if (options.seriesTitle !== undefined) { clauses.push('series_title_key(m.series_title) = series_title_key(?)'); params.push(options.seriesTitle); }
    if (options.libraryId) { clauses.push('m.library_id=?'); params.push(options.libraryId); }
    if (options.folder !== undefined && (!options.recursive || options.folder !== '')) {
      if (options.recursive) {
        const prefix = options.folder + '/';
        clauses.push('(m.folder=? OR substr(m.folder,1,length(?))=?)');
        params.push(options.folder,prefix,prefix);
      } else {
        clauses.push('m.folder=?');
        params.push(options.folder);
      }
    }
    if (options.liked) clauses.push('l.media_id IS NOT NULL');
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const seeded=options.sort==='random'&&options.seed!==undefined;
    const favoriteOrder=options.liked && (options.sort==='newest'||options.sort==='oldest');
    const orderBy = favoriteOrder ? (options.sort==='newest'?'l.created_at DESC, m.id DESC':'l.created_at ASC, m.id ASC') : seeded?'shorts_rank(m.id, ?), m.id ASC':SORT_ORDER[options.sort ?? 'title'] ?? SORT_ORDER.title;
    if(seeded)params.push(Number.isFinite(options.seed)?Number(options.seed)>>>0:0);
    const requestedLimit = Number.isFinite(options.limit) ? Number(options.limit) : 100;
    const requestedOffset = Number.isFinite(options.offset) ? Number(options.offset) : 0;
    const limit = Math.min(Math.max(Math.trunc(requestedLimit), 1), 500);
    const offset = Math.max(Math.trunc(requestedOffset), 0);
    return this.db.prepare(`
      SELECT m.*,p.position AS progress_position,p.duration AS progress_duration,p.completed AS progress_completed,
        (l.media_id IS NOT NULL) AS liked,l.created_at AS liked_at
        ${options.includeTotal?', COUNT(*) OVER() AS result_total':''}
      FROM media m
      ${joins.sql} ${where}
      ORDER BY ${orderBy} LIMIT ? OFFSET ?
    `).all(...joins.params,...params,limit,offset) as unknown as MediaRecord[];
  }

  hiddenHomeLibraries(scope?: CatalogScope): number[] {
    if(!scope)return [];
    const rows=this.db.prepare('SELECT library_id FROM home_hidden_libraries WHERE user_id=?').all(scope.userId) as {library_id:number}[];
    if(!rows.length)return [];
    const accessible=new Set(this.visibleLibraries(scope).map(library=>library.id));
    return rows.map(row=>row.library_id).filter(id=>accessible.has(id));
  }

  setHomeLibraryHidden(userId:number, libraryId:number, hidden:boolean) {
    if(hidden)this.db.prepare('INSERT OR IGNORE INTO home_hidden_libraries VALUES (?,?)').run(userId,libraryId);
    else this.db.prepare('DELETE FROM home_hidden_libraries WHERE user_id=? AND library_id=?').run(userId,libraryId);
  }

  setShortsLibraryHidden(libraryId:number, hidden:boolean) {
    this.db.prepare('UPDATE libraries SET hide_in_shorts=? WHERE id=?').run(Number(hidden),libraryId);
  }

  private homeScope(scope:CatalogScope|undefined, hidden:number[]) {
    if(!scope||!hidden.length)return scope;
    const excluded=new Set(hidden);
    return {...scope,libraryIds:this.visibleLibraries(scope).map(library=>library.id).filter(id=>!excluded.has(id))};
  }

  getHome(scope?: CatalogScope) {
    const hiddenLibraryIds=this.hiddenHomeLibraries(scope);
    const visible = this.catalogClause(this.homeScope(scope,hiddenLibraryIds)), joins = this.personalJoins(scope);
    // Curate one visible catalog snapshot; only bounded shelves are sent to clients.
    const items = this.db.prepare(`SELECT m.*,p.position AS progress_position,
      p.duration AS progress_duration,p.completed AS progress_completed,p.updated_at AS progress_updated_at,
      (l.media_id IS NOT NULL) AS liked,l.created_at AS liked_at
      FROM media m ${joins.sql}
      WHERE ${visible.sql} ORDER BY m.added_at DESC,m.id DESC`).all(...joins.params,...visible.params) as unknown as MediaRecord[];
    return {...buildHome(items),...(hiddenLibraryIds.length?{hiddenLibraryIds}:{})};
  }


  listMetadataCandidates(limit = 500, includeMissingArtwork = false, scope?: CatalogScope): MediaRecord[] {
    const safeLimit = Math.min(Math.max(limit, 1), 5000);
    const visible = this.catalogClause(scope);
    return this.db.prepare(`
      SELECT m.*,p.position AS progress_position,p.duration AS progress_duration,p.completed AS progress_completed,
        (l.media_id IS NOT NULL) AS liked,l.created_at AS liked_at
      FROM media m LEFT JOIN progress p ON p.media_id=m.id LEFT JOIN likes l ON l.media_id=m.id
      WHERE ${visible.sql} AND m.library_id IN (SELECT id FROM libraries WHERE metadata_enabled=1)
        AND m.metadata_blocked=0 AND (m.external_id IS NULL OR (?=1 AND (m.poster_path IS NULL OR m.backdrop_path IS NULL)))
      ORDER BY m.added_at ASC LIMIT ?
    `).all(...visible.params, includeMissingArtwork ? 1 : 0, safeLimit) as unknown as MediaRecord[];
  }

  getShorts(options: { limit?: number; offset?: number; seed?: number; startId?: number; includeLandscapes?: boolean; home?: boolean } = {}, scope?: CatalogScope): ShortsFeed {
    const requestedLimit = Number.isFinite(options.limit) ? Number(options.limit) : 50;
    const requestedOffset = Number.isFinite(options.offset) ? Number(options.offset) : 0;
    const limit = Math.min(Math.max(Math.trunc(requestedLimit), 1), 500);
    const offset = Math.max(Math.trunc(requestedOffset), 0);
    const startId = Number.isSafeInteger(options.startId) && Number(options.startId) > 0 ? Number(options.startId) : 0;
    const dims = '(m.width IS NOT NULL AND m.height IS NOT NULL AND m.width>0 AND m.height>0)';
    const cond = `${dims} AND m.library_id IN (SELECT id FROM libraries WHERE hide_in_shorts=0)${options.includeLandscapes?'':' AND m.height>m.width'}`;
    const visible = this.catalogClause(options.home?this.homeScope(scope,this.hiddenHomeLibraries(scope)):scope), joins = this.personalJoins(scope);
    const items = this.db.prepare(`
      SELECT m.*,p.position AS progress_position,p.duration AS progress_duration,p.completed AS progress_completed,(l.media_id IS NOT NULL) AS liked,l.created_at AS liked_at
      FROM media m ${joins.sql}
      WHERE ${visible.sql} AND ${cond}
      ORDER BY (m.path=(SELECT path FROM media WHERE id=?) ${process.platform==='win32'?'COLLATE NOCASE':''}) DESC,shorts_rank(m.id,?),m.id LIMIT ? OFFSET ?
    `).all(...joins.params,...visible.params, startId, Number.isFinite(options.seed) ? Number(options.seed) >>> 0 : 0, limit, offset) as unknown as ShortsItem[];
    const total = Number((this.db.prepare(`SELECT COUNT(*) c FROM media m WHERE ${visible.sql} AND ${cond}`).get(...visible.params) as {c:number}).c);
    const start=startId?this.getMedia(startId,scope):undefined;
    return { items, total, ...(start&&items[0]&&this.pathKey(items[0].path)===this.pathKey(start.path)?{startId:items[0].id}:{}) };
  }

  getFolders(scope?: CatalogScope): FolderEntry[] {
    const visible = this.catalogClause(scope);
    return this.db.prepare(`
      SELECT library_id, folder, COUNT(*) AS count FROM media m
      WHERE ${visible.sql}
      GROUP BY library_id, folder ORDER BY folder COLLATE NOCASE
    `).all(...visible.params) as unknown as FolderEntry[];
  }

  setLike(mediaId: number, liked: boolean, userId?: number) {
    if (userId !== undefined) {
      if (liked) this.db.prepare('INSERT OR IGNORE INTO user_likes(user_id,media_id,created_at) VALUES(?,?,?)').run(userId,mediaId,Date.now());
      else this.db.prepare(`DELETE FROM user_likes WHERE user_id=? AND media_id IN (SELECT id FROM media WHERE path=(SELECT path FROM media WHERE id=?) ${process.platform==='win32'?'COLLATE NOCASE':''})`).run(userId,mediaId);
      return;
    }
    if (liked) this.db.prepare('INSERT OR IGNORE INTO likes(media_id,created_at) VALUES(?,?)').run(mediaId, Date.now());
    else this.db.prepare(`DELETE FROM likes WHERE media_id IN (SELECT id FROM media WHERE path=(SELECT path FROM media WHERE id=?) ${process.platform==='win32'?'COLLATE NOCASE':''})`).run(mediaId);
  }

  setProgress(mediaId: number, position: number, duration: number, userId?: number) {
    const safePosition = Number.isFinite(position) ? Math.max(position, 0) : 0;
    const safeDuration = Number.isFinite(duration) ? Math.max(duration, 0) : 0;
    const completed = safeDuration > 0 && safePosition / safeDuration >= 0.92 ? 1 : 0;
    if (userId !== undefined) {
      this.db.prepare(`INSERT INTO user_progress(user_id,media_id,position,duration,completed,updated_at)
        SELECT ?,id,?,?,?,? FROM media WHERE path=(SELECT path FROM media WHERE id=?) ${process.platform==='win32'?'COLLATE NOCASE':''}
        ON CONFLICT(user_id,media_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,completed=excluded.completed,updated_at=excluded.updated_at`)
        .run(userId,safePosition,safeDuration,completed,Date.now(),mediaId);
      return;
    }
    this.db.prepare(`INSERT INTO progress(media_id,position,duration,completed,updated_at)
      SELECT id,?,?,?,? FROM media WHERE path=(SELECT path FROM media WHERE id=?) ${process.platform==='win32'?'COLLATE NOCASE':''}
      ON CONFLICT(media_id) DO UPDATE SET position=excluded.position,duration=excluded.duration,completed=excluded.completed,updated_at=excluded.updated_at`)
      .run(safePosition,safeDuration,completed,Date.now(),mediaId);
  }
}

function shortsRank(id: number, seed: number) {
  let hash = (id ^ seed) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  return (hash ^ (hash >>> 16)) >>> 0;
}
