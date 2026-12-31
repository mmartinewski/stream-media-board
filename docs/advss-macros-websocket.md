# Advanced Scene Switcher (macros via WebSocket)

Stream Media Board exposes a plain WebSocket endpoint so OBS Advanced Scene Switcher can connect as a client and receive trigger messages from the Macros panel (or `curl`).

## Endpoint

| Item | Value |
| --- | --- |
| WebSocket URL (machine A) | `ws://127.0.0.1:3847/ws/advss` |
| Status | `GET /api/advss/status` (admin session) |
| Send message | `POST /api/advss/send` with JSON `{ "message": "..." }` (admin session + CSRF) |
| UI | `/macros` in the dashboard |

If the backend port in `config.json` is not `3847`, use that port instead. The WebSocket `/ws/advss` remains public for OBS AdvSS but validates `Host` and should only be reachable via the LAN firewall / HTTPS proxy ([security.md](./security.md)).

## AdvSS connection

1. Open **Tools → Advanced Scene Switcher → Websocket Connections**.
2. Add a connection:
   - **Name:** `Stream Media Board`
   - **Address:** `ws://127.0.0.1:3847/ws/advss`
   - **Port:** `3847` (if asked separately)
   - **Is using OBS protocol?** **No** (plain text messages)
3. Use **Test connection** if available; you should see a client on `GET /api/advss/status` (`connected_clients` ≥ 1).

OBS on another PC on the LAN: use the local HTTPS proxy, e.g. `wss://smb.home:8443/ws/advss` (configure `SMB_ALLOWED_HOSTS` and the Caddy proxy as documented in [security.md](./security.md); do not connect directly to port 3847).

## Macro trigger

1. Create/edit a macro.
2. Condition: **Websocket** → message received from **Stream Media Board**.
3. Message text: exact string the panel will send, e.g. `ja-vai-comecar`.
4. Actions: whatever you need (switch scene, etc.).

Use one AdvSS connection for all macros; differentiate by message text.

## Smoke test

With Stream Media Board running, sign in to the admin UI and trigger the macro from the Macros page; the UI sends the admin session cookie and CSRF token automatically. `GET /api/advss/status` and `POST /api/advss/send` return `401` without an admin session (see [security.md](./security.md)).

Expected JSON from send:

```json
{ "status": "ok", "message": "ja-vai-comecar", "sent": 1, "connected_clients": 1 }
```

If `sent` is `0`, AdvSS is not connected (check URL, port, and **OBS protocol = No**).
