use std::env;

/// Load a provider secret.
///
/// Phase 0: process environment only. `scripts/dev.ps1` decrypts the DPAPI
/// file and injects it into the child process, so the key never touches disk
/// in plaintext and never appears in git.
pub fn load(provider: &str) -> Option<String> {
    let upper = provider.to_uppercase();
    for key in [format!("{upper}_API_KEY"), format!("CORAX_{upper}_KEY")] {
        if let Ok(value) = env::var(&key) {
            let value = value.trim().to_string();
            if !value.is_empty() {
                return Some(value);
            }
        }
    }
    None
}
