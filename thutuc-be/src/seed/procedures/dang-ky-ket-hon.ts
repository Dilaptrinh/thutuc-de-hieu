import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, relation, withSourceNote, type SeedProcedure } from './helpers.js';

export const dangKyKetHon: SeedProcedure = {
  code: SEED_CODES.dangKyKetHon,
  slug: 'dang-ky-ket-hon',
  category: 'ho-tich',
  title: 'Đăng ký kết hôn (trong nước)',
  summary: 'Đăng ký kết hôn giữa công dân Việt Nam với nhau cư trú trong nước. Chọn tình trạng hôn nhân và thẩm quyền để xem hồ sơ cần chuẩn bị.',
  keywords: ['đăng ký kết hôn', 'kết hôn', 'giấy đăng ký kết hôn', 'làm giấy kết hôn', 'đăng ký kết hôn trong nước', 'ket hon'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Hôn nhân và gia đình 2014', 'Luật Hộ tịch 2014', 'Nghị định 123/2015/NĐ-CP hướng dẫn Luật Hộ tịch'],
  verified: false,
  decision_tree: makeTree(
    {
      to_khai: doc('Tờ khai đăng ký kết hôn', 'Tờ khai đăng ký kết hôn theo mẫu quy định (có xác nhận tình trạng hôn nhân theo hướng dẫn)'),
      cccd: doc('Thẻ Căn cước / CCCD hoặc hộ chiếu', 'Giấy tờ tùy thân còn hiệu lực của hai bên'),
      giay_xac_nhan: doc('Giấy tờ về tình trạng hôn nhân hiện tại', 'Bản án/ quyết định ly hôn hoặc giấy tờ chứng minh tình trạng hôn nhân (nếu đã kết hôn trước đó)'),
      giay_tu: doc('Giấy tờ chứng minh vợ/chồng cũ đã chết', 'Giấy chứng tử hoặc giấy tờ hợp pháp tương đương (nếu goá)'),
      ho_chieu: doc('Hộ chiếu còn hiệu lực', 'Hộ chiếu hoặc giấy tờ thay thế có giá trị sử dụng thay hộ chiếu'),
    },
    'nuoc_ngoai',
    {
      nuoc_ngoai: q(
        'Cuộc hôn nhân có yếu tố nước ngoài không?',
        [
          { label: 'Không, cả hai đều là công dân Việt Nam cư trú trong nước', next: 'thuong_tru', docs: ['to_khai', 'cccd'] },
          { label: 'Có yếu tố nước ngoài', next: 'ket_qua_nuoc_ngoai', docs: [] },
        ],
        'Ví dụ yếu tố nước ngoài: một bên là người nước ngoài, hoặc đang định cư ở nước ngoài.',
      ),
      thuong_tru: q('Bạn muốn đăng ký tại cơ quan nào?', [
        { label: 'UBND cấp xã nơi cư trú của một trong hai bên', next: 'tinh_trang', docs: [] },
        { label: 'Tôi chưa rõ nơi đăng ký', next: 'theo_noi_cu_tru', docs: [] },
      ]),
      theo_noi_cu_tru: r(
        'Với đăng ký kết hôn trong nước, thẩm quyền thông thường thuộc UBND cấp xã nơi cư trú của một trong hai bên. Hãy kiểm tra quy định thẩm quyền mới nhất tại nguồn DVC trước khi nộp.',
        [
          { title: 'Kiểm tra thẩm quyền', detail: 'Mở trang thủ tục trên Cổng DVC để đối chiếu quy định về nơi đăng ký kết hôn.' },
          { title: 'Chuẩn bị hồ sơ', detail: 'Chuẩn bị tờ khai, giấy tờ tùy thân của hai bên và giấy tờ về tình trạng hôn nhân.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp tại UBND cấp xã nơi cư trú của một trong hai bên.' },
        ],
      ),
      tinh_trang: q('Tình trạng hôn nhân trước đây của bạn và đối phương?', [
        { label: 'Cả hai chưa từng kết hôn', next: 'kenh', docs: [] },
        { label: 'Một hoặc cả hai đã ly hôn', next: 'kenh', docs: ['giay_xac_nhan'] },
        { label: 'Một hoặc cả hai đã có vợ/chồng qua đời', next: 'kenh', docs: ['giay_tu'] },
      ]),
      kenh: q('Bạn muốn đăng ký theo kênh nào?', [
        { label: 'Trực tuyến qua Cổng DVC', next: 'ket_qua_online', docs: [] },
        { label: 'Trực tiếp tại UBND cấp xã', next: 'ket_qua_truc_tiep', docs: [] },
      ]),
      ket_qua_online: r(
        'Bạn chuẩn bị tờ khai đăng ký kết hôn, giấy tờ tùy thân của hai bên và giấy tờ về tình trạng hôn nhân (nếu có). Thủ tục có thể được nộp trực tuyến tại nguồn DVC nếu đủ điều kiện.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai theo mẫu; chuẩn bị giấy tờ tùy thân và giấy tờ về tình trạng hôn nhân.' },
          { title: 'Nộp hồ sơ trực tuyến', detail: 'Làm theo hướng dẫn trên Cổng DVC; lưu mã hồ sơ để theo dõi.' },
          { title: 'Nhận kết quả', detail: 'Đến UBND cấp xã để nhận Giấy chứng nhận kết hôn và ký theo hướng dẫn.' },
        ],
      ),
      ket_qua_truc_tiep: r(
        'Bạn chuẩn bị tờ khai đăng ký kết hôn, giấy tờ tùy thân của hai bên và giấy tờ về tình trạng hôn nhân (nếu có); nộp tại UBND cấp xã nơi cư trú của một trong hai bên.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai; mang giấy tờ tùy thân của hai bên và giấy tờ về tình trạng hôn nhân.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp tại Bộ phận Một cửa của UBND cấp xã; nhận giấy hẹn.' },
          { title: 'Nhận kết quả', detail: 'Nhận Giấy chứng nhận kết hôn theo hẹn và kiểm tra thông tin.' },
        ],
      ),
      ket_qua_nuoc_ngoai: r(
        'Trường hợp có yếu tố nước ngoài chưa được hỗ trợ trong MVP. Bạn cần tra cứu thủ tục đăng ký kết hôn có yếu tố nước ngoài tại nguồn DVC và liên hệ cơ quan có thẩm quyền.',
        [
          { title: 'Mở nguồn DVC', detail: 'Tra cứu thủ tục đăng ký kết hôn có yếu tố nước ngoài trên Cổng Dịch vụ công quốc gia.' },
          { title: 'Liên hệ cơ quan có thẩm quyền', detail: 'Hỏi rõ hồ sơ, thẩm quyền và thời hạn theo quy định hiện hành.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Giấy xác nhận tình trạng hôn nhân có thể được yêu cầu theo mẫu; hỏi rõ UBND cấp xã trước khi nộp.',
    'Nếu đã ly hôn, mang theo bản án hoặc quyết định ly hôn đã có hiệu lực để chứng minh tình trạng hôn nhân.',
  ]),
  faqs: [
    {
      question: 'Đăng ký kết hôn trong nước thực hiện ở đâu?',
      answer: 'Thông thường tại UBND cấp xã nơi cư trú của một trong hai bên. Hãy kiểm tra quy định thẩm quyền hiện hành tại nguồn DVC.',
    },
    {
      question: 'Trường hợp có yếu tố nước ngoài có làm trên website này được không?',
      answer: 'Website chưa hỗ trợ trường hợp có yếu tố nước ngoài. Bạn cần tra cứu thủ tục tương ứng trên Cổng DVC và liên hệ cơ quan có thẩm quyền.',
    },
  ],
  relations: [
    relation(SEED_CODES.dangKyKhaiSinh, 'NEXT_STEP', 'Thường làm tiếp theo sau kết hôn khi có con, không phải điều kiện bắt buộc.', 1),
  ],
};
