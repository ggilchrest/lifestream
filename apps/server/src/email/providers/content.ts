import { simpleParser } from "mailparser";
import { convert } from "html-to-text";

export const maximumSource = 256 * 1024;

export function inert(value: string, limit: number): string {
  return value.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, "").trim().slice(0, limit);
}

export async function extract(source: Buffer) {
  if (!source.length || source.length > maximumSource) return null;
  try {
    const parsed = await simpleParser(source, {
      skipHtmlToText: true,
      skipTextToHtml: true,
      skipImageLinks: true,
      ignoreEmbedded: true,
      keepDeliveryStatus: true,
      checksumAlgo: false,
      maxChildNodes: 32,
      maxHeadSize: 32 * 1024
    });
    if (!parsed.headerLines.length) return null;
    const fallback = !parsed.text && parsed.html ? convert(parsed.html, {
      limits: { maxDepth: 32, maxInputLength: maximumSource },
      wordwrap: false,
      selectors: [
        { selector: "a", options: { ignoreHref: true } },
        { selector: "img", format: "skip" },
        { selector: "style", format: "skip" },
        { selector: "script", format: "skip" },
        { selector: "svg", format: "skip" }
      ]
    }) : "";
    const text = inert(parsed.text || fallback, 16_385);
    if (!text || text.length > 16_384) return null;
    return {
      sender: inert(parsed.from?.text ?? "", 512),
      subject: inert(parsed.subject ?? "", 512),
      text
    };
  } catch {
    return null;
  }
}
