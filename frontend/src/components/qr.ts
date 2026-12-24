/**
 * QR code, version 3 (29 × 29), error correction M, mask 0, byte mode: enough for a tracking code or an
 * order id (at most 42 ASCII characters). ISO/IEC 18004.
 */
const SIZE = 29,
  DATA = 44,
  ECC = 26;

// Powers of 2 in GF(256) with the QR polynomial 0x11d.
const exp: number[] = [], log: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  exp[i] = x;
  log[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const times = (a: number, b: number) => (a && b ? exp[(log[a] + log[b]) % 255] : 0);

function errorCorrection(data: number[]) {
  let generator = [1];
  for (let i = 0; i < ECC; i++) {
    const next = Array<number>(generator.length + 1).fill(0);
    generator.forEach((value, k) => {
      next[k] ^= value;
      next[k + 1] ^= times(value, exp[i]);
    });
    generator = next;
  }
  const rest = [...data, ...Array<number>(ECC).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const lead = rest[i];
    generator.forEach((value, k) => (rest[i + k] ^= times(value, lead)));
  }
  return rest.slice(data.length);
}

function codewords(text: string) {
  let bits = "0100" + text.length.toString(2).padStart(8, "0");
  for (const char of text) bits += char.charCodeAt(0).toString(2).padStart(8, "0");
  bits += "0000";
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, "0");
  const data = (bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2));
  for (let i = 0; data.length < DATA; i++) data.push(i % 2 ? 0x11 : 0xec);
  return [...data, ...errorCorrection(data)];
}

function modules(text: string) {
  const grid: Array<Array<boolean | undefined>> = Array.from({ length: SIZE }, () => Array<boolean | undefined>(SIZE).fill(undefined));
  const set = (row: number, col: number, dark: boolean) => {
    if (row >= 0 && col >= 0 && row < SIZE && col < SIZE) grid[row][col] = dark;
  };
  // Timing lines, the three corner marks with their quiet border, and the small alignment mark.
  for (let i = 8; i < SIZE - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [top, left] of [[0, 0], [0, SIZE - 7], [SIZE - 7, 0]])
    for (let r = -1; r <= 7; r++)
      for (let c = -1; c <= 7; c++) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        set(top + r, left + c, ring !== 2 && ring < 4);
      }
  for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) set(22 + r, 22 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  // Format bits for level M and mask 0, written twice.
  const format = "101010000010010";
  for (let i = 0; i < 15; i++) {
    const dark = format[i] === "1";
    if (i < 6) set(8, i, dark);
    else if (i < 8) set(8, i + 1, dark);
    else if (i === 8) set(7, 8, dark);
    else set(14 - i, 8, dark);
    if (i < 7) set(SIZE - 1 - i, 8, dark);
    else set(8, SIZE - 15 + i, dark);
  }
  set(SIZE - 8, 8, true);
  // Data runs in two-column strips from the bottom right, up and down in turn.
  const bits = codewords(text).map((byte) => byte.toString(2).padStart(8, "0")).join("");
  let next = 0, up = true;
  for (let right = SIZE - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let step = 0; step < SIZE; step++) {
      const row = up ? SIZE - 1 - step : step;
      for (const col of [right, right - 1])
        if (grid[row][col] === undefined) grid[row][col] = (bits[next++] === "1") !== ((row + col) % 2 === 0);
    }
    up = !up;
  }
  return grid;
}

/** Empty when the text does not fit, so nothing unreadable is printed. */
export function qrSvg(text: string) {
  if (!/^[\x20-\x7e]{1,42}$/.test(text)) return "";
  const path = modules(text).flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return `<svg viewBox="-4 -4 ${SIZE + 8} ${SIZE + 8}" shape-rendering="crispEdges" role="img" aria-label="Mã QR ${text.replace(/[<>&"]/g, "")}"><path d="${path}"/></svg>`;
}
