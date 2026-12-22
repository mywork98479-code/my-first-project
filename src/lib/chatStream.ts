import { apiFetch } from './api';
import { ChatMessage, ProviderConfig } from '../types';

export async function streamChat(
  config: ProviderConfig,
  messages: Pick<ChatMessage, 'role' | 'content'>[],
  onToken: (text: string) => void,
  signal?: AbortSignal,
  systemPromptOverride?: string
): Promise<void> {
  const res = await apiFetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      config,
      messages,
      systemPrompt: systemPromptOverride ?? config.systemPrompt,
    }),
    signal,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Request failed (${res.status})`);
  }

  if (!res.body) {
    throw new Error('No response stream received.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;

      const evt = JSON.parse(payload);
      if (evt.type === 'token' && evt.text) {
        onToken(evt.text);
      } else if (evt.type === 'error') {
        throw new Error(evt.message || 'Provider streaming error');
      }
    }
  }
}

export async function testProviderConnection(
  config: ProviderConfig
): Promise<{ ok: boolean; sample?: string; error?: string }> {
  const res = await apiFetch('/api/test-connection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ config }),
  });
  return res.json();
}
