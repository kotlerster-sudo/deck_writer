# Funding Approval Notes

Internal grant assessment drafting tool with a feedback loop that improves output quality over time.

## How it works

1. A user fills in the grant application details and their concerns
2. The system retrieves similar past approval notes from ChromaDB (RAG)
3. Claude generates a draft in a cold, understated house style
4. Authenticated reviewers can save corrected drafts back to the reference pool
5. Future generations draw on these corrections, improving over time

## Local setup

### Prerequisites

- Python 3.10+
- An [Anthropic API key](https://console.anthropic.com/)

### Steps

```bash
# 1. Clone and enter the repo
git clone <your-repo-url>
cd approval-notes

# 2. Create a virtualenv and install dependencies
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r backend/requirements.txt

# 3. Copy and fill in the environment file
cp .env.example .env
# Edit .env: set ANTHROPIC_API_KEY and REVIEWER_PASSWORD

# 4. (Optional) Add founding reference documents
# Drop .txt or .pdf files into documents/originals/
# They will be indexed automatically on first startup.

# 5. Start the server
cd backend
uvicorn main:app --reload --port 8000

# 6. Open http://localhost:8000
```

On first startup, ChromaDB is empty and all documents in `documents/` are indexed automatically. Subsequent restarts skip re-indexing unless you call `/reindex`.

### Document folders

| Folder | Purpose |
|---|---|
| `documents/originals/` | Founding corpus — add your best existing approval notes here |
| `documents/feedback/` | Corrected drafts saved by reviewers via "Save as Reference" |
| `documents/uploads/` | Files uploaded via the Admin panel |

Feedback documents are weighted higher during retrieval because they have been reviewed and corrected.

## Render.com deployment

### First deployment

1. Push the repo to GitHub
2. Go to [render.com](https://render.com) → **New → Blueprint**
3. Connect your GitHub repo — Render will detect `render.yaml` automatically
4. Set the required environment variables when prompted:
   - `ANTHROPIC_API_KEY`
   - `REVIEWER_PASSWORD`
5. Deploy

Render will provision a 1 GB persistent disk at `/data` for ChromaDB and documents.

### Notes on cold starts

- The sentence-transformer model (`all-MiniLM-L6-v2`, ~90 MB) is downloaded on first startup. This adds ~60 seconds to the initial boot.
- Subsequent restarts are faster as the model is cached in `/data`.
- On Render free tier, the service sleeps after inactivity — the first request after sleep will be slow.

### Uploading your reference corpus

After deployment, log in to `/admin` and upload your existing approval notes. Or SSH into the Render instance and drop files into `/data/documents/originals/`, then call `POST /reindex`.

## Architecture

```
browser
  │
  ├── GET /          → index.html (draft view)
  ├── GET /admin     → index.html (admin view)
  │
  └── API calls
       ├── POST /generate        RAG retrieval → Claude → draft
       ├── POST /save-reference  save corrected draft, update index
       ├── POST /upload-document upload file, update index
       ├── POST /reindex         full re-index of all folders
       ├── GET  /doc-count       chunk count + last-updated timestamp
       ├── GET  /documents       list documents (auth required)
       └── POST /admin/login     returns session token
```

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `ANTHROPIC_API_KEY` | Yes | Anthropic API key for Claude |
| `REVIEWER_PASSWORD` | Yes | Shared password for reviewer access |
| `DATA_DIR` | No | Base path for documents/ and chromadb/ (default: repo root) |
