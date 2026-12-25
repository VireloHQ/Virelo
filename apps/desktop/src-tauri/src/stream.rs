//! libmpv can open exactly one already authorized, seekable input per ticket.
//! Neither filenames, URLs, request headers nor cookies travel through the UI.
use std::{
    collections::HashMap,
    ffi::{c_char, c_void, CStr},
    io::{Read, Seek, SeekFrom},
    sync::Mutex,
};

pub trait ReadSeek: Read + Seek + Send {}
impl<T: Read + Seek + Send> ReadSeek for T {}
pub type Input = Box<dyn ReadSeek>;
#[derive(Default)]
pub struct Tickets(Mutex<HashMap<String, Input>>);
impl Tickets {
    pub fn put(&self, serial: u64, input: Input, extension: &str) -> String {
        let url = format!("virelomedia://{serial}/input.{extension}");
        let mut tickets = self.0.lock().unwrap();
        tickets.clear();
        tickets.insert(url.clone(), input);
        url
    }
    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
}

// Layout and return values follow mpv/stream_cb.h. libmpv owns the callbacks
// from open to close. Only the demux thread may touch the input.
#[repr(C)]
pub struct Info {
    cookie: *mut c_void,
    read: unsafe extern "C" fn(*mut c_void, *mut u8, u64) -> i64,
    seek: unsafe extern "C" fn(*mut c_void, i64) -> i64,
    size: unsafe extern "C" fn(*mut c_void) -> i64,
    close: unsafe extern "C" fn(*mut c_void),
    cancel: Option<unsafe extern "C" fn(*mut c_void)>,
}
unsafe extern "C" fn read(p: *mut c_void, buf: *mut u8, len: u64) -> i64 {
    let input = &mut *p.cast::<Input>();
    if len == 0 {
        return 0;
    }
    if buf.is_null() || len > isize::MAX as u64 {
        return -1;
    }
    let slice = std::slice::from_raw_parts_mut(buf, len as usize);
    loop {
        match input.read(slice) {
            Ok(n) => return n as i64,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return -1,
        }
    }
}
unsafe extern "C" fn seek(p: *mut c_void, pos: i64) -> i64 {
    if pos < 0 {
        return -1;
    }
    (&mut *p.cast::<Input>())
        .seek(SeekFrom::Start(pos as u64))
        .map_or(-1, |x| x as i64)
}
unsafe extern "C" fn size(p: *mut c_void) -> i64 {
    let input = &mut *p.cast::<Input>();
    let Ok(old) = input.stream_position() else {
        return -1;
    };
    let Ok(n) = input.seek(SeekFrom::End(0)) else {
        return -1;
    };
    if input.seek(SeekFrom::Start(old)).is_err() {
        return -1;
    }
    n as i64
}
unsafe extern "C" fn close(p: *mut c_void) {
    drop(Box::from_raw(p.cast::<Input>()));
}
pub unsafe extern "C" fn open(user: *mut c_void, uri: *const c_char, out: *mut Info) -> i32 {
    let Ok(key) = CStr::from_ptr(uri).to_str() else {
        return -13;
    };
    let registry = &*user.cast::<Tickets>();
    let Ok(mut tickets) = registry.0.lock() else {
        return -13;
    };
    let Some(file) = tickets.remove(key) else {
        return -13;
    };
    out.write(Info {
        cookie: Box::into_raw(Box::new(file)).cast(),
        read,
        seek,
        size,
        close,
        cancel: None,
    });
    0
}
