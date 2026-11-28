#!/usr/bin/env python3
"""Check Cloudflare zone status + DNS records (reads creds.json)."""
import json, os, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, "creds.json"), encoding="utf-8") as f:
    cfg = json.load(f)["cloudflare"]

TOKEN = cfg.get("api_token", "")
ZONE = cfg.get("zone_id", "")
BASE = "https://api.cloudflare.com/client/v4"

def api(path):
    req = urllib.request.Request(BASE + path, headers={
        "Authorization": "Bearer " + TOKEN,
        "Content-Type": "application/json",
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))

if not TOKEN:
    print("no token in creds.json")
    raise SystemExit(1)

print("== zone ==")
z = api(f"/zones/{ZONE}")
if not z.get("success"):
    print("CF API error:", json.dumps(z.get("errors"), ensure_ascii=False))
else:
    r = z["result"]
    print("name:", r.get("name"))
    print("status:", r.get("status"))
    print("paused:", r.get("paused"))
    print("type:", r.get("type"))
    print("name_servers (需在注册商设置):")
    for ns in r.get("name_servers", []):
        print("  -", ns)

print("== dns records ==")
d = api(f"/zones/{ZONE}/dns_records?per_page=100")
if d.get("success"):
    for rec in d["result"]:
        print(f"  {rec['type']:5} {rec['name']:32} {rec['content']}  proxied={rec.get('proxied')}")
else:
    print("error:", json.dumps(d.get("errors"), ensure_ascii=False))
