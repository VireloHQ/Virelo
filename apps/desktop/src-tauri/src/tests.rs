use super::library::*;
use std::{collections::BTreeMap, fs, path::Path};
use tempfile::tempdir;

#[test]
fn multiple_windows_defaults_on_and_is_shared_across_players() {
    let root = tempdir().unwrap();
    let first = Library::open(root.path()).unwrap();
    assert!(first.multiple_windows(None).unwrap());
    assert!(!first.multiple_windows(Some(false)).unwrap());
    let second = Library::open(root.path()).unwrap();
    assert!(!second.multiple_windows(None).unwrap());
    assert!(second.multiple_windows(Some(true)).unwrap());
    assert!(first.multiple_windows(None).unwrap());
}

#[test]
fn watched_paths_only_update_changed_entries_and_keep_existing_video_ids() {
    let root = tempdir().unwrap();
    let library = Library::open(&root.path().join("data")).unwrap();
    let folder = root.path().join("videos");
    fs::create_dir(&folder).unwrap();
    let folder = canonical(&folder).unwrap();
    let existing = folder.join("Existing.mp4");
    fs::write(&existing, b"initial").unwrap();
    let grant = library.grant(&folder).unwrap();
    library.scan(grant, |_| {}).unwrap();
    let original = library.page(Filter::default()).unwrap().items.remove(0);
    library.favorite(original.id, true).unwrap();
    library.metadata(original.id, 12., 640, 480).unwrap();
    library.cache(original.id, b"cached").unwrap();
    assert!(library.thumbnail(original.id).unwrap().is_some());

    let added = folder.join("New season");
    fs::create_dir(&added).unwrap();
    fs::write(added.join("New clip.mp4"), b"clip").unwrap();
    fs::write(folder.join("Unreported.mp4"), b"other").unwrap();
    let outsider = canonical(root.path()).unwrap().join("outside.mp4");
    fs::write(&outsider, b"outside").unwrap();
    fs::write(&existing, b"replaced video").unwrap();
    assert!(library
        .update_paths(
            grant,
            BTreeMap::from([
                (existing.clone(), false),
                (added.clone(), true),
                (outsider, false)
            ])
        )
        .unwrap());

    let page = library
        .page(Filter {
            sort: Some("added".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(page.total, 2);
    assert_eq!(page.items[0].title, "New clip");
    assert_eq!(page.items[1].id, original.id);
    assert!(page.items[1].liked);
    assert_eq!(
        (
            page.items[1].duration,
            page.items[1].width,
            page.items[1].height
        ),
        (0., 0, 0)
    );
    assert!(library.thumbnail(original.id).unwrap().is_none());
    assert!(!library
        .update_paths(grant, BTreeMap::from([(existing, false)]))
        .unwrap());

    fs::remove_file(added.join("New clip.mp4")).unwrap();
    fs::remove_dir(&added).unwrap();
    assert!(library
        .update_paths(grant, BTreeMap::from([(added, false)]))
        .unwrap());
    assert_eq!(library.page(Filter::default()).unwrap().total, 1);
}

#[test]
fn grants_are_scoped_and_deleting_is_non_destructive() {
    let root = tempdir().unwrap();
    let library = Library::open(&root.path().join("data")).unwrap();
    let videos = root.path().join("選択したフォルダ");
    fs::create_dir_all(videos.join("Season 1")).unwrap();
    fs::create_dir_all(videos.join(".hidden")).unwrap();
    for file in [
        "Season 1/Watch me.MKV",
        "a_100%.mp4",
        "secret.txt",
        ".hidden/other.mp4",
    ] {
        fs::write(videos.join(file), b"fixture").unwrap();
    }
    let id = library.grant(&videos).unwrap();
    assert_eq!(library.grant(&videos).unwrap(), id);
    assert!(library.grant(&videos.join("Season 1")).is_err());
    assert!(library.grant(root.path()).is_err());
    assert_eq!(library.scan(id, |_| {}).unwrap(), 2);
    let items = library
        .page(Filter {
            search: Some("100%".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(items.total, 1);
    let video = items.items[0].id;
    library.favorite(video, true).unwrap();
    library.progress(video, 47., 100.).unwrap();
    library
        .playlist("create", None, Some("Collection".into()), &[video, video])
        .unwrap();
    library.scan(id, |_| {}).unwrap();
    assert_eq!(library.playlists().unwrap()[0].count, 1);
    let playlist = library.playlists().unwrap()[0].id;
    library
        .playlist("rename", Some(playlist), Some("New name".into()), &[])
        .unwrap();
    assert_eq!(library.playlists().unwrap()[0].name, "New name");
    assert!(library
        .playlist("rename", Some(playlist), Some(" ".into()), &[])
        .is_err());
    let page = library
        .page(Filter {
            kind: Some("resume".into()),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(page.items[0].position, 47.);
    assert!(page.items[0].liked);
    library.remove(id).unwrap();
    assert!(library.file(video).is_err());
    assert_eq!(library.playlists().unwrap()[0].count, 0);
    assert_eq!(fs::read(videos.join("a_100%.mp4")).unwrap(), b"fixture");
}

#[test]
fn individual_files_are_never_indexed_implicitly() {
    let root = tempdir().unwrap();
    let file = root.path().join("single.mp4");
    fs::write(&file, b"fixture").unwrap();
    let data = root.path().join("profile");
    let library = Library::open(&data).unwrap();
    let temp = library.temporary(std::slice::from_ref(&file)).unwrap()[0].id;
    assert!(temp < 0);
    assert_eq!(library.file(temp).unwrap(), file.canonicalize().unwrap());
    assert!(library.favorite(temp, true).is_err());
    assert!(library.temporary(&[root.path().to_owned()]).is_err());
    assert!(!allowed(Path::new("video.mp4.exe"), EXTENSIONS));
    assert!(canonical(Path::new("relative.mp4")).is_err());
    assert_eq!(library.page(Filter::default()).unwrap().total, 0);
    drop(library);
    assert!(Library::open(&data).unwrap().file(temp).is_err());
}

#[test]
fn only_folder_visibility_filters_home_and_shorts() {
    let root = tempdir().unwrap();
    let data = root.path().join("data");
    let library = Library::open(&data).unwrap();
    let mut ids = Vec::new();
    for name in ["A", "B", "C"] {
        let path = root.path().join(name);
        fs::create_dir(&path).unwrap();
        fs::write(path.join(format!("{name}.mkv")), b"fixture").unwrap();
        let id = library.grant(&path).unwrap();
        library.scan(id, |_| {}).unwrap();
        let video = library
            .page(Filter {
                folder: Some(id),
                ..Default::default()
            })
            .unwrap()
            .items[0]
            .id;
        library.metadata(video, 100., 720, 1280).unwrap();
        library.progress(video, 32., 100.).unwrap();
        ids.push((id, video));
    }
    library
        .set_visibility(ids[0].0, VisibilitySurface::Shorts, true)
        .unwrap();
    let legacy = rusqlite::Connection::open(data.join("desktop.sqlite")).unwrap();
    legacy.execute_batch(
        "CREATE TABLE video_visibility(id INTEGER PRIMARY KEY REFERENCES videos ON DELETE CASCADE,
         hide_home INTEGER NOT NULL, hide_shorts INTEGER NOT NULL);"
    )
        .unwrap();
    legacy
        .execute("INSERT INTO video_visibility VALUES (?1,1,1)", [ids[1].1])
        .unwrap();
    drop(legacy);
    library
        .set_visibility(ids[2].0, VisibilitySurface::Home, true)
        .unwrap();
    library.scan(ids[1].0, |_| {}).unwrap();
    drop(library);
    let library = Library::open(&data).unwrap();

    let check = |filter, expected| {
        let page = library.page(filter).unwrap();
        assert_eq!(
            page.items.iter().map(|video| video.id).collect::<Vec<_>>(),
            expected
        );
    };
    check(
        Filter {
            home: true,
            kind: Some("resume".into()),
            sort: Some("name".into()),
            limit: Some(1),
            ..Default::default()
        },
        [ids[0].1],
    );
    check(
        Filter {
            kind: Some("shorts".into()),
            sort: Some("name".into()),
            limit: Some(1),
            ..Default::default()
        },
        [ids[1].1],
    );
    check(
        Filter {
            shorts: true,
            sort: Some("name".into()),
            limit: Some(1),
            ..Default::default()
        },
        [ids[1].1],
    );
    assert_eq!(
        library
            .page(Filter {
                home: true,
                shorts: true,
                ..Default::default()
            })
            .unwrap()
            .total,
        1
    );
    assert_eq!(library.page(Filter::default()).unwrap().total, 3);
    assert!(library.folders().unwrap()[0].visibility.hide_in_shorts);
    assert!(library
        .set_visibility(-1, VisibilitySurface::Home, true)
        .is_err());
}

#[test]
fn opening_the_same_file_again_resumes_without_granting_it() {
    let root = tempdir().unwrap();
    let file = root.path().join("clip.mkv");
    fs::write(&file, b"sample").unwrap();
    let data = root.path().join("private");
    let db = Library::open(&data).unwrap();
    let open =
        |library: &Library| library.temporary(std::slice::from_ref(&file)).unwrap()[0].clone();
    let id = open(&db).id;
    db.progress(id, 16., 42.).unwrap();
    drop(db);
    let db = Library::open(&data).unwrap();
    assert!(db.file(id).is_err());
    assert_eq!(open(&db).position, 16.);
    assert!(db.page(Filter::default()).unwrap().items.is_empty());
    db.clear_history().unwrap();
    assert_eq!(open(&db).position, 0.);
    db.progress(open(&db).id, 12., 42.).unwrap();
    fs::write(&file, b"different file").unwrap();
    assert_eq!(open(&db).position, 0.);
}

#[test]
fn disconnected_folder_does_not_clear_history() {
    let root = tempdir().unwrap();
    let folder = root.path().join("drive");
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("x.avi"), b"fixture").unwrap();
    let db = Library::open(&root.path().join("data")).unwrap();
    let id = db.grant(&folder).unwrap();
    db.scan(id, |_| {}).unwrap();
    let video = db.page(Filter::default()).unwrap().items[0].id;
    db.progress(video, 8., 90.).unwrap();
    fs::rename(&folder, root.path().join("offline")).unwrap();
    assert!(db.scan(id, |_| {}).is_err());
    assert!(db.file(video).is_err());
    assert_eq!(db.page(Filter::default()).unwrap().items[0].position, 8.);
    assert!(db.folders().unwrap()[0].missing);
}

#[cfg(unix)]
#[test]
fn symlinks_cannot_expand_a_grant() {
    use std::os::unix::fs::symlink;
    let root = tempdir().unwrap();
    let folder = root.path().join("library");
    fs::create_dir(&folder).unwrap();
    let file = folder.join("film.mp4");
    let other = root.path().join("outside.mp4");
    fs::write(&file, b"fixture").unwrap();
    fs::write(&other, b"private").unwrap();
    symlink(root.path(), folder.join("up")).unwrap();
    let db = Library::open(&root.path().join("data")).unwrap();
    let id = db.grant(&folder).unwrap();
    assert_eq!(db.scan(id, |_| {}).unwrap(), 1);
    let video = db.page(Filter::default()).unwrap().items[0].id;
    fs::remove_file(&file).unwrap();
    symlink(&other, &file).unwrap();
    assert!(db.file(video).is_err());
    assert_eq!(db.scan(id, |_| {}).unwrap(), 0);
}

#[test]
fn favorite_order_follows_likes_not_file_dates() {
    let root = tempdir().unwrap();
    let db = Library::open(&root.path().join("data")).unwrap();
    let dir = root.path().join("videos");
    fs::create_dir(&dir).unwrap();
    for name in ["first.mp4", "second.mp4"] {
        fs::write(dir.join(name), []).unwrap();
    }
    db.scan(db.grant(&dir).unwrap(), |_| {}).unwrap();
    let items = db.page(Filter::default()).unwrap().items;
    let first = items[0].id;
    let second = items[1].id;
    let favorite = |sort: &str| {
        db.page(Filter {
            kind: Some("favorites".into()),
            sort: Some(sort.into()),
            ..Default::default()
        }).unwrap().items[0].id
    };
    db.favorite(first, true).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    db.favorite(second, true).unwrap();
    assert_eq!(favorite("newest"), second);
    assert_eq!(favorite("oldest"), first);
    db.favorite(first, false).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    db.favorite(first, true).unwrap();
    assert_eq!(favorite("newest"), first);
}

#[test]
fn recently_added_uses_first_import_instead_of_file_modification_time() {
    let root = tempdir().unwrap();
    let db = Library::open(&root.path().join("data")).unwrap();
    let first = root.path().join("first");
    fs::create_dir(&first).unwrap();
    fs::write(first.join("new recording.mp4"), []).unwrap();
    let first_id = db.grant(&first).unwrap();
    db.scan(first_id, |_| {}).unwrap();

    let second = root.path().join("second");
    fs::create_dir(&second).unwrap();
    fs::File::create(second.join("archive.mp4"))
        .unwrap()
        .set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_secs(946_684_800))
        .unwrap();
    db.scan(db.grant(&second).unwrap(), |_| {}).unwrap();
    db.scan(first_id, |_| {}).unwrap();

    let first_title = |sort: &str| {
        db.page(Filter {
            sort: Some(sort.into()),
            limit: Some(1),
            ..Default::default()
        })
        .unwrap()
        .items
        .remove(0)
        .title
    };
    assert_eq!(first_title("added"), "archive");
    assert_eq!(first_title("newest"), "new recording");
}

#[test]
fn paging_and_search_do_not_require_media_probes() {
    let root = tempdir().unwrap();
    let db = Library::open(&root.path().join("data")).unwrap();
    let media = root.path().join("batch");
    fs::create_dir(&media).unwrap();
    for n in 0..513 {
        fs::write(media.join(format!("clip-{n:03}.mp4")), b"").unwrap()
    }
    let id = db.grant(&media).unwrap();
    let mut reports = vec![];
    let events = std::sync::Mutex::new(vec![]);
    assert_eq!(
        db.scan(id, |n| events.lock().unwrap().push(n)).unwrap(),
        513
    );
    reports.extend(events.into_inner().unwrap());
    assert_eq!(reports, [24, 256, 512]);
    let page = db
        .page(Filter {
            folder: Some(id),
            sort: Some("name".into()),
            limit: Some(4),
            offset: Some(510),
            ..Default::default()
        })
        .unwrap();
    assert_eq!(page.total, 513);
    assert_eq!(page.items.len(), 3);
    assert_eq!(page.items[0].title, "clip-510");
    let seeded = |seed, offset, limit| {
        db.page(Filter {
            folder: Some(id),
            sort: Some("random".into()),
            seed: Some(seed),
            offset: Some(offset),
            limit: Some(limit),
            ..Default::default()
        })
        .unwrap()
        .items
        .into_iter()
        .map(|item| item.id)
        .collect::<Vec<_>>()
    };
    let order = seeded(42, 0, 12);
    assert_eq!(seeded(42, 0, 12), order);
    assert_eq!(seeded(42, 6, 6), order[6..]);
    assert_ne!(seeded(43, 0, 12), order);
    assert_eq!(
        db.page(Filter {
            search: Some("%".into()),
            ..Default::default()
        })
        .unwrap()
        .total,
        0
    );
}

#[test]
fn server_origins_have_no_implicit_external_plaintext_or_credential_urls() {
    use crate::remote::origin;
    for url in [
        "file:///private.mp4",
        "data:text/html,abc",
        "http://example.org",
        "https://a:b@host",
        "https://host/session",
        "https://host?token=example",
        "https://host/#secret",
        "http://localhost.example",
        "http://192.168.1.2:0",
        "http://0.0.0.0",
    ] {
        assert!(origin(url).is_err(), "{url}");
    }
    assert_eq!(origin("127.0.0.1:41777").unwrap(), "http://127.0.0.1:41777");
    assert_eq!(origin("http://[::1]:41999").unwrap(), "http://[::1]:41999");
    assert_eq!(
        origin("192.168.1.20:41777").unwrap(),
        "http://192.168.1.20:41777"
    );
    assert_eq!(
        origin("https://VIRELO.EXAMPLE/").unwrap(),
        "https://virelo.example"
    );
    assert_eq!(
        origin("media.example.net:8443").unwrap(),
        "https://media.example.net:8443"
    );
}

#[test]
fn video_surface_never_extends_outside_the_window() {
    use crate::surface::Rect;
    let r = Rect {
        x: -100,
        y: 200,
        width: i32::MAX,
        height: 10000,
        radius: 12,
    }
    .constrain(640, 360);
    assert_eq!((r.x, r.y, r.width, r.height), (0, 200, 640, 160));
}

#[test]
fn no_arbitrary_mpv_commands() {
    for value in [
        r#"{"type":"loadfile","value":"file:///secret"}"#,
        r#"{"type":"run","value":"shell"}"#,
        r#"{"type":"set","value":"script"}"#,
    ] {
        assert!(serde_json::from_str::<crate::player::Command>(value).is_err());
    }
}
