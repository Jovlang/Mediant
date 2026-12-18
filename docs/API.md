# Server API

In server mode, Mediant exposes the following endpoints on top of the static UI.

| Method | Path | Single-file target | Directory target |
| ------ | ---- | ------------------ | ---------------- |
| `GET` | `/api/source` | Returns `{ content, version }` | Returns `{ files: [{ path, content, version }], inbox }` |
| `PUT` | `/api/source` | Saves `{ content, version }` | Saves one file using `{ path, content, version }` |
| `POST` | `/api/refile` | Moves a subtree from the sibling Inbox | Moves a subtree between loaded files |
| `GET` | `/api/events` | Streams source changes | Streams changes to files and directory membership |

In directory mode, `path` is the top-level filename and the legacy `inbox` field names the default filing destination `"Mediant.org"`. New captures default to `inbox.org`. A client can create a missing `Mediant.org` or `inbox.org` with an empty version. In both modes, `version` is the lowercase hexadecimal SHA-256 digest of the file’s exact bytes, including any UTF-8 BOM and original line endings. An empty file has the SHA-256 digest of zero bytes. The empty string denotes a missing file. Send back the version from the last GET or successful PUT for that filename.

The server checks the current bytes on disk before saving. It stages changes beside the destination and atomically replaces the file, preserving its permission bits. This requires write access to the containing directory. An explicitly selected symlink keeps pointing to its target. Directory mode skips symlinks. Saving unchanged content leaves the file in place.

## Filing a subtree

For moves within one file the browser uses a single versioned PUT. For a move between files, POST to `/api/refile` with `sourcePath` (defaults to `inbox.org`), `path` (destination), `line` (source heading), `action` such as `{"kind":"move","parent":null}` and both versions (`sourceVersion` and destination `version`). A parent is either a one-based heading line or `null` for the root. The legacy response fields `inboxVersion` and `inbox` refer to the source version and remaining text. The response includes the updated source and destination texts and versions. Check [interrupted moves](BROWSER.md#interrupted-moves) before retrying a partial write.

## Read and save a file

`GET /api/source` returns HTTP 200 with UTF-8 JSON and `Cache-Control: no-store`. Directory results contain regular files with a lowercase `.org` suffix, sorted by filename. The default filing destination is present even when the file is absent from `files`.

Send the complete UTF-8 document as the JSON string `content` in `PUT /api/source`. The server writes the supplied text without parsing Org. For example, to append a heading to an existing file in directory mode from the same origin:

```js
const response = await fetch("/api/source")
if (!response.ok) throw new Error(await response.text())
const { files } = await response.json()
const file = files.find(f => f.path === "work.org")
if (!file) throw new Error("Missing work.org")

const save = await fetch("/api/source", {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ ...file, content: file.content + "\n* TODO Review notes\n" })
})
if (!save.ok) throw new Error(await save.text())
const { version, combined } = await save.json()
```

To create the Inbox in either mode, send `{"path":"inbox.org","content":"* Idea\n","version":""}`. In single-file mode GET includes an optional `inboxSource` with its own content and version. Omit `path` to save the selected file. The CLI creates a missing single-file target on startup.

| Status | Response and client action |
| --- | --- |
| 200 PUT | JSON `{ version, combined }`. Keep the returned version for the next save to that file. Both values are strings. |
| 400 PUT | Plain text. Check JSON syntax, string fields and the directory filename. Paths must be basenames ending in `.org` without NUL characters. |
| 404 PUT | `source file not found`. Only `Mediant.org` and `inbox.org` can be created in directory mode. Version comparison happens first. |
| 409 PUT | JSON `{ version }` with the current disk version. Fetch the latest snapshot and reconcile edits before retrying. |
| 500 GET or PUT | Plain text beginning with `read failed:` or `write failed:`. Check filesystem access. |

The browser queues writes per filename. On conflict it discards stale queued saves for the affected file and refreshes from disk. Other files retain their independent queues.

## Watch for changes

`GET /api/events` opens a `text/event-stream`. The server immediately sends the current token, then sends new tokens when content or directory membership changes. A message ends with a blank line, for example `data: 42\n\n`. The server sends a `: ping` comment every 30 seconds.

The token increases within one server process and matches the meaning of `combined` in PUT responses. Re-read the snapshot on connection, reconnection and change notifications. Compare versions per filename and check for additions and removals. Filesystem notifications are debounced for 100 ms. Metadata changes and byte-identical replacements leave the token unchanged.

The CLI listens on `127.0.0.1` without built-in authentication. See [server setup](../README.md#server-mode).

## Web Push

When configured, `GET /api/source` includes the base64url VAPID public key in the `Mediant-Push-Key` response header. The source JSON and versions are unchanged.

Send same-origin requests to `/api/push` with `Content-Type: application/json`. A successful update returns 204. Invalid subscriptions return 400. The server rejects cross-site browser requests and other content types with 403.

- `PUT` registers or refreshes a device. Send the browser subscription JSON with `endpoint`, `keys.p256dh`, `keys.auth` and a localized `body` template containing `{time}`. Supported HTTPS providers include Apple, FCM, Mozilla and Windows.
- `DELETE` removes the subscription by `endpoint`. Also unsubscribe through the browser’s Push API.

To test delivery, send the browser subscription JSON to `POST /api/push/test` with the same content type. The server matches the endpoint and auth key against a registered subscription and sends a fixed message immediately. A 204 means provider acceptance, 410 indicates a missing or expired subscription, and 502 indicates delivery failure. Tests leave the reminder schedule and delivery receipts unchanged.

Treat endpoints and subscription keys as private. No subscription list is exposed.

The CLI rejects unlisted Host headers and any supplied Origin outside HTTP or HTTPS on the same host and port (403). See [server setup](../README.md#server-mode) for MEDIANT_ALLOWED_HOSTS. Source PUT requires application/json (415 otherwise), optionally with charset parameters.
