use crate::content::EntryContent;

pub(crate) fn thread_title(body: &str) -> (String, String) {
    let reply = without_quote(body);
    let mut lines = if reply.is_empty() { body } else { reply }
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !is_fence(line))
        .map(plain_line)
        .filter(|line| !line.is_empty());
    let title = lines.next().unwrap_or_default();
    (title, lines.collect::<Vec<_>>().join(" "))
}

pub(crate) fn content_title(content: &EntryContent) -> Option<String> {
    let (body, masked) = match content {
        EntryContent::Text { body, masked, .. }
        | EntryContent::Notice { body, masked, .. }
        | EntryContent::Emote { body, masked, .. }
        | EntryContent::Gallery { body, masked, .. } => (body, masked.as_ref()),
        EntryContent::Sticker { body, .. } | EntryContent::Location { body, .. } => (body, None),
        _ => return None,
    };
    Some(thread_title(masked.unwrap_or(body)).0).filter(|title| !title.is_empty())
}

fn without_quote(body: &str) -> &str {
    let mut rest = body;
    while !rest.is_empty() {
        let (line, after) = rest.split_once('\n').unwrap_or((rest, ""));
        let line = line.trim();
        if !line.is_empty() && !line.starts_with('>') {
            return rest;
        }
        rest = after;
    }
    rest
}

fn is_fence(line: &str) -> bool {
    (line.starts_with("```") || line.starts_with("~~~")) && !line.contains(char::is_whitespace)
}

fn plain_line(line: &str) -> String {
    let hashes = line.bytes().take_while(|byte| *byte == b'#').count();
    let marker = match hashes {
        1..=6 => hashes,
        _ => usize::from(line.starts_with('>')),
    };
    let text = &line[marker..];
    let text = if text.starts_with(char::is_whitespace) {
        text
    } else {
        line
    };
    without_marks(text).trim().to_owned()
}

fn without_marks(line: &str) -> String {
    let mut plain = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(first) = rest.chars().next() {
        let marked = ["**", "~~"].into_iter().find_map(|mark| {
            let inner = rest.strip_prefix(mark)?;
            let skip = inner.chars().next()?.len_utf8();
            let end = skip + inner[skip..].find(mark)?;
            Some((&inner[..end], &inner[end + mark.len()..]))
        });
        if let Some((inner, after)) = marked {
            plain.push_str(inner);
            rest = after;
        } else {
            plain.push(first);
            rest = &rest[first.len_utf8()..];
        }
    }
    plain
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_a_message_into_title_and_preview() {
        for (body, title, preview) in [
            (
                "**My title**\n\nSome text\nmore",
                "My title",
                "Some text more",
            ),
            ("# Heading\nbody", "Heading", "body"),
            ("#channel is new", "#channel is new", ""),
            ("####### seven", "####### seven", ""),
            (
                "> <@a:b> quote\n> more\n\nreal reply\nsecond",
                "real reply",
                "second",
            ),
            ("> only quote", "only quote", ""),
            ("```js\nlet a\n```", "let a", ""),
            ("~~old~~ new ü **b", "old new ü **b", ""),
            ("snake__case__x **b** y", "snake__case__x b y", ""),
            ("****", "****", ""),
            ("one\r\ntwo", "one", "two"),
            ("", "", ""),
        ] {
            assert_eq!(
                thread_title(body),
                (title.to_owned(), preview.to_owned()),
                "{body:?}"
            );
        }
    }
}
