// Only the native side records grants. A path in the WebView's session is not
// evidence that the user picked the file.
#[cfg(desktop)]
use std::{collections::BTreeSet, fs, path::PathBuf, sync::Mutex};

#[cfg(desktop)]
fn update(
    store: &std::path::Path,
    paths: Vec<PathBuf>,
    restore: bool,
    allowed: impl Fn(&std::path::Path) -> bool,
    grant: impl Fn(&std::path::Path) -> bool,
) -> std::io::Result<()> {
    let remembered: BTreeSet<PathBuf> = fs::read(store)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let mut current = BTreeSet::new();
    for path in paths {
        let Some(file) = super::desktop_document_path(&path) else { continue };
        if allowed(&file) || (restore && remembered.contains(&file) && grant(&file)) {
            current.insert(file);
        }
    }
    if current != remembered {
        fs::write(store, serde_json::to_vec(&current)?)?;
    }
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn sync_document_access(app: tauri::AppHandle, paths: Vec<PathBuf>, restore: bool) -> Result<(), String> {
    use tauri::Manager;
    use tauri_plugin_fs::FsExt;
    static LOCK: Mutex<()> = Mutex::new(());
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = LOCK.lock().map_err(|_| "Document access lock failed")?;
        let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let scope = app.fs_scope();
        update(&dir.join("open-document-grants.bin"), paths, restore,
            |p| scope.is_allowed(p),
            |p| !scope.is_forbidden(p) && scope.allow_file(p).is_ok()
        ).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}

// Confirm the actual native path, never a webview-provided display name.
#[cfg(desktop)]
#[tauri::command]
pub async fn confirm_document_reload(app: tauri::AppHandle, path: PathBuf) -> Result<bool, String> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
    use tauri_plugin_fs::FsExt;

    tauri::async_runtime::spawn_blocking(move || {
        let file = super::desktop_document_path(&path).ok_or("Document unavailable")?;
        let scope = app.fs_scope();
        let label = file.to_str().ok_or("Invalid document path")?;
        if scope.is_forbidden(&file) || label.chars().any(char::is_control) {
            return Err("Document unavailable".to_string());
        }
        if !app.dialog()
            .message(format!("もう一度ファイルを読みますか？\n\n{label}"))
            .title("YONDEME.md")
            .buttons(MessageDialogButtons::OkCancelCustom("はい".into(), "いいえ".into()))
            .blocking_show()
        {
            return Ok(false);
        }
        if super::desktop_document_path(&path).as_ref() != Some(&file) || scope.is_forbidden(&file) {
            return Err("Document changed".to_string());
        }
        scope.allow_file(&file).map_err(|e| e.to_string())?;
        Ok(true)
    }).await.map_err(|e| e.to_string())?
}

#[cfg(mobile)]
#[tauri::command]
pub fn confirm_document_reload() {}

// Mobile document providers manage their own grants.
#[cfg(mobile)]
#[tauri::command]
pub fn sync_document_access() {}

#[cfg(test)]
#[cfg(desktop)]
mod tests {
    use super::*;
    #[test]
    fn restores_only_approved_open_files_after_restart() {
        let dir = std::env::temp_dir().join(format!("yondeme-grants-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let dir = dir.canonicalize().unwrap();
        let store = dir.join("access.bin");
        let file = dir.join("日本語 #1.md");
        let other = dir.join("other.md");
        fs::write(&file, "old").unwrap();
        fs::write(&other, "private").unwrap();
        let tabs = vec![file.clone(), other.clone()];
        update(&store, tabs.clone(), false, |p| p == file, |_| panic!()).unwrap();
        fs::write(&file, "new").unwrap();
        let granted = std::cell::RefCell::new(Vec::new());
        update(&store, tabs.clone(), true, |_| false, |p| {
            granted.borrow_mut().push(p.to_owned()); true
        }).unwrap();
        assert_eq!(*granted.borrow(), vec![file.clone()]);
        assert_eq!(fs::read_to_string(&granted.borrow()[0]).unwrap(), "new");
        #[cfg(unix)]
        {
            fs::remove_file(&file).unwrap();
            std::os::unix::fs::symlink(&other, &file).unwrap();
            update(&store, tabs.clone(), true, |_| false, |_| panic!("redirected")).unwrap();
            fs::remove_file(&file).unwrap();
            fs::write(&file, "again").unwrap();
        }
        update(&store, tabs.clone(), false, |p| p == file, |_| panic!()).unwrap();
        update(&store, vec![], false, |_| false, |_| panic!()).unwrap();
        update(&store, tabs, true, |_| false, |_| panic!("closed tab")).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
}

#[cfg(all(test, desktop))]
#[test]
fn reload_across_processes() {
    use tauri::test::{mock_builder, mock_context, noop_assets};
    use tauri_plugin_fs::FsExt;
    const CHILD: &str = "YONDEME_ACCESS_TEST_DIR";
    if let Some(root) = std::env::var_os(CHILD) {
        let dir = PathBuf::from(root);
        let file = dir.join("sample.md");
        let store = dir.join("grants.bin");
        let app = mock_builder()
            .plugin(tauri_plugin_fs::init())
            .build(mock_context(noop_assets()))
            .unwrap();
        let scope = app.fs_scope();
        assert!(!scope.is_allowed(&file));
        let restoring = store.exists();
        if !restoring {
            scope.allow_file(&file).unwrap();
        }
        update(
            &store,
            vec![file.clone(), dir.join("neighbor.md")],
            restoring,
            |p| scope.is_allowed(p),
            |p| !scope.is_forbidden(p) && scope.allow_file(p).is_ok(),
        ).unwrap();
        assert!(scope.is_allowed(&file));
        assert!(!scope.is_allowed(dir.join("neighbor.md")));
        if restoring {
            assert_eq!(fs::read_to_string(file).unwrap(), "modified while closed");
        }
        return;
    }
    let dir = std::env::temp_dir().join(format!("yondeme-process-{}", std::process::id()));
    fs::create_dir(&dir).unwrap();
    fs::write(dir.join("neighbor.md"), "not selected").unwrap();
    for text in ["original", "modified while closed"] {
        fs::write(dir.join("sample.md"), text).unwrap();
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "document_access::reload_across_processes"])
            .env(CHILD, &dir)
            .status().unwrap();
        assert!(status.success());
    }
    fs::remove_dir_all(dir).unwrap();
}
