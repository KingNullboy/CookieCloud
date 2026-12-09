# Cookie Cloud

**Automatic, self-hosted cloud save synchronization for Cookie Clicker.**

Cookie Cloud is a Cookie Clicker mod by [KingNullboy](https://github.com/KingNullboy) that automatically synchronizes your game saves with a [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) server using your NullWeb account (or your own self-hosted [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) instance).

Cookie Cloud is not tied to a single instance. Anyone can host their own [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) server and use it to back up and synchronize their Cookie Clicker progress.

## Features

- **Automatic synchronization** — Automatically uploads your game save when Cookie Clicker saves.
- **Cloud save loading** — Loads your existing cloud save when the game starts.
- **Automatic initial setup** — Creates a cloud save from your local game if one doesn't exist.
- **Debounced uploads** — Waits two seconds after a save before uploading, reducing unnecessary requests.
- **Revision tracking** — Tracks cloud save revisions to detect conflicting changes.
- **Conflict resolution** — Lets you choose whether to overwrite a newer cloud save or load it.
- **Built-in login interface** — Sign in directly inside Cookie Clicker's Options menu (Steam mod) or login modal (Web/userscript).
- **Self-hosted servers** — Connect to any [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) instance.
- **Steam achievements** — Compatible with Steam achievements.

## Requirements

- Cookie Clicker version 2.052 / 2.053 or compatible.
- A running [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) server (such as `https://api.nullweb.org`).
- A user account on that server.

## Installation & Setup

### Steam Workshop / Mod Manager
1. Install Cookie Cloud through Cookie Clicker's mod manager or Workshop.
2. Start Cookie Clicker and open **Options** (`Prefs`).
3. Scroll down to the **Cookie Cloud** section.
4. Enter your **Username** and **Password** (and server URL if using a custom [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) instance) and click **Login**.
5. Cookie Cloud will authenticate, fetch or initialize your cloud save, and begin synchronizing automatically.

### Web / Userscript
1. Load the Cookie Cloud script in your browser console or userscript manager while running Cookie Clicker.
2. If you are not already signed in, enter your **Username** and **Password** in the Cookie Cloud login dialog.
3. Cookie Cloud will verify your session and synchronize your save.

Your active username (and optional custom server URL) are stored in `localStorage`:

- `CookieCloudUsername`
- `CookieCloudServer` *(optional custom [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) base URL)*

Authentication is handled via an `HttpOnly` session cookie sent automatically with `credentials: 'include'`.

## Self-Hosting

Cookie Cloud uses [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) as its backend.

Server administrators can deploy their own [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) instance backed by PostgreSQL to keep their saves completely independent. See the [NullAPIs-Rust](https://github.com/KingNullboy/NullAPIs-Rust) repository for setup and database configuration.

## How It Works

Cookie Cloud hooks into Cookie Clicker's `Game.WriteSave` and `Game.LoadSave` functions.

When the game saves, Cookie Cloud captures the current save data and schedules an upload. Uploads are delayed by two seconds to avoid sending unnecessary requests during frequent autosaves.

When Cookie Clicker starts (or right after logging in), Cookie Cloud checks [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) for an existing cloud save:

- If a cloud save exists, it downloads and loads it.
- If no cloud save exists, it uploads the current local save as revision `1`.

Cloud saves use revision tracking (`expectedRevision`) to prevent accidental overwrites when multiple game instances have different versions of the save.

### Conflict Resolution

If a save upload encounters a revision conflict (`409 Conflict`), Cookie Cloud retrieves the latest cloud save and prompts you to choose how to proceed:

- **Overwrite Cloud:** Overwrite the cloud save with your local save.
- **Load Cloud:** Discard pending local snapshots and load the newer cloud save.

## API

Cookie Cloud is built specifically for [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) (using its `/auth/*` and `/cookie/*` routes, `HttpOnly` session cookies, SHA-256 save hashing, and Zstandard compression). See the [NullAPIs-Rust](https://github.com/KingNullboy/NullAPIs-Rust) repository for endpoint and schema details.

## Configuration

Your cached session username is stored locally with `localStorage.getItem('CookieCloudUsername')`.

If using a custom [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) URL, it is stored locally via `localStorage.getItem('CookieCloudServer')`.

To switch accounts, click **Logout** in **Options → Cookie Cloud** (or call `CookieCloud.logout()` in the browser console) and log in again.

## Troubleshooting

**Cookie Cloud cannot log in**

- Verify that your username and password are correct.
- Ensure your [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) server URL is reachable and uses `https://`.
- If running on Steam, verify the server's `Set-Cookie` header includes `SameSite=None; Secure` and that CORS allows credentials for your origin.
- Open the developer console (`Ctrl+Shift+I` / `F12`) and check for `[Cookie Cloud]` logs.

**Startup synchronization failed**

- Check the console for the underlying [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) error message.
- Verify that your [NullAPIs](https://github.com/KingNullboy/NullAPIs-Rust) instance is running and reachable.
- If your session expired (`401`), log in again through **Options → Cookie Cloud**.

**Upload failed**

- Check your internet connection and confirm you are still logged in.
- If a revision conflict occurs, choose either **Overwrite Cloud** or **Load Cloud** in the conflict dialog.

## Project Information

| Property | Value |
|---|---|
| Name | Cookie Cloud |
| Author | KingNullboy |
| Mod ID | `KingNullboy Cookie Cloud` |
| Mod Version | 3 |
| Supported Game Version | 2.052 / 2.053 |
| Dependencies | None |
| Steam Achievements | Allowed |

## License

See the repository's license file for licensing information.

---

Made by [KingNullboy](https://github.com/KingNullboy).