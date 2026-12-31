import sqlite3
conn = sqlite3.connect('data/company.db')
conn.row_factory = sqlite3.Row
c = conn.cursor()
c.execute('''
    SELECT d.code, e.provider_id, e.model, COUNT(*) as cnt
    FROM employees e
    JOIN departments d ON d.id = e.department_id
    GROUP BY d.code, e.provider_id, e.model
    ORDER BY d.code
''')
for r in c.fetchall():
    print(f'  {r["code"]}: {r["provider_id"]} / {r["model"]} = {r["cnt"]} agents')