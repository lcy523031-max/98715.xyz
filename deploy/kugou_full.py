#!/usr/bin/env python3
"""酷狗完整音频流程：搜索 → getSongInfo → trackercdn 签名"""
import json, subprocess, hashlib, urllib.parse

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'

def curl(url, referer=None):
    cmd = ['curl', '-sL', '--max-time', '20', '-A', UA]
    if referer:
        cmd += ['-e', referer]
    cmd += [url]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=25)
    return r.stdout

# 测试: 红色高跟鞋 蔡健雅
kw = '红色高跟鞋'
txt = curl('http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=' + urllib.parse.quote(kw) + '&page=1&pagesize=3&showtype=1')
d = json.loads(txt)
infos = d.get('data', {}).get('info', [])

for info in infos[:1]:
    songname = info.get('songname')
    hashv = info.get('hash')
    album_id = info.get('album_id', '')
    print(f'{songname} hash={hashv} album_id={album_id}')

    # getSongInfo 拿完整信息
    info_txt = curl('https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=' + hashv)
    try:
        idata = json.loads(info_txt)
        print('  getSongInfo keys:', list(idata.keys())[:15])
        print('  extra:', json.dumps(idata.get('extra', {}), ensure_ascii=False)[:200])
        album_id = idata.get('album_id') or album_id
    except Exception as e:
        print('  getSongInfo解析失败')

    # trackercdn 签名
    key = hashlib.md5((hashv + 'kgcloudv2').encode()).hexdigest()
    turl = f'http://trackercdn.kugou.com/i/v2/?cmd=25&hash={hashv}&key={key}&album_id={album_id}&behavior=play'
    print('  trackercdn URL:', turl)
    ttxt = curl(turl)
    print('  trackercdn 返回:', ttxt[:300])
