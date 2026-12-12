import type { AssistantShapeMention, ChatAttachment, ChatMessage } from "./AssistantChat";
import { AssistantChat } from "./AssistantChat";

export type AssistantPanelProps = {
  messages: Array<ChatMessage>;
  busy: boolean;
  input: string;
  attachments: Array<ChatAttachment>;
  shapeMentions: Array<AssistantShapeMention>;
  shapeOptions: Array<AssistantShapeMention>;
  shapePicking: boolean;
  error: string;
  onSend: (text?: string, attachments?: Array<ChatAttachment>) => void;
  onStop: () => void;
  onInputChange: (value: string) => void;
  onAttachmentsChange: (attachments: Array<ChatAttachment>) => void;
  onToggleShapePicking: () => void;
  onSelectShapeMention: (shape: AssistantShapeMention) => void;
};

export function AssistantPanel(props: AssistantPanelProps) {
  return <AssistantChat {...props} />;
}
