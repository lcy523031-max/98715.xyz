#!/usr/bin/env python3
"""解析汽水音乐短链接，提取 track_id + 歌曲信息 + 探测音频 URL"""
import json, re, subprocess, sys

codes = [
    ('Normal No More', 'i4dFQnWv'),
    ('我们都是渺小真实存在(励志版DJ)', 'i4dF57cB'),
    ('雨爱', 'i4dFybTd'),
    ('未来是否漫长遥远(DJ节奏版)', 'i4dFAFo2'),
    ('Alone Run', 'i4dFNcxg'),
    ('我们俩', 'i4dF24WU'),
    ('越来越不懂', 'i4dFM6wW'),
    ('红色高跟鞋', 'i4dFudRL'),
    ('心墙', 'i4dFuPpJ'),
    ('爱情讯息', 'i4dFrggw'),
    ('胜你无需第二剑', 'i4dF9p7B'),
]

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def curl(url):
    r = subprocess.run(['curl', '-sL', '--max-time', '25', '-A', UA, url],
                       capture_output=True, text=True, timeout=30)
    return r.stdout

def get_track_id(code):
    html = curl('https://qishui.douyin.com/s/' + code + '/')
    # 用 -I 拿重定向 Location
    r = subprocess.run(['curl', '-sI', '--max-time', '20', '-A', UA,
                        'https://qishui.douyin.com/s/' + code + '/'],
                       capture_output=True, text=True, timeout=25)
    m = re.search(r'track_id=(\d+)', r.stdout)
    return m.group(1) if m else None

print('解析 track_id + 探测音频 URL ...')
for title, code in codes:
    tid = get_track_id(code)
    print(f'\n=== {title} ({code}) track_id={tid} ===')
    if not tid:
        print('  [失败] 未解析到 track_id')
        continue
    url = f'https://music.douyin.com/qishui/share/track?track_id={tid}'
    html = curl(url)
    # 探测音频 URL（各种可能的字段）
    audio_hints = re.findall(r'https?://[^"\'\\ ]*?\.(?:mp3|m4a|aac|flac)[^"\'\\ ]*', html)
    play_urls = re.findall(r'["\'](?:play_url|playUrl|play_addr|playAddr)["\']\s*:\s*["\']([^"\']+)', html)
    cover = re.search(r'(https?://[^"\'\s]+?\.(?:jpg|jpeg|png|webp))', html)
    if audio_hints:
        print('  音频直链候选:', audio_hints[:2])
    if play_urls:
        print('  play_url:', play_urls[:2])
    if cover:
        print('  封面:', cover.group(1)[:120])
    if not audio_hints and not play_urls:
        print('  [无音频直链] 音频由加密签名 API 动态加载，无法从页面提取')
