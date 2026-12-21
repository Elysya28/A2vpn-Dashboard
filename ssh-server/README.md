# a2vpn-ssh — Go SSH / SSH-WS sidecar service

One binary, three SSH listeners, plus a loopback-only internal API.
It serves SSH accounts for the A2vpn panel; it is not
an Xray inbound.

## What it does

- Reads the A2vpn panel database **read-only** (`users` + `proxies` tables).
- Authenticates users against the bcrypt hash in the `proxies` row of
  type `SSH` (SQLAlchemy stores the enum member name; `ssh` also matches):
  settings JSON `{"password": "$2b$12$...", "max_ip": 2}`.
  Plaintext passwords are never stored or logged.
- Rejects login when status != `active` (including `on_hold`, `disabled`,
  `limited`, `expired`), when `expire` has passed, when
  `used_traffic >= data_limit`, or when the user has no SSH proxy row /
  no password hash.
- Allows **only** `direct-tcpip` channels (tunneling). `session`/`exec`/
  `pty`/`tcpip-forward`/`direct-streamlocal` are rejected — no shell,
  no SFTP, no remote port-forward.
- Counts bytes per user (atomic) and enforces `max_ip` by closing the
  oldest session when the limit is exceeded.
- Rate-limits failed auth attempts per source IP: 5 failures in a minute
  blocks that IP for 1 minute (`MaxAuthTries: 3` per connection as well).
- Host key Ed25519 is generated once on first start and persisted
  (`SSH_HOST_KEY_PATH`); it is never regenerated.

## Listeners

| Listener | Default | Protocol |
|---|---|---|
| WS | `127.0.0.1:8880` | HTTP upgrade → raw SSH (fake WebSocket handshake, 101, then raw SSH — not RFC 6455 frames; also accepts HTTP Custom / DarkTunnel injector payloads, see `ws.go`) |
| TLS | `0.0.0.0:444` | TLS terminated in Go → raw SSH |
| Raw | `0.0.0.0:143` | Raw SSH direct |

## Internal API (loopback only, `127.0.0.1:8881`)

Every call needs header `X-SSH-Service-Secret` (constant-time compare).
The service refuses to start if the secret is empty.

- `GET /stats` → `{"username": delta_bytes, ...}`; counters are atomically
  swapped to 0 on read (panel job `record_ssh_usages` pulls every 30s
  by default and folds into `users.used_traffic`).
- `GET /status` → listener, uptime, live sessions, auth blocks, and banner
  status for the panel's SSH Server page. It does not reset byte counters.
- `PUT /banner` with `{"banner":"..."}` → atomically replaces the pre-auth
  banner file; new connections use it immediately.
- `POST /kick?username=<username>` → closes all sessions of that user.
- `GET /health` → `{"status": "ok"}`.

## Configuration (env)

```text
SSH_WS_LISTEN=127.0.0.1:8880
SSH_TLS_LISTEN=0.0.0.0:444
SSH_RAW_LISTEN=0.0.0.0:143
SSH_INTERNAL_API=127.0.0.1:8881
SSH_DB_PATH=/var/lib/a2vpn/db.sqlite3   # or SQLALCHEMY_DATABASE_URL
SSH_SERVICE_SECRET=<random 32+ chars, REQUIRED>
SSH_HOST_KEY_PATH=/var/lib/a2vpn/ssh/ssh_host_ed25519_key
SSH_BANNER_FILE=/var/lib/a2vpn/ssh/banner.txt
SSH_TLS_CERTFILE=/var/lib/a2vpn/certs/fullchain.pem
SSH_TLS_KEYFILE=/var/lib/a2vpn/certs/privkey.pem
```

Set a listener env var to empty to disable that listener. `SSH_DB_PATH`
also accepts a MySQL DSN (`mysql://user:pass@tcp(host:3306)/db` or a bare
`user:pass@tcp(...)/db` DSN). A PostgreSQL DSN is **rejected at start**
with a clear message — no pgx driver is compiled in yet.

The panel side reads the same two settings from its own env:
`SSH_SERVICE_API_URL` (default `http://127.0.0.1:8881`) and
`SSH_SERVICE_SECRET` (must match; empty disables panel → service calls).

## Build & run

```bash
go vet ./...
go build -o /tmp/a2vpn-ssh .
go test ./...

# run (example, staging)
SSH_SERVICE_SECRET="$(openssl rand -hex 24)" \
SSH_DB_PATH=/var/lib/a2vpn/db.sqlite3 \
SSH_TLS_CERTFILE=/var/lib/a2vpn/certs/fullchain.pem \
SSH_TLS_KEYFILE=/var/lib/a2vpn/certs/privkey.pem \
/tmp/a2vpn-ssh
```

## Assumptions / integration notes

- The SSH proxy row shape is `{"password": "<bcrypt hash>", "max_ip": 2}`;
  `max_ip` missing or < 1 is treated as 1. No SSH row = SSH disabled
  for that user. The panel hashes new passwords with bcrypt (rounds=12)
  before storing; it never stores plaintext.
- `users.expire` is an INTEGER Unix timestamp in A2vpn (string /
  DateTime values are also accepted; naive values are read as UTC).
- Quota is checked at login only. Mid-session quota exhaustion is the
  panel's job: its review job flips status to `limited`/`expired` and
  the panel calls `/kick`.
- No allowlist/denylist on `direct-tcpip` targets by default (a
  deployment decision, not a code default). If the operator wants to
  block RFC1918/loopback targets, that belongs in `handleDirectTCPIP`.
- `/stats` deltas are lost if the panel fails to write them to the DB
  after fetching — accepted trade-off, same as Xray node stats.

## Troubleshooting

- `SSH_DEBUG_ACCOUNTING=1` enables per-chunk accounting logs plus
  channel/direct-tcpip debug lines (log spam — staging only, never
  production).
- Refusal to start without `SSH_SERVICE_SECRET`, with a PostgreSQL DSN,
  or with a non-loopback `SSH_INTERNAL_API` is deliberate fail-closed
  behaviour; read the error message, it names the fix.
