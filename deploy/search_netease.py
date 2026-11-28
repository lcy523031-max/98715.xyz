#!/usr/bin/env python3
"""用网易云音乐公开 API 搜索歌曲，获取音频直链（尝试）"""
import json, subprocess, re, urllib.parse

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
REF = 'https://music.163.com'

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

def curl(url, referer=REF):
    r = subprocess.run(['curl', '-s', '--max-time', '20', '-A', UA, '-e', referer, url],
                       capture_output=True, text=True, timeout=25)
    return r.stdout

def search(kw):
    url = 'https://music.163.com/api/search/get/web?s=' + urllib.parse.quote(kw) + '&type=1&limit=5&offset=0'
    txt = curl(url)
    try:
        d = json.loads(txt)
        songs = d.get('result', {}).get('songs', [])
        return songs
    except Exception as e:
        return []

def get_url(song_id):
    url = f'https://music.163.com/api/song/enhance/player/url?id={song_id}&ids=[{song_id}]&br=320000'
    txt = curl(url)
    try:
        d = json.loads(txt)
        data = d.get('data', [])
        if data:
            return data[0].get('url')
    except Exception:
        pass
    return None

for kw in songs:
    print(f'\n=== 搜索: {kw} ===')
    try:
        results = search(kw)
    except Exception as e:
        print('  搜索异常:', e)
        continue
    if not results:
        print('  [无结果]')
        continue
    for s in results[:3]:
        sid = s.get('id')
        name = s.get('name')
        artists = ', '.join(a.get('name', '') for a in (s.get('artists') or []))
        url = get_url(sid)
        print(f'  #{sid} {name} - {artists} | url={"有" if url else "无(可能VIP/下架)"}')
        if url:
            print(f'    音频: {url[:120]}')
