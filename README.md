# MC Butter

Run your Minecraft servers from the browser instead of `kubectl`.

MC Butter is a small web panel for Minecraft servers on Kubernetes (`itzg/minecraft` chart). Check and
restart a server, run console commands, manage players and edit server files from one place. It is a
React and TypeScript front end on a Python (FastAPI) JSON API. A separate public page shows visitors
which servers are up and how to join.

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
| Guest (`/guest`) | Public, read-only: up or down, version, players, mods, address | Server List Ping, mod jars |

## Servers

With nothing configured, the panel manages one server described by environment variables (`DATA_DIR`,
`RCON_HOST`, `RCON_PORT`, `RCON_PASSWORD`, `MC_DEPLOYMENT`, `MC_POD_SELECTOR`). For more than one,
set `SERVERS_FILE` to a JSON file; those variables are then ignored. The first entry is the default.

```json
{"servers": [{
  "name": "minecraft-fabric", "label": "Modded (Fabric)", "type": "fabric",
  "address": "mc.example.com:25566", "data_dir": "/data-fabric",
  "rcon_host": "minecraft-fabric-rcon", "rcon_port": 25575,
  "deployment": "minecraft-fabric", "pod_selector": "app=minecraft-fabric",
  "service": {"host": "minecraft-fabric", "port": 25565},
  "hidden_mods": ["easyauth"], "show_player_names": false
}]}
```

| Key | Meaning |
|---|---|
| `name` | Used in URLs and API calls (`?server=name`): lowercase letters, digits, hyphens |
| `label`, `type`, `address` | Shown to people; `type` is `paper`, `fabric` or `vanilla` |
| `data_dir` | Where this server's volume is mounted in the panel |
| `rcon_host`, `rcon_port` | RCON Service; the password comes from `server.properties` in `data_dir` |
| `deployment`, `pod_selector` | What Status, Restart and the log use |
| `service` | Game port Service, pinged by the guest page |
| `hidden_mods` | Optional: mod ids or names the guest page leaves out |
| `show_player_names` | Optional, off by default: list who is online on the guest page |

The file is checked at start: a missing or unknown key, or two servers sharing a name, folder,
deployment, selector or address, stops the panel. It is read once, so restart after a change. In the
browser the chosen server is kept in the URL, not in web storage.

## Guest page

The same image with `GUEST_ONLY=true` serves only `/guest`, `/assets`, `/healthz` and
`/api/public/servers` (`/` redirects to `/guest`; everything else is 404). It has no login, no admin
routes and no Kubernetes access, and needs no password or secret key. In `deploy/panel.yaml` it is the
separate `mc-butter-guest` Deployment, which mounts only the Fabric server's `mods` folder, read-only.

- Publish it under its own hostname (for example `status.example.com` to
  `http://mc-butter-guest.minecraft.svc.cluster.local:8000`), **without** Cloudflare Access. Keep the
  panel's hostname behind Access.
- Answers are cached (pings 12 s, mod lists 5 min), so visitors cannot hammer the servers or the disk.
  A Cloudflare rate-limiting rule on the hostname is a sensible extra.
- The mod list comes from `fabric.mod.json` in each jar of `mods/`. Paper plugins are not listed.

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

Add `export SERVERS_FILE=servers.json` to try several servers, or run `GUEST_ONLY=true` with it to see
exactly what the public hostname serves.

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

On Windows without Developer Mode, the symlink tests are skipped. CI runs them on Linux.

## Deploy

Run on the control-plane node.

1. Check the names the manifest assumes:

       kubectl -n minecraft get deploy,pvc,svc
       kubectl -n minecraft get pods --show-labels

   Expected for each of the releases `minecraft` and `minecraft-fabric`: a Deployment and game Service
   of that name, PVC `<release>-datadir`, Service `<release>-rcon` and pod label `app=<release>`.
   **Both servers must exist first**, or the panel pod waits for the missing volume. For one server,
   remove the second entry, its volume and mounts, its name in the Role, and the guest's volume.
   Set your public addresses in the `mc-butter-servers` ConfigMap.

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

- Do not expose the panel directly to the internet. Only the separate guest Deployment is meant to be public. It has one shared password and no TLS of its own.
  I reach mine through a Cloudflare Tunnel behind Cloudflare Access
  ([write-up](https://github.com/MrSandwick/homelab-doc/blob/main/server/SRV-30-MC-Butter-Panel.md)).
- The guest page tells anyone the server names, versions, mods, player counts and join addresses.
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
- The data volumes are `local-path` (one node each), so the panel and guest pods must run on the same
  node as every server pod. With a single worker that is automatic; a second worker would need the
  servers pinned together.
- Uploads are limited to 200 MB; editing to UTF-8 files up to 512 KB.
- The failed-login limit (5 in 5 minutes) is shared by everyone and resets on restart.

## License

[MIT](LICENSE)
