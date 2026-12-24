/** Bar and space widths of every Code 128 symbol: values 0 to 105, then the stop symbol. */
const symbols = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 " +
  "112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 " +
  "311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 " +
  "112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 " +
  "313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 " +
  "314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 " +
  "122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 " +
  "124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 " +
  "114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112"
).split(" ");
const START_B = 104,
  STOP = 106,
  QUIET = 10;

/**
 * Scannable Code 128 (set B) of exactly `text`, as an SVG that fills the width of its box.
 * Empty when a character has no code: the slip then shows the printed code only.
 */
export function code128Svg(text: string): string {
  if (!/^[ -~]+$/.test(text)) return "";
  const values = [...text].map((char) => char.charCodeAt(0) - 32);
  const check = values.reduce((sum, value, index) => sum + value * (index + 1), START_B) % 103;
  let x = QUIET,
    path = "";
  for (const value of [START_B, ...values, check, STOP])
    [...symbols[value]].forEach((digit, index) => {
      if (index % 2 === 0) path += `M${x} 0h${digit}v1h-${digit}z`;
      x += Number(digit);
    });
  // 0.4mm per bar at most; a long code shrinks to the box and stays above 0.25mm on A5.
  return `<svg viewBox="0 0 ${x + QUIET} 1" preserveAspectRatio="none" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%;max-width:${((x + QUIET) * 0.4).toFixed(1)}mm;height:14mm;margin:0 auto"><path d="${path}"/></svg>`;
}
