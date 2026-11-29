"""Small retrieval evaluation for the EyeVault knowledge base.

Usage:
  cd backend
  ./.venv/bin/python scripts/evaluate_retrieval.py
  RETRIEVER_BACKEND=lightweight ./.venv/bin/python scripts/evaluate_retrieval.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(BACKEND / ".env")

from app.rag.retriever import get_retriever  # noqa: E402

KNOWLEDGE_DIR = BACKEND / "data" / "knowledge"
DOCS_DIR = BACKEND.parent / "docs"

CASES = [
    ("20-20-20 规则怎么执行？", ["aoa-2020"]),
    ("长时间看屏幕眼睛干涩怎么办？", ["cn-dry-eye-2020", "screen-time-review"]),
    ("睡眠不足会让眼睛更干吗？", ["sleep-eye"]),
    ("户外活动对近视防控有什么作用？", ["outdoor-myopia", "cn-myopia-guideline"]),
    ("Amsler 网格应该怎么使用？", ["amsler-guide"]),
    ("散光会导致看东西模糊吗？", ["refraction-basics"]),
    ("蓝光眼镜对眼疲劳有用吗？", ["blue-light-review"]),
    ("人工泪液应该怎么选？", ["artificial-tears", "cn-dry-eye-2020"]),
    ("视疲劳眼酸胀怎么处理？", ["cn-asthenopia-2014", "screen-time-review"]),
    ("国家近视防控指南的用眼行为建议", ["cn-myopia-guideline"]),
    ("WHO 世界视力报告的主要结论", ["who-vision-2019"]),
    ("屏幕距离保持多少比较合适？", ["screen-time-review", "cn-asthenopia-2014"]),
    ("为什么盯屏幕会减少眨眼？", ["cn-dry-eye-2020"]),
    ("工位照明和反光怎么调整？", ["cn-asthenopia-2014", "screen-time-review"]),
    ("关灯后看手机对眼睛和睡眠有什么影响？", ["sleep-eye", "blue-light-review"]),
    ("验光和屈光不正的基础知识", ["refraction-basics"]),
    ("黄斑网格出现扭曲或缺损怎么办？", ["amsler-guide"]),
    ("眼睛烧灼感和异物感可能是什么？", ["cn-dry-eye-2020"]),
    ("学生近视和户外活动的关系", ["outdoor-myopia", "cn-myopia-guideline"]),
    ("每用眼 20 分钟休息 20 秒的建议", ["aoa-2020", "cn-asthenopia-2014"]),
]


def main() -> None:
    retriever = get_retriever(KNOWLEDGE_DIR)
    rows = []
    hits = 0
    reciprocal = 0.0
    for query, expected in CASES:
        results = retriever.search(query, top_k=6)
        ids = [item["doc_id"] for item in results]
        rank = None
        for index, doc_id in enumerate(ids):
            if doc_id in expected:
                rank = index + 1
                break
        hit = rank is not None
        if hit:
            hits += 1
            reciprocal += 1.0 / rank
        rows.append(
            {
                "query": query,
                "expected": expected,
                "top": ids,
                "rank": rank,
                "hit": hit,
            }
        )

    recall = hits / len(CASES) if CASES else 0
    mrr = reciprocal / len(CASES) if CASES else 0
    summary = {
        "backend": getattr(retriever, "backend_name", "unknown"),
        "cases": len(CASES),
        "recall_at_6": round(recall, 4),
        "mrr": round(mrr, 4),
        "hits": hits,
        "rows": rows,
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))

    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    lines = [
        "# EyeVault 检索评测",
        "",
        f"- Retriever: `{summary['backend']}`",
        f"- Cases: {summary['cases']}",
        f"- Recall@6: **{summary['recall_at_6']:.2%}**",
        f"- MRR: **{summary['mrr']:.3f}**",
        "",
        "| # | 问题 | 期望文档 | 命中排名 | Top-1 |",
        "|---|---|---|---|---|",
    ]
    for index, row in enumerate(rows, start=1):
        lines.append(
            f"| {index} | {row['query']} | {', '.join(row['expected'])} | "
            f"{row['rank'] or '—'} | {row['top'][0] if row['top'] else '—'} |"
        )
    (DOCS_DIR / "evaluation.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"\nWrote {DOCS_DIR / 'evaluation.md'}")


if __name__ == "__main__":
    main()