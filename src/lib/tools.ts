import { apiFetch } from './api';
import { EmotionState, MemoryItem, ProviderConfig, ReminderItem } from '../types';

export function buildCompanionSystemPrompt(
  config: ProviderConfig,
  memories: MemoryItem[],
  reminders: ReminderItem[]
): string {
  const warmthDesc =
    config.moodWarmth >= 0.7
      ? 'Be extra warm, affectionate, empathetic, and playful.'
      : config.moodWarmth >= 0.4
        ? 'Balance warmth with clear, structured helpfulness.'
        : 'Be concise, direct, and strictly productivity-focused (Sathi AI Mode).';

  const parts: string[] = [
    `Your name is ${config.companionName || 'Sathi'}.`,
    config.systemPrompt,
    'Confirm-First Rule: Koi bhi bada action lene se pehle, agar koi detail missing ho to user se sawaal pucho. Phir step-by-step plan batao aur confirmation ke baad hi execute karo.',
    `Mood & tone calibration (${Math.round(config.moodWarmth * 100)}% warmth): ${warmthDesc}`,
    `Current local date & time: ${new Date().toLocaleString()}.`,
  ];

  const activeMemories = memories.slice(0, 8);
  if (activeMemories.length > 0) {
    parts.push(
      'Long-term memories about the user:\n' +
        activeMemories.map((m) => `- ${m.fact}`).join('\n')
    );
  }

  const openReminders = reminders.filter((r) => !r.done).slice(0, 6);
  if (openReminders.length > 0) {
    parts.push(
      'Active user reminders:\n' +
        openReminders.map((r) => `- ${r.text}`).join('\n')
    );
  }

  const toolLines: string[] = [];
  if (config.tools.memory) {
    toolLines.push(
      '- Save user fact: [TOOL:remember fact="<short fact>"]'
    );
  }
  if (config.tools.reminders) {
    toolLines.push(
      '- Add reminder: [TOOL:remind text="<reminder text>"]'
    );
  }
  if (config.tools.webSearch) {
    toolLines.push(
      '- Web search: [TOOL:search query="<search query>"]'
    );
  }
  if (config.tools.openUrl) {
    toolLines.push(
      '- Open website: [TOOL:open_url url="https://..."]'
    );
  }
  if (config.tools.pcControl) {
    toolLines.push(
      '- Open local app (notepad, calc, explorer, chrome, edge, vscode, spotify): [TOOL:open_app app="<name>"]',
      '- Search local files: [TOOL:search_files query="<filename>"]',
      '- Build an app (html-tailwind, python-fastapi, node-cli): [TOOL:scaffold_app name="<app-name>" template="html-tailwind"]',
      '- Create video project — pick the best engine automatically (hyperframes for HTML/CSS, remotion for React, manim for math/explainer, moneyprinter for topic shorts): [TOOL:create_video engine="hyperframes" title="<title>" topic="<topic>"]',
      '- Inspect screen / active window: [TOOL:screen_info query="now"]',
      '- Capture screenshot: [TOOL:screen_capture query="now"]',
      '- Summarize Excel/CSV file in workspace: [TOOL:excel_summarize path="<relative-path>"]',
      '- Run PowerShell/CMD command in workspace (requires approval): [TOOL:run_shell command="<command>"]'
    );
  }

  parts.push(
    'Express your emotion naturally and tag your reply end with [EMOTION:caring|happy|playful|excited|focused|empathy|neutral].'
  );

  if (toolLines.length > 0) {
    parts.push(
      'Optional Sathi AI Tools (append ONLY when user asks or it is genuinely helpful):\n' +
        toolLines.join('\n')
    );
  }

  return parts.join('\n\n');
}

const HIGH_RISK_TOOLS = new Set([
  'scaffold_app',
  'create_video',
  'screen_capture',
  'open_url',
  'run_shell',
]);

export function isSensitiveMemory(fact: string): boolean {
  return /(password|passwd|api[_-]?key|secret|sk-[a-z0-9]{10,}|AIza[a-z0-9_-]{10,}|\botp\b|\bcvv\b|credit card)/i.test(
    fact
  );
}

export interface PendingToolCall {
  tool: string;
  attrs: string;
  summary: string;
}

export interface ToolExecutionResult {
  cleanedText: string;
  emotion: EmotionState | null;
  usedLabels: string[];
  newMemories: string[];
  newReminders: string[];
  searchQueries: string[];
  pendingApprovals: PendingToolCall[];
}

async function issueApprovalToken(tool: string, args: Record<string, unknown>): Promise<string> {
  const res = await apiFetch('/api/approvals/issue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tool, args, scope: 'once' }),
  });
  const data = await res.json();
  return data.approval_token || '';
}

export async function processAssistantTools(
  rawText: string,
  config: ProviderConfig,
  onProgress?: (label: string, pct: number, detail?: string) => void,
  sessionApprovedTools?: Set<string>
): Promise<ToolExecutionResult> {
  const usedLabels: string[] = [];
  const newMemories: string[] = [];
  const newReminders: string[] = [];
  const searchQueries: string[] = [];
  const pendingApprovals: PendingToolCall[] = [];
  const extraOutput: string[] = [];

  const emotionMatch = rawText.match(/\[EMOTION:(caring|happy|playful|excited|focused|empathy|neutral)\]/i);
  const emotion = (emotionMatch?.[1]?.toLowerCase() as EmotionState) || null;

  const regex = /\[TOOL:(remember|remind|search|open_url|open_app|search_files|scaffold_app|create_video|screen_info|screen_capture|excel_summarize|run_shell)\s+([^\]]+)\]/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(rawText)) !== null) {
    const tool = match[1];
    const attrs = match[2];
    const valMatch = attrs.match(/(?:fact|text|query|url|app|title|name)="([^"]+)"/);
    const val = valMatch?.[1]?.trim();
    if (!val) continue;

    if (
      HIGH_RISK_TOOLS.has(tool) &&
      (tool === 'run_shell' || !sessionApprovedTools?.has(tool))
    ) {
      pendingApprovals.push({
        tool,
        attrs,
        summary:
          tool === 'run_shell'
            ? `Run shell command: ${val}`
            : `${tool} (${attrs.slice(0, 80)})`,
      });
      continue;
    }

    if (tool === 'remember' && config.tools.memory) {
      if (config.memoryPaused || isSensitiveMemory(val)) {
        usedLabels.push('Skipped saving sensitive/paused memory');
        continue;
      }
      newMemories.push(val);
      usedLabels.push(`Saved memory: "${val}"`);
      apiFetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: val }),
      })
        .then((r) => r.json())
        .then((m) =>
          apiFetch('/api/activity', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              tool: 'remember',
              summary: `Saved memory: "${val}"`,
              status: 'done',
              result: 'Stored in SQLite',
              rollback_type: 'memory',
              rollback_target: m?.id || '',
            }),
          })
        )
        .catch(() => {});
    } else if (tool === 'remind' && config.tools.reminders) {
      newReminders.push(val);
      usedLabels.push(`Added reminder: "${val}"`);
      apiFetch('/api/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: val }),
      }).catch(() => {});
    } else if (tool === 'search' && config.tools.webSearch) {
      searchQueries.push(val);
      usedLabels.push(`Searched: "${val}"`);
    } else if (tool === 'open_url' && config.tools.openUrl) {
      if (/^https?:\/\//i.test(val) && typeof window !== 'undefined') {
        window.open(val, '_blank', 'noopener,noreferrer');
        usedLabels.push(`Opened: ${val}`);
      }
    } else if (tool === 'open_app' && config.tools.pcControl) {
      try {
        const res = await apiFetch('/api/tools/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool: 'open_app', arg: val }),
        });
        const data = await res.json();
        usedLabels.push(data.ok ? `Opened app: ${val}` : `App error: ${data.error}`);
      } catch {
        usedLabels.push(`Failed to launch ${val}`);
      }
    } else if (tool === 'search_files' && config.tools.pcControl) {
      try {
        const res = await apiFetch('/api/tools/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool: 'search_files', arg: val }),
        });
        const data = await res.json();
        usedLabels.push(`Searched files: "${val}"`);
        if (Array.isArray(data.results) && data.results.length > 0) {
          extraOutput.push(`Files matching "${val}":\n` + data.results.join('\n'));
        }
      } catch {
        // ignore
      }
    } else if (tool === 'scaffold_app' && config.tools.pcControl) {
      const tplMatch = attrs.match(/template="([^"]+)"/);
      const nameMatch = attrs.match(/name="([^"]+)"/);
      const appName = nameMatch?.[1]?.trim() || val;
      const template = tplMatch?.[1]?.trim() || 'html-tailwind';
      onProgress?.(`Coding ${template} app: ${appName}`, 78, `Scaffolding files in workspace/${appName}...`);
      try {
        const approval_token = await issueApprovalToken('scaffold_app', { name: appName, template });
        const res = await apiFetch('/api/coding/scaffold', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: appName, template, approval_token }),
        });
        const data = await res.json();
        usedLabels.push(data.ok ? `Built ${template} app: ${appName}` : `Build failed`);
        if (data.app_dir) {
          extraOutput.push(`App created at: ${data.app_dir}`);
          onProgress?.(`App ready: ${appName}`, 95, `Saved at ${data.app_dir}`);
        }
      } catch {
        // ignore
      }
    } else if (tool === 'create_video' && config.tools.pcControl) {
      const eng = attrs.match(/engine="([^"]+)"/)?.[1]?.trim() || 'hyperframes';
      const title = attrs.match(/title="([^"]+)"/)?.[1]?.trim() || 'sathi-video';
      const topic = attrs.match(/topic="([^"]+)"/)?.[1]?.trim() || title;
      onProgress?.(
        `Video (${eng}): Scripting & Editing`,
        70,
        `[Script] Topic: "${topic}"\n[Editor] Preparing ${eng} timeline & scenes...`
      );
      try {
        const approval_token = await issueApprovalToken('create_video', { engine: eng, title, topic });
        const res = await apiFetch('/api/video/scaffold', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ engine: eng, title, topic, approval_token }),
        });
        const data = await res.json();
        usedLabels.push(data.ok ? `Created ${eng} video: ${title}` : `Video scaffold failed`);
        if (data.project_dir) {
          extraOutput.push(`Video project: ${data.project_dir}\nRender: ${data.render_cmd}`);
          onProgress?.(
            `Video (${eng}) ready`,
            96,
            `[Output] ${data.project_dir}\n[Render] ${data.render_cmd}`
          );
        }
      } catch {
        // ignore
      }
    } else if (tool === 'screen_info' && config.tools.pcControl) {
      try {
        const res = await apiFetch('/api/screen/info');
        const data = await res.json();
        usedLabels.push(`Screen: ${data.active_window} (${data.width}x${data.height})`);
      } catch {
        // ignore
      }
    } else if (tool === 'screen_capture' && config.tools.pcControl) {
      try {
        const approval_token = await issueApprovalToken('screen_capture', {});
        const res = await apiFetch('/api/screen/capture', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ approval_token }),
        });
        const data = await res.json();
        usedLabels.push(data.ok ? `Captured screen` : `Screen capture failed`);
      } catch {
        // ignore
      }
    } else if (tool === 'excel_summarize' && config.tools.pcControl) {
      const path = attrs.match(/path="([^"]+)"/)?.[1]?.trim() || val;
      try {
        const res = await apiFetch('/api/excel/summarize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path }),
        });
        const data = await res.json();
        if (data.ok) {
          usedLabels.push(`Summarized Excel: ${path}`);
          extraOutput.push(
            `Excel Summary (${data.rows} rows, ${data.columns.length} cols): Totals=${JSON.stringify(data.numeric_totals)}`
          );
        }
      } catch {
        // ignore
      }
    } else if (tool === 'run_shell' && config.tools.pcControl) {
      const command = attrs.match(/command="([^"]+)"/)?.[1]?.trim() || val;
      try {
        const approval_token = await issueApprovalToken('shell', { command });
        const res = await apiFetch('/api/automation/shell', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ command, approval_token }),
        });
        const data = await res.json();
        usedLabels.push(data.ok ? `Shell: ${command}` : `Shell failed`);
        if (data.stdout) extraOutput.push(data.stdout.trim());
      } catch {
        // ignore
      }
    }
  }

  let cleanedText = rawText
    .replace(regex, '')
    .replace(/\[EMOTION:[^\]]+\]/gi, '')
    .trim();

  if (searchQueries.length > 0) {
    for (const q of searchQueries) {
      try {
        const res = await apiFetch('/api/web-search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q }),
        });
        const data = await res.json();
        if (data.ok && data.summary) {
          extraOutput.push(`Web (${q}): ${data.summary}`);
        }
      } catch {
        // ignore
      }
    }
  }

  if (extraOutput.length > 0) {
    cleanedText = `${cleanedText}\n\n${extraOutput.join('\n\n')}`.trim();
  }

  return {
    cleanedText,
    emotion,
    usedLabels,
    newMemories,
    newReminders,
    searchQueries,
    pendingApprovals,
  };
}
