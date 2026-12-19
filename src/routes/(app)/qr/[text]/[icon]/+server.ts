import { createCanvas, loadImage } from "canvas";
import QRCode from "qrcode";

export async function GET({ params }) {
  const { icon, text } = params;
  const size = 600;

  const canvas = createCanvas(size, size);
  await QRCode.toCanvas(canvas, text, {
    errorCorrectionLevel: "H",
    width: size,
  });

  const ctx = canvas.getContext("2d");

  // Only plain image file names (security review L16), so the icon name
  // cannot point at another folder.
  if (!/^[A-Za-z0-9_-]+\.(png|svg|webp|jpg|jpeg|gif)$/.test(icon)) {
    return new Response("Not found", { status: 404 });
  }
  // static/images holds the icons. icon.png (the accepted page logo) is a
  // copy of assets/icon.png placed there.
  const logo = await loadImage(`static/images/${icon}`);
  const logoSize = size * 0.3;
  ctx.drawImage(
    logo,
    (size - logoSize) / 2,
    (size - logoSize) / 2,
    logoSize,
    logoSize,
  );

  const buffer = canvas.toBuffer("image/png");
  return new Response(buffer, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
