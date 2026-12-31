import sqlite3
conn = sqlite3.connect('data/company.db')
c = conn.cursor()

# Check existing providers
c.execute("SELECT provider_id, label, default_model, enabled FROM provider_configs")
for r in c.fetchall():
    print(r)

# Add NVIDIA provider if not exists
c.execute("SELECT 1 FROM provider_configs WHERE provider_id = 'nvidia'")
if not c.fetchone():
    c.execute("""
        INSERT INTO provider_configs (provider_id, label, default_model, enabled, updated_at)
        VALUES (?, ?, ?, 1, ?)
    """, ("nvidia", "NVIDIA (NIM)", "nvidia/nemotron-3-ultra", "2026-12-30 12:00:00"))
    conn.commit()
    print("Added NVIDIA provider")
else:
    print("NVIDIA already exists")

conn.close()