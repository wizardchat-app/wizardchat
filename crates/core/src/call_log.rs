//! The call log: what each call did, from the core and the platform's media side, in the app's
//! logs under `wizardchat::call`.

fn clock(ms: u64) -> String {
    let day = ms % 86_400_000;
    format!(
        "{:02}:{:02}:{:02}.{:03}",
        day / 3_600_000,
        day / 60_000 % 60,
        day / 1000 % 60,
        day % 1000
    )
}

fn line(id: &str, started_at: u64, now: u64, event: &str, detail: &str) -> String {
    let mut line = format!(
        "{} [call {id} +{}ms] {event}",
        clock(now),
        now.saturating_sub(started_at)
    );
    if !detail.is_empty() {
        line.push(' ');
        line.push_str(detail);
    }
    line
}

pub(crate) fn record(id: &str, started_at: u64, now: u64, event: &str, detail: &str) {
    let line = line(id, started_at, now, event, detail);
    tracing::info!(target: "wizardchat::call", "{line}");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_lines() {
        assert_eq!(
            line("ab12cd34", 1_000, 3_723_456, "join.start", "room=!r:x"),
            "01:02:03.456 [call ab12cd34 +3722456ms] join.start room=!r:x"
        );
    }
}
