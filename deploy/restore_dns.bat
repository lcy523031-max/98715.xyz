@echo off
chcp 936 >nul 2>nul
echo 正在恢复 DNS 为自动获取（路由器默认）...
netsh interface ip set dns name="以太网 2" dhcp
ipconfig /flushdns
echo 已恢复为 DHCP 自动获取 DNS。
pause
