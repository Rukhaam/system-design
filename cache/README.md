# Token Cache Lab

Run these commands from `cache/` with Docker Desktop and Node.js available.

```sh
docker compose up -d --wait
npm ci
npm start
```

Open [http://127.0.0.1:3001](http://127.0.0.1:3001) and sign in as `demo` with password `cache-demo`. The app creates the PostgreSQL user record on startup and stores its password as a salted hash.

1. On a cold sign-in, Redis misses. PostgreSQL issues a token with a 60-second lifetime and the app writes it to Redis in the background.
2. Sign out and back in before the countdown ends. A Redis hit returns the same token and original expiry. Logout ends the browser session.
3. If Redis misses, is unavailable, or takes longer than 50 ms to reply, PostgreSQL serves the sign-in. After a token expires, PostgreSQL can issue a new one immediately. The app starts writing that replacement to Redis on sign-ins from 30 seconds after the previous expiry.

The timing cards show the latest successful token read from each store. The sign-in history also shows Redis misses, timeouts, and unavailability. Timings measure the server-side Redis `GET` and PostgreSQL token `SELECT` in milliseconds. Credential verification, token generation, and cache writes happen outside those measurements. Login checks the password in PostgreSQL on every attempt.

Use **Run benchmark** to compare identical 64 KiB, 1 MiB, 4 MiB, and 8 MiB payloads. The app checks that both stores return the same text, then performs 20 warm reads per store at each size and reports median and 95th-percentile times. These server-side timings include transfer and driver decoding. Fixture creation, cache writes, and browser rendering happen outside the measured reads.

PostgreSQL uses localhost port `5433`, Redis uses `6380`, and the web app uses `3001`. Set `DATABASE_URL`, `REDIS_URL`, or `PORT` to override the app defaults. Run `docker compose down` from this folder to stop the containers.
