"""Provider status, model configuration and employee model assignment (no keys ever exposed)."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException

from .. import config, db, models, security
from ..engine import events
from ..providers import registry

router = APIRouter(prefix="/api/providers", tags=["providers"])


@router.get("")
def list_providers(ceo=security.CEO) -> dict:
    return {
        "providers": registry.provider_status(),
        "env_keys_present": {k: bool(v) for k, v in config.PROVIDER_KEYS.items()},
        "fallback_model": config.DEFAULT_FALLBACK_MODEL,
        "note": ("API keys are read only from environment variables on the server and are never returned "
                 "to the browser. Free-tier models may have rate/usage limits; no provider is unlimited."),
    }


@router.patch("/{provider_id}")
def configure_provider(provider_id: str, payload: models.ProviderConfigUpdate, ceo=security.CEO) -> dict:
    try:
        res = registry.set_provider_config(provider_id, payload.default_model, payload.enabled)
    except ValueError:
        raise HTTPException(status_code=404, detail="Unknown provider.")
    db.audit(ceo["username"], "configure_provider", "provider", details={"provider_id": provider_id,
                                                                         "default_model": payload.default_model})
    return res


@router.post("/assign")
def assign_models(payload: models.ModelAssignRequest, ceo=security.CEO) -> dict:
    if payload.provider_id and payload.provider_id not in registry.ADAPTERS:
        raise HTTPException(status_code=400, detail="Unknown provider.")
    ids = payload.employee_ids
    if not ids:
        raise HTTPException(status_code=400, detail="Select at least one employee.")
    marks = ",".join("?" for _ in ids)
    db.execute(f"UPDATE employees SET provider_id=?, model=?, updated_at=? WHERE id IN ({marks})",
               (payload.provider_id, payload.model, db.utcnow(), *ids))
    db.audit(ceo["username"], "assign_models", "employee", details={
        "provider_id": payload.provider_id, "model": payload.model, "employee_ids": ids})
    db.activity("models_assigned", f"Assigned {payload.provider_id}/{payload.model} to {len(ids)} employee(s)",
                {"provider_id": payload.provider_id, "model": payload.model, "count": len(ids)},
                actor=ceo["username"])
    events.publish("employee_updated", {"ids": ids})
    return {"updated": len(ids)}


@router.get("/usage")
def usage(limit: int = 100, ceo=security.CEO) -> list[dict]:
    return db.rows("SELECT u.*, e.name AS employee_name, e.employee_id FROM usage_records u "
                   "LEFT JOIN employees e ON e.id=u.employee_id ORDER BY u.id DESC LIMIT ?", (limit,))
