# Project Z

A self-hosted deployment platform. Paste a GitHub repo and Project Z scans it for secrets, builds it in a hardened Docker container, and serves it at a fixed URL. Push to GitHub and it redeploys automatically.

## Features
- One-click deploy from a GitHub URL, with monorepo folder support
- **Fixed project URLs** like `project-z-hello-app-1a2b3c4d.localhost:8080`, served by a built-in reverse proxy. The ending is unique to each user and app. The URL stays the same when a redeploy changes the container port
- **GitHub webhook auto-deploy**: a push to the default branch redeploys the app. Requests are verified with an HMAC-SHA256 signature, and forged requests are rejected
- Zero leftover containers: a successful redeploy stops the previous version, which stays available for rollback
- Job queue (BullMQ + Redis) with 2 parallel workers
- **Security scanner**: detects leaked secrets, committed `.env` files and risky Dockerfile patterns. Critical findings block the deploy before the build starts
- **Hardened containers**: non-root user, memory, CPU and PID limits, swap disabled, read-only filesystem, all capabilities dropped, `no-new-privileges`
- Health check after start, and out-of-memory detection (exit code 137)
- Deployment history in PostgreSQL, with one-click stop and rollback
- Live build logs, an animated pipeline and a React dashboard

## Architecture

```mermaid
flowchart LR
    G[GitHub push] -->|signed webhook| A
    U[Dashboard<br/>React + Vite] -->|POST /deploy| A[API<br/>Express]
    A -->|insert row| P[(PostgreSQL)]
    A -->|add job| R[(Redis<br/>BullMQ queue)]
    R --> W[Worker x2]
    W --> C[git clone]
    C --> S[Security scan]
    S -->|clean| B[docker build]
    S -.->|critical finding| X[Blocked]
    B --> D[Hardened container<br/>non-root, limits, read-only]
    W -->|status + logs| P
    V[Visitor] -->|name.localhost:8080| Y[Reverse proxy]
    Y -->|lookup running port| P
    Y --> D
    U -->|poll every 2s| A
```

## Security model
Every deployed repo is untrusted code, so:
- The repo URL and folder are validated with strict patterns, and commands run with an args array and no shell (no command injection).
- Database queries are parameterized (no SQL injection).
- Webhooks must carry a valid HMAC signature (compared in constant time). Wrong signature, wrong branch or unknown repo means nothing runs.
- Containers run as a non-root user with memory, CPU and PID limits. The Docker socket is never mounted and `--privileged` is never used.
- Clone and build have timeouts, and the workspace is always cleaned up.
- Secret values are never stored. Only the rule, file name and line number are saved.

## Results
- API: **859 req/s** at **p95 130 ms** (50 concurrent clients, 1000 requests, `GET /deployments` backed by PostgreSQL, 0 failures)
- Queue: 6 simultaneous deploys accepted in **115 ms**, never more than **2 building at once**, all 6 live in **26.5 s** (warm Docker cache)
- Scanner: 7 automated tests (`npm test` in `backend`). It blocked a deploy of this very repo when it found AWS-key-shaped test strings.
- Webhook: a correctly signed push triggers a redeploy (200), a forged one is rejected (401)
- Attack tests: a memory bomb is killed by the 256 MB limit, and an injection string in the repo URL is rejected

## Tech stack
Node.js, Express, BullMQ, Redis, PostgreSQL, Docker, React, Vite, Framer Motion

## Run locally
Requirements: Node.js 20+, Docker Desktop.

```bash
docker start redis pg        # Redis and PostgreSQL containers

cd backend
npm install
node server.js               # terminal 1: API on :4000
node worker.js               # terminal 2: build worker
node proxy.js                # terminal 3: reverse proxy on :8080

cd dashboard
npm install
npm run dev                  # terminal 4: dashboard on :5173
```

Create `backend/.env`:
```
DATABASE_URL=postgres://postgres:devpassword@127.0.0.1:5432/projectz
WEBHOOK_SECRET=any-long-random-text
```

Run the tests, load test, stress test and webhook test:
```bash
cd backend && npm test
node backend/loadtest.js http://localhost:4000/deployments 1000 50
node backend/stresstest.js 6
node backend/fakepush.js
```

## Roadmap
- Hosting online, so real GitHub webhooks and public URLs work
- Stronger isolation with gVisor or Firecracker
- Dependency (`npm audit`) scanning
- Auth and multiple users