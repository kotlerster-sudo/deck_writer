import logging
from indexer import get_collection, doc_count

logger = logging.getLogger(__name__)


def retrieve(query: str, n_results: int = 6) -> list[dict]:
    """Return top 3 most relevant chunks, boosting feedback-folder documents."""
    total = doc_count()
    if total == 0:
        return []

    collection = get_collection()
    n = min(n_results, total)

    try:
        results = collection.query(query_texts=[query], n_results=n)
    except Exception as e:
        logger.error(f"ChromaDB query failed: {e}")
        return []

    docs = []
    for i, doc in enumerate(results["documents"][0]):
        meta = results["metadatas"][0][i]
        distance = results["distances"][0][i] if results.get("distances") else 1.0
        # Boost feedback documents: they are reviewed and corrected, so more reliable
        if meta.get("source") == "feedback":
            distance *= 0.75
        docs.append({"text": doc, "metadata": meta, "score": distance})

    docs.sort(key=lambda x: x["score"])
    return docs[:3]
