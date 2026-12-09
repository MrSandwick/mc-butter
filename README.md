# MC Butter

Run your Minecraft server from the browser instead of `kubectl`.

MC Butter is a small web panel for a Minecraft server on Kubernetes (`itzg/minecraft` chart). Check and
restart the server, run console commands, manage players and edit server files from one place. It is a
React and TypeScript front end on a Python (FastAPI) JSON API.

![Clicking through the panel's pages](docs/media/demo.webp)

<table width="100%">
  <tr>
    <td width="50%" align="center"><img src="docs/media/status.png" width="100%" alt="Status page"><br><b>Status</b></td>
    <td width="50%" align="center"><img src="docs/media/console.png" width="100%" alt="Console page"><br><b>Console</b></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/media/players.png" width="100%" alt="Players page"><br><b>Players</b></td>
    <td width="50%" align="center"><img src="docs/media/files.png" width="100%" alt="Files page"><br><b>Files</b></td>
  </tr>
</table>

<sub>Screenshots use sample data, not a live server.</sub>

## What you can do

| Page | Does | Uses |
|---|---|---|
| Status | Pod state, restart | Kubernetes API |
| Console | Commands and the last 200 log lines | RCON, Kubernetes API |
| Players | Whitelist, operators, kick | RCON, `whitelist.json`, `ops.json` |
| Files | Browse, upload, edit, download, move to trash | The server's data volume |

## How it is built

| Part | Stack | Folder |
|---|---|---|
| Front end | React 19, TypeScript, Vite, React Router, TanStack Query, Tailwind CSS | `frontend/` |
| API | Python 3.13, FastAPI | `app/` |
| Tests | Vitest and Testing Library; pytest | `frontend/src/test/`, `tests/` |
| Delivery | Multi-stage Docker build, GitHub Actions, Kubernetes | `Dockerfile`, `deploy/` |

FastAPI serves the API under `/api` and the built front end from the same origin, so there is no CORS.

## Develop

Needs Python 3.13 and Node 22.12 or newer. Run the API and the Vite dev server in two terminals.

API (it needs a kubeconfig and a reachable RCON port for the pages that use them):

    python3 -m venv .venv && . .venv/bin/activate
    pip install -r requirements-dev.txt
    export PANEL_PASSWORD='<12+ characters>' PANEL_SECRET_KEY="$(openssl rand -hex 32)"
    export DATA_DIR=/path/to/a/test/folder
    uvicorn app.main:create_app --factory --reload

Front end, at http://localhost:5173 (it forwards `/api` to port 8000):

    cd frontend
    npm ci
    npm run dev

## Run the tests

    python -m pytest -q

    cd frontend
    npm run lint
    npm test
    npm run build

On Windows without Developer Mode, the two symlink tests are skipped. CI runs them on Linux.

## Deploy

Run on the control-plane node.

1. Check the names the manifest assumes:

       kubectl -n minecraft get deploy,pvc,secret,svc
       kubectl -n minecraft get pods --show-labels
       kubectl -n minecraft describe secret <the RCON secret>

   Expected: Deployment `minecraft`, PVC `minecraft-datadir`, Service `minecraft-rcon`, pod label
   `app.kubernetes.io/name=minecraft`. Put the RCON secret's name and key into `deploy/panel.yaml`.

2. Fork this repository. On a push to `main`, the workflow tests it and publishes the image. Its
   `deploy` job updates my GitOps repository, so remove or repoint that job in your fork.
   Put your user (lowercase) and the commit SHA into `deploy/panel.yaml`. A private package also
   needs an `imagePullSecrets` entry.

3. Create the panel's secret. The password is typed, so it stays out of shell history:

       read -rsp 'Panel password (12+ characters): ' PW; echo
       kubectl -n minecraft create secret generic mc-butter \
         --from-literal=password="$PW" \
         --from-literal=secret-key="$(openssl rand -hex 32)"
       unset PW

4. Apply and open:

       kubectl apply -f deploy/panel.yaml
       kubectl -n minecraft rollout status deploy/mc-butter
       kubectl -n minecraft port-forward svc/mc-butter 8000:8000

   The panel is then at http://localhost:8000 **on that node**. From your PC, use an SSH tunnel
   and open the same address there:

       ssh -L 8000:localhost:8000 <user>@<control-plane>

## Security

- Do not expose the panel directly to the internet. It has one shared password and no TLS of its own.
  I reach mine through a Cloudflare Tunnel behind Cloudflare Access
  ([write-up](https://github.com/MrSandwick/homelab-doc/blob/main/server/SRV-30-MC-Butter-Panel.md)).
- Anyone logged in can upload mods (code that runs in the server pod), read server files
  (including the RCON password in `server.properties`) and run any console command.
- The session is a signed HttpOnly, SameSite=strict cookie, valid for 8 hours after login. Every
  change also needs the CSRF token in the `X-CSRF-Token` header; the front end keeps it in memory only.
- Requests without a session or token, or over the size limit, are refused before the body is read.
- A Content-Security-Policy allows only the panel's own files. Server text is never rendered as HTML.
- `patch` on the Deployment is needed for restart, but it also allows changing the pod template.
  A stolen panel token could therefore run another image in this namespace.
- Behind a LAN HTTPS gateway, set `COOKIE_SECURE=true` and add an ingress NetworkPolicy for port 8000.

## Limits

- Back up the world before editing files. "Trash" is a folder on the same volume, not a backup,
  and it is never emptied automatically.
- Uploads are limited to 200 MB; editing to UTF-8 files up to 512 KB.
- The failed-login limit (5 in 5 minutes) is shared by everyone and resets on restart.

## License

[MIT](LICENSE)
