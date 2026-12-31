"""Update employee provider/models to OpenRouter with department-based key assignment."""
import sqlite3

conn = sqlite3.connect('data/company.db')
conn.row_factory = sqlite3.Row
c = conn.cursor()

# Department -> (provider, model) mapping
# Key 1 (ITD): Code/Dev focus
# Key 2 (EXEC, HR, OPS): Management/Planning
# Key 3 (FIN, SAL, MKT): Business/Finance/Sales
# Key 4 (RES, LEG, SUP, SEC): Research/Legal/Support/Security

DEPT_MODEL_MAP = {
    "ITD": ("openrouter", "anthropic/claude-3.5-sonnet"),        # Key 1: Best for code
    "EXEC": ("openrouter", "anthropic/claude-3.5-sonnet"),        # Key 2: COO/Management
    "HR": ("openrouter", "anthropic/claude-3.5-sonnet"),          # Key 2: People ops
    "OPS": ("openrouter", "anthropic/claude-3.5-sonnet"),         # Key 2: Operations
    "FIN": ("openrouter", "google/gemini-2.5-pro"),               # Key 3: Finance/Analysis
    "SAL": ("openrouter", "anthropic/claude-3.5-sonnet"),         # Key 3: Sales
    "MKT": ("openrouter", "google/gemini-2.5-pro"),               # Key 3: Marketing/Content
    "RES": ("openrouter", "google/gemini-2.5-pro"),               # Key 4: Research
    "LEG": ("openrouter", "meta-llama/llama-3.3-70b-instruct"),   # Key 4: Legal/Compliance
    "SUP": ("openrouter", "meta-llama/llama-3.3-70b-instruct"),   # Key 4: Support
    "SEC": ("openrouter", "meta-llama/llama-3.3-70b-instruct"),   # Key 4: Security
}

# Update employees
updated = 0
for dept_code, (provider, model) in DEPT_MODEL_MAP.items():
    c.execute("""
        UPDATE employees 
        SET provider_id = ?, model = ?, temperature = 0.3
        WHERE department_id = (SELECT id FROM departments WHERE code = ?)
    """, (provider, model, dept_code))
    updated += c.rowcount
    print(f"  {dept_code}: {c.rowcount} employees -> {provider} / {model}")

conn.commit()
print(f"\nTotal updated: {updated}")

# Verify
c.execute("""
    SELECT d.code, e.provider_id, e.model, COUNT(*) as cnt
    FROM employees e
    JOIN departments d ON d.id = e.department_id
    GROUP BY d.code, e.provider_id, e.model
    ORDER BY d.code
""")
for r in c.fetchall():
    print(f"  {r['code']}: {r['provider_id']} / {r['model']} = {r['cnt']} agents")

conn.close()