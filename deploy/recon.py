#!/usr/bin/env python3
"""Read-only reconnaissance of the target server over SSH (paramiko)."""
import json, os
import paramiko

HERE = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(HERE, "creds.json"), encoding="utf-8") as f:
    cfg = json.load(f)["server"]

c = paramiko.SSHClient()
c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
c.connect(
    hostname=cfg["host"],
    port=cfg.get("port", 22),
    username=cfg["user"],
    password=cfg.get("password", ""),
    timeout=20,
    look_for_keys=False,
    allow_agent=False,
    banner_timeout=20,
    auth_timeout=20,
)

CMDS = [
    ("系统内核", "uname -a"),
    ("系统发行版", "cat /etc/os-release 2>/dev/null | head -14"),
    ("当前身份", "id"),
    ("运行时长", "uptime"),
    ("磁盘", "df -h /"),
    ("内存", "free -h"),
    ("架构/CPU", "uname -m && (lscpu 2>/dev/null | grep -i 'model name' | head -1)"),
    ("监听端口", "(ss -tlnp 2>/dev/null || netstat -tlnp 2>/dev/null) | head -40"),
    ("包管理器", "for p in apt apt-get yum dnf apk pacman; do command -v $p >/dev/null 2>&1 && { echo pkg=$p; break; }; done"),
    ("已有工具", "echo node=$(node -v 2>/dev/null); echo npm=$(npm -v 2>/dev/null); nginx -v 2>&1; docker --version 2>/dev/null; echo python3=$(python3 --version 2>/dev/null); git --version 2>/dev/null; curl --version 2>/dev/null | head -1"),
    ("现有站点/服务", "ls -la /var/www 2>/dev/null; echo '--- nginx conf ---'; ls -la /etc/nginx 2>/dev/null; echo '--- running services ---'; systemctl list-units --type=service --state=running --no-pager 2>/dev/null | head -40"),
]

for label, cmd in CMDS:
    print("=" * 64)
    print("## " + label)
    print("=" * 64)
    try:
        _, out, err = c.exec_command(cmd, timeout=60)
        o = out.read().decode("utf-8", "replace")
        e = err.read().decode("utf-8", "replace")
        code = out.channel.recv_exit_status()
        print(o if o.strip() else "(no stdout)")
        if e.strip():
            print("[stderr]", e.strip())
        print("[exit=%d]" % code)
    except Exception as ex:
        print("[error]", ex)

c.close()
