from __future__ import annotations

import hashlib
import math
import os
import re
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

DIM = 768
CHUNK_SIZE = 500
CHUNK_OVERLAP = 80
MMR_LAMBDA = 0.72


def _stable_hash(token: str) -> int:
    digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
    return int.from_bytes(digest, "big")


def embed_text(text: str) -> List[float]:
    """Deterministic character n-gram embedding used only as an offline fallback.

    The default retrieval path is Chroma + bge-small-zh-v1.5. This lexical
    fallback keeps the app runnable when the optional RAG dependencies or the
    embedding model are unavailable; it is not the primary retriever.
    """
    vec = [0.0] * DIM
    clean = re.sub(r"\s+", "", text.lower())
    if not clean:
        return vec
    for i, ch in enumerate(clean):
        vec[_stable_hash("u:" + ch) % DIM] += 1.0
        if i + 1 < len(clean):
            vec[_stable_hash("b:" + clean[i : i + 2]) % DIM] += 1.6
        if i + 2 < len(clean):
            vec[_stable_hash("t:" + clean[i : i + 3]) % DIM] += 1.1
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [v / norm for v in vec]


def cosine(a: List[float], b: List[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def _parse_frontmatter(raw: str) -> Tuple[Dict[str, Any], str]:
    meta: Dict[str, Any] = {}
    body = raw
    if raw.startswith("---"):
        parts = raw.split("---", 2)
        if len(parts) >= 3:
            header, body = parts[1], parts[2]
            for line in header.splitlines():
                if ":" not in line:
                    continue
                key, value = line.split(":", 1)
                key = key.strip().lower()
                value = value.strip()
                if key == "topic":
                    meta[key] = [v.strip() for v in value.split(",") if v.strip()]
                elif key == "year":
                    try:
                        meta[key] = int(value)
                    except ValueError:
                        meta[key] = None
                else:
                    meta[key] = value
            body = body.lstrip("\n")
    return meta, body


def _split_paragraphs(text: str) -> List[str]:
    parts = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    out: List[str] = []
    for part in parts:
        if len(part) <= CHUNK_SIZE:
            out.append(part)
            continue
        # Split long paragraphs on Chinese/English sentence boundaries.
        sentences = re.split(r"(?<=[。！？!?；;])", part)
        buf = ""
        for sentence in sentences:
            if not sentence:
                continue
            if len(buf) + len(sentence) <= CHUNK_SIZE:
                buf += sentence
            else:
                if buf:
                    out.append(buf.strip())
                    buf = buf[-CHUNK_OVERLAP:] + sentence
                else:
                    out.append(sentence[:CHUNK_SIZE])
                    buf = sentence[CHUNK_SIZE - CHUNK_OVERLAP :]
        if buf.strip():
            out.append(buf.strip())
    return out


class LightweightRetriever:
    backend_name = "local-char-ngram (fallback)"

    def __init__(self, knowledge_dir: Path):
        self.knowledge_dir = knowledge_dir
        self.docs: List[Dict[str, Any]] = []
        self.chunks: List[Dict[str, Any]] = []
        self.reload()

    def reload(self) -> None:
        self.docs = []
        self.chunks = []
        if not self.knowledge_dir.exists():
            return
        for path in sorted(self.knowledge_dir.rglob("*.md")):
            raw = path.read_text(encoding="utf-8")
            meta, body = _parse_frontmatter(raw)
            doc_id = meta.get("doc_id") or path.stem
            title = meta.get("title") or path.stem
            source = meta.get("source") or "未知来源"
            url = meta.get("url") or ""
            year = meta.get("year")
            topics = meta.get("topic") or []
            age_range = meta.get("age_range") or "adult"
            evidence_level = meta.get("evidence_level") or "review"
            paragraphs = _split_paragraphs(body)
            doc = {
                "doc_id": doc_id,
                "title": title,
                "source": source,
                "url": url,
                "year": year,
                "topic": topics,
                "age_range": age_range,
                "evidence_level": evidence_level,
                "chunk_count": len(paragraphs),
                "status": "indexed",
            }
            self.docs.append(doc)
            for idx, text in enumerate(paragraphs):
                self.chunks.append(
                    {
                        "chunk_id": f"{doc_id}#{idx}",
                        "doc_id": doc_id,
                        "title": title,
                        "source": source,
                        "url": url,
                        "year": year,
                        "topic": topics,
                        "age_range": age_range,
                        "evidence_level": evidence_level,
                        "section": f"第 {idx + 1} 段",
                        "text": text,
                        "vector": embed_text(text),
                    }
                )

    def documents(self) -> List[Dict[str, Any]]:
        return list(self.docs)

    def search(self, query: str, top_k: int = 6) -> List[Dict[str, Any]]:
        if not query.strip() or not self.chunks:
            return []
        qvec = embed_text(query)
        scored: List[Tuple[float, Dict[str, Any]]] = []
        for chunk in self.chunks:
            scored.append((cosine(qvec, chunk["vector"]), chunk))
        scored.sort(key=lambda item: item[0], reverse=True)
        pool = scored[: max(top_k * 4, 24)]

        selected: List[Tuple[float, Dict[str, Any]]] = []
        candidates = list(pool)
        while candidates and len(selected) < top_k:
            best_idx = 0
            best_score = -1e9
            for i, (sim, chunk) in enumerate(candidates):
                diversity = 0.0
                if selected:
                    diversity = max(
                        cosine(chunk["vector"], chosen["vector"]) for _, chosen in selected
                    )
                mmr = MMR_LAMBDA * sim - (1 - MMR_LAMBDA) * diversity
                if mmr > best_score:
                    best_score = mmr
                    best_idx = i
            sim, chunk = candidates.pop(best_idx)
            selected.append((sim, chunk))

        results: List[Dict[str, Any]] = []
        for sim, chunk in selected:
            item = {k: v for k, v in chunk.items() if k != "vector"}
            item["score"] = round(float(sim), 4)
            results.append(item)
        return results


_retriever: Optional[Any] = None


def get_retriever(knowledge_dir: Path) -> Any:
    """Return the best available retriever.

    RETRIEVER_BACKEND:
      - auto (default): Chroma + bge if installed, otherwise lightweight.
      - chroma: require Chroma (raise if unavailable).
      - lightweight: force dependency-free retriever.
    """
    global _retriever
    if _retriever is not None:
        return _retriever

    backend = os.getenv("RETRIEVER_BACKEND", "auto").strip().lower()
    if backend in ("auto", "chroma"):
        try:
            from .chroma_retriever import ChromaRetriever

            persist_dir = Path(
                os.getenv("CHROMA_DIR", str(knowledge_dir.parent / "chroma"))
            )
            _retriever = ChromaRetriever(knowledge_dir, persist_dir)
            print(f"[retriever] using {_retriever.backend_name}")
            return _retriever
        except Exception as exc:
            if backend == "chroma":
                raise
            print(f"[retriever] Chroma unavailable, fallback to lightweight: {exc}")

    _retriever = LightweightRetriever(knowledge_dir)
    print(f"[retriever] using {_retriever.backend_name}")
    return _retriever