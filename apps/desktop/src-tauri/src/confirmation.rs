use crate::Result;
use serde::Serialize;
use std::{
    collections::BTreeMap,
    sync::{mpsc, Mutex},
    time::Duration,
};
use tauri::{Emitter, Manager, State, WebviewWindow};

#[derive(Clone, Serialize)]
pub struct Prompt {
    id: u64,
    action: &'static str,
    message: &'static str,
    details: Vec<String>,
}

#[derive(Default)]
struct Pending {
    sequence: u64,
    requests: BTreeMap<u64, (Prompt, mpsc::Sender<bool>)>,
}

#[derive(Default)]
pub struct Confirmations(Mutex<Pending>);

impl Confirmations {
    pub fn cancel_all(&self) {
        if let Ok(mut pending) = self.0.lock() {
            pending.requests.clear();
        }
    }
}

// Called by the worker that owns the operation. Only the main webview can
// resolve the registered prompt, and the reply applies to that operation once.
pub fn ask(
    win: &WebviewWindow,
    action: &'static str,
    message: &'static str,
    details: Vec<String>,
) -> Result<()> {
    let confirmations = win.state::<Confirmations>();
    let (sender, receiver) = mpsc::channel();
    let id = {
        let mut pending = confirmations.0.lock().map_err(|_| "busy")?;
        pending.sequence += 1;
        let id = pending.sequence;
        pending.requests.insert(
            id,
            (
                Prompt {
                    id,
                    action,
                    message,
                    details,
                },
                sender,
            ),
        );
        id
    };
    let reply = if win.emit("confirmation-changed", ()).is_ok() {
        receiver.recv_timeout(Duration::from_secs(600)).ok()
    } else {
        None
    };
    if reply.is_none() {
        if let Ok(mut pending) = confirmations.0.lock() {
            pending.requests.remove(&id);
        }
        let _ = win.emit("confirmation-changed", ());
    }
    if reply == Some(true) {
        Ok(())
    } else {
        Err("cancelled".into())
    }
}

#[tauri::command]
pub fn pending_confirmations(state: State<'_, Confirmations>) -> Result<Vec<Prompt>> {
    let pending = state.0.lock().map_err(|_| "busy")?;
    Ok(pending
        .requests
        .values()
        .map(|(request, _)| request.clone())
        .collect())
}

#[tauri::command]
pub fn answer_confirmation(state: State<'_, Confirmations>, id: u64, approve: bool) -> Result<()> {
    let (_, sender) = state
        .0
        .lock()
        .map_err(|_| "busy")?
        .requests
        .remove(&id)
        .ok_or("cancelled")?;
    sender.send(approve).map_err(|_| "cancelled".into())
}
