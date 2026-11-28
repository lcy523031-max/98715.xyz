#!/usr/bin/env python3
"""批量下载 11 首歌（音频 + 封面）到服务器，输出导入 JSON"""
import json, subprocess, urllib.parse, secrets, os, sys

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
BASE = 'https://flac.music.hi.cn/'
MUSIC_DIR = '/opt/98715/portal/data/music'
UPLOADS_DIR = '/opt/98715/portal/data/uploads'

# (最终歌名, 搜索关键词)
songs = [
    ('Normal No More', 'Normal No More'),
    ('我们都是渺小真实存在', '我们都是渺小真实存在 DJ'),
    ('雨爱', '雨爱 杨丞琳'),
    ('未来是否漫长遥远', '未来是否漫长遥远 DJ'),
    ('Alone Run', 'Alone Run'),
    ('我们俩', '我们俩 郭顶'),
    ('越来越不懂', '越来越不懂 蔡健雅'),
    ('红色高跟鞋', '红色高跟鞋 蔡健雅'),
    ('心墙', '心墙 郭静'),
    ('爱情讯息', '爱情讯息'),
    ('胜你无需第二剑', '胜你无需第二剑'),
]

os.makedirs(MUSIC_DIR, exist_ok=True)
os.makedirs(UPLOADS_DIR, exist_ok=True)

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
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=130)
    if r.returncode != 0:
        return False
    return os.path.exists(dest) and os.path.getsize(dest) > 1000

results = []
failed = []

for idx, (title, kw) in enumerate(songs, 1):
    print(f'\n[{idx}/11] {title} (搜: {kw})')
    try:
        txt = post('search', {'platform': 'kuwo', 'keyword': kw, 'page': '1', 'size': '5'})
        d = json.loads(txt)
        if d.get('code') != 0 or not d.get('data', {}).get('list'):
            failed.append(title)
            print('  [失败] 搜索无结果')
            continue
        song = d['data']['list'][0]
        sname = song.get('name', title)
        artist = song.get('artist', '')
        pic_url = song.get('pic_url', '')
        print(f'  匹配: {sname} - {artist}')

        # 选 mp3 320 > 128 > flac
        minfo = song.get('minfo', [])
        chosen = None
        for pref in [('mp3', '320'), ('mp3', '128'), ('mp3', '192'), ('flac', '2000')]:
            for m in minfo:
                if m.get('format') == pref[0] and m.get('bitrate') == pref[1]:
                    chosen = m
                    break
            if chosen:
                break
        if not chosen and minfo:
            chosen = minfo[0]
        if not chosen:
            failed.append(title)
            print('  [失败] 无音频格式')
            continue
        fmt = chosen.get('format', 'mp3')
        print(f'  格式: {fmt} {chosen.get("bitrate")}kbps')

        # getUrl
        rtxt = post('getUrl', {
            'platform': 'kuwo', 'songid': song['id'],
            'format': fmt, 'bitrate': chosen['bitrate'],
            'time': str(song.get('time', '')), 'sign': song.get('sign', ''),
        })
        rd = json.loads(rtxt)
        if rd.get('code') != 0 or not rd.get('data', {}).get('url'):
            failed.append(title)
            print(f'  [失败] getUrl: {rtxt[:100]}')
            continue
        audio_url = rd['data']['url']

        # 下载音频
        ext = '.mp3' if fmt == 'mp3' else '.flac'
        mname = secrets.token_hex(16) + ext
        mpath = os.path.join(MUSIC_DIR, mname)
        print(f'  下载音频...')
        if not download(audio_url, mpath, referer='https://www.kuwo.cn/'):
            # 尝试不带 referer
            if not download(audio_url, mpath):
                failed.append(title)
                print('  [失败] 音频下载失败')
                continue
        msize = os.path.getsize(mpath)
        print(f'  音频已下载: {msize//1024}KB')

        # 下载封面
        cover = ''
        if pic_url:
            cext = '.jpg'
            if '.png' in pic_url:
                cext = '.png'
            cname = secrets.token_hex(16) + cext
            cpath = os.path.join(UPLOADS_DIR, cname)
            if download(pic_url, cpath):
                cover = '/api/portal/uploads/' + cname
                print(f'  封面已下载')
            else:
                print('  [警告] 封面下载失败，跳过')

        results.append({
            'title': sname,
            'artist': artist,
            'url': '/api/portal/music-files/' + mname,
            'cover': cover,
        })
        print(f'  [OK] {sname}')
    except Exception as e:
        failed.append(title)
        print(f'  [异常] {e}')

out = {'music': results}
open('/tmp/music_import.json', 'w', encoding='utf-8').write(json.dumps(out, ensure_ascii=False, indent=2))
print(f'\n\n=== 完成 ===')
print(f'成功 {len(results)} 首，失败 {len(failed)} 首')
if failed:
    print('失败:', failed)
print('清单已写入 /tmp/music_import.json')
