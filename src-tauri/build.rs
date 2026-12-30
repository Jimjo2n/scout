fn main() {
    println!("cargo:rerun-if-env-changed=SCOUT_VERSION");
    println!("cargo:rerun-if-env-changed=SCOUT_REPOSITORY");
    tauri_build::build()
}
