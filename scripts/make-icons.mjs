// Generates the Android icons from one vector mark so they stay consistent.
// Run with: node scripts/make-icons.mjs
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const TEAL = "#0b6b63";

/** A link between two people: two circles joined by a bar. */
function mark(scale) {
  return `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <circle cx="170" cy="256" r="62" fill="#ffffff" />
    <circle cx="342" cy="256" r="62" fill="#ffffff" />
    <rect x="170" y="230" width="172" height="52" rx="26" fill="#ffffff" />
  </g>`;
}

function svg({ rounded, scale }) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <rect width="512" height="512" rx="${rounded ? 96 : 0}" fill="${TEAL}" />
      ${mark(scale)}
    </svg>`,
  );
}

await mkdir("public/icons", { recursive: true });

await sharp(svg({ rounded: true, scale: 1 })).resize(192, 192).png().toFile("public/icons/icon-192.png");
await sharp(svg({ rounded: true, scale: 1 })).resize(512, 512).png().toFile("public/icons/icon-512.png");
// Maskable: full bleed, mark inside the safe zone so Android can crop it.
await sharp(svg({ rounded: false, scale: 0.72 })).resize(512, 512).png().toFile("public/icons/maskable-512.png");
await sharp(svg({ rounded: true, scale: 1 })).resize(180, 180).png().toFile("public/icons/apple-touch-icon.png");

console.log("icons written to public/icons");
