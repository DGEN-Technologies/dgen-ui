// Crop math for the profile photo and banner adjust step.
// The image is scaled to cover the frame at zoom 1, then the user can
// zoom in and drag. The output is already cropped to the frame, so the
// server can store the file as-is.

export type CropKind = "avatar" | "banner";

export const AVATAR_RATIO = 1;
export const BANNER_RATIO = 4;

export const AVATAR_OUTPUT = 512;
export const BANNER_OUTPUT_WIDTH = 1600;

export type CropView = {
  imageWidth: number;
  imageHeight: number;
  frameWidth: number;
  frameHeight: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
};

export type SourceRect = {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
};

export const frameRatioFor = (kind: CropKind): number =>
  kind === "avatar" ? AVATAR_RATIO : BANNER_RATIO;

export const outputSizeFor = (
  kind: CropKind,
): { width: number; height: number } => {
  if (kind === "avatar") {
    return { width: AVATAR_OUTPUT, height: AVATAR_OUTPUT };
  }
  return {
    width: BANNER_OUTPUT_WIDTH,
    height: Math.round(BANNER_OUTPUT_WIDTH / BANNER_RATIO),
  };
};

export const coverScale = (
  imageWidth: number,
  imageHeight: number,
  frameWidth: number,
  frameHeight: number,
): number => {
  if (
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    return 1;
  }
  return Math.max(frameWidth / imageWidth, frameHeight / imageHeight);
};

export const maxOffsets = (
  view: Pick<
    CropView,
    "imageWidth" | "imageHeight" | "frameWidth" | "frameHeight" | "zoom"
  >,
): { x: number; y: number } => {
  const scale =
    coverScale(
      view.imageWidth,
      view.imageHeight,
      view.frameWidth,
      view.frameHeight,
    ) * Math.max(view.zoom, 1);
  const scaledW = view.imageWidth * scale;
  const scaledH = view.imageHeight * scale;
  return {
    x: Math.max(0, (scaledW - view.frameWidth) / 2),
    y: Math.max(0, (scaledH - view.frameHeight) / 2),
  };
};

export const clampOffset = (
  view: CropView,
): { offsetX: number; offsetY: number } => {
  const max = maxOffsets(view);
  return {
    offsetX: Math.min(max.x, Math.max(-max.x, view.offsetX)),
    offsetY: Math.min(max.y, Math.max(-max.y, view.offsetY)),
  };
};

// The rectangle of the original image, in image pixels, that fills the frame.
export const sourceRect = (view: CropView): SourceRect => {
  const { offsetX, offsetY } = clampOffset(view);
  const scale =
    coverScale(
      view.imageWidth,
      view.imageHeight,
      view.frameWidth,
      view.frameHeight,
    ) * Math.max(view.zoom, 1);
  const left = view.frameWidth / 2 - (view.imageWidth * scale) / 2 + offsetX;
  const top = view.frameHeight / 2 - (view.imageHeight * scale) / 2 + offsetY;
  return {
    sx: (0 - left) / scale,
    sy: (0 - top) / scale,
    sw: view.frameWidth / scale,
    sh: view.frameHeight / scale,
  };
};

export const cropImageToBlob = async (
  image: CanvasImageSource & { width?: number; height?: number },
  view: CropView,
  kind: CropKind,
): Promise<Blob> => {
  const { width, height } = outputSizeFor(kind);
  const { sx, sy, sw, sh } = sourceRect(view);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not crop this photo.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/jpeg", 0.9),
  );
  if (!blob) throw new Error("Could not crop this photo.");
  return blob;
};

export const blobToFile = (blob: Blob, kind: CropKind): File =>
  new File([blob], kind === "avatar" ? "avatar.jpg" : "banner.jpg", {
    type: "image/jpeg",
  });

// Prefer the same-origin public proxy so an existing photo can be drawn
// into a canvas without a CORS error.
export const cropSourceUrl = (url: string): string => {
  if (!url) return url;
  if (url.startsWith("data:") || url.startsWith("blob:")) return url;
  try {
    const path =
      url.startsWith("http://") || url.startsWith("https://")
        ? new URL(url).pathname
        : url;
    const match = path.match(/\/(?:api\/)?public\/(.+)$/);
    if (match) return `/api/public/${match[1]}`;
  } catch {
    return url;
  }
  return url;
};
