fn main() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../package.json");
    println!("cargo:rerun-if-changed={path}");
    let version = std::fs::read_to_string(path)
        .ok()
        .and_then(|text| {
            let rest = &text[text.find("\"version\"")? + "\"version\"".len()..];
            let rest = &rest[rest.find('"')? + 1..];
            Some(rest[..rest.find('"')?].to_owned())
        })
        .unwrap_or_else(|| "unknown".into());
    println!("cargo:rustc-env=WIZARDCHAT_APP_VERSION={version}");
}
