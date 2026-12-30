import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, withSourceNote, type SeedProcedure } from './helpers.js';

export const dangKyKhaiSinh: SeedProcedure = {
  code: SEED_CODES.dangKyKhaiSinh,
  slug: 'dang-ky-khai-sinh',
  category: 'ho-tich',
  title: 'Đăng ký khai sinh (trong nước)',
  summary: 'Đăng ký khai sinh cho trẻ em sinh ra tại Việt Nam. Chọn tình trạng hôn nhân của cha mẹ, thời hạn đăng ký và kênh thực hiện để xem hồ sơ.',
  keywords: ['đăng ký khai sinh', 'khai sinh', 'làm giấy khai sinh', 'giấy khai sinh', 'đăng ký khai sinh cho con', 'khai sinh trong nước'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Hộ tịch 2014', 'Nghị định 123/2015/NĐ-CP hướng dẫn Luật Hộ tịch'],
  verified: false,
  decision_tree: makeTree(
    {
      to_khai: doc('Tờ khai đăng ký khai sinh', 'Tờ khai đăng ký khai sinh theo mẫu quy định'),
      giay_chung_sinh: doc('Giấy chứng sinh', 'Giấy chứng sinh do cơ sở y tế cấp (hoặc giấy tờ thay thế theo hướng dẫn)'),
      cccd: doc('Giấy tờ tùy thân của cha, mẹ', 'Thẻ Căn cước/CCCD hoặc giấy tờ tùy thân còn hiệu lực của cha, mẹ'),
      giay_ket_hon: doc('Giấy chứng nhận kết hôn', 'Giấy chứng nhận kết hôn của cha mẹ (nếu đã kết hôn)'),
      giay_moi_quan_he: doc('Giấy tờ chứng minh quan hệ cha, mẹ, con', 'Giấy tờ theo hướng dẫn khi chưa có giấy chứng nhận kết hôn', {
        tip: 'Trường hợp cha mẹ chưa kết hôn có thể cần thủ tục nhận cha, mẹ, con; kiểm tra nguồn DVC.',
      }),
    },
    'ket_hon',
    {
      ket_hon: q('Cha và mẹ của bé đã kết hôn chưa?', [
        { label: 'Đã kết hôn', next: 'thoi_han', docs: ['giay_ket_hon', 'cccd'] },
        { label: 'Chưa kết hôn', next: 'thoi_han', docs: ['giay_moi_quan_he', 'cccd'] },
      ]),
      thoi_han: q('Bạn dự định đăng ký trong thời hạn nào kể từ khi bé được sinh ra?', [
        { label: 'Trong vòng 60 ngày', next: 'kenh', docs: [] },
        { label: 'Đã quá 60 ngày', next: 'kenh', docs: [] },
      ], 'Đăng ký sớm giúp tránh phải giải trình thêm theo hướng dẫn.'),
      kenh: q('Bạn muốn đăng ký theo kênh nào?', [
        { label: 'Trực tuyến qua Cổng DVC', next: 'ket_qua_online', docs: [] },
        { label: 'Trực tiếp tại UBND cấp xã', next: 'ket_qua_truc_tiep', docs: [] },
      ]),
      ket_qua_online: r(
        'Bạn chuẩn bị tờ khai đăng ký khai sinh, giấy chứng sinh và giấy tờ tùy thân của cha mẹ (kèm giấy chứng nhận kết hôn nếu có). Thủ tục có thể được thực hiện trực tuyến tại nguồn DVC nếu đủ điều kiện.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai; chuẩn bị giấy chứng sinh và giấy tờ tùy thân của cha, mẹ.' },
          { title: 'Nộp hồ sơ trực tuyến', detail: 'Làm theo hướng dẫn trên Cổng DVC; kiểm tra kỹ thông tin họ tên, ngày sinh của bé.' },
          { title: 'Nhận kết quả', detail: 'Theo dõi trạng thái hồ sơ và nhận Giấy khai sinh theo hướng dẫn.' },
        ],
      ),
      ket_qua_truc_tiep: r(
        'Bạn chuẩn bị tờ khai đăng ký khai sinh, giấy chứng sinh và giấy tờ tùy thân của cha mẹ; nộp tại UBND cấp xã nơi cư trú của cha hoặc mẹ.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai; mang giấy chứng sinh, giấy tờ tùy thân của cha mẹ và giấy chứng nhận kết hôn (nếu có).' },
          { title: 'Nộp hồ sơ', detail: 'Nộp tại Bộ phận Một cửa của UBND cấp xã.' },
          { title: 'Nhận kết quả', detail: 'Nhận Giấy khai sinh theo hẹn và kiểm tra kỹ thông tin.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Kiểm tra kỹ họ tên, ngày sinh, giới tính của bé trên giấy chứng sinh trước khi kê khai.',
    'Nếu cha mẹ chưa kết hôn, hỏi rõ UBND cấp xã về thủ tục nhận cha, mẹ, con (nếu cần) trước khi đăng ký khai sinh.',
  ]),
  faqs: [
    {
      question: 'Đăng ký khai sinh có được nộp trực tuyến không?',
      answer: 'Tùy điều kiện, bạn có thể nộp trực tuyến qua Cổng DVC hoặc trực tiếp tại UBND cấp xã. Kiểm tra hướng dẫn cụ thể tại nguồn DVC.',
    },
    {
      question: 'Quá 60 ngày kể từ ngày sinh thì có đăng ký khai sinh được không?',
      answer: 'Bạn vẫn có thể đăng ký khai sinh; việc quá hạn có thể cần thêm giấy tờ hoặc giải trình theo hướng dẫn. Kiểm tra quy định tại nguồn DVC.',
    },
  ],
  relations: [],
};
