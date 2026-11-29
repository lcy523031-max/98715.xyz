#!/usr/bin/env python3
"""连接内网家用服务器（通过 FRP 公网 6000 端口），执行命令。"""
import sys, os, json
import paramiko

_HERE = os.path.dirname(os.path.abspath(__file__))
_SECRETS = os.path.join(_HERE, '..', 'homelab', '.secrets')
_cfg = dict(line.strip().split('=', 1) for line in open(_SECRETS, encoding='utf-8') if '=' in line and not line.startswith('#'))
HOST = _cfg['INNER_HOST']
PORT = int(_cfg['INNER_PORT'])
USER = _cfg['INNER_USER']
PASSWORD = _cfg['INNER_PASSWORD']

def connect():
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(
        hostname=HOST, port=PORT,
        username=USER, password=PASSWORD,
        timeout=25, look_for_keys=False, allow_agent=False,
        banner_timeout=25, auth_timeout=25,
    )
    return c

def run(cmd, timeout=300):
    c = connect()
    try:
        _, out, err = c.exec_command(cmd, timeout=timeout)
        o = out.read().decode('utf-8', 'replace')
        e = err.read().decode('utf-8', 'replace')
        code = out.channel.recv_exit_status()
        return code, o, e
    finally:
        c.close()

if __name__ == '__main__':
    cmd = ' '.join(sys.argv[1:]) if len(sys.argv) > 1 else sys.stdin.read()
    code, o, e = run(cmd)
    if o:
        sys.stdout.write(o)
    if e:
        sys.stderr.write(e)
    sys.exit(code)
