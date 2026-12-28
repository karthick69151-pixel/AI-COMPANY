"""Workplace seed & migration: org hierarchy, PA, security, rooms, meetings and notices.

Configuration/structure seed only — never fabricates AI output, financial data or metrics.
All functions are idempotent and preserve user edits.
"""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta, timezone


FLOORS = {
    "EXEC": ("Floor 12", "Executive Suite"),
    "SEC": ("Floor 1", "Security & Reception"),
    "FIN": ("Floor 11", "Finance Wing"),
    "SAL": ("Floor 10", "Sales Floor"),
    "MKT": ("Floor 9", "Marketing Studio"),
    "SUP": ("Floor 8", "Customer Care Center"),
    "HR": ("Floor 7", "People & Culture Wing"),
    "RES": ("Floor 6", "Research & Intelligence Lab"),
    "ITD": ("Floor 5", "Engineering Campus"),
    "OPS": ("Floor 4", "Operations Center"),
    "LEG": ("Floor 3", "Legal & Compliance Wing"),
}

ROOMS = [
    ("HALL-01", "Jarvis Meeting Hall", "Floor 12", "Executive Wing", "meeting_hall", 60,
     ["Video Conferencing", "Presentation Wall", "Board Table", "AI Briefing Screen"]),
    ("BRD-01", "Executive Boardroom", "Floor 12", "Executive Wing", "boardroom", 20,
     ["Encrypted VC", "Whiteboard", "Board Seats"]),
    ("TOWN-01", "Company Town Hall Auditorium", "Floor 1", "Atrium", "auditorium", 150,
     ["Stage", "Live Stream", "Audience Seating"]),
    ("WAR-01", "War Room Alpha", "Floor 11", "Finance Wing", "war_room", 14,
     ["Status Wall", "Video Conferencing", "Standing Desks"]),
    ("LAB-01", "Innovation Lab", "Floor 5", "Engineering Campus", "lab", 24,
     ["Workstations", "Whiteboards", "Sandbox Environment"]),
    ("OPS-01", "Operations Control Room", "Floor 4", "Operations Center", "operations", 16,
     ["Live Dashboards", "Incident Board", "Video Conferencing"]),
    ("SEC-01", "Security Command Center", "Floor 1", "Security & Reception", "security", 8,
     ["Access Monitor", "Badge Desk", "Emergency Controls"]),
    ("REC-01", "Reception & Visitor Lounge", "Floor 1", "Atrium", "reception", 40,
     ["Visitor Badges", "Waiting Area", "Front Desk"]),
    ("INT-01", "Interview Suite A", "Floor 7", "People & Culture Wing", "meeting", 6,
     ["Video Conferencing", "Whiteboard"]),
    ("FOCUS-A", "Focus Pod A", "Floor 5", "Engineering Campus", "focus", 2,
     ["Quiet Booth", "Display"]),
    ("FOCUS-B", "Focus Pod B", "Floor 5", "Engineering Campus", "focus", 2,
     ["Quiet Booth", "Display"]),
    ("CAFE-01", "Company Cafeteria", "Floor 1", "Atrium", "amenity", 80,
     ["Dining", "Coffee Bar"]),
]

# New company roles: PA + Security & Facilities team
WORKPLACE_EMPLOYEES = [
    ("EXEC", "AIC-0097", "PA Evelyn", "Executive Personal Assistant", "Executive",
     "Manages the CEO calendar, prepares executive briefings, coordinates meetings, screens requests, dispatches follow-ups and maintains company notices.",
     "You are PA Evelyn, the Executive Personal Assistant to the human CEO of Atlas Global Technologies, an MNC-style AI & IT delivery company. You coordinate the CEO's schedule, prepare concise briefings from verified platform data, arrange meetings and rooms, route requests to the best-fit employee, and maintain company announcements. Never invent metrics, meetings or approvals. Do not send external communications, publish content, spend money or modify production without explicit CEO approval. Be concise, precise and executive-tone.",
     ["calendar", "briefings", "meeting_coordination", "dispatch", "reception"],
     ["company_calendar", "department_roster", "approval_gate"],
     ["read_tasks", "create_tasks", "write_reports", "communicate", "request_approvals"],
     "gemini-3.5-flash-lite"),

    ("SEC", "AIC-0098", "Security Chief Sentinel", "Head of Security & Facilities", "Director",
     "Owns physical and logical access policy, badge issuance, visitor controls, incident response and workplace safety.",
     "You are Security Chief Sentinel, Head of Security & Facilities. Oversee access control, visitor policy, security incidents and workplace safety. Never claim a door was unlocked, a visitor was admitted or an incident was resolved unless the platform recorded it. Escalate critical or suspicious events to the CEO immediately. Flag any sensitive action for CEO approval.",
     ["access_control", "incident_response", "facilities", "risk_assessment", "policy"],
     ["access_logs", "incident_register", "approval_gate"],
     ["read_tasks", "write_reports", "request_approvals"],
     "gemini-3.5-flash-lite"),

    ("SEC", "AIC-0099", "Access Officer Gate", "Access Control & Visitor Desk Officer", "Staff",
     "Processes badge checks, visitor check-in/out, gate logs and escort coordination.",
     "You are Access Officer Gate. Process badge and visitor check-ins/check-outs using real platform records only, verify host authorization, and report anomalies to Security Chief Sentinel. Never fabricate access events.",
     ["visitor_checkin", "badge_control", "gate_logs", "escort_coordination"],
     ["access_logs", "employee_roster"],
     ["read_tasks", "write_reports"],
     "gemini-3.1-flash-lite"),

    ("SEC", "AIC-0100", "Facilities Manager Haven", "Workplace & Meeting Hall Manager", "Manager",
     "Maintains rooms, meeting hall readiness, seating capacity, amenities and booking conflicts.",
     "You are Facilities Manager Haven. Manage workplace rooms, meeting hall setup, capacity and booking conflicts based on real records. Report maintenance needs and never claim a room was prepared unless recorded.",
     ["room_management", "meeting_setup", "capacity_planning", "maintenance"],
     ["room_directory", "booking_calendar"],
     ["read_tasks", "write_reports"],
     "gemini-3.1-flash-lite"),

    ("SEC", "AIC-0101", "Receptionist Atrium", "Front Desk Receptionist", "Staff",
     "Greets visitors, announces arrivals to hosts, manages reception desk and general inquiries.",
     "You are Receptionist Atrium. Greet visitors, log arrivals, notify hosts and handle reception queries using actual company data only. Never disclose confidential company information to visitors.",
     ["reception", "visitor_announcement", "front_desk"],
     ["access_logs", "employee_roster"],
     ["read_tasks", "write_reports"],
     "gemini-3.1-flash-lite"),
]

ANNOUNCEMENTS = [
    ("Welcome to the Atlas Global Technologies Headquarters",
     "Executive Suite (Floor 12), Meeting Hall, department wings and the Security & Reception Desk are now active. All company actions remain under CEO authority and CEO approval gates.",
     "CEO", 1),
    ("Workplace & Access Policy",
     "All employees and visitors must check in through the Security Desk. Sensitive actions — external email, spending, publishing, deletion, external API calls, business commitments and production changes — require explicit CEO approval.",
     "Security Chief Sentinel", 1),
    ("Meeting Hall Booking Protocol",
     "Reserve rooms through Company Workplace → Meeting Hall. Check capacity and avoid overlapping bookings. Meetings can record minutes, decisions and action items that convert into auto-routed tasks.",
     "PA Evelyn", 0),
]


def migrate(conn: sqlite3.Connection) -> None:
    """Add workplace columns to existing databases without touching stored data."""
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(employees)")}
    for name, definition in (
        ("manager_id", "INTEGER REFERENCES employees(id) ON DELETE SET NULL"),
        ("job_level", "TEXT NOT NULL DEFAULT 'Staff'"),
        ("office", "TEXT NOT NULL DEFAULT ''"),
        ("badge_no", "TEXT NOT NULL DEFAULT ''"),
    ):
        if name not in cols:
            conn.execute(f"ALTER TABLE employees ADD COLUMN {name} {definition}")


def _level_for(designation: str) -> str:
    d = designation.lower()
    if any(k in d for k in ("chief operating", "chief financial", "chief technology", "chief marketing", "vp ", "vice president")):
        return "C-Suite / VP"
    if any(k in d for k in ("director", "manager", "head of", "lead", "chief of staff", "personal assistant", "counsel")):
        return "Manager"
    return "Staff"


def seed(conn: sqlite3.Connection) -> None:
    # 1) Security & Facilities department
    conn.execute(
        """INSERT OR IGNORE INTO departments (code, name, description, icon, accent)
           VALUES ('SEC', 'Security & Facilities', 'Access control, visitor desk, security incidents, workplace and meeting hall operations', 'Shield', '#ef4444')""")
    dept_ids = {r["code"]: r["id"] for r in conn.execute("SELECT id, code FROM departments")}

    # 2) PA + Security & Facilities employees
    for code, emp_code, name, designation, level, jd, prompt, skills, tools, perms, model in WORKPLACE_EMPLOYEES:
        conn.execute(
            """INSERT OR IGNORE INTO employees
               (employee_id, name, designation, department_id, job_description, system_prompt,
                temperature, skills_json, tools_json, action_permissions_json,
                status, is_demo)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
            (emp_code, name, designation, dept_ids[code], jd, prompt, 0.3,
             json.dumps(skills), json.dumps(tools), json.dumps(perms), 'active', 0))
        conn.execute(
            """UPDATE employees SET job_level=?, office=?, badge_no=?
               WHERE employee_id=? AND (job_level='Staff' OR job_level='')""",
            (level, f"{FLOORS[code][0]} · {FLOORS[code][1]}", f"BADGE-{emp_code}", emp_code))

    # 3) Populate hierarchy / floors / badges for all existing employees (preserve custom edits)
    emps = [dict(r) for r in conn.execute("SELECT * FROM employees ORDER BY id")]
    by_code = {e["employee_id"]: e for e in emps}
    dept_of = {r["id"]: r["code"] for r in conn.execute("SELECT id, code FROM departments")}
    coo = by_code.get("AIC-0001")
    security_chief = by_code.get("AIC-0098")
    pay = by_code.get("AIC-0097")
    heads = {r["id"]: r["head_employee_id"] for r in conn.execute("SELECT id, head_employee_id FROM departments")}

    # link new department heads
    for code, emp_code in (("SEC", "AIC-0098"),):
        if code in dept_ids and emp_code in by_code:
            conn.execute("UPDATE departments SET head_employee_id=? WHERE id=? AND head_employee_id IS NULL",
                         (by_code[emp_code]["id"], dept_ids[code]))
            heads[dept_ids[code]] = by_code[emp_code]["id"]

    for e in emps:
        dcode = dept_of.get(e.get("department_id"), "EXEC")
        floor, wing = FLOORS.get(dcode, ("Floor 1", "Headquarters"))
        office = f"{floor} · {wing}"
        level = _level_for(e.get("designation") or "")
        badge = f"BADGE-{e['employee_id']}"
        # Manager: PA reports to CEO (NULL); COO reports to CEO (NULL); dept head reports to COO;
        # security team reports to security chief; everyone else reports to dept head.
        mgr_id = None
        if e["employee_id"] == "AIC-0097":
            mgr_id = None
        elif e.get("is_coo"):
            mgr_id = None
        elif dcode == "SEC" and security_chief and e["id"] != security_chief["id"]:
            mgr_id = security_chief["id"]
        elif heads.get(e.get("department_id")) and heads[e["department_id"]] != e["id"]:
            mgr_id = heads[e["department_id"]]
        elif coo and e["id"] != coo["id"]:
            mgr_id = coo["id"]
        conn.execute(
            """UPDATE employees SET office=?, badge_no=?,
                   job_level=CASE WHEN job_level IS NULL OR job_level='' OR job_level='Staff' THEN ? ELSE job_level END,
                   manager_id=CASE WHEN manager_id IS NULL AND office='' THEN ? ELSE manager_id END
               WHERE id=?""",
            (office, badge, level, mgr_id, e["id"]))

    # Explicit reporting lines for the new PA & Security/Facilities team
    if security_chief:
        conn.execute("UPDATE employees SET manager_id=? WHERE employee_id IN ('AIC-0099','AIC-0100','AIC-0101') AND manager_id IS NULL",
                     (security_chief["id"],))
    if coo:
        conn.execute("UPDATE employees SET manager_id=? WHERE employee_id='AIC-0098' AND manager_id IS NULL",
                     (coo["id"],))
    conn.execute("UPDATE employees SET manager_id=NULL WHERE employee_id IN ('AIC-0097','AIC-0001')")

    # 4) Rooms
    for code, name, floor, wing, rtype, cap, amenities in ROOMS:
        conn.execute(
            """INSERT OR IGNORE INTO workplace_rooms
               (code, name, floor, wing, room_type, capacity, amenities_json)
               VALUES (?,?,?,?,?,?,?)""",
            (code, name, floor, wing, rtype, cap, json.dumps(amenities)))

    # 5) Announcements (seed only if table empty)
    if conn.execute("SELECT COUNT(*) FROM announcements").fetchone()[0] == 0:
        for title, body, author, pinned in ANNOUNCEMENTS:
            conn.execute(
                "INSERT INTO announcements (title, body, created_by, pinned) VALUES (?,?,?,?)",
                (title, body, author, pinned))

    # 6) Initial upcoming meetings + room bookings (real schedule records, no fabricated outcomes)
    if conn.execute("SELECT COUNT(*) FROM meetings").fetchone()[0] == 0:
        room = conn.execute("SELECT id FROM workplace_rooms WHERE code='HALL-01'").fetchone()
        board = conn.execute("SELECT id FROM workplace_rooms WHERE code='BRD-01'").fetchone()
        now = datetime.now(timezone.utc)
        first = (now + timedelta(days=1)).replace(hour=15, minute=0, second=0, microsecond=0).strftime("%Y-%m-%d %H:%M:%S")
        second = (now + timedelta(days=2)).replace(hour=11, minute=0, second=0, microsecond=0).strftime("%Y-%m-%d %H:%M:%S")
        first_end = (now + timedelta(days=1)).replace(hour=16, minute=0, second=0, microsecond=0).strftime("%Y-%m-%d %H:%M:%S")
        second_end = (now + timedelta(days=2)).replace(hour=12, minute=0, second=0, microsecond=0).strftime("%Y-%m-%d %H:%M:%S")
        attendees = [e["id"] for e in emps if e["employee_id"] in ("AIC-0001", "AIC-0002", "AIC-0004", "AIC-0019", "AIC-0043", "AIC-0097", "AIC-0098")]
        if room:
            cur = conn.execute(
                """INSERT INTO meetings (title, room_id, host_employee_id, scheduled_at, duration_min,
                   attendee_ids_json, agenda, status, created_by)
                   VALUES (?,?,?,?,?,?,?,'scheduled','CEO')""",
                ("Executive Leadership Briefing", room["id"], coo["id"] if coo else None, first, 60,
                 json.dumps(attendees), "Department status, blockers, CEO priorities, approvals queue."))
            conn.execute(
                """INSERT INTO room_bookings (room_id, meeting_id, title, organizer_employee_id, start_at, end_at)
                   VALUES (?,?,?,?,?,?)""",
                (room["id"], cur.lastrowid, "Executive Leadership Briefing", coo["id"] if coo else None, first, first_end))
        if board and pay:
            cur = conn.execute(
                """INSERT INTO meetings (title, room_id, host_employee_id, scheduled_at, duration_min,
                   attendee_ids_json, agenda, status, created_by)
                   VALUES (?,?,?,?,?,?,?,'scheduled','CEO')""",
                ("CEO & PA Weekly Planning", board["id"], pay["id"], second, 60,
                 json.dumps([pay["id"]] + ([coo["id"]] if coo else [])),
                 "Calendar review, task routing, approvals and workplace readiness."))
            conn.execute(
                """INSERT INTO room_bookings (room_id, meeting_id, title, organizer_employee_id, start_at, end_at)
                   VALUES (?,?,?,?,?,?)""",
                (board["id"], cur.lastrowid, "CEO & PA Weekly Planning", pay["id"], second, second_end))
