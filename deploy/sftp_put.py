#!/usr/bin/env python3
"""Upload a local file or directory to the server over SFTP (paramiko)."""
import json, os, sys
import paramiko

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, "creds.json"), encoding="utf-8") as f:
    cfg = json.load(f)["server"]

SKIP_DIRS = {"node_modules", ".git", "data", "__pycache__", "uploads"}

def main():
    local = sys.argv[1]
    remote = sys.argv[2]
    t = paramiko.Transport((cfg["host"], cfg.get("port", 22)))
    t.connect(username=cfg["user"], password=cfg.get("password", ""))
    sftp = paramiko.SFTPClient.from_transport(t)

    def ensure_dir(d):
        try:
            sftp.stat(d)
        except IOError:
            sftp.mkdir(d)

    if os.path.isdir(local):
        ensure_dir(remote)
        for root, dirs, files in os.walk(local):
            dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
            rel = os.path.relpath(root, local)
            rd = remote if rel == "." else remote + "/" + rel.replace("\\", "/")
            ensure_dir(rd)
            for fn in files:
                sftp.put(os.path.join(root, fn), rd + "/" + fn)
        print("uploaded dir", local, "->", remote)
    else:
        sftp.put(local, remote)
        print("uploaded", local, "->", remote)

    sftp.close()
    t.close()

if __name__ == "__main__":
    main()
