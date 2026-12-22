/** EAN-13 prefixes 20-29 are reserved by GS1 for in-store use, so no factory code uses them. */
const INTERNAL_PREFIX = "29";

export const INTERNAL_BARCODE_SOURCE = "internal";

export type Symbology = "ean13" | "ean8" | "upca" | "code128";

/** GS1 check digit: weights 3 and 1 alternate, starting from the rightmost digit. */
export function computeCheckDigit(digits: string): number {
  const sum = [...digits]
    .reverse()
    .reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10;
}

export function buildInternalBarcode(sequence: bigint): string {
  const body = `${INTERNAL_PREFIX}${sequence.toString().padStart(10, "0")}`;
  return `${body}${computeCheckDigit(body)}`;
}

const GS1_LENGTHS: Record<number, Symbology> = { 8: "ean8", 12: "upca", 13: "ean13" };

/** Numeric codes with a wrong check digit are still printable, as Code 128. */
export function detectSymbology(value: string): Symbology {
  const symbology = GS1_LENGTHS[value.length];
  if (!symbology || !/^[0-9]+$/.test(value)) {
    return "code128";
  }
  const isValid = computeCheckDigit(value.slice(0, -1)) === Number(value.at(-1));
  return isValid ? symbology : "code128";
}
