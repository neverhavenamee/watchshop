// Demo catalog. All brands are fictional. Prices are in VND.
export const products = [
  {
    brand: 'Northwind',
    name: 'Harbor Diver',
    description: 'Steel dive watch with a rotating bezel and screw-down crown.',
    movement: 'AUTOMATIC',
    gender: 'UNISEX',
    waterResistanceM: 200,
    variants: [
      variant('NW-HD-40-STL', '40.0', 'steel', 'silver', '8900000', 8),
      variant('NW-HD-42-RUB', '42.0', 'rubber', 'black', '8400000', 5),
    ],
  },
  {
    brand: 'Meridian',
    name: 'Atelier Slim',
    description: 'Thin dress watch with a hand-wound movement and a plain dial.',
    movement: 'MANUAL',
    gender: 'MEN',
    waterResistanceM: 30,
    variants: [
      variant('MR-AS-38-BRN', '38.0', 'leather', 'brown', '6200000', 6),
      variant('MR-AS-38-BLK', '38.0', 'leather', 'black', '6200000', 4),
    ],
  },
  {
    brand: 'Meridian',
    name: 'Luna Petite',
    description: 'Small quartz watch with a mesh bracelet.',
    movement: 'QUARTZ',
    gender: 'WOMEN',
    waterResistanceM: 50,
    variants: [variant('MR-LP-32-GLD', '32.0', 'steel mesh', 'gold', '3500000', 10)],
  },
  {
    brand: 'Fieldcraft',
    name: 'Solar Ranger',
    description: 'Light field watch powered by a solar quartz movement.',
    movement: 'SOLAR',
    gender: 'UNISEX',
    waterResistanceM: 100,
    variants: [
      variant('FC-SR-39-GRN', '39.0', 'nylon', 'green', '4100000', 12),
      // Out of stock on purpose, to exercise that case in later features.
      variant('FC-SR-39-SND', '39.0', 'nylon', 'sand', '4100000', 0),
    ],
  },
];

function variant(sku, caseSizeMm, strapMaterial, strapColor, price, stock) {
  return { sku, caseSizeMm, strapMaterial, strapColor, price, stock };
}
