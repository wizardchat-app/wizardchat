//! The volume mixer names WebView2's audio after msedgewebview2.exe; this gives the sessions of the
//! app's own webview processes the app's name and icon

use std::{collections::HashMap, mem::size_of, sync::mpsc, thread, time::Duration};

use windows::{
    core::{implement, Interface, Ref, Result, HSTRING, PCWSTR},
    Win32::{
        Foundation::{CloseHandle, PROPERTYKEY},
        Media::Audio::{
            eRender, EDataFlow, ERole, IAudioSessionControl, IAudioSessionControl2,
            IAudioSessionManager2, IAudioSessionNotification, IAudioSessionNotification_Impl,
            IMMDeviceEnumerator, IMMNotificationClient, IMMNotificationClient_Impl,
            MMDeviceEnumerator, DEVICE_STATE, DEVICE_STATE_ACTIVE,
        },
        System::{
            Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED},
            Diagnostics::ToolHelp::{
                CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
                TH32CS_SNAPPROCESS,
            },
        },
    },
};

const WEBVIEW_EXE: &str = "msedgewebview2.exe";
const ICON_RESOURCE_ID: u16 = 32512;
const DEVICE_CHANGE_SETTLE: Duration = Duration::from_millis(500);

pub fn start(name: String) {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let label = Label {
        name: HSTRING::from(name),
        icon: HSTRING::from(format!("{},-{ICON_RESOURCE_ID}", exe.display())),
    };
    thread::spawn(move || {
        let _ = watch(label);
    });
}

#[derive(Clone)]
struct Label {
    name: HSTRING,
    icon: HSTRING,
}

impl Label {
    fn apply(&self, session: &IAudioSessionControl) {
        let Ok(pid) = session
            .cast::<IAudioSessionControl2>()
            .and_then(|session| unsafe { session.GetProcessId() })
        else {
            return;
        };
        if !own_webview(pid) {
            return;
        }
        unsafe {
            let _ = session.SetDisplayName(PCWSTR(self.name.as_ptr()), std::ptr::null());
            let _ = session.SetIconPath(PCWSTR(self.icon.as_ptr()), std::ptr::null());
        }
    }
}

fn watch(label: Label) -> Result<()> {
    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.ok()?;
    let devices: IMMDeviceEnumerator =
        unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }?;
    let (changed, changes) = mpsc::channel();
    let device_changes: IMMNotificationClient = DeviceChanges(changed).into();
    unsafe { devices.RegisterEndpointNotificationCallback(&device_changes) }?;
    let new_sessions: IAudioSessionNotification = NewSession(label.clone()).into();
    let mut managers: Vec<IAudioSessionManager2> = Vec::new();
    loop {
        for manager in managers.drain(..) {
            let _ = unsafe { manager.UnregisterSessionNotification(&new_sessions) };
        }
        let outputs = unsafe { devices.EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE) }?;
        for index in 0..unsafe { outputs.GetCount() }? {
            let Ok(manager) = (unsafe {
                outputs
                    .Item(index)
                    .and_then(|device| device.Activate::<IAudioSessionManager2>(CLSCTX_ALL, None))
            }) else {
                continue;
            };
            if unsafe { manager.RegisterSessionNotification(&new_sessions) }.is_err() {
                continue;
            }
            // New sessions are only reported once the list was read
            if let Ok(sessions) = unsafe { manager.GetSessionEnumerator() } {
                for index in 0..unsafe { sessions.GetCount() }.unwrap_or(0) {
                    if let Ok(session) = unsafe { sessions.GetSession(index) } {
                        label.apply(&session);
                    }
                }
            }
            managers.push(manager);
        }
        if changes.recv().is_err() {
            return Ok(());
        }
        thread::sleep(DEVICE_CHANGE_SETTLE);
        while changes.try_recv().is_ok() {}
    }
}

/// A webview process of this app, also when WebView2 started its browser process elsewhere
fn own_webview(pid: u32) -> bool {
    let processes = processes();
    if !matches!(processes.get(&pid), Some((_, true))) {
        return false;
    }
    let roots = [std::process::id(), crate::screen_share::browser_process()];
    let mut current = pid;
    for _ in 0..16 {
        if roots.contains(&current) {
            return true;
        }
        match processes.get(&current) {
            Some(&(parent, _)) if parent != 0 && parent != current => current = parent,
            _ => return false,
        }
    }
    false
}

/// Parent and whether it's a WebView2 process, by process ID
fn processes() -> HashMap<u32, (u32, bool)> {
    let mut found = HashMap::new();
    let Ok(snapshot) = (unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) }) else {
        return found;
    };
    let mut entry = PROCESSENTRY32W {
        dwSize: size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut more = unsafe { Process32FirstW(snapshot, &mut entry) }.is_ok();
    while more {
        let len = entry
            .szExeFile
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(entry.szExeFile.len());
        let webview =
            String::from_utf16_lossy(&entry.szExeFile[..len]).eq_ignore_ascii_case(WEBVIEW_EXE);
        found.insert(entry.th32ProcessID, (entry.th32ParentProcessID, webview));
        more = unsafe { Process32NextW(snapshot, &mut entry) }.is_ok();
    }
    let _ = unsafe { CloseHandle(snapshot) };
    found
}

#[implement(IAudioSessionNotification)]
struct NewSession(Label);

impl IAudioSessionNotification_Impl for NewSession_Impl {
    fn OnSessionCreated(&self, session: Ref<IAudioSessionControl>) -> Result<()> {
        if let Some(session) = session.as_ref() {
            self.0.apply(session);
        }
        Ok(())
    }
}

#[implement(IMMNotificationClient)]
struct DeviceChanges(mpsc::Sender<()>);

impl IMMNotificationClient_Impl for DeviceChanges_Impl {
    fn OnDeviceStateChanged(&self, _: &PCWSTR, _: DEVICE_STATE) -> Result<()> {
        let _ = self.0.send(());
        Ok(())
    }

    fn OnDeviceAdded(&self, _: &PCWSTR) -> Result<()> {
        let _ = self.0.send(());
        Ok(())
    }

    fn OnDeviceRemoved(&self, _: &PCWSTR) -> Result<()> {
        Ok(())
    }

    fn OnDefaultDeviceChanged(&self, _: EDataFlow, _: ERole, _: &PCWSTR) -> Result<()> {
        Ok(())
    }

    fn OnPropertyValueChanged(&self, _: &PCWSTR, _: &PROPERTYKEY) -> Result<()> {
        Ok(())
    }
}
