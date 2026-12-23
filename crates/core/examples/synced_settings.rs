//! Quick toggles of synced settings while sync echoes arrive: the setting the user picked last
//! must stay picked on this device and end up on the server.

#[path = "common/mod.rs"]
mod common;

use std::{
    sync::Arc,
    time::{Duration, Instant},
};

use serde_json::{json, Map, Value};
use tokio::sync::mpsc;
use wizardchat_core::{SyncedSettings, WizardClient};

use common::BoxError;

const KEYS: [&str; 2] = ["typingIndicators", "largeEmoji"];

type Echoes = mpsc::UnboundedReceiver<(Instant, SyncedSettings)>;

fn as_map(settings: &SyncedSettings) -> Map<String, Value> {
    match serde_json::to_value(settings).unwrap() {
        Value::Object(map) => map,
        _ => Map::new(),
    }
}

fn changes(map: Map<String, Value>) -> SyncedSettings {
    serde_json::from_value(Value::Object(map)).unwrap()
}

type Tap = (Option<u64>, &'static str, bool);

/// Taps as the web app's settings hook handles them: applied locally and saved after a quiet
/// period. `old_hook` copies it before the fix: every echo applies every key, and a save sends
/// what differs from the last echo. The fixed hook skips keys tapped since the last save and
/// always sends them.
async fn web_like(
    client: &Arc<WizardClient>,
    old_hook: bool,
    echoes: &mut Echoes,
    taps: &[Tap],
) -> Map<String, Value> {
    let debounce = Duration::from_millis(500);
    let start = Instant::now();
    let ms = || start.elapsed().as_millis();
    let mut remote = as_map(&client.synced_settings().await.unwrap());
    let mut local = remote.clone();
    let mut deadline: Option<Instant> = None;
    let mut unsaved = std::collections::HashSet::new();
    let mut taps = taps.iter().peekable();
    let end = start + Duration::from_secs(4);
    loop {
        let next_tap = taps
            .peek()
            .and_then(|(at, _, _)| *at)
            .map(|at| start + Duration::from_millis(at));
        let wake = [next_tap, deadline, Some(end)]
            .into_iter()
            .flatten()
            .min()
            .unwrap();
        tokio::select! {
            Some((_, settings)) = echoes.recv() => {
                let echo = as_map(&settings);
                let before = local.clone();
                for key in KEYS {
                    if let Some(value) = echo.get(key) {
                        if old_hook || (remote.get(key) != Some(value) && !unsaved.contains(key)) {
                            local.insert(key.into(), value.clone());
                        }
                    }
                }
                remote = echo;
                println!("  {:>5}ms echo  {}", ms(), Value::Object(remote.clone()));
                if local != before {
                    println!("  {:>5}ms local now {}", ms(), Value::Object(local.clone()));
                    deadline = Some(Instant::now() + debounce);
                }
            }
            _ = tokio::time::sleep_until(wake.into()) => {
                let now = Instant::now();
                if next_tap.is_some_and(|at| at <= now) {
                    let (_, key, value) = taps.next().unwrap();
                    local.insert(key.to_string(), json!(value));
                    unsaved.insert(*key);
                    println!("  {:>5}ms tap   {key} = {value}", ms());
                    deadline = Some(now + debounce);
                } else if deadline.is_some_and(|at| at <= now) {
                    deadline = None;
                    unsaved.clear();
                    let changed: Map<String, Value> = local
                        .iter()
                        .filter(|(k, v)| {
                            remote.get(*k) != Some(v) || (!old_hook && unsaved.contains(k.as_str()))
                        })
                        .map(|(k, v)| (k.clone(), v.clone()))
                        .collect();
                    if !changed.is_empty() {
                        println!("  {:>5}ms save  {}", ms(), Value::Object(changed.clone()));
                        let client = client.clone();
                        tokio::spawn(async move {
                            let _ = client.update_synced_settings(changes(changed)).await;
                        });
                        if let Some((None, key, value)) = taps.peek() {
                            taps.next();
                            local.insert(key.to_string(), json!(value));
                            unsaved.insert(*key);
                            println!("  {:>5}ms tap   {key} = {value}", ms());
                            deadline = Some(now + debounce);
                        }
                    }
                } else if now >= end {
                    return local;
                }
            }
        }
    }
}

async fn server_settings(client: &WizardClient) -> Map<String, Value> {
    match client.account_data("org.wizardchat.settings").await {
        Ok(Some(Value::Object(map))) => map,
        _ => Map::new(),
    }
}

async fn reset(client: &WizardClient, echoes: &mut Echoes) -> Result<(), BoxError> {
    client
        .update_synced_settings(changes(
            KEYS.iter().map(|k| (k.to_string(), json!(true))).collect(),
        ))
        .await?;
    tokio::time::sleep(Duration::from_secs(1)).await;
    while echoes.try_recv().is_ok() {}
    Ok(())
}

type Latest = Arc<std::sync::Mutex<SyncedSettings>>;

fn watch(client: &Arc<WizardClient>) -> (Latest, tokio::task::JoinHandle<()>) {
    let latest = Latest::default();
    let (watcher, seen) = (client.clone(), latest.clone());
    let task = tokio::spawn(async move {
        let _ = watcher
            .watch_synced_settings(|settings| *seen.lock().unwrap() = settings)
            .await;
    });
    (latest, task)
}

async fn set(client: &WizardClient, key: &str, value: Value) -> Result<(), BoxError> {
    let map = [(key.to_string(), value)].into_iter().collect();
    Ok(client.update_synced_settings(changes(map)).await?)
}

async fn expect(what: &str, latest: &Latest, key: &str, value: Value) -> bool {
    for _ in 0..50 {
        if as_map(&latest.lock().unwrap()).get(key) == Some(&value) {
            println!("  ok: {what}");
            return true;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    println!(
        "  WRONG: {what}, got {:?}",
        as_map(&latest.lock().unwrap()).get(key)
    );
    false
}

/// `a` turns settings sync off and on again while `b` keeps syncing
async fn sync_switch(
    a: Arc<WizardClient>,
    session: wizardchat_core::Session,
    account: &common::Account,
) -> Result<bool, BoxError> {
    let mut ok = true;
    let (b, _) = common::sign_in("syncedsettings", "b", account).await?;
    let b = Arc::new(b);
    b.start_sync().await?;
    let (seen_a, task_a) = watch(&a);
    let (seen_b, _) = watch(&b);

    set(&a, "timeFormat", json!("12h")).await?;
    set(&a, "messageLayout", json!("compact")).await?;
    ok &= expect("on: a -> b", &seen_b, "timeFormat", json!("12h")).await;
    ok &= expect(
        "on: a -> b, layout",
        &seen_b,
        "messageLayout",
        json!("compact"),
    )
    .await;
    set(&b, "markdown", json!(false)).await?;
    ok &= expect("on: b -> a", &seen_a, "markdown", json!(false)).await;

    a.set_settings_sync_enabled(false).await?;
    ok &= expect(
        "off keeps the settings",
        &seen_a,
        "timeFormat",
        json!("12h"),
    )
    .await;
    let before = server_settings(&a).await;
    set(&a, "timeFormat", json!("24h")).await?;
    set(&a, "messageLayout", json!("classic")).await?;
    ok &= expect("off: a changes", &seen_a, "timeFormat", json!("24h")).await;
    let untouched = server_settings(&a).await == before;
    println!(
        "  {}: off leaves the account alone",
        if untouched { "ok" } else { "WRONG" }
    );
    ok &= untouched;
    set(&b, "markdown", json!(true)).await?;
    ok &= expect("off: b still syncs", &seen_b, "markdown", json!(true)).await;
    tokio::time::sleep(Duration::from_secs(2)).await;
    ok &= expect(
        "off: b's change stays away from a",
        &seen_a,
        "markdown",
        json!(false),
    )
    .await;
    ok &= expect(
        "off: a's change stays away from b",
        &seen_b,
        "timeFormat",
        json!("12h"),
    )
    .await;

    task_a.abort();
    a.stop_sync().await;
    drop(a);
    let store = common::store("syncedsettings", "a");
    let a = Arc::new(WizardClient::restore(session, store).await?);
    let still_off = !a.settings_sync_enabled().await?;
    println!(
        "  {}: off after a restart",
        if still_off { "ok" } else { "WRONG" }
    );
    ok &= still_off;
    let stored: Latest = Arc::new(std::sync::Mutex::new(a.synced_settings().await?));
    ok &= expect(
        "restart keeps a's own value",
        &stored,
        "timeFormat",
        json!("24h"),
    )
    .await;
    ok &= expect(
        "restart keeps a's own layout",
        &stored,
        "messageLayout",
        json!("classic"),
    )
    .await;
    a.start_sync().await?;
    let (seen_a, _) = watch(&a);
    tokio::time::sleep(Duration::from_secs(2)).await;
    ok &= expect("still off while syncing", &seen_a, "markdown", json!(false)).await;

    a.set_settings_sync_enabled(true).await?;
    ok &= expect(
        "on again: the account wins",
        &seen_a,
        "timeFormat",
        json!("12h"),
    )
    .await;
    ok &= expect(
        "on again: layout too",
        &seen_a,
        "messageLayout",
        json!("compact"),
    )
    .await;
    ok &= expect(
        "on again: b's change arrives",
        &seen_a,
        "markdown",
        json!(true),
    )
    .await;
    ok &= expect("on again: b unchanged", &seen_b, "timeFormat", json!("12h")).await;
    set(&a, "timeFormat", json!("auto")).await?;
    ok &= expect("on again: a -> b", &seen_b, "timeFormat", json!("auto")).await;
    set(&b, "timeFormat", json!("24h")).await?;
    ok &= expect("on again: b -> a", &seen_a, "timeFormat", json!("24h")).await;
    Ok(ok)
}

#[tokio::main]
async fn main() -> Result<(), BoxError> {
    let (client, session, owner) = common::register("syncedsettings", "a").await?;
    let client = Arc::new(client);
    client.start_sync().await?;

    let (sender, mut echoes) = mpsc::unbounded_channel();
    let watcher = client.clone();
    tokio::spawn(async move {
        let _ = watcher
            .watch_synced_settings(|settings| {
                let _ = sender.send((Instant::now(), settings));
            })
            .await;
    });

    let scenarios: [(&str, Vec<Tap>); 2] = [
        (
            "two settings, the second tapped while the first is being saved",
            vec![
                (Some(0), "typingIndicators", false),
                (None, "largeEmoji", false),
            ],
        ),
        (
            "one setting tapped off, then on again while that is being saved",
            vec![
                (Some(0), "typingIndicators", false),
                (None, "typingIndicators", true),
            ],
        ),
    ];
    let mut failed = false;
    for old_hook in [true, false] {
        println!(
            "\n== web, {} ==",
            if old_hook {
                "before the fix"
            } else {
                "with the fix"
            }
        );
        for (name, taps) in &scenarios {
            reset(&client, &mut echoes).await?;
            println!("{name}");
            let mut expected = Map::new();
            for (_, key, value) in taps {
                expected.insert(key.to_string(), json!(value));
            }
            let local = web_like(&client, old_hook, &mut echoes, taps).await;
            let server = server_settings(&client).await;
            for (key, value) in &expected {
                let ok = local.get(key) == Some(value) && server.get(key) == Some(value);
                println!(
                    "  {}: wanted {key} = {value}, local {}, server {}",
                    if ok { "ok" } else { "LOST" },
                    local.get(key).unwrap_or(&Value::Null),
                    server.get(key).unwrap_or(&Value::Null)
                );
                failed |= !ok && !old_hook;
            }
        }
    }

    println!("\n== iOS and Android: every tap goes to the core right away ==");
    reset(&client, &mut echoes).await?;
    let start = Instant::now();
    let mut last_tap = start;
    for (i, value) in [false, true, false, true, false].into_iter().enumerate() {
        if i > 0 {
            tokio::time::sleep(Duration::from_millis(40)).await;
        }
        println!(
            "  {:>5}ms tap   typingIndicators = {value}",
            start.elapsed().as_millis()
        );
        let client = client.clone();
        last_tap = Instant::now();
        tokio::spawn(async move {
            let _ = client
                .update_synced_settings(changes(
                    [("typingIndicators".to_string(), json!(value))]
                        .into_iter()
                        .collect(),
                ))
                .await;
        });
    }
    while let Ok(Some((at, settings))) =
        tokio::time::timeout(Duration::from_secs(3), echoes.recv()).await
    {
        let shown = as_map(&settings)["typingIndicators"].clone();
        let settled = at > last_tap + Duration::from_millis(5);
        let ok = !settled || shown == json!(false);
        println!(
            "  {:>5}ms shown typingIndicators = {shown}{}",
            (at - start).as_millis(),
            if ok { "" } else { "  <- flipped back" }
        );
        failed |= !ok;
    }
    let server = server_settings(&client).await;
    println!("  server typingIndicators = {}", server["typingIndicators"]);
    failed |= server["typingIndicators"] != json!(false);

    println!("\n== a layout setting goes to this form factor's event ==");
    client
        .update_synced_settings(changes(
            [("messageLayout".to_string(), json!("compact"))]
                .into_iter()
                .collect(),
        ))
        .await?;
    let account = server_settings(&client).await;
    let desktop = match client
        .account_data("org.wizardchat.settings.desktop")
        .await?
    {
        Some(Value::Object(map)) => map,
        _ => Map::new(),
    };
    let routed = desktop.get("messageLayout") == Some(&json!("compact"))
        && !account.contains_key("messageLayout");
    println!(
        "  {}: desktop event {}, account event {}",
        if routed { "ok" } else { "WRONG" },
        desktop.get("messageLayout").unwrap_or(&Value::Null),
        account.get("messageLayout").unwrap_or(&Value::Null)
    );
    failed |= !routed;

    println!("\n== settings sync off and on again, two devices ==");
    failed |= !sync_switch(client, session, &owner).await?;

    if failed {
        return Err("a tapped setting was reverted or landed in the wrong event".into());
    }
    println!("\nall taps kept");
    Ok(())
}
