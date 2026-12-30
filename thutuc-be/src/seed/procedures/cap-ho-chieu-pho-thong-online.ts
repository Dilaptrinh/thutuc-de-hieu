import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, withSourceNote, type SeedProcedure } from './helpers.js';

export const capHoChieuPhoThongOnline: SeedProcedure = {
  code: SEED_CODES.capHoChieuPhoThongOnline,
  slug: 'cap-ho-chieu-pho-thong-online',
  category: 'xuat-nhap-canh',
  title: 'Cấp hộ chiếu phổ thông (online)',
  summary: 'Cấp hộ chiếu phổ thông lần đầu, cấp lại hoặc cấp đổi. Chọn độ tuổi, loại hồ sơ và tình trạng hộ chiếu cũ để xem hồ sơ cần chuẩn bị.',
  keywords: ['hộ chiếu', 'làm hộ chiếu', 'cấp hộ chiếu', 'hộ chiếu phổ thông', 'hộ chiếu online', 'gia hạn hộ chiếu', 'cấp lại hộ chiếu', 'passport'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Xuất cảnh, nhập cảnh của công dân Việt Nam 2019', 'Văn bản hướng dẫn về cấp hộ chiếu phổ thông (đối chiếu tại nguồn DVC)'],
  verified: false,
  decision_tree: makeTree(
    {
      to_khai: doc('Tờ khai đề nghị cấp hộ chiếu phổ thông', 'Tờ khai đề nghị cấp hộ chiếu phổ thông theo mẫu quy định'),
      anh: doc('Ảnh chân dung', 'Ảnh chân dung theo yêu cầu tại nguồn DVC', {
        tip: 'Ảnh được tải lên khi nộp trực tuyến hoặc nộp kèm theo hướng dẫn.',
        form_url: 'https://dichvucong.gov.vn/tra-cuu-thu-tuc',
      }),
      ho_chieu_cu: doc('Hộ chiếu cũ', 'Hộ chiếu phổ thông đã được cấp trước đó'),
      giay_to_tuy_than: doc('Giấy tờ tùy thân', 'Thẻ Căn cước/CCCD hoặc giấy tờ tùy thân hợp lệ'),
      giay_khai_sinh: doc('Giấy khai sinh', 'Giấy khai sinh hoặc giấy tờ tương đương'),
      giay_dong_y: doc('Giấy tờ của người đại diện (dưới 14 tuổi)', 'Giấy tờ về nhân thân và giấy đồng ý theo hướng dẫn cho trường hợp dưới 14 tuổi'),
      giay_trinh_bao: doc('Giấy trình báo mất hộ chiếu (nếu mất)', 'Giấy tờ trình báo mất hộ chiếu theo hướng dẫn', {
        tip: 'Cần khi cấp lại do bị mất hộ chiếu; kiểm tra nguồn DVC.',
      }),
    },
    'do_tuoi',
    {
      do_tuoi: q('Người cần cấp hộ chiếu thuộc độ tuổi nào?', [
        { label: 'Từ đủ 14 tuổi trở lên', next: 'loai_ho_so', docs: ['to_khai', 'anh'] },
        { label: 'Dưới 14 tuổi', next: 'loai_duoi_14', docs: ['to_khai', 'anh', 'giay_khai_sinh'] },
      ]),
      loai_ho_so: q('Bạn cần loại hồ sơ nào?', [
        { label: 'Cấp hộ chiếu lần đầu', next: 'kenh', docs: ['giay_to_tuy_than'] },
        { label: 'Cấp lại do bị mất hộ chiếu', next: 'kenh_mat', docs: ['ho_chieu_cu', 'giay_to_tuy_than', 'giay_trinh_bao'] },
        { label: 'Cấp lại do hộ chiếu hết hạn hoặc bị hỏng', next: 'kenh', docs: ['ho_chieu_cu', 'giay_to_tuy_than'] },
        { label: 'Cấp đổi do thay đổi thông tin', next: 'kenh', docs: ['ho_chieu_cu', 'giay_to_tuy_than'] },
      ]),
      loai_duoi_14: q('Bạn cần loại hồ sơ nào?', [
        { label: 'Cấp hộ chiếu lần đầu', next: 'kenh_duoi_14', docs: ['giay_dong_y'] },
        { label: 'Cấp lại hoặc cấp đổi hộ chiếu cũ', next: 'kenh_duoi_14', docs: ['giay_dong_y', 'ho_chieu_cu'] },
      ]),
      kenh: q('Bạn muốn nộp hồ sơ theo kênh nào?', [
        { label: 'Nộp trực tuyến qua Cổng DVC', next: 'ket_qua_online', docs: [] },
        { label: 'Đến trực tiếp cơ quan quản lý xuất nhập cảnh', next: 'ket_qua_truc_tiep', docs: [] },
      ]),
      kenh_mat: q('Bạn muốn nộp hồ sơ theo kênh nào?', [
        { label: 'Nộp trực tuyến qua Cổng DVC', next: 'ket_qua_online', docs: [] },
        { label: 'Đến trực tiếp cơ quan quản lý xuất nhập cảnh', next: 'ket_qua_truc_tiep', docs: [] },
      ]),
      kenh_duoi_14: q('Bạn muốn nộp hồ sơ theo kênh nào?', [
        { label: 'Nộp trực tuyến qua Cổng DVC', next: 'ket_qua_duoi_14', docs: [] },
        { label: 'Đến trực tiếp cơ quan quản lý xuất nhập cảnh', next: 'ket_qua_duoi_14', docs: [] },
      ]),
      ket_qua_online: r(
        'Bạn chuẩn bị tờ khai, ảnh và giấy tờ tùy thân (cùng hộ chiếu cũ nếu cấp lại/cấp đổi). Nộp trực tuyến qua Cổng DVC và thanh toán lệ phí theo hướng dẫn.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai trực tuyến, tải ảnh và giấy tờ theo yêu cầu; kiểm tra thông tin trước khi gửi.' },
          { title: 'Nộp hồ sơ trực tuyến', detail: 'Nộp trên Cổng DVC; nhận mã hồ sơ và thanh toán lệ phí (nếu có).' },
          { title: 'Nhận hộ chiếu', detail: 'Chọn nhận kết quả theo hướng dẫn; kiểm tra thông tin trên hộ chiếu khi nhận.' },
        ],
      ),
      ket_qua_truc_tiep: r(
        'Bạn chuẩn bị tờ khai, ảnh, giấy tờ tùy thân và hộ chiếu cũ (nếu cấp lại/cấp đổi); đến cơ quan quản lý xuất nhập cảnh để nộp hồ sơ.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Kiểm tra mẫu tờ khai, ảnh và giấy tờ theo hướng dẫn tại nguồn DVC.' },
          { title: 'Nộp hồ sơ', detail: 'Đến cơ quan quản lý xuất nhập cảnh; xuất trình giấy tờ và nhận biên nhận.' },
          { title: 'Nhận hộ chiếu', detail: 'Nhận theo hẹn; kiểm tra thông tin cá nhân và thời hạn hộ chiếu.' },
        ],
      ),
      ket_qua_duoi_14: r(
        'Hồ sơ cho người dưới 14 tuổi cần tờ khai, ảnh, giấy khai sinh và giấy tờ của người đại diện theo hướng dẫn. Nên kiểm tra kỹ yêu cầu tại nguồn DVC trước khi nộp.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Chuẩn bị tờ khai, ảnh, giấy khai sinh và giấy tờ của người đại diện theo mẫu.' },
          { title: 'Thực hiện theo kênh đã chọn', detail: 'Nộp trực tuyến hoặc trực tiếp theo hướng dẫn dành cho người dưới 14 tuổi.' },
          { title: 'Nhận hộ chiếu', detail: 'Theo dõi lịch trả kết quả và kiểm tra thông tin trên hộ chiếu.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Ảnh và tờ khai cần đúng yêu cầu kỹ thuật; nếu nộp trực tuyến bị trả hồ sơ, kiểm tra lại ảnh và thông tin kê khai.',
    'Khi cấp lại do mất hộ chiếu, chuẩn bị giấy trình báo mất theo hướng dẫn để tránh phải bổ sung sau.',
  ]),
  faqs: [
    {
      question: 'Có thể làm hộ chiếu phổ thông trực tuyến được không?',
      answer: 'Bạn có thể nộp hồ sơ trực tuyến qua Cổng Dịch vụ công quốc gia theo hướng dẫn. Một số trường hợp đặc biệt có thể cần nộp trực tiếp; kiểm tra tại nguồn DVC.',
    },
    {
      question: 'Người dưới 14 tuổi làm hộ chiếu cần giấy tờ gì?',
      answer: 'Hồ sơ thường gồm tờ khai, ảnh, giấy khai sinh và giấy tờ của người đại diện theo quy định. Bạn nên kiểm tra thành phần hồ sơ cụ thể tại nguồn DVC.',
    },
  ],
  relations: [],
};
