"use client";

import { useState } from "react";

export function SamplePhotoUploader({ label = "Upload Sample Photo" }: { label?: string }) {
  const [photoUrl, setPhotoUrl] = useState("");
  const [err, setErr] = useState<string | null>(null);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setErr(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErr("Please choose an image file.");
      return;
    }
    if (file.size > 1_200_000) {
      setErr("Photo must be under 1.2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setPhotoUrl(reader.result);
    };
    reader.readAsDataURL(file);
  }

  return (
    <div>
      <label className="mb-1 block text-xs font-semibold text-muted">{label}</label>
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          accept="image/*"
          onChange={handleChange}
          className="text-xs text-muted file:mr-2 file:rounded-[8px] file:border file:border-teal file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-teal"
        />
        <input type="hidden" name="photoUrl" value={photoUrl} />
        {photoUrl ? (
          <img
            src={photoUrl}
            alt="Sample preview"
            className="h-14 w-14 rounded-[8px] border border-line object-cover"
          />
        ) : null}
      </div>
      {err ? <p className="mt-1 text-xs font-semibold text-danger">{err}</p> : null}
    </div>
  );
}
