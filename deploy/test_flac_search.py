#!/usr/bin/env python3
"""测试 flac.music.hi.cn 搜索接口 + 获取音频直链"""
import json, subprocess, urllib.parse

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def post(url, data, referer='https://flac.music.hi.cn/'):
    body = urllib.parse.urlencode(data)
    r = subprocess.run(['curl', '-s', '--max-time', '25', '-A', UA, '-e', referer,
                        '-H', 'Content-Type: application/x-www-form-urlencoded;charset=UTF-8',
                        '-d', body, url],
                       capture_output=True, text=True, timeout=30)
    return r.stdout

# 测试搜索
kw = '红色高跟鞋'
txt = post('https://flac.music.hi.cn/ajax.php?act=search',
           {'platform': 'kuwo', 'keyword': kw, 'page': '1', 'size': '5'})
print('搜索返回:', txt[:800])
try:
    d = json.loads(txt)
    print('\n返回结构 keys:', list(d.keys()) if isinstance(d, dict) else 'list')
    # 找歌曲列表
    songs = d.get('data', {}).get('list', []) if isinstance(d, dict) else d
    if isinstance(d, dict) and 'data' in d:
        data = d['data']
        if isinstance(data, dict):
            songs = data.get('list') or data.get('songs') or data.get('data') or []
        elif isinstance(data, list):
            songs = data
        print('歌曲数:', len(songs) if isinstance(songs, list) else 'N/A')
        if isinstance(songs, list) and songs:
            s0 = songs[0]
            print('第一首 keys:', list(s0.keys()) if isinstance(s0, dict) else 'N/A')
            print('第一首:', json.dumps(s0, ensure_ascii=False)[:400])
except Exception as e:
    print('解析失败:', e)
