import urllib.request
import json

# Login
req = urllib.request.Request(
    "http://127.0.0.1:8000/api/auth/login",
    data=json.dumps({"username": "ceo", "password": "CEOjarvis2026Atlas"}).encode("utf-8"),
    headers={"Content-Type": "application/json"},
    method="POST",
)
with urllib.request.urlopen(req, timeout=5) as r:
    auth = json.loads(r.read().decode("utf-8"))
token = auth["token"]
print("Login OK")

# Check providers
req2 = urllib.request.Request(
    "http://127.0.0.1:8000/api/providers",
    headers={"Authorization": f"Bearer {token}"},
)
with urllib.request.urlopen(req2, timeout=5) as r:
    data = json.loads(r.read().decode("utf-8"))
    for p in data["providers"]:
        print(f"  {p['provider_id']}: configured={p['configured']}, enabled={p['enabled']}, base_url={p['base_url'] or '(not set)'}, env_var={p['env_var'] or '(not mapped)'}")
    
    print("\nEnv keys present:", data.get("env_keys_present", {}))