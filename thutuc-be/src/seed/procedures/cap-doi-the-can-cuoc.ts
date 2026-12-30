import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, relation, withSourceNote, type SeedProcedure } from './helpers.js';

export const capDoiTheCanCuoc: SeedProcedure = {
  code: SEED_CODES.capDoiTheCanCuoc,
  slug: 'cap-doi-the-can-cuoc',
  category: 'cu-tru',
  title: 'Cấp đổi thẻ Căn cước (làm lại CCCD)',
  summary: 'Cấp đổi thẻ Căn cước khi thẻ hết thời hạn, thay đổi thông tin nhân thân hoặc thẻ bị hỏng. Chọn trường hợp của bạn để xem hồ sơ cần chuẩn bị.',
  keywords: ['căn cước', 'cccd', 'cấp đổi căn cước', 'làm lại cccd', 'đổi cccd', 'thẻ căn cước hết hạn', 'căn cước công dân'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Căn cước 2023', 'Văn bản hướng dẫn thi hành Luật Căn cước (đối chiếu tại nguồn DVC)'],
  verified: false,
  decision_tree: makeTree(
    {
      cccd: doc('Thẻ Căn cước cũ (nếu còn)', 'Thẻ Căn cước cũ hoặc Thẻ Căn cước công dân đang sử dụng'),
      to_khai: doc('Tờ khai đề nghị cấp đổi thẻ Căn cước', 'Tờ khai đề nghị cấp đổi thẻ Căn cước theo mẫu quy định'),
      giay_to_tuy_than: doc('Giấy tờ chứng minh thông tin', 'Giấy tờ hợp pháp chứng minh nội dung thông tin cần thay đổi (khi thay đổi thông tin nhân thân)', {
        tip: 'Chỉ cần khi thay đổi thông tin nhân thân như họ tên, ngày sinh, nơi đăng ký khai sinh…',
      }),
    },
    'ly_do',
    {
      ly_do: q(
        'Vì sao bạn cần cấp đổi thẻ Căn cước?',
        [
          { label: 'Thẻ hết thời hạn sử dụng', next: 'kenh', docs: ['to_khai', 'cccd'] },
          { label: 'Thay đổi thông tin nhân thân', next: 'kenh', docs: ['to_khai', 'cccd', 'giay_to_tuy_than'] },
          { label: 'Thẻ bị hỏng, không sử dụng được', next: 'kenh', docs: ['to_khai', 'cccd'] },
          { label: 'Lý do khác', next: 'ket_qua_khac', docs: [] },
        ],
        'Chọn đúng lý do để danh sách giấy tờ phù hợp nhất.',
      ),
      kenh: q(
        'Bạn muốn thực hiện theo cách nào?',
        [
          { label: 'Nộp trực tuyến qua Cổng DVC', next: 'con_the_cu', docs: [] },
          { label: 'Đến trực tiếp cơ quan quản lý căn cước', next: 'con_the_cu', docs: [] },
        ],
        'Một số trường hợp có thể nộp trực tuyến; kiểm tra trên Cổng Dịch vụ công quốc gia trước khi nộp.',
      ),
      con_the_cu: q('Bạn còn giữ thẻ Căn cước cũ không?', [
        { label: 'Còn thẻ cũ', next: 'ket_qua_co_the', docs: ['cccd'] },
        { label: 'Không còn thẻ cũ', next: 'ket_qua_khong_the', docs: [] },
      ]),
      ket_qua_co_the: r(
        'Bạn chuẩn bị tờ khai đề nghị cấp đổi và thẻ Căn cước cũ (nếu còn). Nộp hồ sơ trực tuyến qua Cổng DVC hoặc tại cơ quan quản lý căn cước theo hướng dẫn.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Kiểm tra đúng thành phần hồ sơ và mẫu tờ khai tại nguồn DVC; mang theo thẻ Căn cước cũ nếu còn.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp trực tuyến trên Cổng DVC hoặc đến trực tiếp cơ quan quản lý căn cước; nhận giấy hẹn trả kết quả.' },
          { title: 'Nhận thẻ mới', detail: 'Đến nhận thẻ theo hẹn hoặc theo hướng dẫn trả kết quả; kiểm tra kỹ thông tin in trên thẻ.' },
        ],
      ),
      ket_qua_khong_the: r(
        'Bạn chuẩn bị tờ khai đề nghị cấp đổi thẻ Căn cước. Trường hợp không còn thẻ cũ, cần khai báo rõ lý do và làm theo hướng dẫn tại nguồn DVC.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai đề nghị cấp đổi; ghi rõ lý do không còn thẻ cũ và xuất trình giấy tờ tùy thân còn hiệu lực.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp trực tuyến hoặc trực tiếp tại cơ quan quản lý căn cước.' },
          { title: 'Nhận thẻ mới', detail: 'Theo dõi lịch trả kết quả và kiểm tra thông tin trên thẻ khi nhận.' },
        ],
      ),
      ket_qua_khac: r(
        'Trường hợp lý do khác cần được cơ quan quản lý căn cước xác nhận. Hãy kiểm tra hướng dẫn cụ thể tại nguồn DVC trước khi chuẩn bị hồ sơ.',
        [
          { title: 'Tra cứu nguồn DVC', detail: 'Mở trang thủ tục cấp đổi thẻ Căn cước trên Cổng Dịch vụ công quốc gia để xem trường hợp áp dụng.' },
          { title: 'Liên hệ cơ quan quản lý căn cước', detail: 'Hỏi rõ trường hợp của bạn cần thêm giấy tờ gì trước khi nộp.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Khi thay đổi thông tin nhân thân, nên mang theo giấy tờ chứng minh để hồ sơ được chấp nhận ngay.',
    'Thẻ Căn cước gắn chip cũ vẫn cần mang theo khi cấp đổi nếu bạn còn giữ.',
  ]),
  faqs: [
    {
      question: 'Thẻ Căn cước hết thời hạn thì có phải cấp đổi không?',
      answer: 'Có. Khi thẻ hết thời hạn sử dụng, bạn cần làm thủ tục cấp đổi thẻ Căn cước. Kiểm tra hồ sơ và mức phí cụ thể tại nguồn DVC.',
    },
    {
      question: 'Cấp đổi thẻ Căn cước có nộp trực tuyến được không?',
      answer: 'Tùy trường hợp, bạn có thể nộp trực tuyến qua Cổng Dịch vụ công quốc gia hoặc đến trực tiếp cơ quan quản lý căn cước. Hãy kiểm tra điều kiện trên nguồn DVC.',
    },
  ],
  relations: [
    relation(SEED_CODES.capLaiTheCanCuoc, 'RELATED', 'Liên quan khi bạn bị mất thẻ Căn cước thay vì cấp đổi.', 1),
  ],
};
