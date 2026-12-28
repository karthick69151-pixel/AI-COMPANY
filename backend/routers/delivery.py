"""MNC delivery governance endpoints."""
from __future__ import annotations

from fastapi import APIRouter
from fastapi.responses import PlainTextResponse

from .. import security
from ..engine import delivery

router = APIRouter()


@router.get("/api/delivery/model")
def get_delivery_model(ceo=security.CEO) -> dict:
    return delivery.model()


@router.get("/api/delivery/status-report")
def get_status_report(ceo=security.CEO) -> dict:
    return delivery.status_report()


@router.get("/api/delivery/status-report.md")
def get_status_report_markdown(ceo=security.CEO):
    return PlainTextResponse(delivery.markdown_status_report(), media_type="text/markdown; charset=utf-8")
