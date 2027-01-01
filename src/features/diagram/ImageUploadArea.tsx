import { ImagePlus, Upload } from "lucide-react";
import { memo, useRef } from "react";

type ImageUploadAreaProps = {
  compact?: boolean;
  error: string;
  onUpload: (file: File) => void;
};

export const ImageUploadArea = memo(function ImageUploadArea({
  compact = false,
  error,
  onUpload,
}: ImageUploadAreaProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className={
          compact
            ? "nodrag nopan grid size-8 cursor-pointer place-items-center rounded-[8px] text-[#1e7182] shadow-[0_3px_8px_rgb(32_98_109_/_10%)] [background:linear-gradient(145deg,_rgb(240_250_250_/_96%),_rgb(225_244_246_/_86%))] [border:1.5px_dashed_#76b8c2] hover:border-ui-teal-700 hover:shadow-[inset_0_0_0_3px_rgb(49_149_166_/_8%)] focus-visible:[outline:3px_solid_rgb(49_149_166_/_35%)] focus-visible:[outline-offset:2px] dark:border-[#548c96] dark:text-[#c5edf0] dark:[background:linear-gradient(145deg,_#263d43,_#20373d)] [.image-media.is-drag-active_&]:border-ui-teal-700 [.image-media.is-drag-active_&]:shadow-[inset_0_0_0_3px_rgb(49_149_166_/_8%)] dark:[.image-media.is-drag-active_&]:border-ui-teal-620"
            : "nodrag nopan box-border grid h-full min-h-27.5 w-full cursor-pointer [align-content:center] [justify-items:center] gap-2 rounded-[max(8px,_var(--ui-radius))] p-4 text-center [font-family:inherit] text-[#1e7182] [background:linear-gradient(145deg,_rgb(240_250_250_/_96%),_rgb(225_244_246_/_86%))] [border:1.5px_dashed_#76b8c2] [transition:background_150ms_ease,_border-color_150ms_ease,_box-shadow_150ms_ease,_transform_150ms_ease] hover:border-ui-teal-700 hover:shadow-[inset_0_0_0_3px_rgb(49_149_166_/_8%)] hover:[background:linear-gradient(145deg,_#e4f5f6,_#d5edef)] focus-visible:[outline:3px_solid_rgb(49_149_166_/_35%)] focus-visible:[outline-offset:2px] dark:border-[#548c96] dark:text-[#c5edf0] dark:[background:linear-gradient(145deg,_#263d43,_#20373d)] dark:hover:border-ui-teal-620 dark:hover:[background:linear-gradient(145deg,_#2b4b52,_#23464d)] [&>strong]:[font-size:clamp(12px,_2.4vw,_16px)] [&>strong]:font-bold [&>strong]:tracking-[-0.02em] [&>strong]:text-[#24525c] dark:[&>strong]:text-[#e0f5f6] [.image-media.is-drag-active_&]:border-ui-teal-700 [.image-media.is-drag-active_&]:shadow-[inset_0_0_0_3px_rgb(49_149_166_/_8%)] [.image-media.is-drag-active_&]:[background:linear-gradient(145deg,_#e4f5f6,_#d5edef)] dark:[.image-media.is-drag-active_&]:border-ui-teal-620 dark:[.image-media.is-drag-active_&]:[background:linear-gradient(145deg,_#2b4b52,_#23464d)]"
        }
        aria-label="Upload an image"
        onClick={() => input.current?.click()}
      >
        {compact ? (
          <ImagePlus size={18} strokeWidth={1.8} aria-hidden="true" />
        ) : (
          <>
            <span
              className="grid h-[43px] w-[43px] place-items-center rounded-[14px] text-[#257d8d] shadow-[0_5px_14px_rgb(32_98_109_/_10%)] [background:rgb(255_255_255_/_78%)] [border:1px_solid_rgb(72_160_172_/_20%)] dark:[border-color:rgb(138_213_220_/_22%)] dark:text-[#9de0e6] dark:[background:rgb(255_255_255_/_7%)]"
              aria-hidden="true"
            >
              <ImagePlus size={25} strokeWidth={1.8} />
            </span>
            <strong>Add an image</strong>
            <span className="text-ui-10 leading-[1.4] text-[#6e8f96] dark:text-[#adc7cb]">
              Drop an image here or choose a file
            </span>
            <span className="mt-ui-3 inline-flex min-h-[29px] items-center justify-center gap-1.5 rounded-[7px] bg-[#237f90] p-[0_11px] text-ui-10 [font-weight:650] text-white shadow-[0_3px_8px_rgb(26_97_109_/_17%)] dark:bg-[#9bd9df] dark:text-[#123940]">
              <Upload size={14} /> Choose image
            </span>
          </>
        )}
      </button>
      <input
        ref={input}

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
        <span
          className="absolute right-2 bottom-[7px] left-2 z-[3] rounded-[6px] p-[5px_7px] text-center text-ui-9 leading-[1.35] text-ui-rose-130 [background:rgb(255_246_246_/_96%)] [border:1px_solid_var(--color-ui-rose-60)]"
          role="alert"
        >
          {error}
        </span>
      )}
    </>
  );
});
