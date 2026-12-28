"""Pydantic input validation models."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


class SetupRequest(BaseModel):
    username: str = Field(min_length=2, max_length=40)
    password: str = Field(min_length=12, max_length=200)


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=40)
    password: str = Field(min_length=1, max_length=200)


class AnnouncementCreate(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    body: str = Field(min_length=1, max_length=3000)
    pinned: bool = False


class EmployeeCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    designation: str = Field(min_length=2, max_length=100)
    department_id: int
    job_description: str = Field(default="", max_length=2000)
    system_prompt: str = Field(default="", max_length=12000)
    provider_id: str | None = None
    model: str | None = None
    temperature: float = Field(default=0.4, ge=0.0, le=2.0)
    skills: list[str] = Field(default_factory=list)
    tools: list[str] = Field(default_factory=list)
    action_permissions: list[str] = Field(default_factory=list)


class EmployeeUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    designation: str | None = Field(default=None, min_length=2, max_length=100)
    department_id: int | None = None
    job_description: str | None = Field(default=None, max_length=2000)
    system_prompt: str | None = Field(default=None, max_length=12000)
    provider_id: str | None = None
    model: str | None = None
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    skills: list[str] | None = None
    tools: list[str] | None = None
    action_permissions: list[str] | None = None
    status: Literal["active", "paused", "removed"] | None = None


class TaskCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=4000)
    instructions: str = Field(default="", max_length=12000)
    department_id: int | None = None
    assigned_employee_id: int | None = None
    priority: Literal["low", "medium", "high", "critical"] = "medium"
    sensitivity: Literal["internal", "sensitive", "critical"] = "internal"
    action_type: Literal[
        "send_email", "spend_money", "publish_content", "delete_file",
        "external_api", "business_commitment", "modify_production"] | None = None
    action_payload: dict[str, Any] | None = None
    approval_required: bool | None = None
    depends_on: list[int] = Field(default_factory=list)
    deadline: str | None = None
    max_retries: int = Field(default=2, ge=0, le=5)
    attachments: list[str] = Field(default_factory=list)
    auto_route: bool = True

    @field_validator("deadline")
    @classmethod
    def check_deadline(cls, v: str | None) -> str | None:
        if v:
            from datetime import datetime
            try:
                datetime.fromisoformat(v.replace("Z", "+00:00"))
            except ValueError:
                raise ValueError("deadline must be an ISO-8601 datetime")
        return v


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=200)
    description: str | None = None
    instructions: str | None = None
    department_id: int | None = None
    assigned_employee_id: int | None = None
    priority: Literal["low", "medium", "high", "critical"] | None = None
    status: Literal["pending", "assigned", "in_progress", "waiting_for_approval", "completed", "failed"] | None = None
    deadline: str | None = None
    depends_on: list[int] | None = None


class TransferRequest(BaseModel):
    department_id: int
    assigned_employee_id: int | None = None


class ApprovalDecision(BaseModel):
    decision: Literal["approved", "rejected", "modification_requested"]
    note: str = Field(default="", max_length=1000)


class WorkflowLaunch(BaseModel):
    instruction: str = Field(min_length=5, max_length=6000)
    title: str = Field(default="", max_length=160)


class FinanceEntryCreate(BaseModel):
    kind: Literal["revenue", "expense"]
    category: str = Field(default="General", max_length=80)
    description: str = Field(default="", max_length=400)
    amount: float = Field(gt=0, le=1_000_000_000)
    currency: str = Field(default="USD", max_length=8)
    reference: str = Field(default="", max_length=120)
    recorded_at: str | None = None


class ProviderConfigUpdate(BaseModel):
    default_model: str = Field(default="", max_length=160)
    enabled: bool = True


class ModelAssignRequest(BaseModel):
    provider_id: str | None = None
    model: str | None = None
    employee_ids: list[int] = Field(default_factory=list)


class SettingUpdate(BaseModel):
    value: str = Field(max_length=500)

# --- Company workplace: rooms, meetings, access control, security, PA ---

class RoomCreate(BaseModel):
    code: str = Field(min_length=2, max_length=30)
    name: str = Field(min_length=2, max_length=120)
    floor: str = Field(default="", max_length=60)
    wing: str = Field(default="", max_length=60)
    room_type: Literal["meeting_hall", "boardroom", "auditorium", "war_room", "lab", "operations", "security", "reception", "meeting", "focus", "amenity"] = "meeting"
    capacity: int = Field(default=10, ge=1, le=1000)
    amenities: list[str] = Field(default_factory=list)


class MeetingCreate(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    room_id: int | None = None
    host_employee_id: int | None = None
    scheduled_at: str = Field(min_length=10, max_length=40)
    duration_min: int = Field(default=60, ge=15, le=480)
    attendee_ids: list[int] = Field(default_factory=list)
    agenda: str = Field(default="", max_length=4000)

    @field_validator("scheduled_at")
    @classmethod
    def check_scheduled(cls, v: str) -> str:
        from datetime import datetime
        try:
            datetime.fromisoformat(v.replace("Z", "+00:00").replace(" ", "T"))
        except ValueError:
            raise ValueError("scheduled_at must be an ISO-8601 datetime, e.g. 2026-12-28T15:00:00")
        return v


class MeetingComplete(BaseModel):
    minutes: str = Field(default="", max_length=12000)
    decisions: list[str] = Field(default_factory=list)
    action_items: list[str] = Field(default_factory=list)


class BookingCreate(BaseModel):
    room_id: int
    title: str = Field(min_length=3, max_length=160)
    organizer_employee_id: int | None = None
    start_at: str = Field(min_length=10, max_length=40)
    end_at: str = Field(min_length=10, max_length=40)

    @field_validator("start_at", "end_at")
    @classmethod
    def check_dt(cls, v: str) -> str:
        from datetime import datetime
        try:
            datetime.fromisoformat(v.replace("Z", "+00:00").replace(" ", "T"))
        except ValueError:
            raise ValueError("use an ISO-8601 datetime")
        return v


class AccessCheckIn(BaseModel):
    person_type: Literal["employee", "visitor"] = "visitor"
    person_name: str = Field(min_length=2, max_length=120)
    badge_no: str = Field(default="", max_length=60)
    employee_id: int | None = None
    host_employee_id: int | None = None
    gate: str = Field(default="Main Reception", max_length=80)
    purpose: str = Field(default="", max_length=400)


class AccessCheckOut(BaseModel):
    person_name: str | None = None
    badge_no: str | None = None
    log_id: int | None = None


class IncidentCreate(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    description: str = Field(default="", max_length=3000)
    severity: Literal["low", "medium", "high", "critical"] = "medium"
    assigned_employee_id: int | None = None


class IncidentUpdate(BaseModel):
    status: Literal["open", "investigating", "resolved"] | None = None
    resolution: str | None = Field(default=None, max_length=3000)


class PARequest(BaseModel):
    message: str = Field(min_length=3, max_length=3000)
    create_task: bool = False
