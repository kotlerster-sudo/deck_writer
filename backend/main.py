import os
import shutil
import logging
from datetime import datetime
from pathlib import Path
from typing import Optional

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Depends, Header, UploadFile, File
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

load_dotenv()

import auth
import rag
import generator
import indexer

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s — %(message)s")
logger = logging.getLogger(__name__)

FRONTEND_DIR = Path(__file__).parent.parent / "frontend"

app = FastAPI(title="Funding Approval Notes")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_last_updated: str = datetime.utcnow().isoformat()


@app.on_event("startup")
async def startup():
    global _last_updated
    for folder in ("originals", "feedback", "uploads"):
        (indexer.get_docs_base() / folder).mkdir(parents=True, exist_ok=True)
    if indexer.is_empty():
        logger.info("ChromaDB empty — running initial index...")
        indexer.index_all()
        _last_updated = datetime.utcnow().isoformat()
    else:
        logger.info(f"ChromaDB ready: {indexer.doc_count()} chunks.")


# ── Auth helpers ──────────────────────────────────────────────────────────────

def _extract_token(authorization: Optional[str]) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid Authorization header")
    return authorization.split(" ", 1)[1]


def require_auth(authorization: Optional[str] = Header(None)) -> None:
    token = _extract_token(authorization)
    if not auth.validate_token(token):
        raise HTTPException(status_code=401, detail="Invalid or expired token")


# ── Models ────────────────────────────────────────────────────────────────────

class GenerateRequest(BaseModel):
    org_name: str
    sector: str
    grant_amount: str
    org_description: str
    concerns: str
    recommendation: str


class SaveReferenceRequest(BaseModel):
    content: str
    filename: Optional[str] = None


class LoginRequest(BaseModel):
    password: str


class StyleNotesRequest(BaseModel):
    notes: str


# ── Public endpoints ──────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    return {"status": "ok", "timestamp": datetime.utcnow().isoformat()}


@app.get("/doc-count")
async def get_doc_count():
    return {
        "count": indexer.doc_count(),
        "last_updated": _last_updated,
    }


@app.post("/admin/login")
async def login(req: LoginRequest):
    token = auth.generate_token(req.password)
    if not token:
        raise HTTPException(status_code=401, detail="Invalid password")
    return {"token": token}


@app.post("/admin/logout")
async def logout(authorization: Optional[str] = Header(None)):
    if authorization and authorization.startswith("Bearer "):
        auth.invalidate_token(authorization.split(" ", 1)[1])
    return {"status": "logged out"}


@app.post("/generate")
async def generate(req: GenerateRequest):
    query = " ".join([req.org_name, req.sector, req.org_description, req.concerns])
    context_docs = rag.retrieve(query)
    style_path = indexer.get_style_notes_path()
    style_notes = style_path.read_text(encoding="utf-8") if style_path.exists() else ""
    draft = generator.generate_draft(
        org_name=req.org_name,
        sector=req.sector,
        grant_amount=req.grant_amount,
        org_description=req.org_description,
        concerns=req.concerns,
        recommendation=req.recommendation,
        context_docs=context_docs,
        style_notes=style_notes,
    )
    return {"draft": draft, "sources_used": len(context_docs)}


# ── Protected endpoints ───────────────────────────────────────────────────────

@app.post("/save-reference")
async def save_reference(req: SaveReferenceRequest, _=Depends(require_auth)):
    global _last_updated
    timestamp = datetime.utcnow().strftime("%Y%m%d_%H%M%S")
    filename = req.filename or f"feedback_{timestamp}.txt"
    if not filename.endswith((".txt", ".md")):
        filename += ".txt"

    dest = indexer.get_docs_base() / "feedback" / filename
    dest.write_text(req.content, encoding="utf-8")

    chunks = indexer.index_single(dest, "feedback")
    _last_updated = datetime.utcnow().isoformat()
    return {"status": "saved", "filename": filename, "chunks_added": chunks}


@app.post("/upload-document")
async def upload_document(file: UploadFile = File(...), _=Depends(require_auth)):
    global _last_updated
    suffix = Path(file.filename).suffix.lower()
    if suffix not in {".txt", ".pdf", ".md"}:
        raise HTTPException(status_code=400, detail="Only .txt, .pdf, and .md files are supported")

    dest = indexer.get_docs_base() / "uploads" / file.filename
    with open(dest, "wb") as f:
        shutil.copyfileobj(file.file, f)

    chunks = indexer.index_single(dest, "uploads")
    _last_updated = datetime.utcnow().isoformat()
    return {"status": "uploaded", "filename": file.filename, "chunks_added": chunks}


@app.post("/reindex")
async def reindex(_=Depends(require_auth)):
    global _last_updated
    total = indexer.index_all()
    _last_updated = datetime.utcnow().isoformat()
    return {"status": "complete", "chunks_indexed": total}


@app.get("/style-notes")
async def get_style_notes(_=Depends(require_auth)):
    path = indexer.get_style_notes_path()
    return {"notes": path.read_text(encoding="utf-8") if path.exists() else ""}


@app.post("/style-notes")
async def save_style_notes(req: StyleNotesRequest, _=Depends(require_auth)):
    indexer.get_style_notes_path().write_text(req.notes, encoding="utf-8")
    return {"status": "saved"}


@app.get("/documents")
async def list_documents(_=Depends(require_auth)):
    docs = []
    for folder in ("originals", "feedback", "uploads"):
        folder_path = indexer.get_docs_base() / folder
        if not folder_path.exists():
            continue
        for f in sorted(folder_path.iterdir()):
            if f.suffix.lower() in {".txt", ".pdf", ".md"}:
                docs.append({
                    "folder": folder,
                    "filename": f.name,
                    "size_kb": round(f.stat().st_size / 1024, 1),
                    "modified": datetime.fromtimestamp(f.stat().st_mtime).isoformat(),
                })
    return {"documents": docs, "total": len(docs)}


# ── Frontend static serving ───────────────────────────────────────────────────

@app.get("/")
async def serve_index():
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/admin")
async def serve_admin():
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/app.js")
async def serve_js():
    return FileResponse(FRONTEND_DIR / "app.js", media_type="application/javascript")


@app.get("/styles.css")
async def serve_css():
    return FileResponse(FRONTEND_DIR / "styles.css", media_type="text/css")
