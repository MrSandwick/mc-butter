"""The few Kubernetes calls the panel needs."""
from datetime import datetime, timezone

from kubernetes import client, config

from .config import Settings

TIMEOUT = 10


class Kube:
    def __init__(self, settings: Settings):
        self.s = settings
        self._loaded = False

    def _load(self) -> None:
        if not self._loaded:
            try:
                config.load_incluster_config()
            except config.ConfigException:
                config.load_kube_config()
            self._loaded = True

    def _pods(self):
        self._load()
        pods = client.CoreV1Api().list_namespaced_pod(
            self.s.namespace, label_selector=self.s.pod_selector, _request_timeout=TIMEOUT
        ).items
        return sorted(pods, key=lambda p: p.metadata.creation_timestamp, reverse=True)

    def status(self) -> dict:
        self._load()
        dep = client.AppsV1Api().read_namespaced_deployment(
            self.s.deployment, self.s.namespace, _request_timeout=TIMEOUT
        )
        pods = []
        for pod in self._pods():
            containers = pod.status.container_statuses or []
            pods.append({
                "name": pod.metadata.name,
                "phase": pod.status.phase,
                "ready": bool(containers) and all(c.ready for c in containers),
                "restarts": sum(c.restart_count for c in containers),
            })
        return {
            "desired": dep.spec.replicas or 0,
            "ready": dep.status.ready_replicas or 0,
            "pods": pods,
        }

    def restart(self) -> None:
        """Same effect as `kubectl rollout restart`."""
        self._load()
        now = datetime.now(timezone.utc).isoformat()
        body = {"spec": {"template": {"metadata": {"annotations": {
            "kubectl.kubernetes.io/restartedAt": now}}}}}
        client.AppsV1Api().patch_namespaced_deployment(
            self.s.deployment, self.s.namespace, body, _request_timeout=TIMEOUT
        )

    def logs(self, lines: int = 200) -> str:
        pods = self._pods()
        if not pods:
            return "No server pod found."
        return client.CoreV1Api().read_namespaced_pod_log(
            pods[0].metadata.name, self.s.namespace, tail_lines=lines,
            _request_timeout=TIMEOUT,
        )
