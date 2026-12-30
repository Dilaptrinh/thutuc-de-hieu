/**
 * Mã thủ tục dùng cho seed dev/mẫu.
 * CHƯA PHẢI mã DVC chính thức: do môi trường phát triển không truy cập được API DVC để đối chiếu mã.
 * Trước khi publish production, phải thay bằng mã thật lấy từ dichvucong.gov.vn và đặt verified = true.
 */
export const SEED_CODES = {
  capDoiTheCanCuoc: 'UNVERIFIED-01',
  capLaiTheCanCuoc: 'UNVERIFIED-02',
  capTheCanCuocLanDau: 'UNVERIFIED-03',
  xacNhanThongTinCuTru: 'UNVERIFIED-04',
  doiGiayPhepLaiXe: 'UNVERIFIED-05',
  capHoChieuPhoThongOnline: 'UNVERIFIED-06',
  dangKyKetHon: 'UNVERIFIED-07',
  dangKyKhaiSinh: 'UNVERIFIED-08',
  huongTroCapThatNghiep: 'UNVERIFIED-09',
  capPhieuLyLichTuPhapSo1: 'UNVERIFIED-10',
} as const;

export const SEED_SOURCE_URL = 'https://dichvucong.gov.vn/tra-cuu-thu-tuc';
