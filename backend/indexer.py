import os
import logging
from pathlib import Path
from datetime import datetime

import chromadb
from chromadb import EmbeddingFunction, Documents, Embeddings

logger = logging.getLogger(__name__)

COLLECTION_NAME = "approval_notes"
_model = None


def _get_data_base() -> Path:
    data_dir = os.getenv("DATA_DIR", "")
    if data_dir:
        return Path(data_dir)
    return Path(__file__).parent.parent


def get_docs_base() -> Path:
    return _get_data_base() / "documents"


def get_chroma_path() -> Path:
    return _get_data_base() / "chromadb"


def get_style_notes_path() -> Path:
    return _get_data_base() / "style_notes.txt"


def get_model():
    global _model
    if _model is None:
        from sentence_transformers import SentenceTransformer
        logger.info("Loading sentence-transformer model...")
        _model = SentenceTransformer("all-MiniLM-L6-v2")
        logger.info("Model loaded.")
    return _model


class STEmbeddingFunction(EmbeddingFunction):
    def __call__(self, input: Documents) -> Embeddings:
        model = get_model()
        return model.encode(list(input)).tolist()


def get_client() -> chromadb.PersistentClient:
    chroma_path = get_chroma_path()
    chroma_path.mkdir(parents=True, exist_ok=True)
    return chromadb.PersistentClient(path=str(chroma_path))


def get_collection(client=None):
    if client is None:
        client = get_client()
    return client.get_or_create_collection(
        name=COLLECTION_NAME,
        embedding_function=STEmbeddingFunction(),
        metadata={"hnsw:space": "cosine"},
    )


def _read_file(path: Path) -> str:
    if path.suffix.lower() == ".pdf":
        try:
            import pypdf
            reader = pypdf.PdfReader(str(path))
            return "\n".join(page.extract_text() or "" for page in reader.pages)
        except Exception as e:
            logger.error(f"Failed to read PDF {path}: {e}")
            return ""
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except Exception as e:
        logger.error(f"Failed to read {path}: {e}")
        return ""


def _chunk_text(text: str, chunk_size: int = 800, overlap: int = 100) -> list[str]:
    words = text.split()
    if not words:
        return []
    chunks = []
    start = 0
    while start < len(words):
        end = min(start + chunk_size, len(words))
        chunks.append(" ".join(words[start:end]))
        if end == len(words):
            break
        start = end - overlap
    return chunks


SUPPORTED_EXTENSIONS = {".pdf", ".txt", ".md"}


def index_all() -> int:
    """Full re-index: wipe collection and re-add all documents from all folders."""
    client = get_client()
    try:
        client.delete_collection(COLLECTION_NAME)
        logger.info("Existing collection deleted.")
    except Exception:
        pass
    collection = get_collection(client)

    docs_base = get_docs_base()
    folders = ("originals", "feedback", "uploads")
    total_chunks = 0

    for folder_name in folders:
        folder_path = docs_base / folder_name
        folder_path.mkdir(parents=True, exist_ok=True)
        for file_path in sorted(folder_path.iterdir()):
            if file_path.suffix.lower() not in SUPPORTED_EXTENSIONS:
                continue
            text = _read_file(file_path)
            if not text.strip():
                continue
            chunks = _chunk_text(text)
            if not chunks:
                continue
            ids = [f"{folder_name}__{file_path.name}__{i}" for i in range(len(chunks))]
            metadatas = [
                {
                    "source": folder_name,
                    "filename": file_path.name,
                    "date_indexed": datetime.utcnow().isoformat(),
                }
                for _ in chunks
            ]
            collection.add(documents=chunks, ids=ids, metadatas=metadatas)
            total_chunks += len(chunks)
            logger.info(f"Indexed {folder_name}/{file_path.name} ({len(chunks)} chunks)")

    logger.info(f"Full index complete: {total_chunks} chunks.")
    return total_chunks


def index_single(file_path: Path, folder_name: str) -> int:
    """Append or update a single document in ChromaDB without full re-index."""
    collection = get_collection()
    text = _read_file(file_path)
    if not text.strip():
        return 0
    chunks = _chunk_text(text)
    if not chunks:
        return 0
    ids = [f"{folder_name}__{file_path.name}__{i}" for i in range(len(chunks))]
    metadatas = [
        {
            "source": folder_name,
            "filename": file_path.name,
            "date_indexed": datetime.utcnow().isoformat(),
        }
        for _ in chunks
    ]
    collection.upsert(documents=chunks, ids=ids, metadatas=metadatas)
    logger.info(f"Appended {folder_name}/{file_path.name} ({len(chunks)} chunks)")
    return len(chunks)


def doc_count() -> int:
    try:
        return get_collection().count()
    except Exception:
        return 0


def is_empty() -> bool:
    return doc_count() == 0
