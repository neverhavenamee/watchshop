export const movementLabels = {
  AUTOMATIC: 'Tự động',
  MANUAL: 'Lên cót tay',
  QUARTZ: 'Quartz',
  SOLAR: 'Năng lượng mặt trời',
};

export const genderLabels = {
  MEN: 'Nam',
  WOMEN: 'Nữ',
  UNISEX: 'Unisex',
};

export const statusLabels = {
  PENDING: 'Chờ xử lý',
  PROCESSING: 'Đang xử lý',
  SHIPPED: 'Đang giao',
  DELIVERED: 'Đã giao',
  CANCELLED: 'Đã hủy',
};

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });

// Prices arrive as decimal strings. Converting is safe for display only: all
// calculations that matter happen on the server.
export const formatPrice = (value) => currency.format(Number(value));
