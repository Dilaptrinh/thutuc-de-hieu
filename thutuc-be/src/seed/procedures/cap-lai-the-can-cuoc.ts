import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, relation, withSourceNote, type SeedProcedure } from './helpers.js';

export const capLaiTheCanCuoc: SeedProcedure = {
  code: SEED_CODES.capLaiTheCanCuoc,
  slug: 'cap-lai-the-can-cuoc',
  category: 'cu-tru',
  title: 'Cấp lại thẻ Căn cước (mất thẻ)',
  summary: 'Cấp lại thẻ Căn cước khi bị mất thẻ. Chọn kênh thực hiện và loại giấy tờ tùy thân bạn đang có để xem hồ sơ cần chuẩn bị.',
  keywords: ['mất căn cước', 'mất cccd', 'cấp lại căn cước', 'cấp lại cccd', 'làm lại thẻ căn cước bị mất', 'thẻ căn cước'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Căn cước 2023', 'Văn bản hướng dẫn thi hành Luật Căn cước (đối chiếu tại nguồn DVC)'],
  verified: false,
  decision_tree: makeTree(
    {
      to_khai: doc('Tờ khai đề nghị cấp lại thẻ Căn cước', 'Tờ khai đề nghị cấp lại thẻ Căn cước theo mẫu quy định'),
      can_cuoc_cu: doc('Thẻ Căn cước cũ (nếu còn)', 'Thẻ Căn cước cũ nếu bạn vẫn còn giữ'),
      giay_to_thay_the: doc('Giấy tờ tùy thân thay thế', 'Hộ chiếu hoặc giấy tờ tùy thân khác còn hiệu lực', {
        tip: 'Dùng để xác minh danh tính khi không còn thẻ Căn cước.',
      }),
      giay_bao_mat: doc('Giấy xác nhận / trình báo về việc mất thẻ (nếu có)', 'Giấy tờ thể hiện việc trình báo mất thẻ theo hướng dẫn', {
        tip: 'Không phải lúc nào cũng bắt buộc; kiểm tra tại nguồn DVC trước khi nộp.',
      }),
    },
    'kenh',
    {
      kenh: q(
        'Bạn muốn xin cấp lại thẻ qua kênh nào?',
        [
          { label: 'Nộp trực tuyến qua Cổng DVC', next: 'giay_to', docs: ['to_khai'] },
          { label: 'Đến trực tiếp cơ quan quản lý căn cước', next: 'giay_to', docs: ['to_khai'] },
        ],
      ),
      giay_to: q(
        'Bạn đang có loại giấy tờ tùy thân nào?',
        [
          { label: 'Còn giữ thẻ Căn cước cũ', next: 'ket_qua_co_cccd', docs: ['can_cuoc_cu'] },
          { label: 'Có hộ chiếu còn hiệu lực', next: 'ket_qua_ho_chieu', docs: ['giay_to_thay_the'] },
          { label: 'Không còn giấy tờ tùy thân nào', next: 'ket_qua_khong_giay_to', docs: [] },
        ],
        'Giấy tờ tùy thân giúp xác minh danh tính khi làm thủ tục cấp lại.',
      ),
      ket_qua_co_cccd: r(
        'Bạn chuẩn bị tờ khai đề nghị cấp lại và mang theo thẻ Căn cước cũ (nếu còn). Thực hiện tại cơ quan quản lý căn cước hoặc qua Cổng DVC nếu được hỗ trợ.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai đề nghị cấp lại; mang thẻ Căn cước cũ nếu còn giữ.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp trực tuyến hoặc trực tiếp; nhận giấy hẹn trả kết quả.' },
          { title: 'Nhận thẻ mới', detail: 'Nhận thẻ theo hẹn và kiểm tra thông tin cá nhân trên thẻ.' },
        ],
      ),
      ket_qua_ho_chieu: r(
        'Bạn chuẩn bị tờ khai đề nghị cấp lại và hộ chiếu còn hiệu lực để xác minh danh tính khi không còn thẻ Căn cước.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai; chuẩn bị hộ chiếu còn hiệu lực và giấy tờ liên quan nếu có.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp tại cơ quan quản lý căn cước theo hướng dẫn tại nguồn DVC.' },
          { title: 'Nhận thẻ mới', detail: 'Theo dõi lịch trả kết quả và kiểm tra thông tin trên thẻ khi nhận.' },
        ],
      ),
      ket_qua_khong_giay_to: r(
        'Không còn giấy tờ tùy thân nào: bạn cần liên hệ cơ quan quản lý căn cước để được hướng dẫn xác minh thông tin trước khi cấp lại thẻ.',
        [
          { title: 'Xem hướng dẫn tại nguồn DVC', detail: 'Mở trang thủ tục cấp lại thẻ Căn cước để xem quy định về giấy tờ thay thế.' },
          { title: 'Liên hệ cơ quan quản lý căn cước', detail: 'Hỏi rõ hồ sơ cần thiết cho trường hợp không còn giấy tờ tùy thân.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Nếu vừa bị mất thẻ, nên trình báo theo hướng dẫn địa phương để tránh thẻ cũ bị sử dụng sai mục đích.',
    'Kiểm tra xem thủ tục có hỗ trợ nộp trực tuyến tại thời điểm bạn làm hay không.',
  ]),
  faqs: [
    {
      question: 'Mất thẻ Căn cước có bắt buộc phải về nơi cư trú để làm lại không?',
      answer: 'Bạn có thể thực hiện theo hướng dẫn tại nguồn DVC; thông thường có thể đến cơ quan quản lý căn cước thuận tiện. Hãy kiểm tra phạm vi tiếp nhận tại nguồn DVC.',
    },
    {
      question: 'Mất thẻ Căn cước có cần giấy tờ tùy thân thay thế không?',
      answer: 'Nên mang theo hộ chiếu hoặc giấy tờ tùy thân còn hiệu lực để xác minh danh tính. Trường hợp không còn giấy tờ nào, cần liên hệ cơ quan quản lý căn cước để được hướng dẫn.',
    },
  ],
  relations: [
    relation(SEED_CODES.capDoiTheCanCuoc, 'RELATED', 'Liên quan khi bạn cần cấp đổi thẻ thay vì cấp lại do mất.', 1),
  ],
};
