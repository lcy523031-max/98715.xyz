#!/usr/bin/env python3
"""改造导航首页：移除内联播放器，改用共享 player.js/css"""
import io

path = '98715.xyz/nav/home.html'
with io.open(path, encoding='utf-8') as f:
    lines = f.readlines()

# 要删除的行（1-indexed）
to_delete = set()
# CSS: 577-706（播放器 CSS，保留 707 的 @keyframes panel-in）
for i in range(577, 707):
    to_delete.add(i)
# HTML: 1066-1104（播放器 DOM + audio）
for i in range(1066, 1105):
    to_delete.add(i)
# JS: 1390-1566（播放器逻辑，保留 1567 year + 1568 loadProfile）
for i in range(1390, 1567):
    to_delete.add(i)
# loadMusic(); 调用（1569 行）
to_delete.add(1569)

new_lines = []
for idx, line in enumerate(lines, 1):
    if idx not in to_delete:
        new_lines.append(line)

content = ''.join(new_lines)

# 在 </head> 前加 player.css
assert '</head>' in content
content = content.replace(
    '</head>',
    '<link rel="stylesheet" href="/api/portal/player.css">\n</head>',
    1,
)

# 在 </body> 前加 player.js
assert '</body>' in content
content = content.replace(
    '</body>',
    '<script src="/api/portal/player.js" defer></script>\n</body>',
    1,
)

with io.open(path, 'w', encoding='utf-8') as f:
    f.write(content)

print('删除行数:', len(to_delete))
print('新文件行数:', content.count(chr(10)) + 1)
print('已加 player.css link:', 'player.css' in content)
print('已加 player.js script:', 'player.js' in content)
print('内联播放器已移除:', 'id="musicPlayer"' not in content and 'function loadMusic' not in content)
