# Relay — Redis Pub/Sub chat

Three independent Node.js processes serve one live chat room. Each browser opens a WebSocket to the server that served its page. Each server knows only its own sockets.

## Run locally

Use Node.js 22 or newer and start Docker Desktop. From the repository root in PowerShell, run

```powershell
Set-Location pub-sub
npm.cmd ci
npm.cmd run redis:up
npm.cmd start
```

Open [3001](http://127.0.0.1:3001), [3002](http://127.0.0.1:3002) and [3003](http://127.0.0.1:3003) in separate tabs. Send a message from 3001. Every tab should show it once with the label `via :3001`. Reply from 3002 to see the source port change.

## Follow a message

1. `start.js` forks one copy of `server.js` per port.
2. `index.html` sends the display name and text to its local server over WebSocket.
3. The server validates the input, adds its port and timestamp, and publishes the JSON to `lab:chat`.
4. Redis sends the event to all three subscribers. Each server uses a dedicated subscriber connection so its publisher can continue running commands independently.
5. Each subscriber forwards the event to its local browsers. The sender sees the same event through Redis, so no extra local echo is needed.

Watch raw events in a second terminal inside `pub-sub` with `docker compose exec redis redis-cli SUBSCRIBE lab:chat`. Press Ctrl+C to stop watching.

## Configuration and tests

Set environment variables before starting the servers. For example, run `$env:PORTS = "4001,4002"` followed by `npm.cmd start`. To run a single server, use `node server.js 4001`.

| Variable | Default | Purpose |
| --- | --- | --- |
| PORTS | 3001,3002,3003 | Local HTTP and WebSocket ports |
| REDIS_URL | redis://127.0.0.1:6379 | Shared Redis broker |
| CHAT_CHANNEL | lab:chat | Shared room |

With Redis running, use `npm.cmd test` to check two-way delivery and input validation on temporary ports and a separate channel.

Press Ctrl+C in the launcher terminal to stop the chat servers. Run `npm.cmd run redis:down` to stop the Docker service.

This local demo has no authentication or persistent history. Redis Pub/Sub delivers live events only. Refreshing clears the page, and disconnected clients miss messages.
