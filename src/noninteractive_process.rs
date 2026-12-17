use std::{ffi::OsStr, process::Command};

/// Builds a subprocess whose stdio is controlled by the caller and which never opens a Windows console.
pub(crate) fn command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    crate::platform::configure_background_command(&mut command);
    command
}

/// Offline build: Herdr never talks to the network on its own.
///
/// Every automatic network access in Herdr (update manifest checks, product
/// announcements, agent-detection catalog refresh, release downloads for
/// `herdr update` and remote bootstrap) goes through this single helper. In the
/// offline build it returns a command for a program that cannot exist, so every
/// such call fails immediately before any connection is attempted, no matter
/// what the user config or environment variables say.
pub(crate) const OFFLINE_BUILD: bool = true;

/// Program name used in place of `curl` in the offline build. It contains a
/// path separator-free name that is never installed, so spawning it fails with
/// `NotFound` and no process (and no network traffic) is ever started.
const OFFLINE_NETWORK_BLOCKER: &str = "herdr-offline-build-network-disabled";

pub(crate) fn curl_command() -> Command {
    if OFFLINE_BUILD {
        let mut command = Command::new(OFFLINE_NETWORK_BLOCKER);
        command.env_clear();
        return command;
    }
    command("curl")
}

#[cfg(test)]
mod offline_tests {
    #[test]
    fn offline_build_never_spawns_curl() {
        let command = super::curl_command();
        assert_ne!(command.get_program(), "curl");
        let result = super::curl_command()
            .arg("https://herdr.dev/latest.json")
            .output();
        assert!(result.is_err(), "offline build must not start a network process");
    }
}
