# Chạy bằng PowerShell với quyền Administrator:
#   Right-click PowerShell -> Run as administrator
#   Set-ExecutionPolicy -Scope Process Bypass -Force
#   .\scripts\allow-lan-firewall.ps1
#
# Mục đích: cho phép điện thoại trong cùng mạng LAN truy cập FE (4321) và API (3000)
# khi chạy dev trên Windows. Trên nhiều máy, rule "Node.js JavaScript Runtime" đã có sẵn
# nên bước này không bắt buộc.

$ruleName = 'Thutuc LAN Dev (4321,3000)'
$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if (-not $existing) {
  New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 4321,3000 -Profile Any | Out-Null
  Write-Host "Đã thêm rule firewall: $ruleName"
} else {
  Write-Host "Rule đã tồn tại: $ruleName"
}

node scripts/lan-urls.mjs
