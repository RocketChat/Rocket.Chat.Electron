# White-label build

You can build this app with your own name, logo, links and update feed. All
your changes stay in one folder, `branding/`. The build reads this folder. You
do not edit a file of the app, so a new release merges without conflicts.

Without a `branding/` folder, the build makes the standard Rocket.Chat app.

## The folder

| File                       | Required | Use                                                                                                                                                  |
| -------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `brand.json`               | Yes      | The name, the links and the other values of your app.                                                                                                |
| `icon.svg`                 | Yes      | The app icon. Make it square, with round corners and no margin. The build does not round the corners.                                                |
| `tray.svg`                 | Yes      | The tray icon. Make it square, with one shape. The app uses only the shape and sets the color.                                                       |
| `logo.svg`                 | Yes      | The logo in the "Add server" view and in the macOS installer. Use a size of about 479 x 128.                                                         |
| `servers.json`             | No       | The workspaces that a new user gets. See [Silent installation](silent-installation.md).                                                              |
| `overridden-settings.json` | No       | The settings that the app applies each time it starts. Only some of them are locked for the user. See [Silent installation](silent-installation.md). |
| `electron-builder.json`    | No       | Your changes to the package settings. See [Change the package settings](#change-the-package-settings).                                               |
| `generated/`               | Yes      | The images that `yarn brand:images` draws. Do not edit them.                                                                                         |

Commit the whole folder, also `generated/`. Do not put a password, a token or a
certificate in it. Your users can read some of these values in the app.

An SVG file must hold all its parts. When it names another file, for example a
PNG file, embed that file. Save the JSON files as UTF-8 without a byte order mark.

## The keys of `brand.json`

| Key                | Required | Value                                                                                                                                      |
| ------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `formatVersion`    | Yes      | The format of this file. Use `1`. After an update, `yarn brand:check` changes it.                                                          |
| `productName`      | Yes      | The name that users see, for example `Acme Chat`. It also names the folder of the user data.                                               |
| `packageName`      | Yes      | The name of the release files and of the Linux package, for example `acme-chat`. Use lowercase letters, digits and `-`.                    |
| `appId`            | Yes      | The ID of the app, for example `com.acme.chat`.                                                                                            |
| `companyName`      | Yes      | The publisher of the app. The copyright line uses it. Do not use a double quote, `$` or a backtick.                                        |
| `companyEmail`     | Yes      | The contact address in the Linux packages.                                                                                                 |
| `websiteUrl`       | Yes      | The link of "Learn more" in the "Help" menu.                                                                                               |
| `workspaceUrl`     | Yes      | The address that the "Add server" view suggests.                                                                                           |
| `documentationUrl` | No       | The link of "Documentation" in the "Help" menu, and of "Learn more" for an old server version. Default: your `websiteUrl`.                 |
| `reportIssueUrl`   | No       | The link of "Report issue" in the "Help" menu. Default: your `websiteUrl`.                                                                 |
| `updates`          | No       | Your update feed, as one [publish entry of electron-builder](https://www.electron.build/publish). Default: the app does not update itself. |
| `windowsPublisher` | No       | The subject name of your Windows certificate. Default: electron-builder reads it from the certificate.                                     |
| `appleTeamId`      | No       | Your Apple team ID, for a notarization with `FORCE_NOTARIZE=true`, `APPLEID` and `APPLEIDPASS`.                                            |
| `protocol`         | No       | The link type of your app, for example `acme-chat` for `acme-chat://` links. Default: your `packageName`, but not `rocketchat`.            |
| `rocketchatLinks`  | No       | `shared` or `always`. See [Links that open your app](#links-that-open-your-app). Default: `shared`.                                        |

All links must start with `https://`.

The `updates` entry must name your own feed. For the provider `github`, set
`owner` and `repo`. The build stops when the feed is the feed of Rocket.Chat.

Use a feed that needs no login, so do not use a private repository. The build
writes this entry into the app, so each user could read a token in it. The build
stops when it finds a token, a password, `requestHeaders` or an address with a
`?` part. Do not set `channel`, because your app reads only the `latest` files.

On Linux, only the AppImage updates itself. Give your users each new `deb`,
`rpm`, `snap` and `flatpak` package in another way.

## Links that open your app

Your app opens two types of links:

- **Your own links**, for example
  `acme-chat://room?host=chat.acme.example&path=channel/general`. Only your app
  opens them. Use them in your own pages and emails. They accept the same
  actions as [the Rocket.Chat links](feature-map.md#deep-links).
- **`rocketchat://` links.** Your server makes one to end a login in the
  browser, and products such as meeting invitations make them too. They do not
  know the name of your app.

A computer gives a link type to only one app. So `rocketchatLinks` decides what
occurs when the Rocket.Chat app, or another white-label app, is also installed:

| Value    | `rocketchat://` links                                                                                                                                         |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared` | The other app keeps them. Your app takes them only for a login in the browser, and gives them back after it. Without another app, your app opens all of them. |
| `always` | Your app takes them each time it starts. Use this when your users must open all links in your app.                                                            |

With each value, a login that starts in your app comes back to your app. The
exception is a Snap, a Flatpak or an AppImage on Linux, because these cannot take
links from another app. Use the `deb` or `rpm` package when users have both apps.

In your app, a click on a room or invite link of the open workspace stays in your
app. Another installed app does not get it.

### Set up your server

By default, the invite links and the message emails of your server go to
`https://go.rocket.chat`. That page opens `rocketchat://` links, so another app
can get them. To send them to your app, change `DeepLink_Url` in
**Workspace > Settings > General** of your server:

| `DeepLink_Url`                  | Result                                                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `https://go.acme.example`       | The best choice. Your own page opens your app. The links work in emails and in messages, and the page can help users who do not have the app.                |
| `acme-chat://chat.acme.example` | The links open your app directly. Some email apps remove links of this type, and the links do nothing on a computer or a phone without your app.             |
| The address of your workspace   | Do not use it. Your server has no page for these links. For invite links to your workspace, set **Accounts > Registration > Invite URL type** to **Direct**. |

With your own page, also set its host in `branding/electron-builder.json`. Then a
click on such a link in your app stays in your app:

```json
{ "extraMetadata": { "goUrlShortener": "go.acme.example" } }
```

Your own page must send each request to your app with the same path and the same
parameters. This is sufficient for `/invite` and `/room`:

```html
<script>
  location.replace(`acme-chat:/${location.pathname}${location.search}`);
</script>
```

The link that ends a login in the browser is always a `rocketchat://` link. No
setting of the server changes it, but it comes back to your app.

## Make a new brand

1. Install the dependencies with `yarn install`. On Windows, use Node.js 24. With
   Node.js 26, the browser that draws the images does not install completely.
   If you used Node.js 26 before, delete the folder `.cache\puppeteer` in your
   user folder first.
2. Run `yarn brand:init`. It creates `branding/` with example values.
3. Change the values in `branding/brand.json`.
4. Replace `icon.svg`, `tray.svg` and `logo.svg`.
5. Change or delete `servers.json` and `overridden-settings.json`.
6. Run `yarn brand:images`. It draws all icons and installer images.
7. Run `yarn brand:check`. It names each value that is missing or wrong, and
   lists the options that use their default.
8. Commit `branding/`. Make sure that `branding/generated/build` is in the
   commit, because some Git ignore lists hold the name `build`.
9. Run `yarn clean`. It deletes the files of an earlier build with another
   name.
10. Build the app with `yarn build-mac`, `yarn build-win` or
    `yarn build-linux`. The packages are in `dist/`. Run each command on its own
    system: macOS, Windows or Linux.
    On Linux, the `rpm` package needs `rpmbuild`, and the `flatpak` package needs
    `flatpak` and `flatpak-builder`. If you do not give your users one of these
    packages, leave it out. See
    [Change the package settings](#change-the-package-settings).
    With a `branding/` folder, these commands make a production build. Do not
    set `NODE_ENV=development` for them, because a development build keeps the
    user data in another folder.
11. Install the app and check it before you give it to users.

The build checks the folder first. When a value is missing or wrong, the build
stops and tells you what to change.

When you run electron-builder yourself, add
`--config build/electron-builder.config.js`. Without it, the package does not
use your brand, and the build stops.

## Update to a new release

1. Merge the tag of the new release into your branch.
2. Run `yarn install`, then `yarn clean`. An old file in `app/` would go into
   the package.
3. Run `yarn brand:check`. When the format of `brand.json` is new, it changes
   the file. It also lists the options that you do not set, with their default,
   so you see what is new.
4. If the check tells you to run `yarn brand:images`, run it, and then run the
   check again. This occurs when the release changes the images.
5. Commit `branding/` if it changed.
6. Build the app.
7. If you set `updates`, copy the new packages and the `latest*.yml` files from
   `dist/` to your feed.

To send users a new build between two releases, set your own version in
`branding/electron-builder.json`. Use three numbers, and make the version
higher than your last one. When you merge the next release, delete your version
only if the version of the release is higher. If it is not, set a higher version
again. An installed app does not take an update with the same version.

```json
{ "extraMetadata": { "version": "4.20.1" } }
```

## Keep an app that is already installed

If your users already have your app, keep these four values. With another
value, users can lose their data or get a second app.

| Value                  | Where                                                                            |
| ---------------------- | -------------------------------------------------------------------------------- |
| `productName`          | `branding/brand.json`                                                            |
| `packageName`          | `branding/brand.json`. It is the `name` in the `package.json` of your old build. |
| `appId`                | `branding/brand.json`                                                            |
| `linux.executableName` | `branding/electron-builder.json`                                                 |

The default of `linux.executableName` is your `packageName`. An older build
often has the name `rocketchat-desktop`. Then set it like this:

```json
{ "linux": { "executableName": "rocketchat-desktop" } }
```

Keep `chat.rocket` as the `appId` only if your users already have an app with
this ID.

An installed app reads updates from the feed address that it was built with. It
also accepts an update only from the same publisher. So, to update these apps:

- Put the first new build in the feed of the old app too, also when you set a
  new address in `updates`.
- Sign it with a certificate that has the same subject name on Windows, and with
  the same Apple team on macOS.

If you cannot do this, your users must install the new app by hand.

## Move an old fork into the folder

Before the `branding/` folder, a brand was a set of changes in our files. Do
these steps one time:

1. List your changes. Use the release that your branch contains:

   ```sh
   git diff --stat 4.20.0 your-branch
   ```

2. Start a new branch from the tag of the new release. Do not merge your old
   branch into it, because each of your old changes can give a conflict.
3. Make the folder as in [Make a new brand](#make-a-new-brand). Copy your values
   with the table below.
4. Add each change that is not in the table as a commit of its own. Such a change
   is code, and it can still give a conflict in a later release.
5. Check the four values in
   [Keep an app that is already installed](#keep-an-app-that-is-already-installed).
6. Set a version that is higher than the version of your last build.
7. Build the app. Install it over your old app on a test computer. Make sure that
   you see one app, and that it still has your workspaces.

| Your old change                                                                 | Now                                                                |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `package.json`: `productName`, `name`                                           | `productName`, `packageName`                                       |
| `package.json`: `author`, `copyright`, `homepage`                               | `companyName`, `companyEmail`, `websiteUrl`                        |
| `package.json`: `version`                                                       | `extraMetadata.version` in `branding/electron-builder.json`        |
| `electron-builder.json`: `appId`, `protocols`, `publish`, `publisherName`       | `appId`, `protocol`, `updates`, `windowsPublisher`                 |
| `electron-builder.json`: `artifactName`                                         | Nothing. The files use your `packageName`.                         |
| `electron-builder.json`: all other values                                       | `branding/electron-builder.json`, only the values that you changed |
| `src/urls.ts`                                                                   | `websiteUrl`, `workspaceUrl`, `documentationUrl`, `reportIssueUrl` |
| `build/icon.*`, `build/icons/` and the installer images                         | `icon.svg`                                                         |
| `src/ui/icons/AppIcon.tsx` and `src/public/images/tray/`                        | `tray.svg`                                                         |
| `src/ui/components/RocketChatLogo.tsx`                                          | `logo.svg`                                                         |
| `servers.json`, `overridden-settings.json`                                      | The same files in `branding/`                                      |
| The button to add a workspace, removed from the code                            | `"isAddNewServersEnabled": false` in `overridden-settings.json`    |
| `build/notarize.js`: the app ID and the Apple team                              | `appleTeamId`                                                      |
| Your name in `src/`, `build/`, `src/i18n/`, `yarn.lock` or `dev-app-update.yml` | Nothing. The build puts your name in all texts.                    |

If you have only PNG images, put each one in an SVG file. Use an icon of 1024 x 1024. The tray image needs a transparent background.

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <image width="1024" height="1024" href="data:image/png;base64,..." />
</svg>
```

If a token or a password is in a public fork, also in an old commit, replace it.
A new branch does not remove it.

## Change the package settings

`branding/electron-builder.json` holds your changes to the
[electron-builder configuration](https://www.electron.build/configuration). The
build merges three layers, and a later layer wins:

1. `electron-builder.json` of this repository.
2. The values of `branding/brand.json`.
3. `branding/electron-builder.json`.

An object merges key by key. Any other value, also a list, replaces the value
of the earlier layer. This example builds only two Linux packages:

```json
{ "linux": { "target": ["deb", "rpm"] } }
```

Do not name an image of this repository here, for example `build/icon.icns`. The
build uses the image of your brand without a setting.

Set the names and the update feed in `brand.json`. The build does not accept
another app name or package name in this file. It also does not accept a
`publish` value for one platform or one package type.

## Sign the app

The build does not use the certificates and the signing service of Rocket.Chat.
Use the standard variables of electron-builder:

- macOS: set `CSC_LINK` and `CSC_KEY_PASSWORD`. To notarize the app, also set
  `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID`. Leave
  `FORCE_NOTARIZE` unset, because it starts another notarization with other
  variables.
  The `pkg` installer needs a second certificate, "Developer ID Installer".
  Put it in the file of `CSC_LINK`, or set `CSC_INSTALLER_LINK` and
  `CSC_INSTALLER_KEY_PASSWORD`. Apple refuses a `pkg` without it, and the build
  stops. If you do not need the `pkg`, set `"mac": { "target": ["dmg", "zip"] }`
  in `branding/electron-builder.json`. Keep `zip`, because the updates use it.
- Windows: set `WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`. Without them, the app
  is not signed, although the log shows "signing with signtool.exe".

macOS installs an update only when the app is signed. Read
[code signing in electron-builder](https://www.electron.build/code-signing) for
the other options.

## The name "Rocket.Chat"

Your users do not see the name "Rocket.Chat" in the app. The build replaces it
in every text, error message, log line and file name. The app also replaces it
in the messages about old server versions, which come from Rocket.Chat.

The build stops when a packed file still shows the name, and lists the files.
This also finds the name in your own files, for example in `servers.json`.

These parts keep the name, and the app does not show them:

- The license file in the Windows installer and the licenses of the
  dependencies. The MIT license requires them.
- The names and descriptions of the dependencies inside `app.asar`.
- The names that the web client of your server uses, for example
  `RocketChatDesktop`.
- The address `releases.rocket.chat`. The app reads the supported server
  versions from it, so a network log shows it.

Your server draws the pages inside the app. Set its name and logo in the
administration of the server. The line "Powered by Rocket.Chat" also comes from
the server.

The link type `rocketchat` can still show in one place. When a user clicks such a
link to another workspace, the question about the external application names the
link.

These parts are off in your app:

- The checks for a new version in the app stores.
- The updates from pull requests in the "Experimental" settings.
- The web UI builds of Rocket.Chat in the "Appearance" settings.
- The guess of a `rocket.chat` address when a user adds a server by one word.
- The packages for the Mac App Store and the Microsoft Store.

Error reports go nowhere by default. To get them, set `BUGSNAG_API_KEY` to your
own key when you run the build. Without the key, the setting "Report errors"
has no effect.

## Limits

- On Windows, some names give another folder. When `productName` has a
  character other than a basic Latin letter, a digit, a space or one of
  `-_+.`, the app installs into a folder with the name in `packageName`.
- `yarn start` shows only a part of your brand. It uses your texts, links and
  tray icon. It does not use your app icon, your `servers.json` or your
  `overridden-settings.json`. Test a packaged app.
- `yarn start` reads the update feed of Rocket.Chat from `dev-app-update.yml`.
  Do not install an update that it offers.
- The GitHub workflows of this repository do not build a brand. Use your own
  build system.
