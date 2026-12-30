import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, withSourceNote, type SeedProcedure } from './helpers.js';

export const capPhieuLyLichTuPhapSo1: SeedProcedure = {
  code: SEED_CODES.capPhieuLyLichTuPhapSo1,
  slug: 'cap-phieu-ly-lich-tu-phap-so-1',
  category: 'tu-phap',
  title: 'Cấp Phiếu Lý lịch tư pháp số 1',
  summary: 'Đề nghị cấp Phiếu Lý lịch tư pháp số 1. Chọn đối tượng, kênh nộp, tình trạng ủy quyền và nơi nhận kết quả để xem hồ sơ cần chuẩn bị.',
  keywords: ['lý lịch tư pháp', 'lltp', 'phiếu lý lịch tư pháp', 'lý lịch tư pháp số 1', 'phiếu lltp số 1', 'xin lý lịch tư pháp', 'ly lich tu phap'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Lý lịch tư pháp 2009', 'Văn bản hướng dẫn thi hành Luật Lý lịch tư pháp (đối chiếu tại nguồn DVC)'],
  verified: false,
  decision_tree: makeTree(
    {
      to_khai: doc('Tờ khai yêu cầu cấp Phiếu Lý lịch tư pháp', 'Tờ khai yêu cầu cấp Phiếu Lý lịch tư pháp theo mẫu quy định'),
      cccd: doc('Thẻ Căn cước / CCCD hoặc hộ chiếu', 'Giấy tờ tùy thân còn hiệu lực của người được cấp phiếu'),
      giay_uy_quyen: doc('Giấy ủy quyền (nếu có)', 'Văn bản ủy quyền hợp lệ theo hướng dẫn khi người khác làm thay', {
        tip: 'Người được ủy quyền cần xuất trình giấy tờ tùy thân và văn bản ủy quyền.',
      }),
      giay_to_nguoi_nuoc_ngoai: doc('Giấy tờ chứng minh tình trạng cư trú hợp pháp (người nước ngoài)', 'Thẻ tạm trú, thẻ thường trú hoặc giấy tờ cư trú còn hiệu lực'),
    },
    'doi_tuong',
    {
      doi_tuong: q('Người được cấp Phiếu Lý lịch tư pháp số 1 là ai?', [
        { label: 'Công dân Việt Nam', next: 'kenh', docs: ['to_khai', 'cccd'] },
        { label: 'Người nước ngoài đang cư trú hợp pháp tại Việt Nam', next: 'kenh', docs: ['to_khai', 'cccd', 'giay_to_nguoi_nuoc_ngoai'] },
      ]),
      kenh: q('Bạn muốn nộp hồ sơ theo kênh nào?', [
        { label: 'Nộp trực tuyến qua Cổng DVC', next: 'uy_quyen', docs: [] },
        { label: 'Nộp trực tiếp tại cơ quan tiếp nhận', next: 'uy_quyen', docs: [] },
      ]),
      uy_quyen: q('Bạn có làm thủ tục qua người được ủy quyền không?', [
        { label: 'Không, tự làm', next: 'nhan_ket_qua', docs: [] },
        { label: 'Có, ủy quyền cho người khác', next: 'nhan_ket_qua', docs: ['giay_uy_quyen'] },
      ]),
      nhan_ket_qua: q('Bạn muốn nhận kết quả ở đâu?', [
        { label: 'Nhận tại cơ quan tiếp nhận', next: 'ket_qua_truc_tiep', docs: [] },
        { label: 'Nhận qua dịch vụ bưu chính / trực tuyến (nếu có)', next: 'ket_qua_online', docs: [] },
      ]),
      ket_qua_truc_tiep: r(
        'Bạn chuẩn bị tờ khai yêu cầu cấp Phiếu Lý lịch tư pháp, giấy tờ tùy thân (và giấy ủy quyền nếu làm qua người khác). Nộp theo kênh đã chọn và nhận phiếu tại cơ quan tiếp nhận.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai theo mẫu; kiểm tra đúng đối tượng và giấy tờ đi kèm tại nguồn DVC.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp trực tuyến hoặc trực tiếp theo kênh đã chọn; giữ biên nhận hồ sơ.' },
          { title: 'Nhận Phiếu Lý lịch tư pháp', detail: 'Nhận phiếu theo hẹn tại cơ quan tiếp nhận; kiểm tra thông tin trên phiếu.' },
        ],
      ),
      ket_qua_online: r(
        'Bạn chuẩn bị tờ khai yêu cầu cấp Phiếu Lý lịch tư pháp, giấy tờ tùy thân (và giấy ủy quyền nếu có). Hãy kiểm tra tại nguồn DVC xem có hỗ trợ nhận kết quả trực tuyến hoặc qua bưu chính không.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai và chuẩn bị giấy tờ tùy thân; chuẩn bị giấy ủy quyền nếu nhờ người khác làm.' },
          { title: 'Nộp hồ sơ', detail: 'Làm theo hướng dẫn trên Cổng DVC hoặc tại cơ quan tiếp nhận.' },
          { title: 'Theo dõi kết quả', detail: 'Theo dõi trạng thái hồ sơ; chọn nơi nhận phù hợp theo hướng dẫn.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Kiểm tra trước nơi yêu cầu phiếu có chấp nhận Phiếu Lý lịch tư pháp số 1 phiên bản điện tử hay không.',
    'Nếu nhờ người khác làm thay, chuẩn bị văn bản ủy quyền đúng quy định và giấy tờ tùy thân của cả hai người.',
  ]),
  faqs: [
    {
      question: 'Phiếu Lý lịch tư pháp số 1 là gì?',
      answer: 'Phiếu Lý lịch tư pháp số 1 do cơ quan quản lý lý lịch tư pháp cấp, dùng để cơ quan, tổ chức, cá nhân yêu cầu cung cấp thông tin lý lịch tư pháp của một người. Nội dung phiếu được quy định tại Luật Lý lịch tư pháp.',
    },
    {
      question: 'Có thể nộp hồ sơ xin Lý lịch tư pháp số 1 trực tuyến không?',
      answer: 'Thủ tục có thể được thực hiện trực tuyến qua Cổng Dịch vụ công quốc gia nếu đáp ứng điều kiện. Bạn hãy kiểm tra hướng dẫn cụ thể tại nguồn DVC.',
    },
  ],
  relations: [],
};
