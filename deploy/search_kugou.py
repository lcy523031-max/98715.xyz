#!/usr/bin/env python3
"""酷狗音乐 API 搜索 + 获取播放地址"""
import json, subprocess, urllib.parse

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

songs = [
    'Normal No More',
    '我们都是渺小真实存在',
    '雨爱',
    '未来是否漫长遥远',
    'Alone Run',
    '我们俩',
    '越来越不懂',
    '红色高跟鞋',
    '心墙',
    '爱情讯息',
    '胜你无需第二剑',
]

def curl(url, referer=None):
    cmd = ['curl', '-s', '--max-time', '20', '-A', UA]
    if referer:
        cmd += ['-e', referer]
    cmd += [url]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=25)
    return r.stdout

for kw in songs:
    print(f'\n=== {kw} ===')
    txt = curl('http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=' + urllib.parse.quote(kw) + '&page=1&pagesize=3&showtype=1')
    try:
        d = json.loads(txt)
        infos = d.get('data', {}).get('info', [])
    except Exception:
        print('  搜索失败:', txt[:80])
        continue
    if not infos:
        print('  [无结果]')
        continue
    for info in infos[:2]:
        songname = info.get('songname', '')
        singername = info.get('singername', '')
        hashv = info.get('hash', '')
        print(f'  {songname} - {singername} (hash={hashv})')
        if hashv:
            utxt = curl('http://www.kugou.com/yy/index.php?r=play/getdata&hash=' + hashv)
            try:
                ud = json.loads(utxt)
                play_url = ud.get('data', {}).get('play_url', '')
                print(f'    play_url: {"有:"+play_url[:90] if play_url else "无"}')
            except Exception:
                print(f'    play_url解析失败: {utxt[:60]}')
