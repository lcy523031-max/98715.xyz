@echo off
chcp 936 >nul 2>nul
echo ================================================
echo  修改 DNS 为公共 DNS，修复 98715.xyz 无法访问
echo ================================================
echo.
echo [1/3] 正在设置首选 DNS 223.5.5.5 (阿里) ...
netsh interface ip set dns name="以太网 2" static 223.5.5.5
echo [2/3] 正在设置备用 DNS 119.29.29.29 (腾讯) ...
netsh interface ip add dns name="以太网 2" 119.29.29.29 index=2
echo [3/3] 正在刷新 DNS 缓存 ...
ipconfig /flushdns
echo.
echo ================================================
echo  完成！DNS 已改为 223.5.5.5 / 119.29.29.29
echo  请关闭浏览器重新打开，访问 https://98715.xyz
echo ================================================
echo.
pause
