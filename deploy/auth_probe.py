#!/usr/bin/env python3
"""Probe which SSH auth methods the server advertises for root (no brute force)."""
import paramiko

HOST, PORT, USER = "64.83.41.12", 22, "root"

t = paramiko.Transport((HOST, PORT))
t.start_client(timeout=20)
print("server host key:", t.get_remote_server_key().get_name())
print("server banner:", t.remote_version)
try:
    r = t.auth_none(USER)
    print("auth_none unexpectedly succeeded:", r)
except paramiko.BadAuthenticationType as e:
    print("allowed auth methods for user '%s':" % USER, e.allowed_types)
except Exception as e:
    print("other error:", type(e).__name__, e)
t.close()
