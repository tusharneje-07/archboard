type NounProjectAiIconProps = {
  size?: number;
};

export function NounProjectAiIcon({ size = 24 }: NounProjectAiIconProps) {
  return <span aria-hidden="true" className="noun-project-ai-icon" style={{ width: size, height: size }} />;
}
