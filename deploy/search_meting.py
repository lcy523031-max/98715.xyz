#!/usr/bin/env python3
"""用 Meting 聚合 API + 酷狗 API 搜索歌曲，获取音频直链"""
import json, subprocess, urllib.parse

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

songs = [
    'Normal No More',
    '我们都是渺小真实存在',
    '雨爱 杨丞琳',
    '未来是否漫长遥远',
    'Alone Run',
    '我们俩 郭顶',
    '越来越不懂 蔡健雅',
    '红色高跟鞋 蔡健雅',
    '心墙 郭静',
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

def meting_search(kw, server='netease'):
    url = f'https://api.injahow.cn/meting/?server={server}&type=search&title={urllib.parse.quote(kw)}'
    return curl(url)

def meting_song(song_id, server='netease'):
    url = f'https://api.injahow.cn/meting/?server={server}&type=song&id={song_id}'
    return curl(url)

def kugou_search(kw):
    url = 'http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=' + urllib.parse.quote(kw) + '&page=1&pagesize=5&showtype=1'
    return curl(url)

def kugou_url(hashv):
    url = 'http://www.kugou.com/yy/index.php?r=play/getdata&hash=' + hashv
    return curl(url)

print('=== 尝试 Meting 聚合 API ===')
for kw in songs:
    txt = meting_search(kw)
    try:
        d = json.loads(txt)
        if isinstance(d, list) and d:
            s = d[0]
            sid = s.get('id')
            name = s.get('name')
            artists = s.get('artists') or s.get('artist') or ''
            stxt = meting_song(sid)
            try:
                sd = json.loads(stxt)
                url = sd[0].get('url') if isinstance(sd, list) and sd else None
                print(f'{kw} -> {name} - {artists} | url={"有:"+url[:80] if url else "无"}')
            except Exception:
                print(f'{kw} -> {name} - {artists} | url解析失败: {stxt[:60]}')
        else:
            print(f'{kw} -> [Meting 无结果] {txt[:80]}')
    except Exception as e:
        print(f'{kw} -> [解析异常] {txt[:100]}')
