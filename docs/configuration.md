# Configuration

```
config/
  default/              Part of the project. Do not edit; updates replace it.
    server.json
    variants/standard.json
  server.json           Your settings (optional)
  variants/*.json       Your rule sets (optional)
```

Git ignores everything in `config` except `default`. A file of yours is merged over the default of the same name, so it only
needs the values that differ:

```json
{ "port": 3000, "push": { "contact": "mailto:chess@example.com" } }
```

Objects are merged, anything else (including lists) is replaced, and `null` removes a setting. [Variants](variants.md) work
the same way. Restart the server after a change.

To keep your files elsewhere, start with `--config /path/to/server.json`. Variants are then read from the `variants` directory
beside it. The defaults still apply.

File paths are relative to the directory of the file they are written in.

| Setting | Default | Meaning |
| --- | --- | --- |
| `host` | `"0.0.0.0"` | Address to listen on. Use `"127.0.0.1"` behind a proxy on the same machine. |
| `port` | `8080` | Port to listen on. |
| `basePath` | `"/"` | URL path the app is served under. See [Installation](installation.md#in-a-subdirectory). |
| `https` | empty | Certificate files. The server uses [HTTPS](#https) if this has any content. |
| `variantsDirectory` | `"variants"` | Directory of your own [variant](variants.md) files. |
| `defaultVariant` | `"standard"` | ID of the variant listed first. The others follow in file name order. |
| `storage.driver` | `"sqlite"` | Storage driver name, or a path to a [custom one](storage.md#writing-a-driver). |
| `storage.file` | `data/raumschach.sqlite` in the project | SQLite database file. |
| `storage.migrateOnStart` | `true` | Update the schema when the server starts. |
| `timeControls` | nine presets | Options offered for new games. "No time limit" is always offered. |
| `push.enabled` | `true` | Allow notifications while the app is closed. |
| `push.contact` | example address | `mailto:` or `https:` address that push services can use to reach you. **Change this.** |
| `push.allowedHosts` | major browsers | Push services the server may send to. `*.` matches subdomains. |

Each time control has a `name` and either `initial` with an optional `increment`, or `perMove`, all in seconds:

```json
[
  { "name": "15 minutes", "initial": 900 },
  { "name": "15 minutes + 10 seconds a move", "initial": 900, "increment": 10 },
  { "name": "2 days for each move", "perMove": 172800 }
]
```

Games keep the time control and rules they started with when the configuration changes.

## HTTPS

Give `key` and `cert`, or `pfx`. Each is a file path.

| Setting | Meaning |
| --- | --- |
| `key` | Private key, in PEM format. |
| `cert` | Certificate followed by any intermediate certificates, in PEM format. |
| `pfx` | Key and certificates in one PKCS #12 file, instead of `key` and `cert`. |
| `passphrase` | Passphrase of the key or PKCS #12 file, if it has one. |
| `ca` | Certificate authority file or list of files, if they are not included in `cert`. |
| `minVersion` | Oldest protocol to accept. Node's default is `"TLSv1.2"`. |

The server does not start if a file cannot be read or used. It listens on one port only and does not redirect HTTP to HTTPS.
