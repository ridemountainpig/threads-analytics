# Threads Analytics macOS Installation Guide

[繁體中文](./install-macos-zh.md) | English | [日本語](./install-macos-ja.md)

[Back to the desktop README](../README.md)

Threads Analytics Desktop stores your Threads data on your Mac. You do not need to install Node.js, pnpm, or PostgreSQL.

## Requirements

- macOS 11 or later
- A Mac with Apple silicon (M1 or later)
- A Threads access token for connecting your account

An Intel Mac (x86_64) build is not currently available.

## Download and install

1. Open [Threads Analytics Releases](https://github.com/ridemountainpig/threads-analytics/releases) and pick the newest release. Previews are marked **Pre-release** and do not appear under **Latest**.
2. Under **Assets**, download the DMG whose name ends in `macos-arm64.dmg`, such as `Threads-Analytics-<version>-macos-arm64.dmg`.
3. Double-click the DMG. A window opens with **Threads Analytics** and a shortcut to your **Applications** folder.
4. Drag **Threads Analytics** onto **Applications**.
5. Open **Threads Analytics** from Applications, then eject the **Threads Analytics** disk in Finder's sidebar.

Releases up to 1.1.0 ship only a ZIP (`…-macos-arm64.zip`): open it in Finder and drag the extracted **Threads Analytics** into Applications. Newer releases ship the ZIP too, because installed apps update from it; you don't need it to install.

Only download the app from this project's GitHub Releases.

## First-time setup

The desktop app does not require a sign-in password. After opening the app:

1. Select **Settings** in the sidebar.
2. Select **Add Threads account**.
3. Paste your Threads access token.
4. Wait for the first sync to finish. The time required depends on the number of posts in your account.

If you do not have an access token yet, see [How to generate a Threads access token](../../public/token-generate-step/README.md).

## Opening the app for the first time

Releases are signed with a Developer ID and notarized by Apple. The first time you open a newly downloaded version, macOS asks you to confirm opening an app downloaded from the internet. Select **Open**.

If macOS instead says it cannot verify that Threads Analytics is free of malware, that copy comes from a release published before notarization or not from this project's GitHub Releases. Move it to the Trash and download the newest release from GitHub Releases. If the warning persists, report the macOS version and a screenshot of the error on that Release or in GitHub Issues. Do not run terminal commands from an unknown source to disable Gatekeeper.

<a id="updating"></a>

## Update the app

The desktop app checks GitHub Releases for newer versions and shows a notice at the top of the dashboard when one is available. Releases still marked **Pre-release** are not offered. You can also see the installed version and update status under **Settings** → **About**.

To update, select **Install** in the update notice or under **Settings** → **About**, or choose **Threads Analytics** → **Check for Updates…** in the menu bar, then select **Install Update**. The app downloads the new version, checks that it is signed by this project, replaces itself, and reopens. The app must be able to replace itself, so keep it in a folder you can write to, such as Applications.

If the update cannot finish, or the notice offers **Download** instead of **Install** (versions without in-app updates, such as the 0.1.0 betas), update the app by hand:

1. Select **Download** in the update notice or under **Settings** → **About**. Your browser downloads the newest version's DMG (a ZIP for 1.1.0 and earlier). You can also download it from [GitHub Releases](https://github.com/ridemountainpig/threads-analytics/releases).
2. Quit Threads Analytics.
3. Open the DMG, drag the new version onto **Applications**, and choose to replace the existing app.

Updating the app does not delete previously synced data.

## Data location and uninstalling

The desktop database and encryption key are stored in:

```text
~/Library/Application Support/Threads Analytics/
```

To uninstall the app, quit Threads Analytics and move it from Applications to the Trash.

To also permanently delete account settings and all synced data, open Finder, choose **Go** → **Go to Folder**, enter the path above, and move the `Threads Analytics` folder to the Trash. This cannot be undone.

## Troubleshooting

### There is no macOS DMG to download

That release may not include a desktop build, or it may predate the DMG (1.1.0 and earlier), in which case download its `macos-arm64.zip`. Check the Release Assets, and do not download the automatically generated `Source code` ZIP.

### Can I use an Intel Mac?

Not currently. The macOS Release supports Apple silicon only.

### Do I need to sync again after updating?

Usually not. Desktop data is stored separately from the app, so replacing the app in Applications does not remove the local database.
