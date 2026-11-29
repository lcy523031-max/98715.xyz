#!/usr/bin/env python3
"""把 FLAC 转成 mp3（320kbps），减小体积加快加载，并更新数据库"""
import json, subprocess, os, glob

MUSIC_DIR = '/opt/98715/portal/data/music'

# 找 flac 文件
flacs = glob.glob(os.path.join(MUSIC_DIR, '*.flac'))
print('找到 flac 文件:', len(flacs))

converted = []
for flac in flacs:
    mp3 = flac.replace('.flac', '.mp3')
    print(f'转换: {os.path.basename(flac)} -> {os.path.basename(mp3)}')
    r = subprocess.run(['ffmpeg', '-y', '-i', flac, '-vn', '-b:a', '320k', '-f', 'mp3', mp3],
                       capture_output=True, text=True, timeout=120)
    if r.returncode != 0 or not os.path.exists(mp3) or os.path.getsize(mp3) < 1000:
        print('  转换失败:', r.stderr[-200:] if r.stderr else '')
        continue
    # 删除 flac
    os.remove(flac)
    converted.append((flac, mp3))
    flac_size = os.path.getsize(mp3)
    print(f'  OK: mp3 {flac_size//1024}KB')

# 更新数据库：url 从 .flac 改成 .mp3
if converted:
    # 用 node 更新数据库
    node_script = '''
const D = require('/opt/98715/portal/node_modules/better-sqlite3');
const db = new D('/opt/98715/portal/data/portal.db');
const rows = db.prepare("SELECT id, url FROM music WHERE url LIKE '%.flac'").all();
for (const r of rows) {
  const newUrl = r.url.replace('.flac', '.mp3');
  db.prepare('UPDATE music SET url = ? WHERE id = ?').run(newUrl, r.id);
  console.log('更新 #' + r.id + ': ' + r.url + ' -> ' + newUrl);
}
db.close();
'''
    import tempfile
    with tempfile.NamedTemporaryFile(mode='w', suffix='.js', delete=False) as f:
        f.write(node_script)
        tmp_js = f.name
    subprocess.run(['node', tmp_js], check=False)
    os.remove(tmp_js)
    print('数据库已更新')

print('\n=== 最终音乐文件 ===')
for f in sorted(os.listdir(MUSIC_DIR)):
    fp = os.path.join(MUSIC_DIR, f)
    print(f'  {f}: {os.path.getsize(fp)//1024}KB')
