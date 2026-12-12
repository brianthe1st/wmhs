# Deploying WMHS Portal v2 (Render + Neon PostgreSQL)

## 1. Before the first deploy (10 minutes)

| Do this | Why |
|---|---|
| Provision a **Neon PostgreSQL** project and copy its **pooled** connection string (`-pooler` hostname, with `?sslmode=verify-full` or `?sslmode=require`). | Render connects to Neon over TLS using `DATABASE_URL`. |
| Set **`DATABASE_URL`** and **`DB_SSL=strict`** in the Render service's **Environment** tab (never commit `.env` or `.env.production`, and never expose `DATABASE_URL` to `frontend/`). | Keeps database credentials in Render environment variables and enforces TLS certificate verification. |
| Set **`JWT_SECRET`** to 48+ random characters (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`). `render.yaml` generates one automatically. | The server refuses to start without a strong secret. |
| Set **`ADMIN_EMAIL`** (and optionally **`ADMIN_PASSWORD`**) in the Render dashboard. | Used once on an empty database to create the first admin. Leave `ADMIN_PASSWORD` empty to generate a random one-time password printed once in the logs. The admin must change it at first sign-in. |
| Choose file storage: **Cloudinary** (`STORAGE_MODE=cloudinary` + `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) **or** a Render **persistent disk** (`STORAGE_MODE=local`, `UPLOAD_DIR=/var/data/uploads`). | On Render, the container's own disk is wiped at every deploy – uploaded work would vanish without Cloudinary or a mounted disk. |
| Use a Neon plan with sufficient compute/history retention and automated backups. | Free/ephemeral tiers have tight limits; a school's grades need reliable uptime and backups. |
| Rotate any credentials that were ever committed (the old `issues` file held real DB and Cloudinary secrets; it has been removed from this zip, but the secrets must be rotated at their source). | They are in your git history. |

## 2. Render setup (`render.yaml` or manual Web Service)

1. Connect the repository to Render (`render.yaml` configures a Node web service with `buildCommand: CI=false npm run build`, `startCommand: npm start`, and `healthCheckPath: /api/health`).
2. In Render **Environment Variables**, set:
   - `NODE_ENV=production`
   - `DATABASE_URL=<your Neon pooled connection string>`
   - `DB_SSL=strict`
   - `DB_POOL_MAX=20`
   - `DB_CONNECT_TIMEOUT_MS=10000` (allows headroom for Neon compute wakeups)
   - `JWT_SECRET=<generated 48+ char secret>`
   - `TRUST_PROXY=1`
   - `STORAGE_MODE=cloudinary` (plus `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`) — or `STORAGE_MODE=local` with `UPLOAD_DIR=/var/data/uploads` on a mounted Render Disk.
3. Keep local development `.env` / `backend/.env` (`DB_HOST=localhost`, `DB_SSL=false`, `NODE_ENV=development`) separate from production. When `NODE_ENV=production` or `DOTENV_CONFIG_PATH` is set, the backend skips loading local `.env` files.

## 3. First start

`npm start` runs, in order: `db/init.js` (creates/upgrades tables, safe to run every time), `db/seed.js` (9 starter classes with **random** join codes, official curriculum modules, and first admin if none exists), then `backend/src/server.js`.

For manual one-off schema runs from a local machine against Neon without touching your local dev `.env`, put production variables in a gitignored `.env.production` and run:
```bash
DOTENV_CONFIG_PATH=.env.production node backend/src/db/init.js
DOTENV_CONFIG_PATH=.env.production node backend/src/db/seed.js
```

Upgrading from v1: nothing to export or convert. Existing admins/teachers are asked to choose a new password at next sign-in; the old published join codes are replaced automatically; every existing assignment, announcement and grade is placed in an academic year named after the current calendar year.

## 4. Day-to-day settings worth knowing

| Variable | Default | Meaning |
|---|---|---|
| `GRADUATE_ACCESS_MONTHS` | 12 | How long graduates keep read-only access to their results |
| `JWT_EXPIRES_IN` | 1d | Session length |
| `RATE_LIMIT_MAX_REQUESTS` | 3000 per 15 min per IP | Generous because a school often shares one public IP |
| `LOGIN_RATE_LIMIT_MAX` | 10 per 15 min per IP+email | Password-guessing protection |
| `DB_POOL_MAX` | 20 | Database connections |
| `DB_CONNECT_TIMEOUT_MS` | 10000 | Connection timeout in ms (handles Neon cold starts) |
| `MAX_FILE_SIZE_MB` | 10 | Upload limit |

## 5. Backups (do this, tell someone it exists)

* Neon PostgreSQL: use Neon's instant restore / point-in-time recovery window and **test a restore once** onto a Neon branch.
* Extra safety, any host: use Neon's **direct (unpooled)** connection string for dumps: `pg_dump "$DATABASE_URL_UNPOOLED" -Fc -f wmhs-$(date +%F).dump` nightly (cron / GitHub Action), keep 14 days off-site.
* If uploads are on a disk, back that folder up too; with Cloudinary, files are already off-site.

## 6. After deploying – run the checks

```bash
# on a TEST copy of the site, never on the live school data:
BASE_URL=https://your-test-site ADMIN_EMAIL=... ADMIN_PASSWORD='...' node tests/wmhs-e2e.js
BASE_URL=https://your-test-site ADMIN_PASSWORD='...' USERS=100 node tests/wmhs-load.js   # from another computer
```
For the load test start the test copy with `RATE_LIMIT_MAX_REQUESTS=1000000 REGISTER_RATE_LIMIT_MAX=1000000`.

## 7. Capacity (measured on a 2-core test machine, one Node process)

The measurements from the audit still apply: the database is rarely the bottleneck; bcrypt (password hashing) is. A whole class logging in at once is fine; several hundred at the same second queue up for a few seconds. v2 also lowered background traffic: the student dashboard now refreshes once a minute (was every 10 s) and stops while the tab is hidden.
