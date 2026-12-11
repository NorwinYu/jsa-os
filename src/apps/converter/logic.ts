export type Category = 'length' | 'weight' | 'temperature' | 'data' | 'time';

export interface Unit {
  id: string;
  labelZh: string;
  labelEn: string;
  /** Factor to the category base unit. Temperature is handled separately. */
  factor: number;
}

export const UNITS: Record<Category, Unit[]> = {
  length: [
    { id: 'mm', labelZh: '毫米', labelEn: 'Millimeter', factor: 0.001 },
    { id: 'cm', labelZh: '厘米', labelEn: 'Centimeter', factor: 0.01 },
    { id: 'm', labelZh: '米', labelEn: 'Meter', factor: 1 },
    { id: 'km', labelZh: '千米', labelEn: 'Kilometer', factor: 1000 },
    { id: 'in', labelZh: '英寸', labelEn: 'Inch', factor: 0.0254 },
    { id: 'ft', labelZh: '英尺', labelEn: 'Foot', factor: 0.3048 },
    { id: 'mi', labelZh: '英里', labelEn: 'Mile', factor: 1609.344 },
  ],
  weight: [
    { id: 'g', labelZh: '克', labelEn: 'Gram', factor: 1 },
    { id: 'kg', labelZh: '千克', labelEn: 'Kilogram', factor: 1000 },
    { id: 't', labelZh: '吨', labelEn: 'Tonne', factor: 1_000_000 },
    { id: 'lb', labelZh: '磅', labelEn: 'Pound', factor: 453.59237 },
    { id: 'oz', labelZh: '盎司', labelEn: 'Ounce', factor: 28.349523125 },
  ],
  temperature: [
    { id: 'c', labelZh: '摄氏度', labelEn: 'Celsius', factor: 1 },
    { id: 'f', labelZh: '华氏度', labelEn: 'Fahrenheit', factor: 1 },
    { id: 'k', labelZh: '开尔文', labelEn: 'Kelvin', factor: 1 },
  ],
  data: [
    { id: 'b', labelZh: '字节', labelEn: 'Byte', factor: 1 },
    { id: 'kb', labelZh: '千字节', labelEn: 'Kilobyte', factor: 1024 },
    { id: 'mb', labelZh: '兆字节', labelEn: 'Megabyte', factor: 1024 ** 2 },
    { id: 'gb', labelZh: '吉字节', labelEn: 'Gigabyte', factor: 1024 ** 3 },
    { id: 'tb', labelZh: '太字节', labelEn: 'Terabyte', factor: 1024 ** 4 },
  ],
  time: [
    { id: 's', labelZh: '秒', labelEn: 'Second', factor: 1 },
    { id: 'min', labelZh: '分钟', labelEn: 'Minute', factor: 60 },
    { id: 'h', labelZh: '小时', labelEn: 'Hour', factor: 3600 },
    { id: 'd', labelZh: '天', labelEn: 'Day', factor: 86_400 },
  ],
};

export const convert = (category: Category, value: number, from: Unit, to: Unit): number => {
  if (category === 'temperature') {
    let celsius = value;
    if (from.id === 'f') celsius = ((value - 32) * 5) / 9;
    if (from.id === 'k') celsius = value - 273.15;
    if (to.id === 'f') return (celsius * 9) / 5 + 32;
    if (to.id === 'k') return celsius + 273.15;
    return celsius;
  }
  return (value * from.factor) / to.factor;
};

export const format = (value: number): string => {
  if (!Number.isFinite(value)) return '—';
  const rounded = Number(value.toPrecision(10));
  return String(rounded);
};

