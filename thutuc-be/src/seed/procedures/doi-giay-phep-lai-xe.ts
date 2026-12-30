import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, relation, withSourceNote, type SeedProcedure } from './helpers.js';

export const doiGiayPhepLaiXe: SeedProcedure = {
  code: SEED_CODES.doiGiayPhepLaiXe,
  slug: 'doi-giay-phep-lai-xe',
  category: 'giao-thong',
  title: 'Đổi giấy phép lái xe',
  summary: 'Đổi giấy phép lái xe khi hết hạn, thay đổi thông tin hoặc bị hỏng. Chọn lý do, hạng giấy phép và tình trạng giấy khám sức khỏe để xem hồ sơ.',
  keywords: ['đổi giấy phép lái xe', 'đổi bằng lái xe', 'bằng lái xe', 'giấy phép lái xe', 'gplx', 'gia hạn bằng lái', 'đổi gplx', 'bằng lái'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Trật tự, an toàn giao thông đường bộ 2024', 'Văn bản hướng dẫn về đổi giấy phép lái xe (đối chiếu tại nguồn DVC)'],
  verified: false,
  decision_tree: makeTree(
    {
      don_de_nghi: doc('Đơn đề nghị đổi giấy phép lái xe', 'Đơn đề nghị đổi giấy phép lái xe theo mẫu quy định'),
      gplx: doc('Giấy phép lái xe cũ', 'Giấy phép lái xe đang sử dụng'),
      giay_kham_suc_khoe: doc('Giấy khám sức khỏe', 'Giấy khám sức khỏe của người lái xe do cơ sở y tế có thẩm quyền cấp', {
        tip: 'Một số trường hợp phải nộp giấy khám sức khỏe; kiểm tra mẫu và thời hạn tại nguồn DVC.',
      }),
      giay_to_nhan_than: doc('Giấy tờ tùy thân', 'Thẻ Căn cước/CCCD hoặc hộ chiếu còn hiệu lực'),
      giay_to_thay_doi: doc('Giấy tờ chứng minh thay đổi thông tin', 'Giấy tờ hợp pháp chứng minh nội dung thông tin cần thay đổi'),
    },
    'ly_do',
    {
      ly_do: q(
        'Vì sao bạn cần đổi giấy phép lái xe?',
        [
          { label: 'Giấy phép lái xe hết hạn', next: 'hang_gplx', docs: ['don_de_nghi', 'gplx', 'giay_to_nhan_than'] },
          { label: 'Thay đổi thông tin trên giấy phép', next: 'hang_gplx', docs: ['don_de_nghi', 'gplx', 'giay_to_nhan_than', 'giay_to_thay_doi'] },
          { label: 'Giấy phép bị hỏng, không sử dụng được', next: 'hang_gplx', docs: ['don_de_nghi', 'gplx', 'giay_to_nhan_than'] },
        ],
      ),
      hang_gplx: q(
        'Giấy phép lái xe của bạn thuộc nhóm hạng nào?',
        [
          { label: 'Hạng A1 / A', next: 'kenh', docs: [] },
          { label: 'Hạng B / C1 / C', next: 'kenh', docs: [] },
          { label: 'Hạng D / E hoặc hạng khác', next: 'kenh', docs: [] },
        ],
        'Chọn nhóm gần đúng nhất; yêu cầu về giấy khám sức khỏe có thể khác nhau theo hạng.',
      ),
      kenh: q('Bạn muốn thực hiện theo cách nào?', [
        { label: 'Nộp trực tuyến qua Cổng DVC', next: 'suc_khoe', docs: [] },
        { label: 'Đến trực tiếp bộ phận tiếp nhận', next: 'suc_khoe', docs: [] },
      ]),
      suc_khoe: q('Bạn đã có giấy khám sức khỏe theo mẫu dành cho người lái xe chưa?', [
        { label: 'Đã có giấy khám sức khỏe', next: 'ket_qua_co_suc_khoe', docs: ['giay_kham_suc_khoe'] },
        { label: 'Chưa có', next: 'ket_qua_chua_suc_khoe', docs: [] },
      ]),
      ket_qua_co_suc_khoe: r(
        'Bạn chuẩn bị đơn đề nghị đổi, giấy phép lái xe cũ, giấy tờ tùy thân và giấy khám sức khỏe (nếu trường hợp yêu cầu). Nộp theo kênh bạn đã chọn.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Kiểm tra mẫu đơn, ảnh (nếu có) và giấy tờ theo hướng dẫn tại nguồn DVC; kiểm tra còn giấy khám sức khỏe hợp lệ.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp trực tuyến trên Cổng DVC hoặc trực tiếp; nhận biên nhận hồ sơ.' },
          { title: 'Nhận giấy phép mới', detail: 'Theo dõi lịch trả kết quả; kiểm tra thông tin và hạng giấy phép khi nhận.' },
        ],
      ),
      ket_qua_chua_suc_khoe: r(
        'Bạn còn thiếu giấy khám sức khỏe (nếu trường hợp của bạn yêu cầu). Hãy khám tại cơ sở y tế có thẩm quyền theo mẫu dành cho người lái xe, sau đó bổ sung vào hồ sơ.',
        [
          { title: 'Kiểm tra yêu cầu', detail: 'Xem tại nguồn DVC trường hợp đổi giấy phép của bạn có bắt buộc giấy khám sức khỏe không.' },
          { title: 'Khám sức khỏe', detail: 'Khám tại cơ sở y tế được phép; giữ giấy khám sức khỏe theo mẫu quy định.' },
          { title: 'Nộp hồ sơ', detail: 'Bổ sung giấy khám sức khỏe và nộp hồ sơ theo kênh đã chọn.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Kiểm tra thời hạn của giấy khám sức khỏe trước khi nộp để không phải khám lại.',
    'Khi thay đổi thông tin nhân thân, nên mang theo giấy tờ chứng minh và giấy tờ tùy thân còn hiệu lực.',
  ]),
  faqs: [
    {
      question: 'Đổi bằng lái xe có cần giấy khám sức khỏe không?',
      answer: 'Tùy trường hợp và hạng giấy phép, có thể phải nộp giấy khám sức khỏe của người lái xe. Hãy kiểm tra yêu cầu cụ thể tại nguồn DVC trước khi làm hồ sơ.',
    },
    {
      question: 'Bằng lái xe hết hạn bao lâu thì phải thi lại?',
      answer: 'Thời hạn và trường hợp phải sát hạch lại được quy định theo pháp luật hiện hành. Bạn nên kiểm tra nguồn DVC và liên hệ bộ phận tiếp nhận để biết trường hợp của mình.',
    },
  ],
  relations: [
    relation(SEED_CODES.capDoiTheCanCuoc, 'RELATED', 'Cần giấy tờ tùy thân (thẻ Căn cước) khi nộp hồ sơ đổi giấy phép lái xe.', 1),
  ],
};
