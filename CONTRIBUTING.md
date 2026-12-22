# Contributing to Sathi AI

Thanks for your interest in **Sathi AI**!

## Development Setup

```powershell
npm install
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
```

## Running Tests

```powershell
npm test
.\.venv\Scripts\python.exe -m pytest tests/test_backend.py
npx tsc --noEmit
npm run build
```

## Safety & Privacy Rules

- Never commit API keys, `.env`, `.data/`, or `vault.json`.
- Any destructive/shell/external tool must go through `McpGuard` (`requires_approval`).
