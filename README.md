# \# Project Z

# 

# A self-hosted deployment platform. Paste a GitHub repo and Project Z scans it, builds it in a hardened Docker container, and gives you a live URL.

# 

# \## Features

# \- One-click deploy from a GitHub URL (monorepo folder support)

# \- Job queue with BullMQ and Redis (2 parallel workers)

# \- \*\*Security scanner\*\*: finds leaked secrets and risky Dockerfile patterns, and blocks critical findings before the build

# \- \*\*Hardened containers\*\*: non-root user, memory, CPU and PID limits, no swap, read-only filesystem, all capabilities dropped, `no-new-privileges`

# \- Health check after start, and OOM detection (exit code 137)

# \- Deployment history in PostgreSQL, with one-click stop and rollback

# \- Live build logs and an animated React dashboard

# 

# \## Architecture

# 

# ```mermaid
flowchart LR
    U[Dashboard<br/>React + Vite] -->|POST /deploy| A[API<br/>Express]
    A -->|insert row| P[(PostgreSQL)]
    A -->|add job| R[(Redis<br/>BullMQ queue)]
    R --> W[Worker x2]
    W --> C[git clone]
    C --> S[Security scan]
    S -->|clean| B[docker build]
    S -.->|critical finding| X[Blocked]
    B --> D[Hardened container<br/>non-root, limits, read-only]
    D --> L[Live URL]
    W -->|status + logs| P
    U -->|poll every 2s| A
```

# Dashboard (React) --> API (Express) --> Redis queue --> Worker

# &#x20;                         |                              |

# &#x20;                     PostgreSQL        clone -> scan -> build -> run (Docker)

# ```

# 

# \## Security model

# Every deployed repo is untrusted code, so:

# \- The repo URL is validated with a strict regex, and commands run with an args array and no shell (no command injection).

# \- Queries are parameterized (no SQL injection).

# \- Containers run as a non-root user with memory, CPU and PID limits. The Docker socket is never mounted and `--privileged` is never used.

# \- Clone and build have timeouts, and the workspace is always cleaned up.

# \- Secret values are never stored. Only the file name, line number and rule are saved.

# 

# \## Tech stack

# Node.js, Express, BullMQ, Redis, PostgreSQL, Docker, React, Vite, Framer Motion

# 

# \## Run locally

# ```

# docker start redis pg

# cd backend \&\& npm install

# node server.js        # terminal 1

# node worker.js        # terminal 2

# cd dashboard \&\& npm install \&\& npm run dev   # terminal 3

# ```

# Open http://localhost:5173

# 

# \## Roadmap

# GitHub webhook auto-deploy, fixed project URLs with Nginx, gVisor/Firecracker isolation, dependency (npm audit) scanning.

