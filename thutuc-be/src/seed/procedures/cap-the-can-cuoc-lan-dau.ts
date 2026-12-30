import { SEED_CODES, SEED_SOURCE_URL } from '../codes.js';
import { doc, makeTree, q, r, relation, withSourceNote, type SeedProcedure } from './helpers.js';

export const capTheCanCuocLanDau: SeedProcedure = {
  code: SEED_CODES.capTheCanCuocLanDau,
  slug: 'cap-the-can-cuoc-lan-dau',
  category: 'cu-tru',
  title: 'Cấp thẻ Căn cước lần đầu',
  summary: 'Cấp thẻ Căn cước lần đầu cho công dân. Chọn độ tuổi và tình trạng giấy tờ để xem hồ sơ và cách thực hiện phù hợp.',
  keywords: ['cấp căn cước lần đầu', 'làm căn cước lần đầu', 'căn cước lần đầu', 'cccd lần đầu', 'thẻ căn cước lần đầu', 'đủ 14 tuổi làm căn cước'],
  source_url: SEED_SOURCE_URL,
  legal_basis: ['Luật Căn cước 2023', 'Văn bản hướng dẫn thi hành Luật Căn cước (đối chiếu tại nguồn DVC)'],
  verified: false,
  decision_tree: makeTree(
    {
      to_khai: doc('Tờ khai đề nghị cấp thẻ Căn cước', 'Tờ khai đề nghị cấp thẻ Căn cước theo mẫu quy định'),
      giay_khai_sinh: doc('Giấy tờ về khai sinh', 'Giấy khai sinh hoặc giấy tờ thay thế hợp lệ'),
      giay_to_tuy_than: doc('Giấy tờ tùy thân của người đại diện (nếu dưới 14 tuổi)', 'Giấy tờ tùy thân còn hiệu lực của cha, mẹ hoặc người giám hộ', {
        tip: 'Dùng khi người dưới 14 tuổi làm thủ tục theo hướng dẫn tại nguồn DVC.',
      }),
    },
    'do_tuoi',
    {
      do_tuoi: q('Người cần cấp thẻ Căn cước lần đầu thuộc độ tuổi nào?', [
        { label: 'Từ đủ 14 tuổi trở lên', next: 'giay_to_nhan_than', docs: ['to_khai'] },
        { label: 'Dưới 14 tuổi', next: 'duoi_14_giay_to', docs: ['to_khai', 'giay_khai_sinh'] },
      ]),
      giay_to_nhan_than: q('Bạn đã có giấy tờ về thông tin nhân thân chưa?', [
        { label: 'Có giấy khai sinh hoặc giấy tờ tương đương', next: 'kenh', docs: ['giay_khai_sinh'] },
        { label: 'Không có giấy tờ nào', next: 'ket_qua_khong_giay_to', docs: [] },
      ]),
      duoi_14_giay_to: q('Người đại diện làm thủ tục có giấy tờ tùy thân còn hiệu lực không?', [
        { label: 'Có giấy tờ tùy thân', next: 'kenh_duoi_14', docs: ['giay_to_tuy_than'] },
        { label: 'Không có giấy tờ tùy thân', next: 'ket_qua_khong_giay_to', docs: [] },
      ]),
      kenh: q('Bạn muốn thực hiện theo cách nào?', [
        { label: 'Đến trực tiếp cơ quan quản lý căn cước', next: 'ket_qua_truc_tiep', docs: [] },
        { label: 'Kiểm tra kênh trực tuyến trên Cổng DVC', next: 'ket_qua_truc_tuyen', docs: [] },
      ]),
      kenh_duoi_14: q('Bạn muốn thực hiện theo cách nào?', [
        { label: 'Đến trực tiếp cơ quan quản lý căn cước', next: 'ket_qua_duoi_14', docs: [] },
        { label: 'Kiểm tra kênh trực tuyến trên Cổng DVC', next: 'ket_qua_duoi_14', docs: [] },
      ]),
      ket_qua_truc_tiep: r(
        'Bạn chuẩn bị tờ khai đề nghị cấp thẻ Căn cước và giấy tờ về khai sinh; đến cơ quan quản lý căn cước để được thu nhận thông tin và cấp thẻ.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai; mang giấy khai sinh hoặc giấy tờ tương đương.' },
          { title: 'Đến cơ quan quản lý căn cước', detail: 'Xuất trình giấy tờ để được đối chiếu thông tin và thu nhận theo hướng dẫn.' },
          { title: 'Nhận thẻ Căn cước', detail: 'Nhận thẻ theo hẹn và kiểm tra thông tin cá nhân trên thẻ.' },
        ],
      ),
      ket_qua_truc_tuyen: r(
        'Một số trường hợp có thể thực hiện trực tuyến qua Cổng DVC. Bạn kiểm tra điều kiện và các bước nộp trực tuyến tại nguồn DVC trước khi thực hiện.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai và chuẩn bị giấy tờ về khai sinh, giấy tờ tùy thân theo yêu cầu.' },
          { title: 'Tra cứu nguồn DVC', detail: 'Mở trang thủ tục cấp thẻ Căn cước lần đầu để xem kênh nộp phù hợp.' },
          { title: 'Nộp hồ sơ', detail: 'Làm theo hướng dẫn tại nguồn DVC; lưu lại mã hồ sơ để theo dõi.' },
        ],
      ),
      ket_qua_duoi_14: r(
        'Người dưới 14 tuổi thực hiện cấp thẻ Căn cước lần đầu theo hướng dẫn tại nguồn DVC, cần tờ khai, giấy tờ về khai sinh và giấy tờ của người đại diện.',
        [
          { title: 'Chuẩn bị hồ sơ', detail: 'Điền tờ khai; chuẩn bị giấy khai sinh và giấy tờ tùy thân còn hiệu lực của người đại diện.' },
          { title: 'Thực hiện theo hướng dẫn', detail: 'Liên hệ cơ quan quản lý căn cước hoặc kiểm tra nguồn DVC để biết thủ tục cần thiết khi người dưới 14 tuổi.' },
          { title: 'Nhận thẻ', detail: 'Theo dõi lịch trả kết quả và kiểm tra thông tin trên thẻ.' },
        ],
      ),
      ket_qua_khong_giay_to: r(
        'Trường hợp không có giấy tờ về nhân thân, bạn cần liên hệ cơ quan quản lý căn cước để được hướng dẫn xác minh trước khi cấp thẻ.',
        [
          { title: 'Xem hướng dẫn tại nguồn DVC', detail: 'Mở trang thủ tục cấp thẻ Căn cước lần đầu để xem yêu cầu về giấy tờ.' },
          { title: 'Liên hệ cơ quan quản lý căn cước', detail: 'Hỏi rõ hồ sơ cần thiết và cách xác minh thông tin nhân thân.' },
        ],
      ),
    },
  ),
  practical_notes: withSourceNote([], [
    'Nên mang theo giấy khai sinh bản gốc hoặc giấy tờ tương đương khi đến làm thủ tục.',
    'Đối với người dưới 14 tuổi, người đại diện nên kiểm tra trước yêu cầu về giấy tờ tại nguồn DVC.',
  ]),
  faqs: [
    {
      question: 'Người dưới 14 tuổi có được cấp thẻ Căn cước không?',
      answer: 'Có. Người dưới 14 tuổi có thể được cấp thẻ Căn cước theo quy định. Hồ sơ, giấy tờ của người đại diện cần thực hiện theo hướng dẫn tại nguồn DVC.',
    },
    {
      question: 'Cấp thẻ Căn cước lần đầu cần giấy tờ gì?',
      answer: 'Bạn cần tờ khai đề nghị cấp thẻ theo mẫu và giấy tờ về khai sinh hoặc giấy tờ tương đương. Một số trường hợp cần thêm giấy tờ tùy thân của người đại diện; kiểm tra nguồn DVC để đầy đủ nhất.',
    },
  ],
  relations: [
    relation(SEED_CODES.capDoiTheCanCuoc, 'RELATED', 'Liên quan khi bạn cần cấp đổi thẻ đã được cấp trước đó.', 1),
  ],
};
