//! Short labels for bare links ("Prettify links") on iOS and Android. The web app needs them
//! while it renders, so `apps/web/src/util/prettifyUrl.ts` has the same rules.

use url::Url;

const MAX_SEGMENT: usize = 24;
// What JavaScript's decodeURI leaves encoded
const URI_RESERVED: &str = ";/?:@&=+$,#";

/// The short label of a link whose `text` is just its address; `None` keeps the text
pub fn link_label(text: &str, link: &str) -> Option<String> {
    if bare_link(text) != bare_link(link) {
        return None;
    }
    let url = Url::parse(link).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let host = url.host_str()?;
    let domain = host.strip_prefix("www.").unwrap_or(host);
    if domain.is_empty() {
        return None;
    }
    Some(format!("{domain}{}", path_label(&url)))
}

fn bare_link(link: &str) -> String {
    let link = link.trim();
    let text = decode(link, URI_RESERVED)
        .unwrap_or_else(|| link.to_owned())
        .to_lowercase();
    let bare = text
        .split_once("://")
        .map_or(text.as_str(), |(_, rest)| rest);
    bare.trim_end_matches('/').to_owned()
}

fn has_more(part: Option<&str>) -> bool {
    part.is_some_and(|part| !part.is_empty())
}

fn path_label(url: &Url) -> String {
    let mut segments = url.path().split('/').filter(|s| !s.is_empty());
    let first = segments.next();
    let more = segments.next().is_some() || has_more(url.query()) || has_more(url.fragment());
    let suffix = if more { "/…" } else { "" };
    let Some(first) = first else {
        return suffix.to_owned();
    };
    let segment = decode(first, "")
        .filter(|decoded| !decoded.chars().any(stays_encoded))
        .unwrap_or_else(|| first.to_owned());
    match segment.char_indices().nth(MAX_SEGMENT) {
        Some((end, _)) => format!("/{}…", &segment[..end]),
        None => format!("/{segment}{suffix}"),
    }
}

/// Structural, blank and invisible characters
fn stays_encoded(c: char) -> bool {
    c.is_control()
        || c.is_whitespace()
        || matches!(c, '/' | '\\' | '?' | '#' | '%')
        || matches!(
            c,
            '\u{200b}' | '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}'
        )
        || matches!(c, '\u{2060}'..='\u{206f}' | '\u{feff}')
}

/// Percent-decodes all but the `keep` characters; `None` if an escape is malformed
fn decode(text: &str, keep: &str) -> Option<String> {
    let mut out = Vec::with_capacity(text.len());
    let mut rest = text.as_bytes();
    while let Some((&byte, tail)) = rest.split_first() {
        if byte != b'%' {
            out.push(byte);
            rest = tail;
            continue;
        }
        let digit = |at: usize| tail.get(at).and_then(|&b| char::from(b).to_digit(16));
        let decoded = (digit(0)? * 16 + digit(1)?) as u8;
        if keep.as_bytes().contains(&decoded) {
            out.extend_from_slice(&rest[..3]);
        } else {
            out.push(decoded);
        }
        rest = &tail[2..];
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels() {
        for (link, label) in [
            ("https://www.example.org/", "example.org"),
            ("https://example.org/about", "example.org/about"),
            ("https://example.org/blog/post", "example.org/blog/…"),
            ("https://example.org/watch?v=1", "example.org/watch/…"),
            (
                "https://example.org/a-very-long-segment-that-goes-on",
                "example.org/a-very-long-segment-that…",
            ),
            ("https://example.org/%D0%BF%D1%80/x", "example.org/пр/…"),
            ("https://example.org/%zz/x", "example.org/%zz/…"),
            ("https://example.org@example.com/x", "example.com/x"),
        ] {
            assert_eq!(link_label(link, link).as_deref(), Some(label), "{link}");
        }
    }

    #[test]
    fn keeps_other_text() {
        assert_eq!(link_label("http://[bad", "http://[bad"), None);
        assert_eq!(link_label("our blog", "https://example.org/blog"), None);
        assert_eq!(
            link_label("https://example.org", "https://example.com"),
            None
        );
    }
}
