import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import {
  buildAnthropicMessages,
  buildOpenAIMessages,
  buildOpenAIResponsesInput,
  readSseEvents,
  streamAssistantTurn,
} from "../../../../src/features/assistant/assistantProviders";
import type {
  AssistantContentPart,
  AssistantModelMessage,
  AssistantRequestModel,
  AssistantToolDefinition,
} from "../../../../src/features/assistant/assistantTypes";

const sampleTools: ReadonlyArray<AssistantToolDefinition> = [
  { name: "read_diagram", description: "Read diagram", parameters: { type: "object", properties: {} } },
];

const openaiModel: AssistantRequestModel = {
  id: "gpt-4o-mini",
  baseUrl: "https://api.openai.com/v1",
  apiFormat: "openai-completions",
  maxTokens: 2048,
  supportsImages: true,
};

const openaiResponsesModel: AssistantRequestModel = {
  id: "gpt-5.3-codex",
  baseUrl: "https://api.openai.com/v1",
  apiFormat: "openai-responses",
  maxTokens: 2048,
  supportsImages: true,
};

const anthropicModel: AssistantRequestModel = {
  id: "claude-sonnet-4-5",
  baseUrl: "https://api.anthropic.com/v1",
  apiFormat: "anthropic-messages",
  maxTokens: 2048,
  supportsImages: true,
};

function sseStream(events: ReadonlyArray<string>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of events) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("readSseEvents", () => {
  it("parses chunked SSE events across boundaries with CRLF line endings", async () => {
    const received: Array<{ event: string; data: string }> = [];
    const controller = new AbortController();
    await readSseEvents(
      sseStream(["event: message\r\nda", 'ta: {"ok":true}\r\n\r\ndata: second\nline\n\n', "data: [DONE]\n\n"]),
      controller.signal,
      (event) => received.push(event),
    );
    expect(received).toEqual([
      { event: "message", data: '{"ok":true}' },
      { event: "message", data: "second" },
      { event: "message", data: "[DONE]" },
    ]);
  });
});

describe("OpenAI completions adapter", () => {
  it("converts tool result images into a follow-up user image message", () => {
    const history: ReadonlyArray<AssistantModelMessage> = [
      { role: "user", content: "Look at the diagram." },
      {
        role: "assistant",
        content: [{ type: "toolCall", id: "call_1", name: "look_diagram", arguments: { scale: 1 } }],
      },
      {
        role: "toolResult",
        toolCallId: "call_1",
        toolName: "look_diagram",
        content: [
          { type: "text", text: '{"ok":true}' },
          { type: "image", data: "AAAA", mimeType: "image/png" },
        ],
      },
    ];
    const messages = buildOpenAIMessages("System prompt", history);
    expect(messages[0]).toEqual({ role: "system", content: "System prompt" });
    expect(messages[3]).toEqual({ role: "tool", tool_call_id: "call_1", content: '{"ok":true}' });
    expect(messages[4]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "Image output from the preceding tool call:" },
        { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
      ],
    });
  });

  it("streams text, reasoning, tool calls, and usage", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          sseStream([
            'data: {"choices":[{"delta":{"reasoning_content":"Thinking..."}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"world"}}]}\n\n',
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_abc","function":{"name":"read_","arguments":"{\\"a\\":"}}]}}]}\n\n',
            'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"diagram","arguments":"1}"}}]}}]}\n\n',
            'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":8}}\n\n',
            "data: [DONE]\n\n",
          ]),
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const updates: Array<Array<AssistantContentPart>> = [];
    const controller = new AbortController();
    const result = await Effect.runPromise(
      streamAssistantTurn({
        model: openaiModel,
        apiKey: "test-key",
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
        tools: sampleTools,
        signal: controller.signal,
        onUpdate: (parts) => updates.push(parts),
      }),
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(updates.length).toBeGreaterThanOrEqual(4);
    expect(result.content).toEqual([
      { type: "reasoning", text: "Thinking..." },
      { type: "text", text: "Hello world" },
      { type: "toolCall", id: "call_abc", name: "read_diagram", arguments: { a: 1 } },
    ]);
    expect(result.usage).toEqual({ inputTokens: 12, outputTokens: 8, totalCost: 0 });
  });
});

describe("OpenAI Responses API adapter (SIWC)", () => {
  it("serializes tool calls and image tool outputs as Responses input items", () => {
    const history: ReadonlyArray<AssistantModelMessage> = [
      { role: "user", content: "Inspect the diagram." },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Looking now." },
          { type: "toolCall", id: "call_1", name: "look_diagram", arguments: { scale: 1 } },
        ],
      },
      {
        role: "toolResult",
        toolCallId: "call_1",
        toolName: "look_diagram",
        content: [
          { type: "text", text: '{"ok":true}' },
          { type: "image", data: "CCCC", mimeType: "image/png" },
        ],
      },
    ];
    expect(buildOpenAIResponsesInput(history)).toEqual([
      { role: "user", content: "Inspect the diagram." },
      { role: "assistant", content: [{ type: "output_text", text: "Looking now." }] },
      { type: "function_call", call_id: "call_1", name: "look_diagram", arguments: '{"scale":1}' },
      {
        type: "function_call_output",
        call_id: "call_1",
        output: [
          { type: "input_text", text: '{"ok":true}' },
          { type: "input_image", image_url: "data:image/png;base64,CCCC" },
        ],
      },
    ]);
  });

  it("posts to /responses with store:false, stream:true, and parses streamed tool calls and usage", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => {
      return new Response(
        sseStream([
          'event: response.reasoning_summary_text.delta\ndata: {"type":"response.reasoning_summary_text.delta","delta":"Checking... "}\n\n',
          'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Done."}\n\n',
          'event: response.output_item.added\ndata: {"type":"response.output_item.added","output_index":1,"item":{"type":"function_call","call_id":"call_r1","name":"read_diagram","arguments":""}}\n\n',
          'event: response.function_call_arguments.delta\ndata: {"type":"response.function_call_arguments.delta","output_index":1,"delta":"{\\"showIds\\":"}\n\n',
          'event: response.function_call_arguments.done\ndata: {"type":"response.function_call_arguments.done","output_index":1,"arguments":"{\\"showIds\\":true}"}\n\n',
          'event: response.completed\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":20,"output_tokens":11}}}\n\n',
        ]),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const controller = new AbortController();
    const result = await Effect.runPromise(
      streamAssistantTurn({
        model: openaiResponsesModel,
        apiKey: "siwc-token",
        systemPrompt: "sys prompt",
        messages: [{ role: "user", content: "hi" }],
        tools: sampleTools,
        signal: controller.signal,
        onUpdate: () => {},
      }),
    );

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.openai.com/v1/responses");
    const parsedBody = JSON.parse(String(init?.body ?? "{}"));
    expect(parsedBody.store).toBe(false);
    expect(parsedBody.stream).toBe(true);
    expect(parsedBody.instructions).toBe("sys prompt");
    expect(parsedBody.tools).toEqual([
      { type: "function", name: "read_diagram", description: "Read diagram", parameters: sampleTools[0]?.parameters },
    ]);
    expect(result.content).toEqual([
      { type: "reasoning", text: "Checking... " },
      { type: "text", text: "Done." },
      { type: "toolCall", id: "call_r1", name: "read_diagram", arguments: { showIds: true } },
    ]);
    expect(result.usage).toEqual({ inputTokens: 20, outputTokens: 11, totalCost: 0 });
  });
});

describe("Anthropic messages adapter", () => {
  it("groups consecutive user and toolResult messages cleanly", () => {
    const history: ReadonlyArray<AssistantModelMessage> = [
      {
        role: "assistant",
        content: [{ type: "toolCall", id: "toolu_1", name: "look_diagram", arguments: {} }],
      },
      {
        role: "toolResult",
        toolCallId: "toolu_1",
        toolName: "look_diagram",
        content: [
          { type: "text", text: '{"ok":true}' },
          { type: "image", data: "BBBB", mimeType: "image/png" },
        ],
      },
      { role: "user", content: "Now center it." },
    ];
    const messages = buildAnthropicMessages(history);
    expect(messages).toHaveLength(2);
    expect(messages[0]?.role).toBe("assistant");
    expect(messages[1]?.role).toBe("user");
    expect(messages[1]?.content).toEqual([
      {
        type: "tool_result",
        tool_use_id: "toolu_1",
        is_error: false,
        content: [
          { type: "text", text: '{"ok":true}' },
          { type: "image", source: { type: "base64", media_type: "image/png", data: "BBBB" } },
        ],
      },
      { type: "text", text: "Now center it." },
    ]);
  });

  it("streams text, thinking, tool_use, and usage", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          sseStream([
            'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":15}}}\n\n',
            'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Plan..."}}\n\n',
            'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Checking."}}\n\n',
            'event: content_block_start\ndata: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_9","name":"read_diagram"}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\\"showIds\\":"}}\n\n',
            'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"true}"}}\n\n',
            'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":9}}\n\n',
          ]),
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const controller = new AbortController();
    const result = await Effect.runPromise(
      streamAssistantTurn({
        model: anthropicModel,
        apiKey: "test-key",
        systemPrompt: "sys",
        messages: [{ role: "user", content: "hi" }],
        tools: sampleTools,
        signal: controller.signal,
        onUpdate: () => {},
      }),
    );

    expect(result.content).toEqual([
      { type: "reasoning", text: "Plan..." },
      { type: "text", text: "Checking." },
      { type: "toolCall", id: "toolu_9", name: "read_diagram", arguments: { showIds: true } },
    ]);
    expect(result.usage).toEqual({ inputTokens: 15, outputTokens: 9, totalCost: 0 });
  });

  it("surfaces API error messages cleanly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { message: "Invalid API key" } }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          }),
      ),
    );

    const controller = new AbortController();
    await expect(
      Effect.runPromise(
        streamAssistantTurn({
          model: anthropicModel,
          apiKey: "bad-key",
          systemPrompt: "sys",
          messages: [{ role: "user", content: "hi" }],
          tools: sampleTools,
          signal: controller.signal,
          onUpdate: () => {},
        }),
      ),
    ).rejects.toThrow("Invalid API key");
  });
});
