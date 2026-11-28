#!/usr/bin/env python3
"""Add DNS A records: 98715.xyz / www / blog / panel -> 64.83.41.12 (proxied)."""
import json, os, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, "creds.json"), encoding="utf-8") as f:
    cfg = json.load(f)["cloudflare"]

TOKEN = cfg["api_token"]
ZONE = cfg["zone_id"]
BASE = "https://api.cloudflare.com/client/v4"
SERVER_IP = "64.83.41.12"

def api(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method, headers={
        "Authorization": "Bearer " + TOKEN,
        "Content-Type": "application/json",
    })
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8"))

def list_records():
    return api("GET", f"/zones/{ZONE}/dns_records?per_page=100")["result"]

RECORDS = [
    {"name": "98715.xyz", "type": "A", "content": SERVER_IP, "proxied": True},
    {"name": "www.98715.xyz", "type": "A", "content": SERVER_IP, "proxied": True},
    {"name": "blog.98715.xyz", "type": "A", "content": SERVER_IP, "proxied": True},
    {"name": "panel.98715.xyz", "type": "A", "content": SERVER_IP, "proxied": True},
]

existing = {(r["type"], r["name"]) for r in list_records()}

for rec in RECORDS:
    key = (rec["type"], rec["name"])
    if key in existing:
        print(f"skip (exists): {rec['type']} {rec['name']}")
        continue
    res = api("POST", f"/zones/{ZONE}/dns_records", body=rec)
    if res.get("success"):
        print(f"created: {rec['type']} {rec['name']} -> {rec['content']} proxied={rec['proxied']}")
    else:
        print(f"FAILED: {rec['name']} -> {json.dumps(res.get('errors'), ensure_ascii=False)}")

print("done")
