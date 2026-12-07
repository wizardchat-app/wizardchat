fn main() {
    let package = "../../../package.json";
    println!("cargo:rerun-if-changed={package}");
    let json: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(package).expect("root package.json"))
            .expect("root package.json is JSON");
    let build = json["buildNumber"].as_u64().unwrap_or_else(|| {
        json["version"]
            .as_str()
            .unwrap_or_default()
            .split('.')
            .fold(0, |sum, part| sum * 100 + part.parse::<u64>().unwrap_or(0))
            * 100
    });
    println!("cargo:rustc-env=WIZARDCHAT_BUILD={build}");
    if std::env::var("CARGO_CFG_TARGET_OS").is_ok_and(|os| os == "linux") {
        println!("cargo:rustc-link-arg=-Wl,-rpath,$ORIGIN/../lib/wizardchat");
        println!("cargo:rustc-link-arg=-Wl,-rpath,$ORIGIN/../lib");
        println!("cargo:rustc-link-arg=-Wl,--exclude-libs,ALL");
    }
    tauri_build::build()
}
