"""Assign 25 specific employees to Gemini models, rest stay on OpenRouter."""
import sqlite3

conn = sqlite3.connect('data/company.db')
conn.row_factory = sqlite3.Row
c = conn.cursor()

# Pick 25 employees across departments for Gemini (balanced selection)
# Using employee_id codes for clarity
GEMINI_EMPLOYEES = [
    # FIN (2/6) - finance analysis
    "AIC-0002", "AIC-0003",
    # MKT (3/9) - creative/content
    "AIC-0007", "AIC-0008", "AIC-0009",
    # RES (3/7) - research
    "AIC-0016", "AIC-0017", "AIC-0018",
    # ITD (5/37) - some devs on Gemini for variety
    "AIC-0019", "AIC-0020", "AIC-0021", "AIC-0022", "AIC-0023",
    # EXEC (2/7) - COO and chief of staff
    "AIC-0001", "AIC-0044",
    # SAL (2/8) - sales analysis
    "AIC-0004", "AIC-0005",
    # HR (2/7) - people analytics
    "AIC-0013", "AIC-0014",
    # OPS (2/6) - operations
    "AIC-0024", "AIC-0025",
    # LEG (1/6) - compliance
    "AIC-0026",
    # SUP (1/6) - support
    "AIC-0011",
    # SEC (1/4) - security
    "AIC-0098",
    # PA (1/1) - Evelyn
    "AIC-0097",
]

print("Assigning 25 employees to Gemini models...")
updated = 0
for emp_id in GEMINI_EMPLOYEES:
    c.execute("""
        UPDATE employees 
        SET provider_id = 'gemini', model = 'gemini-2.5-pro', temperature = 0.4
        WHERE employee_id = ?
    """, (emp_id,))
    if c.rowcount > 0:
        updated += 1
        # Show what we changed
        c.execute("SELECT name, designation FROM employees WHERE employee_id = ?", (emp_id,))
        r = c.fetchone()
        print(f"  {emp_id}: {r['name']} ({r['designation']}) -> gemini/gemini-2.5-pro")
    else:
        print(f"  {emp_id}: NOT FOUND")

conn.commit()
print(f"\nTotal updated to Gemini: {updated}")

# Verify final state
c.execute("""
    SELECT d.code, e.provider_id, e.model, COUNT(*) as cnt
    FROM employees e
    JOIN departments d ON d.id = e.department_id
    GROUP BY d.code, e.provider_id, e.model
    ORDER BY d.code
""")
print("\nFinal distribution:")
for r in c.fetchall():
    print(f"  {r['code']}: {r['provider_id']} / {r['model']} = {r['cnt']} agents")

# Total counts
c.execute("SELECT provider_id, COUNT(*) as cnt FROM employees GROUP BY provider_id")
print("\nProvider totals:")
for r in c.fetchall():
    print(f"  {r['provider_id']}: {r['cnt']} agents")

conn.close()