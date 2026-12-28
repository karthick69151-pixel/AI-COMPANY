"""Manual / connected finance ledger — no fabricated revenue or expenses."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException

from .. import db, models, security
from ..engine import events

router = APIRouter(prefix="/api/finance", tags=["finance"])


@router.get("")
def list_entries(limit: int = 200, ceo=security.CEO) -> dict:
    entries = db.rows("SELECT * FROM finance_entries ORDER BY id DESC LIMIT ?", (limit,))
    revenue = sum(float(e["amount"]) for e in db.rows("SELECT amount FROM finance_entries WHERE kind='revenue'"))
    expenses = sum(float(e["amount"]) for e in db.rows("SELECT amount FROM finance_entries WHERE kind='expense'"))
    monthly = db.rows("SELECT substr(recorded_at,1,7) AS month, kind, SUM(amount) AS total "
                      "FROM finance_entries GROUP BY month, kind ORDER BY month")
    return {"entries": entries, "totals": {"revenue": revenue, "expenses": expenses,
                                           "net": round(revenue - expenses, 2)}, "monthly": monthly}


@router.post("", status_code=201)
def add_entry(payload: models.FinanceEntryCreate, ceo=security.CEO) -> dict:
    db.execute("INSERT INTO finance_entries (kind, category, description, amount, currency, source, reference, recorded_at) "
               "VALUES (?,?,?,?,?,'manual',?,COALESCE(?, datetime('now')))",
               (payload.kind, payload.category, payload.description, payload.amount,
                payload.currency.upper(), payload.reference, payload.recorded_at))
    db.audit(ceo["username"], "add_finance_entry", "finance", details={"kind": payload.kind,
                                                                        "amount": payload.amount})
    events.publish("finance_updated", {})
    return db.one("SELECT * FROM finance_entries ORDER BY id DESC LIMIT 1")


@router.delete("/{entry_id}")
def delete_entry(entry_id: int, ceo=security.CEO) -> dict:
    e = db.one("SELECT * FROM finance_entries WHERE id=?", (entry_id,))
    if not e:
        raise HTTPException(status_code=404, detail="Entry not found.")
    db.execute("DELETE FROM finance_entries WHERE id=?", (entry_id,))
    db.audit(ceo["username"], "delete_finance_entry", "finance", entry_id, {"amount": e["amount"]})
    events.publish("finance_updated", {})
    return {"ok": True}
