import sqlite3
conn = sqlite3.connect('data/company.db')
conn.row_factory = sqlite3.Row
c = conn.cursor()
c.execute('SELECT id, employee_id, name, designation, provider_id, model FROM employees WHERE provider_id LIKE ? OR model LIKE ? OR model LIKE ? ORDER BY id', ('%gemini%', '%gemini%', '%Gemini%'))
rows = c.fetchall()
for r in rows:
    print(f'{r["id"]:3d} | {r["employee_id"]:10s} | {r["name"]:25s} | {r["designation"]:35s} | {r["provider_id"] or "-":15s} | {r["model"] or "-"}')