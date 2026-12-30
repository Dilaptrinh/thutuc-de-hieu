export const CATEGORY_SLUGS = [
  'cu-tru',
  'giao-thong',
  'ho-tich',
  'bao-hiem',
  'tu-phap',
  'xuat-nhap-canh',
] as const;

export const INACTIVE_CATEGORY_SLUGS = ['thue'] as const;

export type CategorySlug = (typeof CATEGORY_SLUGS)[number];
export type InactiveCategorySlug = (typeof INACTIVE_CATEGORY_SLUGS)[number];
export type AnyCategorySlug = CategorySlug | InactiveCategorySlug;

export interface CategoryDefinition {
  slug: AnyCategorySlug;
  name: string;
  description: string;
  sort_order: number;
  is_active: boolean;
}

export const CATEGORY_DEFINITIONS: readonly CategoryDefinition[] = [
  {
    slug: 'cu-tru',
    name: 'Cư trú và Căn cước',
    description: 'Thẻ Căn cước, xác nhận thông tin cư trú.',
    sort_order: 1,
    is_active: true,
  },
  {
    slug: 'giao-thong',
    name: 'Giao thông',
    description: 'Giấy phép lái xe và các thủ tục giao thông.',
    sort_order: 2,
    is_active: true,
  },
  {
    slug: 'ho-tich',
    name: 'Hộ tịch',
    description: 'Đăng ký khai sinh, kết hôn và các việc hộ tịch khác.',
    sort_order: 3,
    is_active: true,
  },
  {
    slug: 'bao-hiem',
    name: 'Bảo hiểm',
    description: 'Bảo hiểm thất nghiệp và các chế độ bảo hiểm.',
    sort_order: 4,
    is_active: true,
  },
  {
    slug: 'tu-phap',
    name: 'Tư pháp',
    description: 'Lý lịch tư pháp và các thủ tục tư pháp.',
    sort_order: 5,
    is_active: true,
  },
  {
    slug: 'xuat-nhap-canh',
    name: 'Xuất nhập cảnh',
    description: 'Hộ chiếu và các thủ tục xuất nhập cảnh.',
    sort_order: 6,
    is_active: true,
  },
  {
    slug: 'thue',
    name: 'Thuế',
    description: 'Dự phòng cho giai đoạn sau, chưa bật trong MVP.',
    sort_order: 7,
    is_active: false,
  },
];

export const ACTIVE_CATEGORY_SLUGS: readonly CategorySlug[] = CATEGORY_DEFINITIONS.filter((c) => c.is_active).map(
  (c) => c.slug as CategorySlug,
);
