# Sathi AI tools and skills inventory

This inventory reflects the user's `my-first-project` source at the time of setup. “Skills” below means bundled app capabilities/workflows; the repository does not import Manus agent skills or VoiceStudio's entire software/tool ecosystem. The VoiceStudio repository is integrated as a speech provider, not copied into this app.

## Assistant tools

The prompt parser recognizes these tool identifiers in `src/lib/tools.ts`:

| Tool | Purpose | Availability / safeguards |
|---|---|---|
| `remember` | Save a user fact to app memory | Enabled by memory setting; skips when memory paused or sensitive-data filter matches. |
| `remind` | Add a reminder | Enabled by reminders setting. |
| `search` | Request a web search | Requires web-search setting; uses the app web-search provider. |
| `open_url` | Open a website | Requires setting; accepts only `http` or `https`; approval-gated as a high-risk action. |
| `open_app` | Launch a local application | Requires PC control; backend safe allowlist applies. |
| `search_files` | Search filenames in Desktop, Documents and Downloads | Requires PC control; bounded search results. |
| `scaffold_app` | Scaffold an application into workspace | Requires PC control, a supported template and the approval guard. |
| `create_video` | Create a video project | Requires supported engine and explicit approval. |
| `screen_info` | Inspect current screen/window | Requires PC control and platform capability. |
| `screen_capture` | Capture a screenshot | High-risk; explicit approval required. |
| `excel_summarize` | Summarize supported Excel/CSV files | User-provided files, workspace sandbox, file size/row limits. |
| `run_shell` | Run PowerShell/CMD in the workspace | High-risk; exact command requires a short-lived server approval token; sandbox and denylist apply. |

Tool intent spellings are encoded in the master system prompt as `[TOOL:<name> key="value"]`. Only features actually active in the current build should be offered to the model. MCP servers must be configured separately; their tools are not silently imported by this list.

## Bundled app capabilities (“skills”)

- **Gemini provider:** Server-side chat/provider request through the Rust service; API keys belong in Settings' secure vault, never in the prompt.
- **Local-first memory and reminders:** SQLite storage with list/edit/delete/pause UI and activity entries.
- **Personality & tone:** Sathi companion, productivity and funny-bestie presets; custom prompt, gender/voice choice, warmth slider and emotion state.
- **Voice:** Browser speech synthesis, Edge neural TTS, OpenAI TTS and VoiceStudio-compatible local TTS options; mic transcription support depends on runtime/provider.
- **Wake phrase:** Opt-in browser/OS SpeechRecognition listening; disabled by default and browser-dependent. Audio processing may not be local.
- **Avatar image upload:** PNG/JPEG/WebP photo preview and local avatar storage, with reset/delete controls. Use only an image the user owns or has permission to use.
- **Workspace app scaffolding & automation:** Workspace path protections, approval guard and restricted local app/file tools.
- **Excel/CSV analysis:** `.xlsx`, `.xls`, `.csv` upload and summarization under configured limits.
- **Workflows, activity & MCP harness:** Local workflow/replay and activity UI; external MCP calls depend on an explicit server configuration and applicable approval.

## VoiceStudio compatibility note

The referenced `debpalash/VoiceStudio` repo documents its local speech API at `http://localhost:3900` with OpenAI-compatible TTS at `/v1/audio/speech`. This app now posts the selected profile ID as `voice`, the text as `input`, uses the `omnivoice` engine alias and requests MP3 output. The user still needs to install/run VoiceStudio and configure the profile/model there. For a remote backend, use HTTPS and a trusted private network; do not expose the service publicly.

## Quick verification

```bash
npm install
npm run typecheck
npm run build
cargo test
```

For local desktop operation, install Rust and Node.js 20+, then run `npm run desktop`. Configure Gemini API access and VoiceStudio separately. Hands-free wake listening requires browser SpeechRecognition support and a microphone permission grant; it is not a guaranteed offline hotword model.