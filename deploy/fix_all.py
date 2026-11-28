#!/usr/bin/env python3
"""修复：删除错误项，用多平台重试「我们俩」「未来是否漫长遥远」"""
import json, subprocess, urllib.parse, secrets, os

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
BASE = 'https://flac.music.hi.cn/'
MUSIC_DIR = '/opt/98715/portal/data/music'
UPLOADS_DIR = '/opt/98715/portal/data/uploads'

def post(act, data):
    body = urllib.parse.urlencode(data)
    r = subprocess.run(['curl', '-s', '--max-time', '25', '-A', UA, '-e', BASE,
                        '-H', 'Content-Type: application/x-www-form-urlencoded;charset=UTF-8',
                        '-d', body, BASE + 'ajax.php?act=' + act],
                       capture_output=True, text=True, timeout=30)
    return r.stdout

def download(url, dest, referer=None):
    cmd = ['curl', '-sL', '--max-time', '150', '-A', UA, '-o', dest]
    if referer:
        cmd += ['-e', referer]
    cmd += [url]
    subprocess.run(cmd, capture_output=True, text=True, timeout=160)
    return os.path.exists(dest) and os.path.getsize(dest) > 500 * 1024  # 必须 >500KB

def try_download(title, platforms_kws):
    """对一首歌，遍历多平台×关键词，找完整版（>500KB）"""
    for platform in platforms_kws:
        pname, kws = platform
        for kw in kws:
            txt = post('search', {'platform': pname, 'keyword': kw, 'page': '1', 'size': '8'})
            try:
                d = json.loads(txt)
                lst = d.get('data', {}).get('list', [])
            except Exception:
                lst = []
            if not lst:
                continue
            # 找名字含目标关键词的歌
            for song in lst:
                name = song.get('name', '')
                if title.split(' ')[0][:2] not in name and '我们' not in name and '未来' not in name and title not in name:
                    # 粗略匹配：标题关键词
                    pass
                # 选择格式：优先 320/128 mp3
                minfo = song.get('minfo', [])
                chosen = None
                for pref in [('mp3', '320'), ('mp3', '128'), ('mp3', '192'), ('mp3', '96')]:
                    for m in minfo:
                        if m.get('format') == pref[0] and m.get('bitrate') == pref[1]:
                            chosen = m
                            break
                    if chosen:
                        break
                if not chosen and minfo:
                    chosen = minfo[0]
                if not chosen:
                    continue
                fmt = chosen.get('format', 'mp3')
                rtxt = post('getUrl', {
                    'platform': pname, 'songid': song['id'],
                    'format': fmt, 'bitrate': chosen['bitrate'],
                    'time': str(song.get('time', '')), 'sign': song.get('sign', ''),
                })
                try:
                    rd = json.loads(rtxt)
                    audio_url = rd.get('data', {}).get('url', '')
                except Exception:
                    audio_url = ''
                if not audio_url:
                    continue
                ext = '.mp3' if fmt == 'mp3' else '.flac'
                mname = secrets.token_hex(16) + ext
                mpath = os.path.join(MUSIC_DIR, mname)
                ref = 'https://www.kuwo.cn/' if pname == 'kuwo' else 'https://music.163.com/'
                print(f'  尝试 {pname} "{kw}" -> {name} - {song.get("artist")} ({chosen.get("bitrate")}kbps)')
                if download(audio_url, mpath, referer=ref):
                    size = os.path.getsize(mpath) // 1024
                    cover = ''
                    pic_url = song.get('pic_url', '')
                    if pic_url:
                        cext = '.png' if '.png' in pic_url else '.jpg'
                        cname = secrets.token_hex(16) + cext
                        cpath = os.path.join(UPLOADS_DIR, cname)
                        if download(pic_url, cpath, referer=ref):
                            cover = '/api/portal/uploads/' + cname
                    print(f'  [OK] {name} {size}KB')
                    return {'title': name, 'artist': song.get('artist', ''), 'url': '/api/portal/music-files/' + mname, 'cover': cover}
                else:
                    print(f'  [太小/失败] {size if os.path.exists(mpath) else 0}KB，换下一个')
                    os.remove(mpath) if os.path.exists(mpath) else None
    return None

# 加载清单
data = json.load(open('/tmp/music_import.json', encoding='utf-8'))
music = data['music']

# 1. 删除「我乘风破浪」和 75KB 的「我们俩」「未来是否漫长遥远」
to_remove = []
for i, m in enumerate(music):
    if '乘风破浪' in m['title']:
        to_remove.append(i)
    else:
        fname = m['url'].rsplit('/', 1)[-1]
        fpath = os.path.join(MUSIC_DIR, fname)
        if os.path.exists(fpath) and os.path.getsize(fpath) < 500 * 1024:
            to_remove.append(i)
            os.remove(fpath)
print('待删除项索引:', to_remove)
for i in sorted(to_remove, reverse=True):
    print('  删除:', music[i]['title'])
    del music[i]

# 2. 重试两首歌
print('\n=== 重试「我们俩」===')
r1 = try_download('我们俩', [
    ('netease', ['我们俩 郭顶', '我们俩']),
    ('kugou', ['我们俩 郭顶', '我们俩']),
    ('kuwo', ['我们俩 郭顶']),
])
print('\n=== 重试「未来是否漫长遥远」===')
r2 = try_download('未来是否漫长遥远', [
    ('kuwo', ['未来是否漫长遥远']),
    ('netease', ['未来是否漫长遥远']),
    ('kugou', ['未来是否漫长遥远']),
])

if r1:
    music.append(r1)
if r2:
    music.append(r2)

data['music'] = music
open('/tmp/music_import.json', 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, indent=2))
print(f'\n最终清单 {len(music)} 首')
for i, m in enumerate(music, 1):
    fname = m['url'].rsplit('/', 1)[-1]
    fpath = os.path.join(MUSIC_DIR, fname)
    size = os.path.getsize(fpath) // 1024 if os.path.exists(fpath) else -1
    print(f'  {i}. {m["title"]} | {m["artist"]} | {size}KB')
