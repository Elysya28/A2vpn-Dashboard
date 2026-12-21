import logging
import re
from collections import deque
from datetime import datetime, timezone
from threading import Lock


class RingBufferHandler(logging.Handler):
    def __init__(self, maxlen: int = 500):
        super().__init__()
        self._lines = deque(maxlen=maxlen)
        self._lock = Lock()

    def emit(self, record: logging.LogRecord) -> None:
        try:
            message = re.sub(r"\x1b\[[0-9;]*m", "", self.format(record))
        except Exception:
            return
        timestamp = datetime.fromtimestamp(record.created, timezone.utc).isoformat()
        with self._lock:
            self._lines.append(f"{timestamp} [{record.levelname}] {message}")

    def lines(self) -> list[str]:
        with self._lock:
            return list(self._lines)


panel_log_handler = RingBufferHandler()
panel_log_handler.setLevel(logging.INFO)
panel_log_handler.setFormatter(logging.Formatter("%(name)s: %(message)s"))


def install_panel_log_handler() -> None:
    for name in ("uvicorn.error", "uvicorn.access", "apscheduler"):
        logger = logging.getLogger(name)
        logger.setLevel(logging.INFO)
        if panel_log_handler not in logger.handlers:
            logger.addHandler(panel_log_handler)


def panel_log_lines() -> list[str]:
    return panel_log_handler.lines()
