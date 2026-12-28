# Enterprise Deployment

Guidance for deploying Rocket.Chat Desktop in enterprise environments (Active
Directory, SCCM/MECM, Intune, Group Policy).

## Installer choice

Two Windows installers are published for each release:

| Installer | File                                  | Scope                  | Use case                                              |
| --------- | ------------------------------------- | ---------------------- | ----------------------------------------------------- |
| **MSI**   | `rocketchat-<version>-win-<arch>.msi` | Per-machine by default | SCCM/MECM, Intune, GPO, any SYSTEM-context deployment |
| **NSIS**  | `rocketchat-<version>-win-<arch>.exe` | Per-user by default    | Interactive install by end users                      |

**Use the MSI for enterprise deployment.** The NSIS installer is not designed
for SYSTEM-context execution (e.g., SCCM running as `NT AUTHORITY\SYSTEM`) —
its per-user/per-machine detection relies on user context that is not
available when running as SYSTEM.

## Standard deployment command

```cmd
msiexec /i rocketchat-<version>-win-x64.msi /qn
```

This performs a silent, per-machine install into `%ProgramFiles%\Rocket.Chat`.

## Public MSI properties

The MSI exposes the following public properties that enterprise administrators
can pass on the `msiexec` command line.

### `DISABLE_AUTO_UPDATES`

Disables the in-app auto-update mechanism by writing
`resources/update.json` with `{"canUpdate": false, "autoUpdate": false}`
during installation.

```cmd
msiexec /i rocketchat-<version>-win-x64.msi DISABLE_AUTO_UPDATES=1 /qn
```

Use this when auto-updates are managed centrally (via SCCM, Intune, or any
software distribution system) and the client should not check for or install
updates on its own.

The property is applied during install. On uninstall, `update.json` is removed
together with the rest of the installation directory.

### `SET_DEFAULT_ASSOCIATIONS`

Makes Rocket.Chat the default `tel:` / `callto:` handler on
unmanaged machines by writing the GPO-equivalent policy registry
value at install time.

```cmd
msiexec /i rocketchat-<version>-win-x64.msi SET_DEFAULT_ASSOCIATIONS=1 /qn
```

Full details — including the bundled XML, GPO / Intune / DISM
alternatives, precedence rules, and client-side verification — live in
[`windows-default-app-associations.md`](./windows-default-app-associations.md).

`SET_DEFAULT_ASSOCIATIONS` only wires Windows protocol defaults for
`tel:`/`callto:`. It does not enable Rocket.Chat telephony by itself;
admins must still enable telephony via overridden Rocket.Chat settings.

## SCCM / MECM deployment

The MSI runs correctly under `NT AUTHORITY\SYSTEM`. Typical deployment
program command line:

```cmd
msiexec /i "rocketchat-<version>-win-x64.msi" DISABLE_AUTO_UPDATES=1 /qn /norestart
```

Detection method: MSI product code, or file presence at
`%ProgramFiles%\Rocket.Chat\Rocket.Chat.exe`.

## Lock Developer Mode

Developer Mode opens features for testers and developers. These features
include the web UI preview, which loads web UI builds from pull requests, the
choice of update channel, dictation, and the [desktop agent](agent.md), which
sends workspace messages to an AI provider that the user chooses. To keep users
out of these features, add `isDeveloperModeEnabled` to
`overridden-settings.json`:

```json
{
  "isDeveloperModeEnabled": false
}
```

The app reads `overridden-settings.json` from two folders:

| Platform                   | User data folder                             | App folder                                                                                |
| -------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Windows, all users install | `%APPDATA%\Rocket.Chat\`                     | `%ProgramFiles%\Rocket.Chat\resources\`                                                   |
| Windows, per-user install  | `%APPDATA%\Rocket.Chat\`                     | `%LOCALAPPDATA%\Programs\Rocket.Chat\resources\`                                          |
| macOS                      | `~/Library/Application Support/Rocket.Chat/` | `/Library/Preferences/Rocket.Chat/`, which replaces `Rocket.Chat.app/Contents/Resources/` |
| Linux                      | `~/.config/Rocket.Chat/`                     | `/opt/Rocket.Chat/resources/`                                                             |

When both files set the key, the value in the app folder wins. On macOS, a file in `/Library/Preferences/Rocket.Chat/` replaces the copy in the app bundle, because each update replaces the bundle.

`isDeveloperModeEnabled` is a lock:

- The app applies the value at every start.
- The **Help > Developer Mode** menu item shows the value and is disabled.
- No user action changes Developer Mode during the session.
- The app does not save the value over the choice of the user. When you remove
  the key, the earlier choice of the user comes back at the next start.

The value can be `true`, `false`, `"true"` or `"false"`. The string `"true"` is
matched case-insensitively, so `"TRUE"` also locks Developer Mode on. The value
`true` locks Developer Mode on. Any other value locks Developer Mode off.

Most other settings in
[`overridden-settings.json`](./silent-installation.md#settings-override-overridden-settingsjson)
are not locks. The app applies them at start, and the user can change them
until the next start. `isContextMenuEnabled` is also a lock.

## Troubleshooting

### Generate a verbose install log

Add `/l*v install.log` to capture a full MSI log (useful if a custom action
or property is not applying as expected):

```cmd
msiexec /i rocketchat-<version>-win-x64.msi DISABLE_AUTO_UPDATES=1 /qn /l*v install.log
```

Search the log for `DISABLE_AUTO_UPDATES`, `WriteUpdateJson`, and
`CustomActionData` to verify the custom action executed.

### Verify auto-updates are disabled

After install, check that `update.json` exists in the resources folder:

```cmd
type "%ProgramFiles%\Rocket.Chat\resources\update.json"
```

It should contain:

```json
{
  "canUpdate": false,
  "autoUpdate": false
}
```

## Default app associations (tel:/callto:)

Windows blocks programmatic per-user default-handler registration, so
making Rocket.Chat the default for `tel:` and `callto:` requires a
policy-channel rollout (GPO, Intune, DISM) or the
`SET_DEFAULT_ASSOCIATIONS=1` MSI flag above for unmanaged machines.

After deployment, users or support staff can verify the effective
handler in **Settings → Voice & Video → Telephony → Diagnostics**.
The diagnostics distinguish between install registration problems and
per-user default-app choices; when the user choice is missing or points
to another app, the affected row includes an action to open Windows
Default Apps.

See [`windows-default-app-associations.md`](./windows-default-app-associations.md)
for the bundled XML, every supported channel, precedence rules, and
verification steps.
