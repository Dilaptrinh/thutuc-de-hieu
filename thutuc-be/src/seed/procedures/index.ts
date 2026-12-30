import { capDoiTheCanCuoc } from './cap-doi-the-can-cuoc.js';
import { capLaiTheCanCuoc } from './cap-lai-the-can-cuoc.js';
import { capTheCanCuocLanDau } from './cap-the-can-cuoc-lan-dau.js';
import { xacNhanThongTinCuTru } from './xac-nhan-thong-tin-cu-tru.js';
import { doiGiayPhepLaiXe } from './doi-giay-phep-lai-xe.js';
import { capHoChieuPhoThongOnline } from './cap-ho-chieu-pho-thong-online.js';
import { dangKyKetHon } from './dang-ky-ket-hon.js';
import { dangKyKhaiSinh } from './dang-ky-khai-sinh.js';
import { huongTroCapThatNghiep } from './huong-tro-cap-that-nghiep.js';
import { capPhieuLyLichTuPhapSo1 } from './cap-phieu-ly-lich-tu-phap-so-1.js';
import type { SeedProcedure } from './helpers.js';

export const SEED_PROCEDURES: readonly SeedProcedure[] = [
  capDoiTheCanCuoc,
  capLaiTheCanCuoc,
  capTheCanCuocLanDau,
  xacNhanThongTinCuTru,
  doiGiayPhepLaiXe,
  capHoChieuPhoThongOnline,
  dangKyKetHon,
  dangKyKhaiSinh,
  huongTroCapThatNghiep,
  capPhieuLyLichTuPhapSo1,
];

export type { SeedProcedure };
