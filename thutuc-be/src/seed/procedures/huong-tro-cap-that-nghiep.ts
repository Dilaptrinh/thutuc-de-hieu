import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, withSourceNote, type SeedProcedure } from './helpers.js';

export const huongTroCapThatNghiep: SeedProcedure = {
  code: SEED_CODES.huongTroCapThatNghiep,
  slug: 'huong-tro-cap-that-nghiep',
  category: 'bao-hiem',
  title: 'Hưởng trợ cấp thất nghiệp',
  summary: 'Đề nghị hưởng trợ cấp thất nghiệp. Chọn tình trạng chấm dứt hợp đồng lao động, thời gian đóng bảo hiểm thất nghiệp và thời hạn nộp hồ sơ.',
  keywords: ['trợ cấp thất nghiệp', 'hưởng trợ cấp thất nghiệp', 'thất nghiệp', 'bảo hiểm thất nghiệp', 'bhtn', 'trợ cấp mất việc', 'đăng ký thất nghiệp'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Việc làm 2013', 'Nghị định 28/2015/NĐ-CP quy định chi tiết thi hành Luật Việc làm về bảo hiểm thất nghiệp'],
  verified: false,
  decision_tree: makeTree(
    {
      don_de_nghi: doc('Đơn đề nghị hưởng trợ cấp thất nghiệp', 'Đơn đề nghị hưởng trợ cấp thất nghiệp theo mẫu quy định'),
      so_bhxh: doc('Sổ bảo hiểm xã hội', 'Sổ bảo hiểm xã hội của người lao động'),
      quyet_dinh_thoi_viec: doc('Quyết định chấm dứt hợp đồng lao động', 'Quyết định thôi việc hoặc giấy tờ chứng minh chấm dứt hợp đồng lao động'),
      cccd: doc('Thẻ Căn cước / CCCD', 'Giấy tờ tùy thân còn hiệu lực'),
      giay_to_khac: doc('Giấy tờ khác theo hướng dẫn', 'Bản sao/ bản chính các giấy tờ theo yêu cầu tại nguồn DVC (nếu có)', {
        tip: 'Tùy từng trường hợp, có thể cần thêm giấy tờ khác.',
      }),
    },
    'cham_dut',
    {
      cham_dut: q('Bạn đã chấm dứt hợp đồng lao động hoặc mất việc làm chưa?', [
        { label: 'Đã chấm dứt hợp đồng lao động', next: 'thoi_gian_dong', docs: ['don_de_nghi', 'so_bhxh', 'quyet_dinh_thoi_viec', 'cccd'] },
        { label: 'Chưa chấm dứt', next: 'ket_qua_chua_cham_dut', docs: [] },
      ]),
      thoi_gian_dong: q('Tổng thời gian bạn đã đóng bảo hiểm thất nghiệp là bao lâu?', [
        { label: 'Dưới 12 tháng', next: 'ket_qua_chua_du_dieu_kien', docs: [] },
        { label: 'Từ đủ 12 tháng đến 36 tháng', next: 'thoi_han_nop', docs: [] },
        { label: 'Trên 36 tháng', next: 'thoi_han_nop', docs: [] },
      ], 'Thời gian đóng bảo hiểm thất nghiệp được tính theo dữ liệu của cơ quan bảo hiểm xã hội.'),
      thoi_han_nop: q('Tính đến nay, bạn đã nộp hồ sơ trong thời hạn quy định chưa?', [
        { label: 'Tôi nộp trong thời hạn 3 tháng kể từ khi chấm dứt hợp đồng', next: 'kenh', docs: [] },
        { label: 'Tôi đã quá thời hạn 3 tháng', next: 'ket_qua_qua_han', docs: [] },
      ], 'Thời hạn nộp hồ sơ theo Luật Việc làm là 3 tháng kể từ ngày chấm dứt hợp đồng lao động hoặc hợp đồng làm việc; kiểm tra lại nếu có quy định mới.'),
      kenh: q('Bạn muốn nộp hồ sơ theo kênh nào?', [
        { label: 'Nộp trực tuyến qua Cổng DVC', next: 'ket_qua_online', docs: ['giay_to_khac'] },
        { label: 'Nộp trực tiếp tại Trung tâm dịch vụ việc làm', next: 'ket_qua_truc_tiep', docs: ['giay_to_khac'] },
      ]),
      ket_qua_online: r(
        'Bạn chuẩn bị đơn đề nghị hưởng trợ cấp thất nghiệp, sổ bảo hiểm xã hội, giấy tờ chấm dứt hợp đồng lao động và giấy tờ tùy thân. Có thể nộp trực tuyến qua Cổng DVC theo hướng dẫn.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Kiểm tra mẫu đơn và giấy tờ theo hướng dẫn tại nguồn DVC; chụp/scan giấy tờ nếu nộp trực tuyến.' },
          { title: 'Nộp hồ sơ trực tuyến', detail: 'Nộp trên Cổng DVC; lưu mã hồ sơ để theo dõi.' },
          { title: 'Theo dõi kết quả', detail: 'Phối hợp với cơ quan bảo hiểm xã hội/Trung tâm dịch vụ việc làm khi được yêu cầu bổ sung.' },
        ],
      ),
      ket_qua_truc_tiep: r(
        'Bạn chuẩn bị đơn đề nghị hưởng trợ cấp thất nghiệp, sổ bảo hiểm xã hội, giấy tờ chấm dứt hợp đồng lao động và giấy tờ tùy thân; nộp tại Trung tâm dịch vụ việc làm trong thời hạn quy định.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền đơn theo mẫu; mang bản chính hoặc bản sao các giấy tờ theo yêu cầu.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp tại Trung tâm dịch vụ việc làm; nhận biên nhận hồ sơ.' },
          { title: 'Theo dõi kết quả', detail: 'Theo dõi quyết định hưởng trợ cấp và thực hiện thông báo tìm kiếm việc làm theo hướng dẫn.' },
        ],
      ),
      ket_qua_chua_cham_dut: r(
        'Bạn chưa chấm dứt hợp đồng lao động nên chưa đủ điều kiện đề nghị hưởng trợ cấp thất nghiệp. Hãy quay lại khi đã chấm dứt hợp đồng lao động.',
        [
          { title: 'Chuẩn bị khi chấm dứt hợp đồng', detail: 'Đề nghị đơn vị sử dụng lao động cấp quyết định thôi việc và hoàn tất thủ tục với cơ quan bảo hiểm xã hội.' },
          { title: 'Theo dõi thời hạn', detail: 'Nộp hồ sơ trong thời hạn quy định kể từ ngày chấm dứt hợp đồng lao động.' },
        ],
      ),
      ket_qua_chua_du_dieu_kien: r(
        'Với thời gian đóng bảo hiểm thất nghiệp dưới 12 tháng, bạn có thể chưa đủ điều kiện hưởng trợ cấp thất nghiệp theo quy định hiện hành. Hãy kiểm tra kỹ tại nguồn DVC và cơ quan bảo hiểm xã hội.',
        [
          { title: 'Đối chiếu quy định', detail: 'Mở trang thủ tục trên Cổng DVC để xem điều kiện hưởng trợ cấp thất nghiệp.' },
          { title: 'Liên hệ cơ quan bảo hiểm xã hội', detail: 'Kiểm tra thời gian đóng bảo hiểm thất nghiệp đã được ghi nhận.' },
        ],
      ),
      ket_qua_qua_han: r(
        'Bạn đã quá thời hạn nộp hồ sơ đề nghị hưởng trợ cấp thất nghiệp. Cần liên hệ Trung tâm dịch vụ việc làm để được hướng dẫn trường hợp cụ thể.',
        [
          { title: 'Liên hệ Trung tâm dịch vụ việc làm', detail: 'Hỏi rõ trường hợp quá hạn có được giải quyết hay không và cần giấy tờ gì.' },
          { title: 'Xem nguồn DVC', detail: 'Mở trang thủ tục để đối chiếu quy định về thời hạn nộp hồ sơ.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Nộp hồ sơ càng sớm càng tốt sau khi chấm dứt hợp đồng lao động để tránh quá thời hạn quy định.',
    'Kiểm tra thời gian đóng bảo hiểm thất nghiệp trên ứng dụng VssID hoặc sổ bảo hiểm xã hội trước khi nộp.',
  ]),
  faqs: [
    {
      question: 'Nộp hồ sơ hưởng trợ cấp thất nghiệp trong thời hạn bao lâu?',
      answer: 'Theo Luật Việc làm, thời hạn nộp hồ sơ là 03 tháng kể từ ngày chấm dứt hợp đồng lao động hoặc hợp đồng làm việc. Bạn nên kiểm tra quy định mới nhất tại nguồn DVC.',
    },
    {
      question: 'Điều kiện để hưởng trợ cấp thất nghiệp là gì?',
      answer: 'Người lao động cần đáp ứng các điều kiện về chấm dứt hợp đồng lao động, thời gian đóng bảo hiểm thất nghiệp và nộp hồ sơ trong thời hạn. Chi tiết điều kiện được quy định tại Luật Việc làm và hướng dẫn tại nguồn DVC.',
    },
  ],
  relations: [],
};
