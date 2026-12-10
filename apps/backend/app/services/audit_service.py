from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from .data_repository import DataRepository


class AuditService:
    def __init__(self, repo: DataRepository) -> None:
        self.repo = repo

    async def log(
        self,
        actor: Dict[str, Any],
        action: str,
        target_type: str,
        target_id: str,
        details: Optional[Dict[str, Any]] = None,
    ) -> None:
        await self.repo.append_audit_log(
            {
                "id": f"audit-{uuid.uuid4().hex[:8]}",
                "timestamp": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                "actorId": actor["id"],
                "actorRole": actor["role"],
                "actorName": actor["name"],
                "action": action,
                "targetType": target_type,
                "targetId": target_id,
                "details": details or {},
            }
        )
