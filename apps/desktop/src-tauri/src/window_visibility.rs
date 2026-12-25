use raw_window_handle::{HasWindowHandle, RawWindowHandle};
use x11rb::{
    connection::Connection,
    errors::ReplyError,
    protocol::{
        xproto::{
            AtomEnum, ChangeWindowAttributesAux, ConnectionExt as _, EventMask, MapState, PropMode,
            Window,
        },
        Event,
    },
    rust_connection::RustConnection,
    wrapper::ConnectionExt as _,
};

use crate::rt::WebviewWindow;

x11rb::atom_manager! {
    Atoms: AtomsCookie {
        _NET_WM_STATE,
        _NET_WM_STATE_HIDDEN,
    }
}

/// Chromium lives in a child window and only looks at its own state, so without this it keeps
/// drawing every frame while the app's window is minimized or closed to the tray
pub fn follow(window: &WebviewWindow) {
    let xid = match window.window_handle().map(|handle| handle.as_raw()) {
        Ok(RawWindowHandle::Xlib(handle)) => handle.window as Window,
        Ok(RawWindowHandle::Xcb(handle)) => handle.window.get(),
        _ => return,
    };
    std::thread::spawn(move || {
        if let Err(e) = watch(xid) {
            tracing::warn!(target: "wizardchat", "stopped following the window's visibility: {e}");
        }
    });
}

fn watch(window: Window) -> Result<(), Box<dyn std::error::Error>> {
    let (conn, _) = x11rb::connect(None)?;
    let atoms = Atoms::new(&conn)?.reply()?;
    conn.change_window_attributes(
        window,
        &ChangeWindowAttributesAux::new()
            .event_mask(EventMask::PROPERTY_CHANGE | EventMask::STRUCTURE_NOTIFY),
    )?
    .check()?;
    let mut applied = None;
    loop {
        let hidden = is_hidden(&conn, &atoms, window)?;
        if applied != Some(hidden) {
            mark_children(&conn, &atoms, window, hidden)?;
            applied = Some(hidden);
        }
        loop {
            match conn.wait_for_event()? {
                Event::DestroyNotify(event) if event.window == window => return Ok(()),
                Event::MapNotify(_) | Event::UnmapNotify(_) => break,
                Event::PropertyNotify(event) if event.atom == atoms._NET_WM_STATE => break,
                _ => {}
            }
        }
    }
}

fn is_hidden(conn: &RustConnection, atoms: &Atoms, window: Window) -> Result<bool, ReplyError> {
    if conn.get_window_attributes(window)?.reply()?.map_state == MapState::UNMAPPED {
        return Ok(true);
    }
    let state = conn
        .get_property(false, window, atoms._NET_WM_STATE, AtomEnum::ATOM, 0, 64)?
        .reply()?;
    let hidden = state
        .value32()
        .is_some_and(|mut states| states.any(|state| state == atoms._NET_WM_STATE_HIDDEN));
    Ok(hidden)
}

fn mark_children(
    conn: &RustConnection,
    atoms: &Atoms,
    window: Window,
    hidden: bool,
) -> Result<(), ReplyError> {
    let state: &[u32] = if hidden {
        &[atoms._NET_WM_STATE_HIDDEN]
    } else {
        &[]
    };
    for child in conn.query_tree(window)?.reply()?.children {
        conn.change_property32(
            PropMode::REPLACE,
            child,
            atoms._NET_WM_STATE,
            AtomEnum::ATOM,
            state,
        )?;
    }
    conn.flush()?;
    Ok(())
}
