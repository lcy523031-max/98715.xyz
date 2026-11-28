#!/usr/bin/env python3
"""酷狗 play_url 接口修正测试（https + 跟随重定向 + referer）"""
import json, subprocess

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

# 测试几个 hash
test_cases = [
    ('雨爱-杨丞琳', '2592ffa57a2d8b1a16f18d991b7098cd'),
    ('红色高跟鞋-蔡健雅', '055a804b8a3ccc05240d08f8ff1f7de8'),
    ('心墙-郭静', '97870f3d4b01a7822dc497c6127ea66d'),
]

def curl(url, referer=None, headers=None):
    cmd = ['curl', '-sL', '--max-time', '20', '-A', UA]
    if referer:
        cmd += ['-e', referer]
    if headers:
        for h in headers:
            cmd += ['-H', h]
    cmd += [url]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=25)
    return r.stdout

for name, hashv in test_cases:
    print(f'\n=== {name} (hash={hashv}) ===')
    # 方式1: https www.kugou.com
    txt = curl('https://www.kugou.com/yy/index.php?r=play/getdata&hash=' + hashv,
               referer='https://www.kugou.com/')
    print('  方式1:', txt[:150])
    # 方式2: wwwapi
    txt2 = curl('https://wwwapi.kugou.com/yy/index.php?r=play/getdata&hash=' + hashv,
                referer='https://www.kugou.com/')
    print('  方式2:', txt2[:150])
    # 方式3: mobilecdn
    txt3 = curl('https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=' + hashv)
    print('  方式3:', txt3[:150])
