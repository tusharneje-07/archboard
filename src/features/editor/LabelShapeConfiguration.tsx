import { ArrowLeft, ImagePlus } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "../../components/ui/Button";
import { ColorPicker } from "../../components/ui/ColorPicker";
import { Segmented } from "../../components/ui/Segmented";
import { Select } from "../../components/ui/Select";
import { Slider } from "../../components/ui/Slider";
import { Text } from "../../components/ui/Text";
import { isOption } from "../diagram/editorModel";
import { readImageUpload } from "../diagram/imageUpload";
import { DEFAULT_LABEL_APPEARANCE } from "../diagram/labelShapes";
import type { EdgeData, LabelShape, Theme } from "../diagram/types";
import { ColorGradientPicker } from "./ColorGradientPicker";
import { FontPicker } from "./FontPicker";
import { Field, InspectorTabButton, SectionLabel } from "./InspectorField";
import { InspectorContent, InspectorColumns, EditorHint } from "./InspectorLayout";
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

  const uploadImage = (file: File) => {
    setUploadError("");
    readImageUpload(file, (image) => update({ labelImageUrl: image.imageUrl }), setUploadError);
  };

  const backToLabel = () => {
    onBack();
  };

  const applyTheme = ({ fill, border, text }: Theme) => {
    update({ labelFill: fill, labelBorder: border, labelColor: text });
  };

  return (
    <InspectorContent storageKey={`label-shape:${shape}`}>
      <button
        type="button"
        className="inline-flex w-fit items-center gap-1.5 text-ui-11 font-semibold text-ui-teal-840"
        onClick={backToLabel}
      >
        <ArrowLeft size={14} /> Back to label
      </button>
      <SectionLabel>{labelShapeName(shape)} label shape</SectionLabel>
      <div className="inspector-tabs flex gap-ui-15" role="tablist" aria-label={`${labelShapeName(shape)} settings`}>
        {(["appearance", "themes"] as const).map((tab) => (
          <InspectorTabButton key={tab} active={activeTab === tab} onClick={() => setActiveTab(tab)}>
            {tab === "themes" ? "Themes" : "Appearance"}
          </InspectorTabButton>
        ))}
      </div>
      {activeTab === "appearance" ? (
        <>
          <SectionLabel>Colors</SectionLabel>
          <InspectorColumns>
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
          </InspectorColumns>
          <SectionLabel>Border and stroke</SectionLabel>
          <InspectorColumns>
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
          </InspectorColumns>
          <SectionLabel>Dimensions</SectionLabel>
          <InspectorColumns>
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
          </InspectorColumns>
          <SectionLabel>Padding and radius</SectionLabel>
          <InspectorColumns>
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
          </InspectorColumns>
          <SectionLabel>Typography</SectionLabel>
          <Field label="Font family">
            <FontPicker
              value={data.labelFontFamily ?? DEFAULT_LABEL_APPEARANCE.labelFontFamily}
              onChange={(labelFontFamily) => update({ labelFontFamily })}
            />
          </Field>
          <InspectorColumns>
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
          </InspectorColumns>
          <Field label="Alignment">
            <Segmented label="Label alignment">
              {(["left", "center", "right"] as const).map((labelAlign) => (
                <button
                  type="button"
                  key={labelAlign}
                  className={(data.labelAlign ?? "center") === labelAlign ? "active" : ""}
                  aria-pressed={(data.labelAlign ?? "center") === labelAlign}
                  onClick={() => update({ labelAlign })}
                >
                  {labelAlign.charAt(0).toUpperCase() + labelAlign.slice(1)}
                </button>
              ))}
            </Segmented>
          </Field>
          {shape === "image" && (
            <>
              <SectionLabel>Image</SectionLabel>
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
              <Button type="button" variant="secondary" size="compact" onClick={() => uploadInput.current?.click()}>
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
                <p className="text-ui-10 text-ui-rose-80" role="alert">
                  {uploadError}
                </p>
              )}
            </>
          )}
          <EditorHint>Label shapes fit their content. Adjust padding to change their size.</EditorHint>
        </>
      ) : (
        <ThemePanel apply={applyTheme} />
      )}
    </InspectorContent>
  );
}
