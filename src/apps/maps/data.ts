/** Rough continent outlines in lon/lat degrees; good enough for a schematic map. */
export const CONTINENTS: number[][][] = [
  // North America
  [[-168, 66], [-140, 70], [-95, 72], [-60, 60], [-55, 47], [-75, 25], [-97, 18], [-117, 32], [-125, 48], [-140, 60]],
  // South America
  [[-81, 8], [-60, 10], [-35, -6], [-39, -22], [-58, -38], [-71, -52], [-75, -30], [-80, -5]],
  // Europe
  [[-10, 36], [0, 44], [10, 55], [30, 70], [60, 68], [40, 50], [28, 41], [12, 38], [-8, 37]],
  // Africa
  [[-17, 15], [10, 37], [32, 31], [43, 12], [51, 10], [40, -15], [25, -34], [12, -18], [-8, 4]],
  // Asia
  [[28, 41], [60, 68], [100, 76], [140, 70], [145, 45], [122, 22], [98, 8], [73, 20], [55, 25], [40, 37]],
  // Australia
  [[113, -22], [130, -12], [145, -15], [153, -28], [145, -38], [125, -33], [114, -27]],
];

export interface City {
  id: string;
  nameZh: string;
  nameEn: string;
  lat: number;
  lon: number;
}

export const CITIES: City[] = [
  { id: 'beijing', nameZh: '北京', nameEn: 'Beijing', lat: 39.9, lon: 116.4 },
  { id: 'shanghai', nameZh: '上海', nameEn: 'Shanghai', lat: 31.2, lon: 121.5 },
  { id: 'tokyo', nameZh: '东京', nameEn: 'Tokyo', lat: 35.7, lon: 139.7 },
  { id: 'singapore', nameZh: '新加坡', nameEn: 'Singapore', lat: 1.35, lon: 103.8 },
  { id: 'dubai', nameZh: '迪拜', nameEn: 'Dubai', lat: 25.2, lon: 55.3 },
  { id: 'london', nameZh: '伦敦', nameEn: 'London', lat: 51.5, lon: -0.1 },
  { id: 'paris', nameZh: '巴黎', nameEn: 'Paris', lat: 48.9, lon: 2.35 },
  { id: 'newyork', nameZh: '纽约', nameEn: 'New York', lat: 40.7, lon: -74.0 },
  { id: 'sanfrancisco', nameZh: '旧金山', nameEn: 'San Francisco', lat: 37.8, lon: -122.4 },
  { id: 'saopaulo', nameZh: '圣保罗', nameEn: 'São Paulo', lat: -23.5, lon: -46.6 },
  { id: 'sydney', nameZh: '悉尼', nameEn: 'Sydney', lat: -33.9, lon: 151.2 },
  { id: 'capetown', nameZh: '开普敦', nameEn: 'Cape Town', lat: -33.9, lon: 18.4 },
];
