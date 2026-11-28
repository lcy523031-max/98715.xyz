#!/usr/bin/env python3
"""测试 getUrl 获取音频直链"""
import json, subprocess, urllib.parse

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def post(url, data, referer='https://flac.music.hi.cn/'):
    body = urllib.parse.urlencode(data)
    r = subprocess.run(['curl', '-s', '--max-time', '25', '-A', UA, '-e', referer,
                        '-H', 'Content-Type: application/x-www-form-urlencoded;charset=UTF-8',
                        '-d', body, url],
                       capture_output=True, text=True, timeout=30)
    return r.stdout

# 先搜索拿 sign/time
kw = '红色高跟鞋'
txt = post('https://flac.music.hi.cn/ajax.php?act=search',
           {'platform': 'kuwo', 'keyword': kw, 'page': '1', 'size': '3'})
d = json.loads(txt)
song = d['data']['list'][0]
print('歌曲:', song['name'], '-', song['artist'])
print('id:', song['id'], 'time:', song['time'], 'sign:', song['sign'])

# 选 mp3 320kbps
for m in song['minfo']:
    print('  minfo:', m)

# getUrl
mp3 = next((m for m in song['minfo'] if m['format'] == 'mp3' and m['bitrate'] == '320'), None) or song['minfo'][0]
print('选择格式:', mp3)

rtxt = post('https://flac.music.hi.cn/ajax.php?act=getUrl', {
    'platform': 'kuwo',
    'songid': song['id'],
    'format': mp3['format'],
    'bitrate': mp3['bitrate'],
    'time': str(song['time']),
    'sign': song['sign'],
})
print('getUrl 返回:', rtxt[:500])
