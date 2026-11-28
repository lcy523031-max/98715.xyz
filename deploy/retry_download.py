#!/usr/bin/env python3
"""重试失败的 3 首歌，换搜索关键词"""
import json, subprocess, urllib.parse, secrets, os

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
BASE = 'https://flac.music.hi.cn/'
MUSIC_DIR = '/opt/98715/portal/data/music'
UPLOADS_DIR = '/opt/98715/portal/data/uploads'

# 多种关键词候选
retry = [
    ('未来是否漫长遥远', ['未来是否漫长遥远', '未来是否漫长遥远 DJ节奏']),
    ('我们俩', ['我们俩', '我们俩 郭顶', '我们俩 - 郭顶']),
    ('越来越不懂', ['越来越不懂', '越来越不懂 蔡健雅']),
]

def post(act, data):
    body = urllib.parse.urlencode(data)
    r = subprocess.run(['curl', '-s', '--max-time', '25', '-A', UA, '-e', BASE,
                        '-H', 'Content-Type: application/x-www-form-urlencoded;charset=UTF-8',
                        '-d', body, BASE + 'ajax.php?act=' + act],
                       capture_output=True, text=True, timeout=30)
    return r.stdout

def download(url, dest, referer=None):
    cmd = ['curl', '-sL', '--max-time', '120', '-A', UA, '-o', dest]
    if referer:
        cmd += ['-e', referer]
    cmd += [url]
    subprocess.run(cmd, capture_output=True, text=True, timeout=130)
    return os.path.exists(dest) and os.path.getsize(dest) > 1000

new_results = []

for title, kws in retry:
    done = False
    for kw in kws:
        print(f'\n=== {title} (搜: {kw}) ===')
        txt = post('search', {'platform': 'kuwo', 'keyword': kw, 'page': '1', 'size': '5'})
        try:
            d = json.loads(txt)
            lst = d.get('data', {}).get('list', [])
        except Exception:
            lst = []
        if not lst:
            print('  无结果，试下一个关键词')
            continue
        # 展示前3个结果
        for s in lst[:3]:
            print(f'  候选: {s.get("name")} - {s.get("artist")}')
        # 取第一首
        song = lst[0]
        sname = song.get('name', title)
        artist = song.get('artist', '')
        pic_url = song.get('pic_url', '')
        minfo = song.get('minfo', [])
        chosen = None
        for pref in [('mp3', '320'), ('mp3', '128'), ('mp3', '192')]:
            for m in minfo:
                if m.get('format') == pref[0] and m.get('bitrate') == pref[1]:
                    chosen = m
                    break
            if chosen:
                break
        if not chosen and minfo:
            chosen = minfo[0]
        if not chosen:
            print('  无音频格式')
            continue
        fmt = chosen.get('format', 'mp3')
        rtxt = post('getUrl', {
            'platform': 'kuwo', 'songid': song['id'],
            'format': fmt, 'bitrate': chosen['bitrate'],
            'time': str(song.get('time', '')), 'sign': song.get('sign', ''),
        })
        try:
            rd = json.loads(rtxt)
            audio_url = rd.get('data', {}).get('url', '')
        except Exception:
            audio_url = ''
        if not audio_url:
            print('  getUrl 失败:', rtxt[:80])
            continue
        ext = '.mp3' if fmt == 'mp3' else '.flac'
        mname = secrets.token_hex(16) + ext
        mpath = os.path.join(MUSIC_DIR, mname)
        if not download(audio_url, mpath, referer='https://www.kuwo.cn/'):
            print('  音频下载失败')
            continue
        cover = ''
        if pic_url:
            cext = '.png' if '.png' in pic_url else '.jpg'
            cname = secrets.token_hex(16) + cext
            cpath = os.path.join(UPLOADS_DIR, cname)
            if download(pic_url, cpath):
                cover = '/api/portal/uploads/' + cname
        new_results.append({'title': sname, 'artist': artist, 'url': '/api/portal/music-files/' + mname, 'cover': cover})
        print(f'  [OK] {sname} - {artist}')
        done = True
        break
    if not done:
        print(f'  [最终失败] {title}')

# 合并到已有清单
import json as _json
existing = _json.load(open('/tmp/music_import.json', encoding='utf-8'))
existing['music'].extend(new_results)
open('/tmp/music_import.json', 'w', encoding='utf-8').write(_json.dumps(existing, ensure_ascii=False, indent=2))
print(f'\n新增 {len(new_results)} 首，总计 {len(existing["music"])} 首')
