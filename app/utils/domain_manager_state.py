"""Persistent state for the A2vpn Domain Manager.

The state lives beside the panel database (normally /var/lib/a2vpn) so a
domain change survives panel/container recreation.  It intentionally contains
only public domain names and routing metadata, never credentials.
"""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Optional

from config import DOMAIN_MANAGER_STATE_FILE

_lock = threading.Lock()


def state_path() -> Path:
    if DOMAIN_MANAGER_STATE_FILE:
        return Path(DOMAIN_MANAGER_STATE_FILE)
    a2vpn_dir = Path("/var/lib/a2vpn")
    if a2vpn_dir.is_dir():
        return a2vpn_dir / "domain-manager.json"
    return Path("domain-manager.json")


def load_manager_state() -> dict:
    try:
        raw = json.loads(state_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return raw if isinstance(raw, dict) else {}


def manager_state_exists() -> bool:
    return state_path().is_file()


def save_manager_state(state: Optional[dict]) -> None:
    path = state_path()
    with _lock:
        if state is None:
            try:
                path.unlink()
            except FileNotFoundError:
                pass
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        temp_path = path.with_suffix(path.suffix + ".tmp")
        temp_path.write_text(
            json.dumps(state, indent=2, sort_keys=True), encoding="utf-8"
        )
        os.replace(temp_path, path)
