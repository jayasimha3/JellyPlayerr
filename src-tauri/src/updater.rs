//! Manual self-update from this project's GitHub Releases (see the release
//! job in .github/workflows/ci.yml, which publishes the portable zip).
//!
//! Windows won't let a running exe or a loaded DLL be overwritten or
//! deleted, but it does allow renaming them. So installing renames each
//! current file aside, moves the new one into its place and relaunches; the
//! renamed leftovers are deleted on the next start (`clean_up`). No helper
//! process or script is needed.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::ipc::Channel;

use crate::http::client_with_timeout;

const LATEST_RELEASE_URL: &str =
    "https://api.github.com/repos/ankithj10/JellyPlayerr/releases/latest";

/// Scratch folder for the download, inside the app folder so that moving the
/// new files into place is a same-volume rename.
const STAGING_DIR: &str = ".update";
/// Appended to a replaced file. Deliberately specific, so `clean_up` can't
/// delete anything of the user's that happens to share the folder.
const REPLACED_SUFFIX: &str = ".replaced-by-update";
/// Every file a release must contain (see build-portable.ps1).
const APP_FILES: [&str; 3] = [
    "jellyplayerr.exe",
    "lib/libmpv-2.dll",
    "lib/libmpv-wrapper.dll",
];

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    html_url: String,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    size: u64,
    /// "sha256:<hex>", computed by GitHub when the asset is uploaded.
    digest: Option<String>,
}

#[derive(Serialize)]
pub struct AvailableUpdate {
    version: String,
    release_url: String,
}

/// The newest release if it's newer than `current`. A repository with no
/// releases yet counts as up to date.
async fn newer_release(current: &Version) -> Result<Option<(Version, Release)>, String> {
    let response = client_with_timeout(Duration::from_secs(15))?
        .request(reqwest::Method::GET, LATEST_RELEASE_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub: {e}"))?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(format!("GitHub returned {}", response.status()));
    }
    let release: Release = response
        .json()
        .await
        .map_err(|e| format!("Could not read GitHub's reply: {e}"))?;
    let version = parse_tag(&release.tag_name)?;
    Ok((version > *current).then_some((version, release)))
}

fn parse_tag(tag: &str) -> Result<Version, String> {
    Version::parse(tag.strip_prefix('v').unwrap_or(tag))
        .map_err(|e| format!("Release tag {tag} is not a version: {e}"))
}

#[tauri::command]
pub async fn check_for_update(app: tauri::AppHandle) -> Result<Option<AvailableUpdate>, String> {
    Ok(newer_release(&app.package_info().version)
        .await?
        .map(|(version, release)| AvailableUpdate {
            version: version.to_string(),
            release_url: release.html_url,
        }))
}

/// Downloads the latest release, swaps it in and relaunches. Takes no URL
/// from the frontend: it only ever installs what GitHub reports as latest.
#[tauri::command]
pub async fn install_update(app: tauri::AppHandle, progress: Channel<u8>) -> Result<(), String> {
    static RUNNING: AtomicBool = AtomicBool::new(false);
    if cfg!(debug_assertions) {
        return Err("Updating is disabled in development builds.".into());
    }
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("An update is already being installed.".into());
    }

    let result = install(&app, &progress).await;
    RUNNING.store(false, Ordering::SeqCst);
    let exe = result?;

    std::process::Command::new(&exe)
        .spawn()
        .map_err(|e| format!("Updated, but could not relaunch: {e}. Restart the app."))?;
    app.exit(0);
    Ok(())
}

/// Returns the path of the newly installed exe.
async fn install(app: &tauri::AppHandle, progress: &Channel<u8>) -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let app_dir = exe
        .parent()
        .ok_or("Could not find the app folder")?
        .to_path_buf();

    let (version, release) = newer_release(&app.package_info().version)
        .await?
        .ok_or("Already up to date.")?;
    let asset_name = format!("JellyPlayerr-{version}-portable.zip");
    let asset = release
        .assets
        .into_iter()
        .find(|a| a.name == asset_name)
        .ok_or_else(|| format!("The release has no {asset_name}"))?;

    let staging = app_dir.join(STAGING_DIR);
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging)
        .map_err(|e| format!("Cannot write to {}: {e}", app_dir.display()))?;

    let zip_path = staging.join(&asset_name);
    download(&asset, &zip_path, progress).await?;

    let result = tauri::async_runtime::spawn_blocking({
        let staging = staging.clone();
        let app_dir = app_dir.clone();
        move || {
            let files = staging.join("files");
            extract(&zip_path, &files)?;
            swap_in(&files, &app_dir, &APP_FILES)
        }
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    let _ = fs::remove_dir_all(&staging);
    result?;

    Ok(app_dir.join(APP_FILES[0]))
}

async fn download(asset: &Asset, dest: &Path, progress: &Channel<u8>) -> Result<(), String> {
    let expected = asset
        .digest
        .as_deref()
        .and_then(|d| d.strip_prefix("sha256:"))
        .ok_or("GitHub reported no checksum for the download")?;

    let mut response = client_with_timeout(Duration::from_secs(15 * 60))?
        .request(reqwest::Method::GET, &asset.browser_download_url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| format!("Download failed: {e}"))?;

    let mut file = fs::File::create(dest).map_err(|e| e.to_string())?;
    let mut hasher = Sha256::new();
    let mut received = 0u64;
    let mut reported = 0u8;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Download failed: {e}"))?
    {
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        hasher.update(&chunk);
        received += chunk.len() as u64;
        let percent = (received * 100 / asset.size.max(1)).min(100) as u8;
        if percent != reported {
            reported = percent;
            let _ = progress.send(percent);
        }
    }

    let actual: String = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    if !actual.eq_ignore_ascii_case(expected) {
        return Err("The download is corrupt (checksum mismatch). Try again.".into());
    }
    Ok(())
}

/// Unpacks a release zip, dropping its top-level
/// "JellyPlayerr-<version>-portable" folder.
fn extract(zip_path: &Path, dest: &Path) -> Result<(), String> {
    let file = fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        // None for paths that would escape the destination.
        let path = entry
            .enclosed_name()
            .ok_or_else(|| format!("Unsafe path in the download: {}", entry.name()))?;
        let relative: PathBuf = path.components().skip(1).collect();
        if relative.as_os_str().is_empty() {
            continue;
        }
        let target = dest.join(relative);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut out = fs::File::create(&target).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn replaced_path(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(REPLACED_SUFFIX);
    PathBuf::from(name)
}

/// Moves `files` from `new_dir` over their counterparts in `app_dir`, keeping
/// each old one under `REPLACED_SUFFIX`. All or nothing: any failure restores
/// what was already moved.
fn swap_in(new_dir: &Path, app_dir: &Path, files: &[&str]) -> Result<(), String> {
    if let Some(missing) = files.iter().find(|f| !new_dir.join(f).is_file()) {
        return Err(format!("The download is missing {missing}"));
    }

    // (target, whether it had a previous version)
    let mut done: Vec<(PathBuf, bool)> = Vec::new();
    let result = files.iter().try_for_each(|name| {
        let target = app_dir.join(name);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        let existed = target.is_file();
        if existed {
            fs::rename(&target, replaced_path(&target))?;
        }
        done.push((target.clone(), existed));
        fs::rename(new_dir.join(name), &target)
    });

    result.map_err(|e: std::io::Error| {
        for (target, existed) in done.iter().rev() {
            let _ = fs::remove_file(target);
            if *existed {
                let _ = fs::rename(replaced_path(target), target);
            }
        }
        format!("Could not replace the app files, nothing was changed: {e}")
    })
}

/// Deletes what the last update left behind. Runs in the background at
/// startup, retrying because the previous process may still be exiting.
pub fn clean_up() {
    let Some(app_dir) = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf))
    else {
        return;
    };
    std::thread::spawn(move || {
        let _ = fs::remove_dir_all(app_dir.join(STAGING_DIR));
        for _ in 0..10 {
            let locked = APP_FILES
                .iter()
                .map(|f| replaced_path(&app_dir.join(f)))
                .filter(|old| old.exists() && fs::remove_file(old).is_err())
                .count();
            if locked == 0 {
                break;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh, empty folder under the system temp directory.
    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("jp-updater-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write(path: PathBuf, contents: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, contents).unwrap();
    }

    #[test]
    fn compares_tags_numerically() {
        assert!(parse_tag("v1.1.10").unwrap() > parse_tag("v1.1.9").unwrap());
        assert!(parse_tag("latest").is_err());
    }

    #[test]
    fn extracts_without_the_top_folder_and_swaps_files_in() {
        let dir = temp_dir("swap");
        let zip_path = dir.join("release.zip");
        let mut zip = zip::ZipWriter::new(fs::File::create(&zip_path).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        for name in ["app.exe", "lib/a.dll"] {
            zip.start_file(format!("App-2.0.0-portable/{name}"), options)
                .unwrap();
            zip.write_all(b"new").unwrap();
        }
        zip.finish().unwrap();

        let (new, app) = (dir.join("new"), dir.join("app"));
        extract(&zip_path, &new).unwrap();
        write(app.join("app.exe"), "old");
        write(app.join("notes.txt"), "mine");
        swap_in(&new, &app, &["app.exe", "lib/a.dll"]).unwrap();

        let read = |p: &str| fs::read_to_string(app.join(p)).unwrap();
        assert_eq!(read("app.exe"), "new");
        assert_eq!(read("lib/a.dll"), "new");
        assert_eq!(read("notes.txt"), "mine");
        assert_eq!(read(&format!("app.exe{REPLACED_SUFFIX}")), "old");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_incomplete_download_changes_nothing() {
        let dir = temp_dir("incomplete");
        write(dir.join("new/app.exe"), "new");
        write(dir.join("app/app.exe"), "old");

        assert!(swap_in(&dir.join("new"), &dir.join("app"), &["app.exe", "lib/a.dll"]).is_err());
        assert_eq!(fs::read_to_string(dir.join("app/app.exe")).unwrap(), "old");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failed_swap_restores_the_old_files() {
        let dir = temp_dir("rollback");
        for name in ["app.exe", "a.dll"] {
            write(dir.join("new").join(name), "new");
            write(dir.join("app").join(name), "old");
        }
        // A non-empty folder where a.dll's old copy would go makes that rename fail.
        write(
            dir.join(format!("app/a.dll{REPLACED_SUFFIX}/blocker")),
            "x",
        );

        assert!(swap_in(&dir.join("new"), &dir.join("app"), &["app.exe", "a.dll"]).is_err());
        for name in ["app.exe", "a.dll"] {
            assert_eq!(fs::read_to_string(dir.join("app").join(name)).unwrap(), "old");
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
