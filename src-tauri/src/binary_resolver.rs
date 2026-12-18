//! Tool-lookup: PATH + standaard Mac-locaties + handmatige overrides.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolInfo {
    pub name: String,
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
}

/// Standaard zoekpaden op macOS.
const MAC_PATHS: &[&str] = &[
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "~/.local/bin",
    "~/.cargo/bin",
];

pub struct BinaryResolver {
    overrides: std::collections::HashMap<String, PathBuf>,
}

impl BinaryResolver {
    pub fn new() -> Self {
        Self {
            overrides: std::collections::HashMap::new(),
        }
    }

    pub fn with_override(mut self, name: &str, path: &Path) -> Self {
        self.overrides.insert(name.to_string(), path.to_path_buf());
        self
    }

    /// Vind een binary: override → $PATH → standaard Mac-paden.
    pub fn resolve(&self, name: &str) -> Option<PathBuf> {
        if let Some(p) = self.overrides.get(name) {
            if p.exists() {
                return Some(p.clone());
            }
        }
        if let Ok(paths) = std::env::var("PATH") {
            for dir in paths.split(':') {
                let candidate = Path::new(dir).join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        for dir in MAC_PATHS {
            let expanded = shellexpand(dir);
            let candidate = Path::new(&expanded).join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        None
    }

    /// Haal versie op via `--version` of `-version`.
    pub fn version(&self, name: &str) -> Option<String> {
        let path = self.resolve(name)?;
        let output = Command::new(&path).arg("--version").output().ok()?;
        if output.status.success() {
            return Some(String::from_utf8_lossy(&output.stdout).lines().next()?.to_string());
        }
        let output = Command::new(&path).arg("-version").output().ok()?;
        if output.status.success() {
            return Some(String::from_utf8_lossy(&output.stdout).lines().next()?.to_string());
        }
        None
    }

    /// Status van alle benodigde tools.
    pub fn tool_status(&self) -> Vec<ToolInfo> {
        ["ffmpeg", "ffprobe", "colmap", "brush"]
            .iter()
            .map(|name| {
                let path = self.resolve(name);
                ToolInfo {
                    name: name.to_string(),
                    found: path.is_some(),
                    version: self.version(name),
                    path: path.map(|p| p.display().to_string()),
                }
            })
            .collect()
    }
}

impl Default for BinaryResolver {
    fn default() -> Self {
        Self::new()
    }
}

impl Clone for BinaryResolver {
    fn clone(&self) -> Self {
        Self {
            overrides: self.overrides.clone(),
        }
    }
}

impl BinaryResolver {
    /// Kloon voor gebruik buiten een Mutex-guard.
    pub fn clone_resolver(&self) -> Self {
        self.clone()
    }
}

fn shellexpand(s: &str) -> String {
    if let Some(rest) = s.strip_prefix("~/") {
        if let Some(home) = std::env::var("HOME").ok() {
            return format!("{}/{}", home, rest);
        }
    }
    s.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_ffmpeg() {
        let r = BinaryResolver::new();
        // ffmpeg zou op deze machine aanwezig moeten zijn
        let p = r.resolve("ffmpeg");
        assert!(p.is_some(), "ffmpeg niet gevonden");
    }

    #[test]
    fn tool_status_includes_all() {
        let r = BinaryResolver::new();
        let status = r.tool_status();
        assert_eq!(status.len(), 4);
        assert!(status.iter().any(|t| t.name == "colmap"));
    }
}
