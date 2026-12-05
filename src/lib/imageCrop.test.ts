import { describe, expect, it } from "vitest";
import {
  BANNER_RATIO,
  clampOffset,
  coverScale,
  frameRatioFor,
  maxOffsets,
  outputSizeFor,
  cropSourceUrl,
  sourceRect,
} from "./imageCrop";

describe("imageCrop", () => {
  it("uses a square frame for the profile photo and 4:1 for the banner", () => {
    expect(frameRatioFor("avatar")).toBe(1);
    expect(frameRatioFor("banner")).toBe(BANNER_RATIO);
    expect(outputSizeFor("avatar")).toEqual({ width: 512, height: 512 });
    const banner = outputSizeFor("banner");
    expect(banner.width / banner.height).toBeCloseTo(BANNER_RATIO);
  });

  it("scales a landscape photo to cover a square frame", () => {
    expect(coverScale(200, 100, 100, 100)).toBe(1);
  });

  it("scales a tall photo to cover a wide banner frame", () => {
    expect(coverScale(100, 200, 400, 100)).toBe(4);
  });

  it("lets a zoomed photo pan, but keeps the frame filled", () => {
    const view = {
      imageWidth: 200,
      imageHeight: 100,
      frameWidth: 100,
      frameHeight: 100,
      zoom: 2,
    };
    // cover scale is 1, zoom 2, so the image is 400x200 in the 100x100 frame
    expect(maxOffsets(view)).toEqual({ x: 150, y: 50 });
    expect(clampOffset({ ...view, offsetX: 999, offsetY: -999 })).toEqual({
      offsetX: 150,
      offsetY: -50,
    });
    expect(clampOffset({ ...view, offsetX: 0, offsetY: 0 })).toEqual({
      offsetX: 0,
      offsetY: 0,
    });
  });

  it("cannot pan at zoom 1 when the photo already just covers the frame", () => {
    const view = {
      imageWidth: 100,
      imageHeight: 100,
      frameWidth: 100,
      frameHeight: 100,
      zoom: 1,
      offsetX: 40,
      offsetY: 10,
    };
    expect(clampOffset(view)).toEqual({ offsetX: 0, offsetY: 0 });
  });

  it("maps the frame back to the original photo pixels", () => {
    // 200x100 photo covering a 100x100 frame at zoom 1: sides are cropped
    const rect = sourceRect({
      imageWidth: 200,
      imageHeight: 100,
      frameWidth: 100,
      frameHeight: 100,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    });
    expect(rect.sx).toBeCloseTo(50);
    expect(rect.sy).toBeCloseTo(0);
    expect(rect.sw).toBeCloseTo(100);
    expect(rect.sh).toBeCloseTo(100);
  });

  it("shifts the source rectangle when the photo is panned", () => {
    // After zoom 2, a left pan (positive offsetX) reveals more of the right side
    const rect = sourceRect({
      imageWidth: 200,
      imageHeight: 100,
      frameWidth: 100,
      frameHeight: 100,
      zoom: 2,
      offsetX: 50,
      offsetY: 0,
    });
    expect(rect.sw).toBeCloseTo(50);
    expect(rect.sh).toBeCloseTo(50);
    expect(rect.sx).toBeCloseTo(50);
    expect(rect.sy).toBeCloseTo(25);
  });

  it("rewrites stored public photo URLs to the same-origin proxy", () => {
    expect(cropSourceUrl("data:image/jpeg;base64,abc")).toBe(
      "data:image/jpeg;base64,abc",
    );
    expect(cropSourceUrl("/public/abc.jpg")).toBe("/api/public/abc.jpg");
    expect(cropSourceUrl("/api/public/abc.jpg")).toBe("/api/public/abc.jpg");
    expect(cropSourceUrl("https://wallet.dgentech.io/public/abc.jpg")).toBe(
      "/api/public/abc.jpg",
    );
  });
});
