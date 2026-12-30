// In các URL LAN để mở trang trên điện thoại cùng mạng Wi-Fi.
// Chạy: node scripts/lan-urls.mjs
import os from 'node:os';

const FE_PORT = process.env.FE_PORT || '4321';
const API_PORT = process.env.PORT || '3000';
const addresses = [];
for (const entries of Object.values(os.networkInterfaces())) {
  for (const entry of entries ?? []) {
    const family = entry.family;
    if ((family === 'IPv4' || family === 4) && !entry.internal) addresses.push(entry.address);
  }
}

console.log('Địa chỉ IP LAN của máy tính này:\n');
for (const ip of [...new Set(addresses)]) {
  console.log(`- IP: ${ip}`);
  console.log(`  Trang công khai : http://${ip}:${FE_PORT}`);
  console.log(`  Quản trị        : http://${ip}:${FE_PORT}/quan-tri`);
  console.log(`  API / Swagger   : http://${ip}:${API_PORT}/swagger`);
  console.log(`  Health          : http://${ip}:${API_PORT}/health\n`);
}
console.log('Lưu ý:');
console.log('- Điện thoại và máy tính phải cùng một mạng Wi-Fi/LAN.');
console.log('- Windows Firewall phải cho phép node.exe nhận kết nối vào (hoặc chạy scripts/allow-lan-firewall.ps1 bằng quyền Administrator).');
console.log('- Router không bật "AP isolation" (cô lập thiết bị) thì điện thoại mới gọi được IP máy tính.');
