#!/usr/bin/env python3
"""Run a command on the target server over SSH (paramiko)."""
import json, os, sys
import paramiko

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, "creds.json"), encoding="utf-8") as f:
    cfg = json.load(f)["server"]

def connect():
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(
        hostname=cfg["host"], port=cfg.get("port", 22),
        username=cfg["user"], password=cfg.get("password", ""),
        timeout=20, look_for_keys=False, allow_agent=False,
        banner_timeout=20, auth_timeout=20,
    )
    return c

def run(cmd, timeout=300):
    c = connect()
    try:
        _, out, err = c.exec_command(cmd, timeout=timeout)
        o = out.read().decode("utf-8", "replace")
        e = err.read().decode("utf-8", "replace")
        code = out.channel.recv_exit_status()
        return code, o, e
    finally:
        c.close()

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] != "-":
        cmd = " ".join(sys.argv[1:])
    else:
        cmd = sys.stdin.read()
    code, o, e = run(cmd)
    if o:
        sys.stdout.write(o)
    if e:
        sys.stderr.write(e)
    sys.exit(code)
