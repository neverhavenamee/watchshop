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

const currency = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });

// Prices arrive as decimal strings. Converting is safe for display only: all
// calculations that matter happen on the server.
export const formatPrice = (value) => currency.format(Number(value));
