# Installation

## Requirements

Node.js 22.13 or later, which includes the SQLite module the server uses. There are no npm packages to install and there is
no build step.

## Running

```
npm start
```

The server prints its address. On first start it creates `data/raumschach.sqlite`. To change settings, see
[Configuration](configuration.md). To keep them somewhere else:

```
npm start -- --config /etc/raumschach/server.json
```

Run it as a service with whatever your system provides. For systemd:

```ini
[Service]
WorkingDirectory=/opt/raumschach
ExecStart=/usr/bin/npm start
Restart=on-failure
User=raumschach

[Install]
WantedBy=multi-user.target
```

Run **one** server process per database. Live updates and move ordering are handled in memory, so several processes sharing
a database would not see each other's moves as they happen.

## HTTPS and reverse proxies

For anything other than local use, provide HTTPS: player keys are sent with each request, and browsers only allow
installation and notifications on secure addresses. The server can do this itself, or a proxy in front of it can.

### Directly

Name the certificate files in `config/server.json`. The server then speaks HTTPS only, on the configured `port`:

```json
{
  "port": 443,
  "https": {
    "key": "/etc/letsencrypt/live/chess.example.com/privkey.pem",
    "cert": "/etc/letsencrypt/live/chess.example.com/fullchain.pem"
  }
}
```

`cert` should hold the whole chain. See [Configuration](configuration.md#https) for the other settings. Certificates are read
at start, so restart the server after renewing one.

### Behind a proxy

Leave `https` empty. The proxy must pass on WebSocket upgrades. For nginx at the root of a domain:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

### In a subdirectory

All of the client's addresses are relative, so either arrangement works:

- **The proxy keeps the path.** Set `"basePath": "/chess"` and use `location /chess/ { proxy_pass http://127.0.0.1:8080; … }`.
- **The proxy removes the path.** Leave `basePath` as `/` and use `location /chess/ { proxy_pass http://127.0.0.1:8080/; … }`,
  with a trailing slash on both. The proxy then has to redirect `/chess` to `/chess/`.

The server does not limit request rates. If it is open to the public, add a limit in the proxy.

## Backups

All state is in the SQLite database. Copy it safely while the server runs with:

```
sqlite3 data/raumschach.sqlite ".backup backup.sqlite"
```

It holds the key pair used for notifications, so restrict access to it. It does not hold players' secret keys.

## Updating

Replace the files and restart. Your own files in `config`, and `data`, are not part of the project and stay as they are. Schema changes are applied at start. To apply them yourself, set
`storage.migrateOnStart` to `false` and run `npm run migrate` before starting; the server refuses to start on an outdated
schema.
