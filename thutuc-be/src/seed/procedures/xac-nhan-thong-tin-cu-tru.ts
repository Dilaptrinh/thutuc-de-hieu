import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, withSourceNote, type SeedProcedure } from './helpers.js';

export const xacNhanThongTinCuTru: SeedProcedure = {
  code: SEED_CODES.xacNhanThongTinCuTru,
  slug: 'xac-nhan-thong-tin-cu-tru',
  category: 'cu-tru',
  title: 'Xác nhận thông tin về cư trú',
  summary: 'Xác nhận thông tin về cư trú để dùng cho các thủ tục, giao dịch. Chọn nhu cầu, kênh thực hiện và giấy tờ tùy thân bạn đang có.',
  keywords: ['xác nhận cư trú', 'xác nhận thông tin cư trú', 'giấy xác nhận cư trú', 'thông tin cư trú', 'cư trú', 'xác nhận nơi ở'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Cư trú 2020', 'Văn bản hướng dẫn thi hành Luật Cư trú (đối chiếu tại nguồn DVC)'],
  verified: false,
  decision_tree: makeTree(
    {
      don_de_nghi: doc('Đơn/Tờ khai đề nghị xác nhận thông tin về cư trú', 'Tờ khai hoặc đơn đề nghị xác nhận thông tin về cư trú theo mẫu tại nguồn DVC'),
      cccd: doc('Thẻ Căn cước / CCCD', 'Thẻ Căn cước hoặc Thẻ Căn cước công dân còn hiệu lực'),
      vneid: doc('Tài khoản định danh điện tử (VNeID)', 'Tài khoản định danh điện tử mức độ phù hợp để tra cứu thông tin cư trú', {
        tip: 'Có thể dùng để tra cứu thông tin cư trú trực tuyến.',
      }),
      ho_chieu: doc('Hộ chiếu (nếu có)', 'Hộ chiếu còn hiệu lực'),
    },
    'nhu_cau',
    {
      nhu_cau: q(
        'Bạn cần xác nhận thông tin về cư trú để làm gì?',
        [
          { label: 'Nộp cho cơ quan nhà nước giải quyết thủ tục hành chính', next: 'kenh', docs: ['don_de_nghi'] },
          { label: 'Nộp cho ngân hàng, tổ chức, doanh nghiệp', next: 'kenh', docs: ['don_de_nghi'] },
          { label: 'Mục đích khác', next: 'kenh', docs: ['don_de_nghi'] },
        ],
        'Yêu cầu về nội dung xác nhận có thể khác nhau theo nơi tiếp nhận; hãy hỏi nơi yêu cầu trước khi làm.',
      ),
      kenh: q('Bạn muốn thực hiện qua kênh nào?', [
        { label: 'Trực tuyến qua Cổng DVC / VNeID', next: 'giay_to_online', docs: [] },
        { label: 'Trực tiếp tại cơ quan đăng ký cư trú', next: 'giay_to_truc_tiep', docs: [] },
      ]),
      giay_to_online: q('Bạn có giấy tờ tùy thân hoặc tài khoản định danh điện tử nào?', [
        { label: 'Có tài khoản VNeID', next: 'ket_qua_online', docs: ['vneid'] },
        { label: 'Có thẻ Căn cước/CCCD', next: 'ket_qua_truc_tuyen_cccd', docs: ['cccd'] },
        { label: 'Chỉ có hộ chiếu', next: 'ket_qua_truc_tuyen_ho_chieu', docs: ['ho_chieu'] },
      ]),
      giay_to_truc_tiep: q('Bạn có giấy tờ tùy thân nào?', [
        { label: 'Có thẻ Căn cước/CCCD', next: 'ket_qua_truc_tiep_cccd', docs: ['cccd'] },
        { label: 'Có hộ chiếu', next: 'ket_qua_truc_tiep_ho_chieu', docs: ['ho_chieu'] },
        { label: 'Không có giấy tờ tùy thân', next: 'ket_qua_khong_giay_to', docs: [] },
      ]),
      ket_qua_online: r(
        'Bạn có thể tra cứu, xác nhận thông tin về cư trú trực tuyến bằng tài khoản VNeID hoặc nộp qua Cổng DVC theo mẫu và hướng dẫn tại nguồn DVC.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Chuẩn bị tờ khai/đơn đề nghị theo mẫu và đăng nhập VNeID để thực hiện trực tuyến.' },
          { title: 'Gửi yêu cầu', detail: 'Làm theo hướng dẫn trên Cổng DVC; ghi rõ mục đích xác nhận và thông tin cần xác nhận.' },
          { title: 'Nhận kết quả', detail: 'Theo dõi trạng thái hồ sơ và nhận kết quả theo hướng dẫn.' },
        ],
      ),
      ket_qua_truc_tuyen_cccd: r(
        'Bạn chuẩn bị tờ khai/đơn đề nghị và thẻ Căn cước/CCCD. Kiểm tra xem thủ tục có hỗ trợ nộp trực tuyến hoàn toàn hay cần đến cơ quan đăng ký cư trú.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền đơn/tờ khai theo mẫu; chuẩn bị thẻ Căn cước/CCCD còn hiệu lực.' },
          { title: 'Nộp hồ sơ', detail: 'Nộp trực tuyến nếu được hỗ trợ, hoặc đến cơ quan đăng ký cư trú.' },
          { title: 'Nhận kết quả', detail: 'Nhận giấy xác nhận và kiểm tra đúng thông tin cần xác nhận.' },
        ],
      ),
      ket_qua_truc_tuyen_ho_chieu: r(
        'Bạn chuẩn bị tờ khai/đơn đề nghị và hộ chiếu còn hiệu lực. Hãy kiểm tra trên nguồn DVC xem hồ sơ có được nộp trực tuyến hay phải nộp trực tiếp.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền đơn/tờ khai theo mẫu; chuẩn bị hộ chiếu còn hiệu lực.' },
          { title: 'Kiểm tra kênh nộp', detail: 'Mở trang thủ tục trên Cổng DVC để xem kênh nộp phù hợp.' },
          { title: 'Nhận kết quả', detail: 'Theo dõi hướng dẫn trả kết quả tại nơi tiếp nhận.' },
        ],
      ),
      ket_qua_truc_tiep_cccd: r(
        'Bạn chuẩn bị đơn/tờ khai theo mẫu và thẻ Căn cước/CCCD; đến cơ quan đăng ký cư trú theo hướng dẫn tại nguồn DVC.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền đơn/tờ khai; mang theo thẻ Căn cước/CCCD còn hiệu lực.' },
          { title: 'Nộp hồ sơ', detail: 'Đến cơ quan đăng ký cư trú nơi bạn cư trú để nộp và nhận giấy hẹn.' },
          { title: 'Nhận kết quả', detail: 'Nhận giấy xác nhận theo hẹn; kiểm tra kỹ thông tin cư trú được xác nhận.' },
        ],
      ),
      ket_qua_truc_tiep_ho_chieu: r(
        'Bạn chuẩn bị đơn/tờ khai theo mẫu và hộ chiếu còn hiệu lực; kiểm tra yêu cầu bổ sung về giấy tờ chứng minh nơi cư trú tại nguồn DVC.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền đơn/tờ khai; chuẩn bị hộ chiếu và giấy tờ theo yêu cầu tại nguồn DVC.' },
          { title: 'Nộp hồ sơ', detail: 'Đến cơ quan đăng ký cư trú để được hướng dẫn.' },
          { title: 'Nhận kết quả', detail: 'Nhận giấy xác nhận theo hẹn.' },
        ],
      ),
      ket_qua_khong_giay_to: r(
        'Không có giấy tờ tùy thân: bạn cần liên hệ cơ quan đăng ký cư trú để được hướng dẫn cách xác minh thông tin trước khi đề nghị xác nhận.',
        [
          { title: 'Liên hệ cơ quan đăng ký cư trú', detail: 'Hỏi rõ giấy tờ thay thế hoặc cách xác minh thông tin cư trú.' },
          { title: 'Xem nguồn DVC', detail: 'Mở trang thủ tục để xem yêu cầu hồ sơ chi tiết.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Hỏi trước nơi yêu cầu xác nhận (cơ quan, ngân hàng…) để biết cần xác nhận nội dung gì.',
    'Kiểm tra lại toàn bộ thông tin cư trú trước khi gửi yêu cầu để tránh phải làm lại.',
  ]),
  faqs: [
    {
      question: 'Xác nhận thông tin về cư trú dùng để làm gì?',
      answer: 'Giấy xác nhận thông tin về cư trú được dùng khi cơ quan, tổ chức yêu cầu chứng minh thông tin về nơi cư trú của bạn. Bạn nên hỏi rõ nơi tiếp nhận yêu cầu nội dung nào trước khi làm.',
    },
    {
      question: 'Có thể xác nhận thông tin cư trú trực tuyến không?',
      answer: 'Bạn có thể tra cứu, thực hiện trực tuyến qua Cổng DVC hoặc VNeID nếu đáp ứng điều kiện. Kiểm tra hướng dẫn cụ thể tại nguồn DVC.',
    },
  ],
  relations: [],
};
