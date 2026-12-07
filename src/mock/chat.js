// Mock chat completions transport. Same response keys as the recorded text smoke. No network.
import { planChat } from './planner.js';

let seq = 1;

export const CHAT_RESPONSE_KEYS = ['id', 'object', 'created', 'model', 'choices', 'usage', 'system_fingerprint', 'service_tier'];

function usageShape() {
  return {
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
    prompt_tokens_details: { text_tokens: 0, audio_tokens: 0, image_tokens: 0, cached_tokens: 0 },
    completion_tokens_details: { reasoning_tokens: 0, audio_tokens: 0, accepted_prediction_tokens: 0, rejected_prediction_tokens: 0 },
    num_sources_used: 0,
    cost_in_usd_ticks: 0,
  };
}

function completion({ content = null, toolCalls = [] }) {
  const message = { role: 'assistant', content, tool_calls: undefined };
  if (toolCalls.length) {
    message.content = content;
    message.tool_calls = toolCalls.map((call, i) => ({
      id: call.id ?? `call_mock_${seq}_${i}`,
      type: 'function',
      function: {
        name: call.name,
        arguments: typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments ?? {}),
      },
    }));
  }
  return {
    id: `chatcmpl-mock-${seq++}`,
    object: 'chat.completion',
    created: 1796645166,
    model: 'grok-4.3',
    choices: [{ index: 0, message, finish_reason: toolCalls.length ? 'tool_calls' : 'stop' }],
    usage: usageShape(),
    system_fingerprint: 'fp_mock',
    service_tier: 'mock',
  };
}

export class MockChatTransport {
  constructor({ planner = planChat, script = null } = {}) {
    this.planner = planner;
    this.script = script ? [...script] : null;
    this.calls = [];
  }

  async complete(body) {
    this.calls.push(structuredClone(body));
    const planned = this.script?.length ? this.script.shift() : this.planner(body);
    return completion({ content: planned?.content ?? null, toolCalls: planned?.tool_calls ?? [] });
  }
}

export function createChatTransport(opts = {}) {
  const mode = opts.mode ?? process.env.RECEPTIONIST_TRANSPORT ?? 'mock';
  if (mode !== 'mock') throw new Error('This build only runs the mock transport');
  return new MockChatTransport(opts);
}
