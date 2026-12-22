import bwipjs from "bwip-js";
import { AppError } from "@/shared/utils/app-error.js";
import type { Symbology } from "./barcode-format.js";

export interface LabelSpec {
  widthMm: number;
  heightMm: number;
  dpi: number;
}

export interface LabelContent {
  productName: string;
  variantName: string;
  sellingPrice: string;
  barcodeValue: string;
  symbology: Symbology;
}

const MM_PER_INCH = 25.4;
/** Blank modules on each side; 11 covers the widest requirement among the symbologies. */
const QUIET_MODULES = 11;
/** Thinner bars are not read reliably by common handheld scanners. */
const MIN_MODULE_MM = 0.19;
const MAX_MODULE_MM = 0.5;

const priceFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const round = (value: number) => Number(value.toFixed(3));

const XML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};
const escapeXml = (value: string) => value.replace(/[&<>"']/g, (char) => XML_ENTITIES[char]!);

/** SVG has no automatic ellipsis, so long names are cut by estimated glyph width. */
function fitText(value: string, fontSize: number, widthMm: number): string {
  const maxLength = Math.floor(widthMm / (fontSize * 0.58));
  return value.length <= maxLength ? value : `${value.slice(0, maxLength - 1).trimEnd()}…`;
}

/** Bar widths in modules, alternating bar and space, starting with a bar. */
function encodeModules(value: string, symbology: Symbology): number[] {
  // bwip-js reads "^NNN" as an escape only with `parsefnc`, which stays off.
  const [symbol] = bwipjs.raw({ bcid: symbology, text: value }) as unknown as { sbs: number[] }[];
  return symbol!.sbs;
}

/**
 * Draws the bars with a whole number of printer dots per module. Scaling an image
 * to fit instead would give uneven bar widths on thermal printers.
 */
function drawBars(content: LabelContent, spec: LabelSpec, y: number, height: number): string {
  const widths = encodeModules(content.barcodeValue, content.symbology);
  const modules = widths.reduce((total, width) => total + width, 0);
  const dotMm = MM_PER_INCH / spec.dpi;
  const dots = Math.min(
    Math.floor(spec.widthMm / dotMm / (modules + QUIET_MODULES * 2)),
    Math.floor(MAX_MODULE_MM / dotMm),
  );
  const moduleMm = dots * dotMm;
  if (moduleMm < MIN_MODULE_MM) {
    throw new AppError(422, `Label is too narrow for barcode ${content.barcodeValue}`);
  }

  let x = Math.round((spec.widthMm - modules * moduleMm) / 2 / dotMm) * dotMm;
  const bars = widths.map((width, index) => {
    const barWidth = width * moduleMm;
    const rect =
      index % 2 === 0
        ? `M${round(x)} ${round(y)}h${round(barWidth)}v${round(height)}h-${round(barWidth)}z`
        : "";
    x += barWidth;
    return rect;
  });
  return `<path fill="#000" shape-rendering="crispEdges" d="${bars.join("")}"/>`;
}

/** One label as a standalone SVG with physical (mm) dimensions. */
export function renderLabelSvg(content: LabelContent, spec: LabelSpec): string {
  const { widthMm, heightMm } = spec;
  const margin = 1;
  const fontSize = Math.min(3, Math.max(2, heightMm * 0.1));
  const priceSize = fontSize * 1.25;

  const nameY = margin + fontSize;
  const variantY = nameY + fontSize * 1.1;
  const priceY = heightMm - margin;
  const codeY = priceY - priceSize * 1.1;
  const barsY = variantY + 0.8;
  const barsHeight = codeY - fontSize - barsY;

  const line = (value: string, y: number, size: number, weight = "normal") =>
    `<text x="${round(widthMm / 2)}" y="${round(y)}" font-size="${round(size)}" ` +
    `font-weight="${weight}">${escapeXml(fitText(value, size, widthMm - margin * 2))}</text>`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm}mm" ` +
      `viewBox="0 0 ${widthMm} ${heightMm}" font-family="Arial, sans-serif" ` +
      `text-anchor="middle" fill="#000">`,
    `<rect width="${widthMm}" height="${heightMm}" fill="#fff"/>`,
    line(content.productName, nameY, fontSize, "bold"),
    line(content.variantName, variantY, fontSize),
    drawBars(content, spec, barsY, barsHeight),
    line(content.barcodeValue, codeY, fontSize),
    line(`Rp ${priceFormat.format(Number(content.sellingPrice))}`, priceY, priceSize, "bold"),
    "</svg>",
  ].join("");
}
