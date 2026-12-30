import type { ContentPageInput, SettingKey, SettingValues } from '../schemas/content.js';

export const DISCLAIMER_TEXT = 'Công cụ cộng đồng hỗ trợ tra cứu tham khảo, không thuộc và không đại diện cho cơ quan nhà nước';

export const SEED_SETTINGS: { [K in SettingKey]: SettingValues[K] } = {
  site_name: 'Thủ tục dễ hiểu',
  tagline: 'Tra cứu thủ tục hành chính bằng cây quyết định và danh sách giấy tờ',
  hero: {
    title: 'Biết cần chuẩn bị gì trước khi đi làm thủ tục',
    description:
      'Chọn trường hợp của bạn để xem hồ sơ cần chuẩn bị, phí, thời hạn và cách nộp. Nội dung tham khảo, luôn đối chiếu Cổng Dịch vụ công quốc gia trước khi nộp.',
  },
  announcement: {
    text: 'Bản thử nghiệm: nội dung đang được đối chiếu với nguồn DVC.',
    active: true,
  },
  disclaimer: DISCLAIMER_TEXT,
  footer: {
    text: 'Thông tin chỉ mang tính tham khảo. Luôn kiểm tra lại tại dichvucong.gov.vn trước khi nộp hồ sơ.',
  },
  home_shortcuts: [
    {
      label: 'Đổi bằng lái xe',
      description: 'Hết hạn, hỏng hoặc thay đổi thông tin',
      href: '/thu-tuc/doi-giay-phep-lai-xe',
    },
    {
      label: 'Làm căn cước',
      description: 'Cấp đổi, cấp lại hoặc cấp lần đầu',
      href: '/thu-tuc/cap-doi-the-can-cuoc',
    },
    {
      label: 'Khai sinh cho con',
      description: 'Đăng ký khai sinh trong nước',
      href: '/thu-tuc/dang-ky-khai-sinh',
    },
    {
      label: 'Lý lịch tư pháp',
      description: 'Cấp Phiếu Lý lịch tư pháp số 1',
      href: '/thu-tuc/cap-phieu-ly-lich-tu-phap-so-1',
    },
  ],
  contact: {
    note: 'Gửi góp ý qua nút "Góp ý nội dung" ở từng trang thủ tục.',
  },
};

export const SEED_PAGES: ContentPageInput[] = [
  {
    slug: 'gioi-thieu',
    title: 'Giới thiệu',
    body_md: `# Giới thiệu

**Thủ tục dễ hiểu** là công cụ cộng đồng giúp bạn hình dung hồ sơ cần chuẩn bị trước khi làm thủ tục hành chính, thay vì đọc một văn bản dài.

## Trang này giúp gì cho bạn?

- Chọn đúng trường hợp của bạn để biết giấy tờ cần chuẩn bị.
- Xem phí, thời hạn và cách nộp theo dữ liệu từ nguồn DVC.
- Tick các giấy tờ đã có trong danh sách hồ sơ cá nhân ngay trên trình duyệt.

## Giới hạn

- Đây là công cụ hỗ trợ tra cứu tham khảo, **không thuộc và không đại diện cho cơ quan nhà nước**.
- Chúng tôi không nhận hồ sơ, không lưu giấy tờ và không tư vấn thay cơ quan có thẩm quyền.
- Quy định pháp luật có thể thay đổi; hãy đối chiếu trang thủ tục tương ứng trên [Cổng Dịch vụ công quốc gia](https://dichvucong.gov.vn/tra-cuu-thu-tuc) trước khi nộp.`,
    meta_title: 'Giới thiệu — Thủ tục dễ hiểu',
    meta_description: 'Giới thiệu công cụ tra cứu thủ tục hành chính bằng cây quyết định và checklist hồ sơ.',
    show_in_footer: true,
    sort_order: 1,
    is_published: true,
  },
  {
    slug: 'nguon-du-lieu',
    title: 'Nguồn dữ liệu và cách cập nhật',
    body_md: `# Nguồn dữ liệu và cách cập nhật

Nội dung thủ tục được biên soạn dựa trên thông tin công khai tại Cổng Dịch vụ công quốc gia (dichvucong.gov.vn) và các văn bản pháp luật được dẫn chiếu trên từng trang.

- Mỗi thủ tục có đường dẫn tới nguồn DVC, căn cứ pháp lý và ngày đối chiếu (nếu đã có).
- Khi nguồn DVC thay đổi, nội dung chỉ được cập nhật sau khi có người kiểm tra và xuất bản lại.
- Nếu bạn phát hiện thông tin cũ hoặc sai, hãy dùng nút **Góp ý nội dung** trên trang thủ tục để báo cho chúng tôi.

## Lưu ý về dữ liệu mẫu

Một số nội dung trên bản thử nghiệm có thể được đánh dấu là dữ liệu mẫu và chưa được đối chiếu trực tiếp. Các trang này vẫn hiển thị liên kết nguồn DVC để bạn kiểm tra trước khi nộp hồ sơ.`,
    meta_title: 'Nguồn dữ liệu và cách cập nhật — Thủ tục dễ hiểu',
    meta_description: 'Cách nội dung thủ tục được biên soạn, cập nhật và cách báo nội dung cũ.',
    show_in_footer: true,
    sort_order: 2,
    is_published: true,
  },
  {
    slug: 'mien-tru-trach-nhiem',
    title: 'Miễn trừ trách nhiệm',
    body_md: `# Miễn trừ trách nhiệm

Công cụ cộng đồng hỗ trợ tra cứu tham khảo, không thuộc và không đại diện cho cơ quan nhà nước.

- Nội dung trên website chỉ nhằm mục đích hỗ trợ tìm hiểu, không thay thế văn bản pháp luật hay hướng dẫn của cơ quan có thẩm quyền.
- Mức phí, thời hạn và thành phần hồ sơ có thể thay đổi theo quy định hiện hành và theo từng địa phương.
- Người dùng tự kiểm tra thông tin tại nguồn chính thức trước khi nộp hồ sơ và tự chịu trách nhiệm về quyết định của mình.`,
    meta_title: 'Miễn trừ trách nhiệm — Thủ tục dễ hiểu',
    meta_description: 'Thông tin trên website chỉ mang tính tham khảo, không đại diện cho cơ quan nhà nước.',
    show_in_footer: true,
    sort_order: 3,
    is_published: true,
  },
  {
    slug: 'huong-dan',
    title: 'Hướng dẫn sử dụng',
    body_md: `# Hướng dẫn sử dụng

1. Tìm thủ tục bằng ô tìm kiếm (gõ có dấu hoặc không dấu đều được) hoặc chọn nhóm thủ tục.
2. Trên trang thủ tục, trả lời các câu hỏi để xem hồ sơ phù hợp với trường hợp của bạn.
3. Dùng **Tờ khai của bạn** bên cạnh để tick các giấy tờ đã chuẩn bị; danh sách được lưu tạm trong trình duyệt của bạn.
4. Nếu thông tin có vẻ đã cũ, chọn **Góp ý nội dung** để báo cho chúng tôi.`,
    meta_title: 'Hướng dẫn sử dụng — Thủ tục dễ hiểu',
    meta_description: 'Cách tìm thủ tục, trả lời cây quyết định và dùng danh sách giấy tờ cá nhân.',
    show_in_footer: false,
    sort_order: 4,
    is_published: true,
  },
];
