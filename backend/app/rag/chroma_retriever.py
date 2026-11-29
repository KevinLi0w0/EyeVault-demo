from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .retriever import MMR_LAMBDA, _parse_frontmatter, _split_paragraphs


class ChromaRetriever:
    """Optional neural RAG retriever.

    Requires: chromadb + sentence-transformers.
    Falls back to LightweightRetriever if this module cannot be constructed.
    """

    backend_name = "bge-small-zh-v1.5 + Chroma"

    def __init__(self, knowledge_dir: Path, persist_dir: Optional[Path] = None):
        # HuggingFace is often unreachable from mainland China; allow a mirror
        # without hard-coding it into the code path. Set HF_ENDPOINT to override.
        os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
        os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
        cache_root = (
            Path(os.getenv("HF_HOME", str(Path.home() / ".cache" / "huggingface")))
            / "hub"
            / "models--BAAI--bge-small-zh-v1.5"
        )
        if cache_root.exists():
            # Once the model is cached, skip slow online HEAD requests.
            os.environ.setdefault("HF_HUB_OFFLINE", "1")
            os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
        import chromadb
        from chromadb.config import Settings
        from sentence_transformers import SentenceTransformer

        self.knowledge_dir = knowledge_dir
        self.persist_dir = persist_dir or Path(
            os.getenv("CHROMA_DIR", str(knowledge_dir.parent / "chroma"))
        )
        self.persist_dir.mkdir(parents=True, exist_ok=True)
        self.model_name = os.getenv("EMBEDDING_MODEL", "BAAI/bge-small-zh-v1.5")
        self.model = SentenceTransformer(self.model_name)
        self.client = chromadb.PersistentClient(
            path=str(self.persist_dir),
            settings=Settings(anonymized_telemetry=False),
        )
        self.collection = None
        self.docs: List[Dict[str, Any]] = []
        self.chunks: List[Dict[str, Any]] = []
        self.reload()

    def _load(self) -> None:
        self.docs = []
        self.chunks = []
        if not self.knowledge_dir.exists():
            return
        for path in sorted(self.knowledge_dir.rglob("*.md")):
            raw = path.read_text(encoding="utf-8")
            meta, body = _parse_frontmatter(raw)
            doc_id = meta.get("doc_id") or path.stem
            doc = {
                "doc_id": doc_id,
                "title": meta.get("title") or path.stem,
                "source": meta.get("source") or "未知来源",
                "url": meta.get("url") or "",
                "year": meta.get("year"),
                "topic": meta.get("topic") or [],
                "age_range": meta.get("age_range") or "adult",
                "evidence_level": meta.get("evidence_level") or "review",
            }
            paragraphs = _split_paragraphs(body)
            doc["chunk_count"] = len(paragraphs)
            doc["status"] = "indexed"
            self.docs.append(doc)
            for index, text in enumerate(paragraphs):
                self.chunks.append(
                    {
                        **doc,
                        "chunk_id": f"{doc_id}#{index}",
                        "section": f"第 {index + 1} 段",
                        "text": text,
                    }
                )

    def reload(self) -> None:
        import chromadb

        self._load()
        # Do not delete/recreate the shared collection here: evaluation scripts
        # and the API may run in different processes. Upsert is idempotent and
        # keeps an already-running server's collection handle valid.
        try:
            self.collection = self.client.get_or_create_collection(
                name="eyevault",
                metadata={"hnsw:space": "cosine"},
            )
        except Exception:
            self.collection = self.client.create_collection(
                name="eyevault",
                metadata={"hnsw:space": "cosine"},
            )
        if not self.chunks:
            return
        texts = [chunk["text"] for chunk in self.chunks]
        embeddings = self.model.encode(
            texts,
            normalize_embeddings=True,
            batch_size=16,
            show_progress_bar=False,
        ).tolist()
        self.collection.upsert(
            ids=[chunk["chunk_id"] for chunk in self.chunks],
            documents=texts,
            metadatas=[
                {
                    "doc_id": chunk["doc_id"],
                    "title": chunk["title"],
                    "source": chunk["source"],
                    "section": chunk["section"],
                    "url": chunk["url"],
                    "year": chunk["year"] or 0,
                    "topic": ",".join(chunk.get("topic") or []),
                    "age_range": chunk["age_range"],
                    "evidence_level": chunk["evidence_level"],
                }
                for chunk in self.chunks
            ],
            embeddings=embeddings,
        )

    def documents(self) -> List[Dict[str, Any]]:
        return list(self.docs)

    def search(self, query: str, top_k: int = 6) -> List[Dict[str, Any]]:
        if not query.strip() or not self.collection:
            return []
        query_embedding = self.model.encode(
            [query],
            normalize_embeddings=True,
            show_progress_bar=False,
        ).tolist()
        fetch_n = min(max(top_k * 4, 24), max(1, len(self.chunks)))
        result = self.collection.query(
            query_embeddings=query_embedding,
            n_results=fetch_n,
            include=["documents", "metadatas", "distances", "embeddings"],
        )
        ids = (result.get("ids") or [[]])[0]
        documents = (result.get("documents") or [[]])[0]
        metadatas = (result.get("metadatas") or [[]])[0]
        distances = (result.get("distances") or [[]])[0]
        embeddings = (result.get("embeddings") or [[]])[0]
        pool: List[Tuple[float, Dict[str, Any], List[float]]] = []
        for chunk_id, text, meta, distance, embedding in zip(
            ids, documents, metadatas, distances, embeddings
        ):
            similarity = 1.0 - float(distance)
            pool.append(
                (
                    similarity,
                    {
                        "chunk_id": chunk_id,
                        "doc_id": meta.get("doc_id", ""),
                        "title": meta.get("title", ""),
                        "source": meta.get("source", ""),
                        "section": meta.get("section", ""),
                        "url": meta.get("url", ""),
                        "year": int(meta.get("year") or 0) or None,
                        "topic": [t for t in str(meta.get("topic") or "").split(",") if t],
                        "age_range": meta.get("age_range", "adult"),
                        "evidence_level": meta.get("evidence_level", "review"),
                        "text": text,
                        "score": round(similarity, 4),
                    },
                    [float(v) for v in embedding],
                )
            )

        # MMR selection over the candidate pool.
        selected: List[Tuple[float, Dict[str, Any], List[float]]] = []
        candidates = list(pool)
        while candidates and len(selected) < top_k:
            best_index = 0
            best_score = -1e9
            for index, (similarity, _, embedding) in enumerate(candidates):
                diversity = 0.0
                if selected:
                    diversity = max(
                        sum(a * b for a, b in zip(embedding, chosen_embedding))
                        for _, _, chosen_embedding in selected
                    )
                mmr = MMR_LAMBDA * similarity - (1 - MMR_LAMBDA) * diversity
                if mmr > best_score:
                    best_score = mmr
                    best_index = index
            selected.append(candidates.pop(best_index))

        return [chunk for _, chunk, _ in selected]