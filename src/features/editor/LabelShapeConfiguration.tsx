import { ArrowLeft, ImagePlus } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "../../components/ui/Button";
import { ColorPicker } from "../../components/ui/ColorPicker";
import { Segmented } from "../../components/ui/Segmented";
import { Select } from "../../components/ui/Select";
import { Slider } from "../../components/ui/Slider";
import { Text } from "../../components/ui/Text";
import { isOption } from "../diagram/editorModel";
import { imageUploadFromFile } from "../diagram/imageUpload";
import { DEFAULT_LABEL_APPEARANCE } from "../diagram/labelShapes";
import type { EdgeData, LabelShape, Theme } from "../diagram/types";
import { ColorGradientPicker } from "./ColorGradientPicker";
import { FontPicker } from "./FontPicker";
import { Field } from "./InspectorField";
import { ThemePanel } from "./ThemePanel";

type LabelShapeConfigurationProps = {
  data: EdgeData;
  update: (patch: Partial<EdgeData>) => void;
  onBack: () => void;
};

type ConfigurationTab = "appearance" | "themes";

function labelShapeName(shape: LabelShape): string {
  return shape.charAt(0).toUpperCase() + shape.slice(1);
}

export function LabelShapeConfiguration({ data, update, onBack }: LabelShapeConfigurationProps) {
  const [uploadError, setUploadError] = useState("");
  const [activeTab, setActiveTab] = useState<ConfigurationTab>("appearance");
  const uploadInput = useRef<HTMLInputElement>(null);
  const shape = data.labelShape ?? "connector";

  const uploadImage = async (file: File) => {
    setUploadError("");
    const result = await imageUploadFromFile(file);
    if (!result.ok) {
      setUploadError(result.error);
      return;
    }
    update({ labelImageUrl: result.image.imageUrl });
  };

  const backToLabel = () => {
    onBack();
  };

  const applyTheme = ({ fill, border, text }: Theme) => {
    update({ labelFill: fill, labelBorder: border, labelColor: text });
  };

  return (
    <div className="inspector-content grid [min-width:0] [scrollbar-width:none] gap-3.5 [overflow-x:hidden] [overflow-y:auto] pb-2.5">
      <Button
        variant="bare"
        type="button"
        className="inline-flex w-fit items-center gap-1.5 [font-size:11px] font-semibold [color:#176b7d]"
        onClick={backToLabel}
      >
        <ArrowLeft size={14} /> Back to label
      </Button>
      <div className="section-label">{labelShapeName(shape)} label shape</div>
      <div className="inspector-tabs flex [gap:15px]" role="tablist" aria-label={`${labelShapeName(shape)} settings`}>
        {(["appearance", "themes"] as const).map((tab) => (
          <Button
            variant="bare"
            type="button"
            className={activeTab === tab ? "active" : ""}
            key={tab}
            role="tab"
            aria-selected={activeTab === tab}
            onClick={() => setActiveTab(tab)}
          >
            {tab === "themes" ? "Themes" : "Appearance"}
          </Button>
        ))}
      </div>
      {activeTab === "appearance" ? (
        <>
          <div className="section-label">Colors</div>
          <div className="grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
            <div className="[grid-column:1/-1]">
              <Field label="Fill">
                <ColorGradientPicker
                  value={data.labelFill ?? DEFAULT_LABEL_APPEARANCE.labelFill}
                  opacity={data.labelFillOpacity ?? 100}
                  onChange={(labelFill, labelFillOpacity) => update({ labelFill, labelFillOpacity })}
                />
              </Field>
            </div>
            <Field label="Border">
              <ColorPicker
                value={data.labelBorder ?? DEFAULT_LABEL_APPEARANCE.labelBorder}
                opacity={data.labelBorderOpacity ?? 100}
                onChange={(labelBorder, labelBorderOpacity) => update({ labelBorder, labelBorderOpacity })}
              />
            </Field>
            <Field label="Text">
              <ColorPicker
                value={data.labelColor ?? DEFAULT_LABEL_APPEARANCE.labelColor}
                opacity={data.labelTextOpacity ?? 100}
                onChange={(labelColor, labelTextOpacity) => update({ labelColor, labelTextOpacity })}
              />
            </Field>
          </div>
          <div className="section-label">Border and stroke</div>
          <div className="grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
            <Field label="Border width">
              <Slider
                min="0"
                max="6"
                step=".5"
                value={data.labelBorderWidth ?? DEFAULT_LABEL_APPEARANCE.labelBorderWidth}
                onChange={(event) => update({ labelBorderWidth: +event.target.value })}
              />
              <b>{data.labelBorderWidth ?? DEFAULT_LABEL_APPEARANCE.labelBorderWidth}px</b>
            </Field>
            <Field label="Border style">
              <Select
                value={data.labelBorderStyle ?? "solid"}
                onChange={(event) => {
                  const labelBorderStyle = event.target.value;
                  if (isOption(labelBorderStyle, "solid", "dashed")) {
                    update({ labelBorderStyle });
                  }
                }}
              >
                <option value="solid">Solid</option>
                <option value="dashed">Dashed</option>
              </Select>
            </Field>
          </div>
          <div className="section-label">Dimensions</div>
          <div className="grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
            <Field label="Width (0 = auto)">
              <Text
                type="number"
                min="0"
                value={data.labelWidth ?? 0}
                onChange={(event) => update({ labelWidth: Math.max(0, +event.target.value) })}
              />
            </Field>
            <Field label="Height (0 = auto)">
              <Text
                type="number"
                min="0"
                value={data.labelHeight ?? 0}
                onChange={(event) => update({ labelHeight: Math.max(0, +event.target.value) })}
              />
            </Field>
          </div>
          <div className="section-label">Padding and radius</div>
          <div className="grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
            <Field label="Padding">
              <Text
                type="number"
                min="0"
                max="32"
                value={data.labelPadding ?? DEFAULT_LABEL_APPEARANCE.labelPadding}
                onChange={(event) => update({ labelPadding: Math.max(0, +event.target.value) })}
              />
            </Field>
            {(shape === "rectangle" || shape === "image") && (
              <Field label="Corner radius">
                <Text
                  type="number"
                  min="0"
                  max="48"
                  value={data.labelRadius ?? 0}
                  onChange={(event) => update({ labelRadius: Math.max(0, +event.target.value) })}
                />
              </Field>
            )}
          </div>
          <div className="section-label">Typography</div>
          <Field label="Font family">
            <FontPicker
              value={data.labelFontFamily ?? DEFAULT_LABEL_APPEARANCE.labelFontFamily}
              onChange={(labelFontFamily) => update({ labelFontFamily })}
            />
          </Field>
          <div className="grid [min-width:0] [grid-template-columns:1fr_1fr] [gap:9px]">
            <Field label="Font size">
              <Text
                type="number"
                min="8"
                max="48"
                value={data.labelFontSize ?? DEFAULT_LABEL_APPEARANCE.labelFontSize}
                onChange={(event) => update({ labelFontSize: Math.max(8, +event.target.value) })}
              />
            </Field>
            <Field label="Weight">
              <Select
                value={data.labelFontWeight ?? DEFAULT_LABEL_APPEARANCE.labelFontWeight}
                onChange={(event) => update({ labelFontWeight: +event.target.value })}
              >
                <option value="400">Regular</option>
                <option value="500">Medium</option>
                <option value="600">Semibold</option>
                <option value="700">Bold</option>
              </Select>
            </Field>
          </div>
          <Field label="Alignment">
            <Segmented label="Label alignment" className="segmented flex">
              {(["left", "center", "right"] as const).map((labelAlign) => (
                <Button
                  variant="bare"
                  type="button"
                  key={labelAlign}
                  className={(data.labelAlign ?? "center") === labelAlign ? "active" : ""}
                  aria-pressed={(data.labelAlign ?? "center") === labelAlign}
                  onClick={() => update({ labelAlign })}
                >
                  {labelAlign.charAt(0).toUpperCase() + labelAlign.slice(1)}
                </Button>
              ))}
            </Segmented>
          </Field>
          {shape === "image" && (
            <>
              <div className="section-label">Image</div>
              <Field label="Image URL">
                <Text
                  type="url"
                  value={data.labelImageUrl ?? ""}
                  placeholder="https://example.com/image.png"
                  onChange={(event) => update({ labelImageUrl: event.target.value })}
                />
              </Field>
              <Field label="Image fit">
                <Select
                  value={data.labelImageFit ?? DEFAULT_LABEL_APPEARANCE.labelImageFit}
                  onChange={(event) => {
                    const labelImageFit = event.target.value;
                    if (isOption(labelImageFit, "cover", "contain", "fill")) {
                      update({ labelImageFit });
                    }
                  }}
                >
                  <option value="cover">Cover</option>
                  <option value="contain">Contain</option>
                  <option value="fill">Stretch</option>
                </Select>
              </Field>
              <Field label="Image opacity">
                <Slider
                  min="0"
                  max="100"
                  value={data.labelImageOpacity ?? 100}
                  onChange={(event) => update({ labelImageOpacity: +event.target.value })}
                />
                <b>{data.labelImageOpacity ?? 100}%</b>
              </Field>
              <Button
                variant="bare"
                type="button"
                className="image-source-button inline-flex items-center justify-center gap-1.5"
                onClick={() => uploadInput.current?.click()}
              >
                <ImagePlus size={14} /> Upload image
              </Button>
              <input
                ref={uploadInput}
                type="file"
                accept="image/svg+xml,image/png,image/jpeg,image/webp"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    void uploadImage(file);
                  }
                  event.currentTarget.value = "";
                }}
              />
              {uploadError && (
                <p className="[font-size:10px] [color:#b34d4d]" role="alert">
                  {uploadError}
                </p>
              )}
            </>
          )}
          <p className="helper [margin:-5px_0_0] [font-size:10px] [line-height:1.55] [color:#91a0a4]">
            Label shapes fit their content. Adjust padding to change their size.
          </p>
        </>
      ) : (
        <ThemePanel apply={applyTheme} />
      )}
    </div>
  );
}
