/**
 * Pure TypeScript QR matrix builder backed by `uqr` (zero native dependencies).
 * Emits a single SVG path `d` string for crisp, gap-free rendering in react-native-svg.
 */
import { encode } from "uqr";

export interface QrSvgData {
  /** Number of modules along one side, including the 4-module quiet zone on each edge. */
  viewBoxSize: number;
  /** Number of QR data modules (excluding quiet zone). */
  moduleCount: number;
  /** Single combined SVG path `d` for all dark modules. */
  path: string;
}

export function buildQrSvgPath(value: string, quietZone = 2): QrSvgData {
  const { data, size } = encode(value, { ecc: "M", border: 0 });
  const parts: string[] = [];
  for (let row = 0; row < size; row++) {
    const line = data[row]!;
    let col = 0;
    while (col < size) {
      if (!line[col]) {
        col++;
        continue;
      }
      const startCol = col;
      while (col < size && line[col]) col++;
      const runLen = col - startCol;
      parts.push(`M${startCol + quietZone},${row + quietZone}h${runLen}v1h-${runLen}z`);
    }
  }
  return {
    viewBoxSize: size + quietZone * 2,
    moduleCount: size,
    path: parts.join(""),
  };
}
