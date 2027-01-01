from typing import List, Optional

from pydantic import BaseModel, Field


class CoreStats(BaseModel):
    version: str
    started: bool
    logs_websocket: str


class CoreConfigValidation(BaseModel):
    valid: bool
    inbound_count: int = 0
    outbound_count: int = 0
    routing_rule_count: int = 0


class CoreConfigBackup(BaseModel):
    name: str
    created_at: str
    size: int


class CoreConfigBackups(BaseModel):
    backups: List[CoreConfigBackup] = []


class CoreConfigRollbackRequest(BaseModel):
    name: str = Field(min_length=1, max_length=128)


class CoreLogSource(BaseModel):
    lines: List[str] = []
    error: Optional[str] = None


class CoreLogs(BaseModel):
    xray: CoreLogSource = Field(default_factory=CoreLogSource)
    ssh: CoreLogSource = Field(default_factory=CoreLogSource)
    panel: CoreLogSource = Field(default_factory=CoreLogSource)
    nginx: CoreLogSource = Field(default_factory=CoreLogSource)
