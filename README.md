# MC Panel

A small web panel for a Minecraft server running on Kubernetes (`itzg/minecraft` chart).
Python, FastAPI, server-rendered pages with HTMX.

| Page | Does | Uses |
|---|---|---|
| Status | Pod state, restart | Kubernetes API |
| Console | Commands and the last 200 log lines | RCON, Kubernetes API |
| Players | Whitelist, operators, kick | RCON, `whitelist.json`, `ops.json` |
| Files | Browse, upload, edit, download, move to trash | The server's data volume |

## Run the tests

    python3 -m venv .venv && . .venv/bin/activate
    pip install -r requirements-dev.txt
    python -m pytest -q

## Deploy

Run on the control-plane node.

1. Check the names the manifest assumes:

       kubectl -n minecraft get deploy,pvc,secret,svc
       kubectl -n minecraft get pods --show-labels
       kubectl -n minecraft describe secret <the RCON secret>

   Expected: Deployment `minecraft`, PVC `minecraft-datadir`, Service `minecraft-rcon`, pod label
   `app.kubernetes.io/name=minecraft`. Put the RCON secret's name and key into `deploy/panel.yaml`.

2. Push this folder to a new GitHub repository. The workflow tests it and publishes the image.
   Put your user (lowercase) and the commit SHA into `deploy/panel.yaml`. A private package also
   needs an `imagePullSecrets` entry.

3. Create the panel's secret. The password is typed, so it stays out of shell history:

       read -rsp 'Panel password (12+ characters): ' PW; echo
       kubectl -n minecraft create secret generic mc-panel \
         --from-literal=password="$PW" \
         --from-literal=secret-key="$(openssl rand -hex 32)"
       unset PW

4. Apply and open:

       kubectl apply -f deploy/panel.yaml
       kubectl -n minecraft rollout status deploy/mc-panel
       kubectl -n minecraft port-forward svc/mc-panel 8000:8000

   The panel is then at http://localhost:8000 **on that node**. From your PC, use an SSH tunnel
   and open the same address there:

       ssh -L 8000:localhost:8000 <user>@<control-plane>

## Security

- Do not expose the panel to the internet. It has one shared password and no TLS of its own.
- Anyone logged in can upload mods (code that runs in the server pod), read server files
  (including the RCON password in `server.properties`) and run any console command.
- `patch` on the Deployment is needed for restart, but it also allows changing the pod template.
  A stolen panel token could therefore run another image in this namespace.
- Behind a LAN HTTPS gateway, set `COOKIE_SECURE=true` and add an ingress NetworkPolicy for port 8000.

## Limits

- Back up the world before editing files. "Trash" is a folder on the same volume, not a backup,
  and it is never emptied automatically.
- Uploads are limited to 200 MB; editing to UTF-8 files up to 512 KB.
- The failed-login limit (5 in 5 minutes) is shared by everyone and resets on restart.
