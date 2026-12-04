import { AssistantChat, type ChatAttachment, type ChatMessage } from "./AssistantChat";

export type AssistantPanelProps = {
  messages: ChatMessage[];
  busy: boolean;
  input: string;
  attachments: ChatAttachment[];
  error: string;
  onSend: (text?: string, attachments?: ChatAttachment[]) => void;
  onStop: () => void;
  onInputChange: (value: string) => void;
  onAttachmentsChange: (attachments: ChatAttachment[]) => void;
};

export function AssistantPanel(props: AssistantPanelProps) {
  return <AssistantChat {...props} />;
}
