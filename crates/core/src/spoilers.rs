//! Spoilers as `||text||` while a message is being edited: Markdown has no spoilers, so an edit
//! would otherwise send them uncovered

use serde::Serialize;

use crate::rich_text::{RichBlock, RichSpan};

const MARK: &str = "||";

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "typegen", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct EditedText {
    pub body: String,
    pub html: Option<String>,
}

pub(crate) fn editable(blocks: &[RichBlock]) -> String {
    blocks.iter().map(block).collect::<Vec<_>>().join("\n\n")
}

fn block(block: &RichBlock) -> String {
    match block {
        RichBlock::Paragraph { spans } => inline(spans),
        RichBlock::Heading { level, spans } => {
            format!("{} {}", "#".repeat(usize::from(*level)), inline(spans))
        }
        RichBlock::Quote { blocks } => editable(blocks)
            .lines()
            .map(|line| format!("> {line}"))
            .collect::<Vec<_>>()
            .join("\n"),
        RichBlock::ItemList {
            ordered,
            start,
            items,
        } => items
            .iter()
            .zip(*start..)
            .map(|(item, number)| {
                let bullet = if *ordered {
                    format!("{number}. ")
                } else {
                    "- ".to_owned()
                };
                let text = item
                    .iter()
                    .map(self::block)
                    .collect::<Vec<_>>()
                    .join("\n")
                    .replace('\n', &format!("\n{}", " ".repeat(bullet.len())));
                format!("{bullet}{text}")
            })
            .collect::<Vec<_>>()
            .join("\n"),
        RichBlock::Code { text } => format!("```\n{}\n```", text.trim_end_matches('\n')),
        RichBlock::Rule => "---".to_owned(),
    }
}

fn inline(spans: &[RichSpan]) -> String {
    let mut out = String::new();
    for run in spans.chunk_by(|a, b| a.spoiler == b.spoiler) {
        let text: String = run.iter().map(markdown).collect();
        if !run[0].spoiler {
            out.push_str(&text);
            continue;
        }
        out.push_str(MARK);
        out.push_str(&text);
        // Links are found again by their text, which would take the mark along
        if run.last().is_some_and(|span| span.link.is_some()) {
            out.push(' ');
        }
        out.push_str(MARK);
    }
    out
}

fn markdown(span: &RichSpan) -> String {
    let text = span.text.trim();
    if text.is_empty() || span.emoticon.is_some() || span.mention.is_some() {
        return span.text.clone();
    }
    let mut styled = match &span.link {
        Some(link) if link != text => format!("[{text}]({link})"),
        _ if span.code => format!("`{text}`"),
        _ => text.to_owned(),
    };
    for (on, mark) in [(span.italic, "*"), (span.bold, "**"), (span.strike, "~~")] {
        if on {
            styled = format!("{mark}{styled}{mark}");
        }
    }
    span.text.replacen(text, &styled, 1)
}

#[derive(Clone, Debug, PartialEq)]
enum Token {
    Tag(String),
    Text(String),
    Mark,
}

/// The edited `body` and `html` with `||text||` as spoilers again, if the `original` HTML had
/// some; their reasons are kept in order
pub(crate) fn restore(body: &str, html: Option<&str>, original: Option<&str>) -> EditedText {
    let unchanged = || EditedText {
        body: body.to_owned(),
        html: html.map(str::to_owned),
    };
    let Some(original) = original.filter(|o| o.contains("data-mx-spoiler")) else {
        return unchanged();
    };
    let html = html
        .filter(|h| !h.trim().is_empty())
        .map(str::to_owned)
        .or_else(|| crate::content::markdown_to_html(body))
        .unwrap_or_else(|| crate::persona::escape_html(body).replace('\n', "<br>"));
    let mut reasons = reasons(original).into_iter();
    let tokens = tokens(&html);
    let mut out = String::new();
    let mut pairs = 0;
    let mut at = 0;
    while at < tokens.len() {
        let end = (tokens[at] == Token::Mark)
            .then(|| tokens[at + 1..].iter().position(|t| *t == Token::Mark))
            .flatten()
            .map(|offset| at + 1 + offset);
        match end {
            Some(end) => {
                cover(
                    &tokens[at + 1..end],
                    &reasons.next().unwrap_or_default(),
                    &mut out,
                );
                pairs += 1;
                at = end + 1;
            }
            None => {
                push(&tokens[at], &mut out);
                at += 1;
            }
        }
    }
    if pairs == 0 {
        return unchanged();
    }
    EditedText {
        body: body.replacen(MARK, "", pairs * 2),
        html: Some(out),
    }
}

fn push(token: &Token, out: &mut String) {
    out.push_str(match token {
        Token::Tag(text) | Token::Text(text) => text,
        Token::Mark => MARK,
    });
}

/// One spoiler around it all, or one per text when a tag starts or ends outside
fn cover(tokens: &[Token], reason: &str, out: &mut String) {
    let open = format!("<span data-mx-spoiler=\"{reason}\">");
    let whole = balanced(tokens);
    if whole {
        out.push_str(&open);
    }
    for token in tokens {
        let shows = match token {
            Token::Text(text) => !text.trim().is_empty(),
            Token::Tag(tag) => tag_name(tag) == "img",
            Token::Mark => false,
        };
        if shows && !whole {
            out.push_str(&open);
            push(token, out);
            out.push_str("</span>");
        } else {
            push(token, out);
        }
    }
    if whole {
        out.push_str("</span>");
    }
}

fn tag_name(tag: &str) -> &str {
    tag.trim_start_matches(['<', '/'])
        .split(|c: char| !c.is_ascii_alphanumeric())
        .next()
        .unwrap_or_default()
}

fn balanced(tokens: &[Token]) -> bool {
    let mut open = Vec::new();
    for token in tokens {
        let Token::Tag(tag) = token else { continue };
        let name = tag_name(tag);
        if tag.starts_with("</") {
            if open.pop() != Some(name) {
                return false;
            }
        } else if !matches!(name, "br" | "img" | "hr") {
            open.push(name);
        }
    }
    open.is_empty()
}

fn tokens(html: &str) -> Vec<Token> {
    let mut tokens = Vec::new();
    let mut code = 0usize;
    let mut rest = html;
    while !rest.is_empty() {
        if let Some(end) = rest.starts_with('<').then(|| rest.find('>')).flatten() {
            let (tag, after) = rest.split_at(end + 1);
            if matches!(tag_name(tag), "code" | "pre") {
                code = if tag.starts_with("</") {
                    code.saturating_sub(1)
                } else {
                    code + 1
                };
            }
            tokens.push(Token::Tag(tag.to_owned()));
            rest = after;
            continue;
        }
        let end = rest[1..].find('<').map_or(rest.len(), |i| i + 1);
        let (text, after) = rest.split_at(end);
        if code > 0 {
            tokens.push(Token::Text(text.to_owned()));
        } else {
            for (index, part) in text.split(MARK).enumerate() {
                if index > 0 {
                    tokens.push(Token::Mark);
                }
                if !part.is_empty() {
                    tokens.push(Token::Text(part.to_owned()));
                }
            }
        }
        rest = after;
    }
    tokens
}

/// Each spoiler's reason, still escaped
fn reasons(html: &str) -> Vec<String> {
    html.split("data-mx-spoiler")
        .skip(1)
        .map(|after| {
            after
                .strip_prefix("=\"")
                .and_then(|value| value.split('"').next())
                .unwrap_or_default()
                .to_owned()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rich_text::{masked_text, rich_blocks};

    fn edit(html: &str) -> String {
        editable(&rich_blocks(html).unwrap())
    }

    #[test]
    fn unchanged_edits_keep_every_spoiler() {
        for (html, text) in [
            ("a <span data-mx-spoiler=\"\">b</span> c", "a ||b|| c"),
            (
                "<span data-mx-spoiler=\"film\">a <strong>b</strong></span>",
                "||a **b**||",
            ),
            (
                "<strong>a <span data-mx-spoiler=\"\">b</span></strong>",
                "**a** ||**b**||",
            ),
            (
                "<ul><li>x <span data-mx-spoiler=\"\">y</span></li><li>z</li></ul>",
                "- x ||y||\n- z",
            ),
            (
                "<blockquote><span data-mx-spoiler=\"\">q</span></blockquote>",
                "> ||q||",
            ),
            (
                "<span data-mx-spoiler=\"\"><a href=\"https://a.b\">https://a.b</a></span>",
                "||https://a.b ||",
            ),
        ] {
            let text_now = edit(html);
            assert_eq!(text_now, text);
            let saved = restore(&text_now, None, Some(html));
            let saved_html = saved.html.unwrap();
            assert!(!saved.body.contains(MARK) && !saved_html.contains(MARK));
            assert_eq!(
                masked_text(&rich_blocks(&crate::content::sanitize(&saved_html)).unwrap()),
                masked_text(&rich_blocks(html).unwrap()),
                "{saved_html}"
            );
        }
    }

    #[test]
    fn reasons_are_kept() {
        let original = "<span data-mx-spoiler=\"the &quot;film&quot;\">x</span>";
        let saved = restore("||y||", None, Some(original));
        assert_eq!(saved.body, "y");
        assert_eq!(
            saved.html.as_deref(),
            Some("<span data-mx-spoiler=\"the &quot;film&quot;\">y</span>")
        );
    }

    #[test]
    fn spoilers_across_blocks_stay_covered() {
        let html = "<p>a ||b</p>\n<p>c|| d</p>";
        let saved = restore("a ||b\n\nc|| d", Some(html), Some("<i data-mx-spoiler>"));
        let blocks = rich_blocks(&crate::content::sanitize(&saved.html.unwrap())).unwrap();
        assert_eq!(
            masked_text(&blocks).as_deref(),
            Some("a [Spoiler]\n[Spoiler] d")
        );
    }

    #[test]
    fn only_messages_with_spoilers_and_pairs_change() {
        let plain = restore("a || b || c", None, Some("a || b || c"));
        assert_eq!(
            (plain.body.as_str(), plain.html),
            ("a || b || c", None::<String>)
        );
        let single = restore("a || b", None, Some("<span data-mx-spoiler=\"\">x</span>"));
        assert_eq!((single.body.as_str(), single.html), ("a || b", None));
        let code = restore(
            "`a||b||`",
            Some("<code>a||b||</code>"),
            Some("<span data-mx-spoiler>x</span>"),
        );
        assert_eq!(code.html.as_deref(), Some("<code>a||b||</code>"));
    }
}
