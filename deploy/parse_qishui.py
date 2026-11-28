#!/usr/bin/env python3
"""解析 11 首歌的标题/歌手/封面，输出 JSON，并下载封面"""
import json, re, subprocess, os

tracks = [
    ('Normal No More', '7676696753634052159'),
    ('我们都是渺小真实存在(励志版DJ)', '7705272805080451123'),
    ('雨爱', '6696408181523875842'),
    ('未来是否漫长遥远(DJ节奏版)', '7706472473663506467'),
    ('Alone Run', '7702288721739860019'),
    ('我们俩', '7631943856258566161'),
    ('越来越不懂', '7068138002643437570'),
    ('红色高跟鞋', '7068138081588611073'),
    ('心墙', '7169644136629274663'),
    ('爱情讯息', '7168547177562638340'),
    ('胜你无需第二剑', '7697851141577246756'),
]

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def curl(url):
    r = subprocess.run(['curl', '-sL', '--max-time', '25', '-A', UA, url],
                       capture_output=True, text=True, timeout=30)
    return r.stdout

result = []
for title, tid in tracks:
    url = f'https://music.douyin.com/qishui/share/track?track_id={tid}'
    html = curl(url)
    # og:title 歌曲名 + 歌手
    og_title = re.search(r'property="og:title"\s+content="([^"]+)"', html) or \
               re.search(r'<title>([^<]+)</title>', html)
    og_image = re.search(r'property="og:image"\s+content="([^"]+)"', html) or \
               re.search(r'property="og:image:url"\s+content="([^"]+)"', html)
    # 歌手：页面里 "XX关注" 或 og:title 里的 @ 后
    artist = re.search(r'([\u4e00-\u9fa5A-Za-z0-9_·\-]+)关注', html)
    cover = og_image.group(1) if og_image else ''
    # 封面 URL 解码 &amp;
    cover = cover.replace('&amp;', '&')
    song_title = og_title.group(1) if og_title else title
    # og:title 通常是 "歌曲名 - 歌手" 或 "歌曲名@汽水音乐"
    song_title = re.sub(r'[-@].*$', '', song_title).strip()
    artist_name = artist.group(1) if artist else ''
    result.append({'title': song_title, 'artist': artist_name, 'cover': cover, 'track_id': tid})
    print(f'{song_title} | {artist_name} | {cover[:80]}')

open('/tmp/qishui_tracks.json', 'w', encoding='utf-8').write(json.dumps(result, ensure_ascii=False, indent=2))
print('\n已保存 /tmp/qishui_tracks.json')
