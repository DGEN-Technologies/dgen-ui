<script lang="ts">
  import { onMount } from "svelte";
  import type { CropKind } from "$lib/imageCrop";
  import {
    blobToFile,
    clampOffset,
    coverScale,
    cropImageToBlob,
    frameRatioFor,
  } from "$lib/imageCrop";

  interface Props {
    src: string;
    kind: CropKind;
    oncancel: () => void;
    onconfirm: (file: File, dataUrl: string) => void;
  }

  let { src, kind, oncancel, onconfirm }: Props = $props();

  let dialogEl = $state<HTMLDialogElement | undefined>();
  let frameEl = $state<HTMLDivElement | undefined>();
  let imageEl = $state<HTMLImageElement | undefined>();
  let frameWidth = $state(280);
  let frameHeight = $state(280);
  let imageWidth = $state(0);
  let imageHeight = $state(0);
  let zoom = $state(1);
  let offsetX = $state(0);
  let offsetY = $state(0);
  let dragging = $state(false);
  let saving = $state(false);
  let error = $state("");
  let loaded = $state(false);

  const minZoom = 1;
  const maxZoom = 3;
  const title = kind === "avatar" ? "Adjust profile photo" : "Adjust banner";

  const view = $derived({
    imageWidth,
    imageHeight,
    frameWidth,
    frameHeight,
    zoom,
    offsetX,
    offsetY,
  });

  const scale = $derived(
    coverScale(imageWidth, imageHeight, frameWidth, frameHeight) *
      Math.max(zoom, 1),
  );

  const imageStyle = $derived(
    `width:${imageWidth * scale}px;height:${imageHeight * scale}px;left:50%;top:50%;transform:translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px));`,
  );

  const applyClamp = () => {
    const next = clampOffset(view);
    offsetX = next.offsetX;
    offsetY = next.offsetY;
  };

  const sizeFrame = () => {
    if (!frameEl) return;
    const ratio = frameRatioFor(kind);
    const width = frameEl.clientWidth || 280;
    frameWidth = width;
    frameHeight = Math.max(1, Math.round(width / ratio));
    applyClamp();
  };

  const onImageLoad = () => {
    if (!imageEl) return;
    imageWidth = imageEl.naturalWidth;
    imageHeight = imageEl.naturalHeight;
    loaded = true;
    sizeFrame();
  };

  let pointers = new Map<number, { x: number; y: number }>();
  let lastCenter: { x: number; y: number } | null = null;
  let pinchStart = 0;
  let pinchZoomStart = 1;

  const pointCenter = () => {
    const pts = [...pointers.values()];
    if (pts.length === 0) return null;
    const x = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const y = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    return { x, y };
  };

  const pinchDistance = () => {
    const pts = [...pointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    lastCenter = pointCenter();
    if (pointers.size === 2) {
      pinchStart = pinchDistance();
      pinchZoomStart = zoom;
    }
    dragging = true;
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size >= 2 && pinchStart > 0) {
      const next = pinchDistance() / pinchStart;
      zoom = Math.min(maxZoom, Math.max(minZoom, pinchZoomStart * next));
      applyClamp();
    }
    const center = pointCenter();
    if (center && lastCenter) {
      offsetX += center.x - lastCenter.x;
      offsetY += center.y - lastCenter.y;
      applyClamp();
    }
    lastCenter = center;
  };

  const onPointerUp = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    lastCenter = pointCenter();
    if (pointers.size < 2) pinchStart = 0;
    if (pointers.size === 0) dragging = false;
  };

  const onZoomInput = (event: Event) => {
    const value = Number((event.target as HTMLInputElement).value);
    zoom = Math.min(maxZoom, Math.max(minZoom, value));
    applyClamp();
  };

  const confirm = async () => {
    if (!imageEl || saving) return;
    saving = true;
    error = "";
    try {
      const blob = await cropImageToBlob(imageEl, view, kind);
      const file = blobToFile(blob, kind);
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () =>
          reject(new Error("Could not read the cropped photo."));
        reader.readAsDataURL(blob);
      });
      onconfirm(file, dataUrl);
    } catch (e) {
      error =
        e instanceof Error
          ? e.message
          : "This photo could not be adjusted. Try choosing it again.";
      saving = false;
    }
  };

  onMount(() => {
    dialogEl?.showModal();
    const onResize = () => sizeFrame();
    window.addEventListener("resize", onResize);
    requestAnimationFrame(sizeFrame);
    const onClose = () => oncancel();
    dialogEl?.addEventListener("cancel", (event) => {
      event.preventDefault();
      oncancel();
    });
    return () => {
      window.removeEventListener("resize", onResize);
      if (dialogEl?.open) dialogEl.close();
    };
  });
</script>

<dialog
  bind:this={dialogEl}
  class="image-crop-dialog m-0 max-w-none max-h-none w-screen h-screen p-4 bg-black/70 border-0 flex items-center justify-center overflow-y-auto"
  data-testid="image-crop-modal"
  aria-labelledby="image-crop-title"
>
  <div
    class="w-full max-w-md rounded-2xl border border-white/15 bg-[#16121f] p-4 md:p-5 space-y-3 shadow-2xl"
  >
    <h2
      id="image-crop-title"
      class="text-base md:text-lg font-semibold text-white"
    >
      {title}
    </h2>
    <p class="text-xs md:text-sm text-white/70">
      Drag to reposition. Use the slider to zoom in, then save.
    </p>

    <div
      class="relative mx-auto w-full overflow-hidden bg-black touch-none select-none {kind ===
      'avatar'
        ? 'rounded-full max-w-[280px]'
        : 'rounded-xl'}"
      style="aspect-ratio: {frameRatioFor(kind)}; cursor: {dragging
        ? 'grabbing'
        : 'grab'};"
      bind:this={frameEl}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
      data-testid="image-crop-frame"
    >
      <img
        bind:this={imageEl}
        {src}
        alt=""
        draggable="false"
        crossorigin="anonymous"
        class="absolute max-w-none pointer-events-none {loaded
          ? 'opacity-100'
          : 'opacity-0'}"
        style={imageStyle}
        onload={onImageLoad}
        onerror={() =>
          (error =
            "This photo could not be loaded for adjusting. Choose it again from your device.")}
      />
    </div>

    <label class="block text-xs text-white/70">
      Zoom
      <input
        type="range"
        min={minZoom}
        max={maxZoom}
        step="0.01"
        value={zoom}
        class="w-full mt-1 accent-purple-400"
        oninput={onZoomInput}
        data-testid="image-crop-zoom"
        aria-label="Zoom"
      />
    </label>

    {#if error}
      <p class="text-red-400 text-xs md:text-sm">{error}</p>
    {/if}

    <div class="flex justify-end gap-2 pt-1">
      <button
        type="button"
        class="px-3 py-1.5 rounded-xl text-xs md:text-sm font-semibold border border-white/20 text-white/80 hover:bg-white/10"
        onclick={oncancel}
        disabled={saving}>Cancel</button
      >
      <button
        type="button"
        class="px-3 py-1.5 rounded-xl text-xs md:text-sm font-semibold text-white"
        style="background: linear-gradient(135deg, #B794F4 0%, #9F7AEA 100%);"
        onclick={confirm}
        disabled={saving || !loaded}
        data-testid="image-crop-save"
      >
        {saving ? "Saving..." : "Save"}
      </button>
    </div>
  </div>
</dialog>

<style>
  dialog.image-crop-dialog {
    position: fixed;
    inset: 0;
    margin: 0;
  }
  dialog.image-crop-dialog::backdrop {
    background: rgba(0, 0, 0, 0.7);
  }
</style>
