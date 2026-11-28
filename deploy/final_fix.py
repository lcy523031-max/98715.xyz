#!/usr/bin/env python3
"""最终修正：删除「我乘着风飞过来」，精确下载「未来是否漫长遥远」完整版"""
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
    return os.path.exists(dest) and os.path.getsize(dest) > 500 * 1024

# 1. 删除「我乘着风飞过来」
data = json.load(open('/tmp/music_import.json', encoding='utf-8'))
music = data['music']
bad = [i for i, m in enumerate(music) if '我乘着风飞过来' in m['title']]
print('待删除:', [music[i]['title'] for i in bad])
for i in sorted(bad, reverse=True):
    fname = music[i]['url'].rsplit('/', 1)[-1]
    fpath = os.path.join(MUSIC_DIR, fname)
    if os.path.exists(fpath):
        os.remove(fpath)
    del music[i]

# 2. 精确下载「未来是否漫长遥远」，多平台多格式
def find_future():
    target_kw = '未来是否漫长遥远'
    for platform, ref in [('kuwo', 'https://www.kuwo.cn/'), ('netease', 'https://music.163.com/'), ('kugou', 'https://www.kugou.com/')]:
        txt = post('search', {'platform': platform, 'keyword': target_kw, 'page': '1', 'size': '10'})
        try:
            lst = json.loads(txt).get('data', {}).get('list', [])
        except Exception:
            lst = []
        for song in lst:
            name = song.get('name', '')
            if '未来是否漫长遥远' not in name:
                continue
            print(f'  {platform} 找到: {name} - {song.get("artist")}')
            minfo = song.get('minfo', [])
            for m in minfo:
                fmt = m.get('format', '')
                bit = m.get('bitrate', '')
                rtxt = post('getUrl', {
                    'platform': platform, 'songid': song['id'],
                    'format': fmt, 'bitrate': bit,
                    'time': str(song.get('time', '')), 'sign': song.get('sign', ''),
                })
                try:
                    audio_url = json.loads(rtxt).get('data', {}).get('url', '')
                except Exception:
                    audio_url = ''
                if not audio_url:
                    continue
                ext = '.mp3' if fmt == 'mp3' else '.flac'
                mname = secrets.token_hex(16) + ext
                mpath = os.path.join(MUSIC_DIR, mname)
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
                    print(f'  [OK] {name} {fmt}{bit} {size}KB')
                    return {'title': name, 'artist': song.get('artist', ''), 'url': '/api/portal/music-files/' + mname, 'cover': cover}
                else:
                    if os.path.exists(mpath):
                        os.remove(mpath)
                    print(f'  [{fmt}{bit} 太小，试下一个]')
    return None

print('\n=== 精确下载「未来是否漫长遥远」===')
r = find_future()
if r:
    music.append(r)
else:
    print('  [失败] 未找到完整版')

data['music'] = music
open('/tmp/music_import.json', 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, indent=2))

print(f'\n=== 最终清单 {len(music)} 首 ===')
for i, m in enumerate(music, 1):
    fname = m['url'].rsplit('/', 1)[-1]
    fpath = os.path.join(MUSIC_DIR, fname)
    size = os.path.getsize(fpath) // 1024 if os.path.exists(fpath) else -1
    print(f'  {i}. {m["title"]} | {m["artist"]} | {size}KB')
