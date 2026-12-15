//! Where backups live and where the official list of effect names is found.

use hsm_proto::catalog::Catalog;
use std::path::{Path, PathBuf};

const EXTENSION: &str = "hsmbackup";
const CATALOG: &str = "algorithm_50.xml";

fn home() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn backup_folder() -> PathBuf {
    home().join("Documents").join("HSM Ampero Backups")
}

/// A new file name for a backup made now; a number is added if it is taken.
pub fn new_backup_path() -> PathBuf {
    let seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let stamp = hsm_proto::backup::timestamp(seconds);
    let folder = backup_folder();
    let mut path = folder.join(format!("ampero-mini_{stamp}.{EXTENSION}"));
    let mut n = 2;
    while path.exists() {
        path = folder.join(format!("ampero-mini_{stamp}_{n}.{EXTENSION}"));
        n += 1;
    }
    path
}

/// Newest first.
pub fn backups() -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = std::fs::read_dir(backup_folder())
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|e| e == EXTENSION))
        .collect();
    found.sort();
    found.reverse();
    found
}

/// The editor's own settings folder, where a dropped list of names is kept.
fn own_folder() -> PathBuf {
    if cfg!(target_os = "macos") {
        home().join("Library/Application Support/HSM Ampero Editor")
    } else if cfg!(windows) {
        std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(home)
            .join("HSM Ampero Editor")
    } else {
        home().join(".config/hsm-ampero-editor")
    }
}

/// The official editor's copy, then one the user gave us.
fn catalog_places() -> Vec<PathBuf> {
    let mut places = Vec::new();
    if cfg!(target_os = "macos") {
        places.push(PathBuf::from("/Library/Application Support/Hotone/Ampero Editor/File"));
    } else if cfg!(windows) {
        if let Some(data) = std::env::var_os("PROGRAMDATA") {
            places.push(PathBuf::from(data).join("Hotone/Ampero Editor/File"));
        }
    }
    places.push(own_folder());
    places.into_iter().map(|p| p.join(CATALOG)).collect()
}

fn read_catalog(path: &Path) -> Option<Catalog> {
    let text = std::fs::read(path).ok()?;
    let catalog = Catalog::parse(&String::from_utf8_lossy(&text));
    (!catalog.is_empty()).then_some(catalog)
}

pub fn load_catalog() -> Catalog {
    catalog_places()
        .iter()
        .find_map(|p| read_catalog(p))
        .unwrap_or_default()
}

/// Keeps a copy of a list the user dropped on the window, for next time.
pub fn adopt_catalog(path: &Path) -> Result<Catalog, String> {
    let catalog = read_catalog(path).ok_or("this file has no Ampero Mini effect list")?;
    let folder = own_folder();
    std::fs::create_dir_all(&folder)
        .and_then(|()| std::fs::copy(path, folder.join(CATALOG)))
        .map_err(|e| format!("could not keep a copy: {e}"))?;
    Ok(catalog)
}
