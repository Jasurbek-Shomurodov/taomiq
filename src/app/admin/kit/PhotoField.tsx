"use client";

import { ImageUp, LoaderCircle } from "lucide-react";
import { useId, useState } from "react";
import { createBrowserSupabase } from "@/lib/supabase/browser";

export type PhotoFieldLabels = {
  /** The fieldset legend. Left out when the form labels the picker itself (see `inputId`). */
  title?: string;
  /** Shown under the picker and in the empty box: what kind of photo to upload. */
  hint: string;
  /** Inside the empty preview box. */
  noPhoto: string;
  /** The button that opens the file picker while there is no photo, and when there is one. */
  choose: string;
  replace: string;
  uploading: string;
  remove: string;
  uploadFailed: string;
};

/** Downscale a photo in the browser so uploads stay small on a phone connection. */
async function resizeImage(file: File, maxSide = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("resize failed"))), "image/jpeg", 0.85),
  );
}

/**
 * One photo for a form: pick a file, the browser downscales it (JPEG, longest side 1600 px) and uploads it at
 * once to a public Storage bucket with the staff member's own session (the bucket's policies decide who may),
 * then shows a preview. The public URL goes into a hidden input called `name`, so the form's server action
 * saves it like any other field; an empty value means "no photo". A failed upload keeps the previous photo.
 *
 * The picker is the kit's button, in the panel's language (docs/plans/admin-ux-pass.md, F2): the browser's own file
 * control stays in the page for the keyboard and screen readers, undrawn, and the button is its label. Used by the
 * dish, program and equipment forms.
 */
export function PhotoField({
  bucket,
  name,
  defaultUrl,
  aspect = "3 / 2",
  stacked = false,
  labels,
  inputId,
  onUploadingChange,
  onChange,
}: {
  bucket: string;
  name: string;
  defaultUrl: string | null;
  /** CSS aspect ratio of the preview, the shape the site shows the photo in. */
  aspect?: string;
  /** The preview above the button at every width, for a narrow column (the dish form's side panel). */
  stacked?: boolean;
  labels: PhotoFieldLabels;
  /**
   * The file picker's id, for a form that labels the picker with its own `<label htmlFor>` (a settings row). The
   * field then renders without a fieldset and legend, so the photo is not named twice.
   */
  inputId?: string;
  /** Lets the form disable its Save button while a file is still uploading. */
  onUploadingChange?: (uploading: boolean) => void;
  /**
   * Called with the new URL ("" for none) after an upload or a removal. The hidden input changes without an
   * input event, so a form that tracks edits hears of it here.
   */
  onChange?: (url: string) => void;
}) {
  const [url, setUrl] = useState(defaultUrl ?? "");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const hintId = useId();
  const ownId = useId();
  const pickerId = inputId ?? ownId;

  function change(next: string) {
    setUrl(next);
    onChange?.(next);
  }

  function busy(value: boolean) {
    setUploading(value);
    onUploadingChange?.(value);
  }

  async function onFile(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    busy(true);
    setError("");
    try {
      const blob = await resizeImage(file);
      const path = `${crypto.randomUUID()}.jpg`;
      const supabase = createBrowserSupabase();
      const { error: uploadError } = await supabase.storage.from(bucket).upload(path, blob, { contentType: "image/jpeg" });
      if (uploadError) throw uploadError;
      change(supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl);
    } catch {
      setError(labels.uploadFailed);
    } finally {
      // Clear the picker so choosing the same file again (after a failure) fires a change.
      input.value = "";
      busy(false);
    }
  }

  const body = (
    <>
      <input type="hidden" name={name} value={url} />
      <div className={stacked ? "grid gap-3" : "grid gap-4 sm:grid-cols-[14rem_1fr] sm:items-start"}>
        <span
          className={`relative block w-full overflow-hidden rounded-adm-control ${stacked ? "max-w-xs" : "max-w-56"} ${
            url ? "bg-adm-surface-muted" : "border border-dashed border-adm-border"
          }`}
          style={{ aspectRatio: aspect }}
        >
          {url ? (
            // Plain <img>: the preview may be a just-uploaded file not yet known to the image optimizer.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full items-center justify-center p-3 text-center text-sm text-adm-muted">
              {labels.noPhoto}
            </span>
          )}
        </span>
        <div className="grid justify-items-start gap-2 text-sm">
          <span className="flex flex-wrap items-center gap-x-1 gap-y-2">
            {/* The browser's control, undrawn; the button after it is its label (admin.css, .adm-file). */}
            <input
              id={pickerId} type="file" accept="image/*" onChange={onFile} disabled={uploading}
              aria-busy={uploading || undefined} aria-describedby={hintId} className="adm-file sr-only"
            />
            <label htmlFor={pickerId} className="adm-btn adm-btn-outline">
              {uploading ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <ImageUp aria-hidden="true" />}
              {url ? labels.replace : labels.choose}
            </label>
            {url && !uploading && (
              <button type="button" onClick={() => change("")} className="adm-btn adm-btn-ghost adm-btn-danger">
                {labels.remove}
              </button>
            )}
          </span>
          <span id={hintId} className="text-adm-muted" aria-live="polite">{uploading ? labels.uploading : labels.hint}</span>
          {error && <span role="alert" className="text-adm-negative">{error}</span>}
        </div>
      </div>
    </>
  );

  if (inputId) return <div className="grid gap-3">{body}</div>;
  return (
    <fieldset className="grid gap-3">
      {labels.title && <legend className="text-sm font-semibold text-adm-text">{labels.title}</legend>}
      {body}
    </fieldset>
  );
}
