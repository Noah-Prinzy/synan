/**
 * A picture of the pass, drawn on the phone (no server, no upload) and saved to the photos or
 * downloads, for when there is no signal (docs/06 A4).
 *
 * It carries the details the help desk looks a guest up by (name, event, day, doors, venue, tier)
 * and what to do at the entrance. It carries NO entrance code: the portal code rotates every
 * minute (D-05) and would be refused in a picture, and the app is not given the long-lived
 * single-use code (it is only ever emailed). A picture that can be copied or shared therefore
 * admits no one; the desk still checks photo ID against the name. If the API later gives the
 * signed-in attendee their single-use code, it can be added here (see the lead's proposal).
 */
import { BRAND } from "@synan/ui/brand";
import type { Pass } from "../data/pass";
import { tierLabel } from "../data/pass";
import { formatLongDay, formatTime } from "../data/format";

export type ImageLines = {
  kicker: string;
  holder: string;
  tierAndEvent: string;
  when: string | null;
  venue: string | null;
  steps: string[];
  footnote: string;
};

/** Everything written on the picture, as plain text (tested: it never holds a code). */
export function passImageLines(pass: Pass): ImageLines {
  const { event } = pass;
  return {
    kicker: `${BRAND.name} · pass details`,
    holder: pass.holder,
    tierAndEvent: `${tierLabel[pass.tier]} · ${event.title}`,
    when: event.startsAt
      ? `${formatLongDay(event.startsAt, event.timezone)} · doors ${formatTime(event.startsAt, event.timezone)}`
      : null,
    venue: event.venue || null,
    steps: [
      `At the entrance, open My pass in the ${BRAND.name} app. It keeps working without signal for a while: open it once on your way.`,
      "No code on your phone? Show the emailed copy (it works once), or go to the help desk with photo ID.",
    ],
    footnote: "This picture is not an entrance code. It helps the desk find you.",
  };
}

export function imageFileName(pass: Pass): string {
  const slug = pass.event.slug.replace(/[^a-z0-9-]+/gi, "-").toLowerCase() || "event";
  return `${BRAND.name.toLowerCase()}-pass-${slug}.png`;
}

const W = 1080;
const H = 1350;
const PAD = 88;
const INK = "#121110";
const MUTED = "#48443e";
const GROUND = "#f7f5f0";
const PANEL = "#ebe8e1";
const BRAND_BLUE = "#2f62d9";
const DISPLAY = '"Bricolage Grotesque Variable", ui-sans-serif, system-ui, sans-serif';
const UI = '"Instrument Sans Variable", ui-sans-serif, system-ui, sans-serif';

/** Break `text` into lines no wider than `width` at the context's current font. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Draw the picture (light, whatever the theme: it is read in daylight and by desk staff). */
export async function drawPassImage(pass: Pass): Promise<Blob> {
  const lines = passImageLines(pass);
  try {
    await document.fonts?.ready;
  } catch {
    /* system fonts are fine */
  }
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't draw the picture.");
  const width = W - PAD * 2;

  ctx.fillStyle = GROUND;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "top";

  // The mark: an ink square with the blue inset, then the kicker.
  let y = PAD;
  ctx.fillStyle = INK;
  ctx.fillRect(PAD, y, 40, 40);
  ctx.fillStyle = BRAND_BLUE;
  ctx.fillRect(PAD + 11, y + 11, 18, 18);
  ctx.fillStyle = MUTED;
  ctx.font = `600 34px ${UI}`;
  ctx.fillText(lines.kicker, PAD + 64, y + 2);

  y += 120;
  ctx.fillStyle = INK;
  ctx.font = `600 104px ${DISPLAY}`;
  for (const part of wrap(ctx, lines.holder, width).slice(0, 3)) {
    ctx.fillText(part, PAD, y);
    y += 112;
  }

  y += 24;
  ctx.font = `500 44px ${UI}`;
  for (const part of wrap(ctx, lines.tierAndEvent, width).slice(0, 3)) {
    ctx.fillText(part, PAD, y);
    y += 58;
  }
  ctx.fillStyle = MUTED;
  ctx.font = `400 40px ${UI}`;
  for (const text of [lines.when, lines.venue]) {
    if (!text) continue;
    for (const part of wrap(ctx, text, width).slice(0, 2)) {
      ctx.fillText(part, PAD, y);
      y += 54;
    }
  }

  // What to do at the entrance, on a tonal panel at the foot.
  ctx.font = `400 36px ${UI}`;
  const stepLines = lines.steps.map((step) => wrap(ctx, step, width - 64));
  const footLines = wrap(ctx, lines.footnote, width - 64);
  const panelHeight = 48 + stepLines.reduce((sum, block) => sum + block.length * 48 + 24, 0) + footLines.length * 48 + 40;
  let py = Math.max(y + 48, H - PAD - panelHeight);
  ctx.fillStyle = PANEL;
  ctx.fillRect(PAD, py, width, panelHeight);
  py += 48;
  ctx.fillStyle = INK;
  for (const block of stepLines) {
    for (const part of block) {
      ctx.fillText(part, PAD + 32, py);
      py += 48;
    }
    py += 24;
  }
  ctx.fillStyle = MUTED;
  ctx.font = `600 36px ${UI}`;
  for (const part of footLines) {
    ctx.fillText(part, PAD + 32, py);
    py += 48;
  }

  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be made."))), "image/png"),
  );
}

export type SaveOutcome = "shared" | "downloaded" | "cancelled";

/**
 * Save the picture: on a phone that can share files, the share sheet (iPhone: "Save Image" puts
 * it in Photos; Android: Files or Photos); otherwise a download.
 */
export async function savePassImage(pass: Pass): Promise<SaveOutcome> {
  const blob = await drawPassImage(pass);
  const name = imageFileName(pass);
  const file = typeof File === "function" ? new File([blob], name, { type: "image/png" }) : null;
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  if (file && coarse && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: `Pass details · ${pass.event.title}` });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // Sharing failed for another reason: fall back to a download.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  return "downloaded";
}
