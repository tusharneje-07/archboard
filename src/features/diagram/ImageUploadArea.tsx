import { ImagePlus, Upload } from "lucide-react";
import { memo, useRef } from "react";

type ImageUploadAreaProps = {
  error: string;
  onUpload: (file: File) => void;
};

export const ImageUploadArea = memo(function ImageUploadArea({ error, onUpload }: ImageUploadAreaProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="image-upload-zone nodrag nopan"
        aria-label="Upload an image"
        onClick={() => input.current?.click()}
      >
        <span className="image-upload-icon" aria-hidden="true">
          <ImagePlus size={25} strokeWidth={1.8} />
        </span>
        <strong>Add an image</strong>
        <span className="image-upload-hint">Drop an image here or choose a file</span>
        <span className="image-upload-cta">
          <Upload size={14} /> Choose image
        </span>
      </button>
      <input
        ref={input}
        className="image-upload-input"
        type="file"
        accept="image/svg+xml,image/png,image/jpeg,image/webp"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            onUpload(file);
          }
          event.currentTarget.value = "";
        }}
      />
      {error && (
        <span className="image-upload-error" role="alert">
          {error}
        </span>
      )}
    </>
  );
});
