#!/usr/bin/env python3
"""修正第4首：下载正确的「未来是否漫长遥远(DJ节奏版)」替换「我乘风破浪」"""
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
    cmd = ['curl', '-sL', '--max-time', '120', '-A', UA, '-o', dest]
    if referer:
        cmd += ['-e', referer]
    cmd += [url]
    subprocess.run(cmd, capture_output=True, text=True, timeout=130)
    return os.path.exists(dest) and os.path.getsize(dest) > 1000

# 搜索并找名字含「未来是否漫长遥远」的那首
txt = post('search', {'platform': 'kuwo', 'keyword': '未来是否漫长遥远', 'page': '1', 'size': '10'})
d = json.loads(txt)
lst = d.get('data', {}).get('list', [])
target = None
for s in lst:
    name = s.get('name', '')
    print(f'  候选: {name} - {s.get("artist")}')
    if '未来是否漫长遥远' in name:
        target = s
        break

if not target:
    print('未找到「未来是否漫长遥远」，取第一首')
    target = lst[0] if lst else None

if not target:
    print('失败')
    exit(1)

sname = target.get('name')
artist = target.get('artist', '')
pic_url = target.get('pic_url', '')
minfo = target.get('minfo', [])
chosen = None
for pref in [('mp3', '320'), ('mp3', '128')]:
    for m in minfo:
        if m.get('format') == pref[0] and m.get('bitrate') == pref[1]:
            chosen = m
            break
    if chosen:
        break
if not chosen and minfo:
    chosen = minfo[0]

fmt = chosen.get('format', 'mp3')
rtxt = post('getUrl', {
    'platform': 'kuwo', 'songid': target['id'],
    'format': fmt, 'bitrate': chosen['bitrate'],
    'time': str(target.get('time', '')), 'sign': target.get('sign', ''),
})
rd = json.loads(rtxt)
audio_url = rd.get('data', {}).get('url', '')
if not audio_url:
    print('getUrl 失败:', rtxt[:100])
    exit(1)

ext = '.mp3' if fmt == 'mp3' else '.flac'
mname = secrets.token_hex(16) + ext
mpath = os.path.join(MUSIC_DIR, mname)
if not download(audio_url, mpath, referer='https://www.kuwo.cn/'):
    print('下载失败')
    exit(1)
print(f'下载成功: {sname} ({os.path.getsize(mpath)//1024}KB)')

cover = ''
if pic_url:
    cext = '.png' if '.png' in pic_url else '.jpg'
    cname = secrets.token_hex(16) + cext
    cpath = os.path.join(UPLOADS_DIR, cname)
    if download(pic_url, cpath):
        cover = '/api/portal/uploads/' + cname

# 替换清单里的「我乘风破浪」
data = json.load(open('/tmp/music_import.json', encoding='utf-8'))
new_item = {'title': sname, 'artist': artist, 'url': '/api/portal/music-files/' + mname, 'cover': cover}
replaced = False
for i, m in enumerate(data['music']):
    if '乘风破浪' in m['title']:
        data['music'][i] = new_item
        replaced = True
        print(f'已替换第 {i+1} 项')
        break
if not replaced:
    data['music'].append(new_item)
    print('未找到「我乘风破浪」，追加为新项')

open('/tmp/music_import.json', 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, indent=2))
print('清单已更新，共', len(data['music']), '首')
