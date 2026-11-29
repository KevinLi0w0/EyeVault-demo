from __future__ import annotations

from typing import Any, Dict, List, Optional

DISCLAIMER = "本报告仅供健康参考，不构成医疗诊断或治疗建议。"

RED_FLAG_SYMPTOMS = {
    "sudden_loss": "突然视力下降或视物变形",
    "flashes": "闪光感或飞蚊突然增多",
    "field_loss": "视野缺损或遮挡感",
    "pain": "眼痛或明显眼红",
    "trauma": "眼部外伤或化学物入眼",
}


def clamp(value: float, low: float = 0, high: float = 100) -> float:
    return max(low, min(high, value))


def _level(score: Optional[float], good: float = 75, watch: float = 55) -> str:
    if score is None:
        return "insufficient"
    if score >= good:
        return "good"
    if score >= watch:
        return "watch"
    return "risk"


def _num(value: Any) -> Optional[float]:
    try:
        if value is None or value == "":
            return None
        return float(value)
    except (TypeError, ValueError):
        return None


def _visual_acuity(current: Dict[str, Any]) -> Dict[str, Any]:
    right = _num(current.get("logmarRight"))
    left = _num(current.get("logmarLeft"))
    values = [v for v in (right, left) if v is not None]
    if not values:
        return {
            "key": "visualAcuity",
            "score": 0,
            "level": "insufficient",
            "interpretation": "本次未完成远视力检测，暂不评分。",
            "source": "rule",
            "value": None,
        }
    worst = max(values)
    score = clamp((1.5 - worst) / 1.7 * 100)
    lens_mode = str(current.get("lensMode") or "")
    lens_note = {
        "glasses": "本次为框架眼镜下检测，结果反映戴镜视力。",
        "contact": "本次为隐形眼镜下检测，结果反映戴镜视力。",
        "naked": "本次为裸眼检测；若平时戴镜，结果不能直接与矫正视力比较。",
    }.get(lens_mode, "")
    interpretation = (
        f"较差眼 LogMAR {worst:.1f}（小数视力约 {10 ** (-worst):.1f}）。"
        "屏幕自测受距离、校准与分辨率影响，仅作趋势参考。"
        + lens_note
    )
    return {
        "key": "visualAcuity",
        "score": round(score),
        "level": _level(score),
        "interpretation": interpretation,
        "source": "rule",
        "value": worst,
    }


def _contrast(current: Dict[str, Any]) -> Dict[str, Any]:
    level = _num(current.get("contrastLevel"))
    max_level = _num(current.get("contrastMax")) or 6
    if level is None:
        return {
            "key": "contrast",
            "score": 0,
            "level": "insufficient",
            "interpretation": "本次未完成对比敏感度检测。",
            "source": "rule",
            "value": None,
        }
    score = clamp(level / max_level * 100)
    return {
        "key": "contrast",
        "score": round(score),
        "level": _level(score, good=70, watch=45),
        "interpretation": f"可辨识的最低灰度等级为 {int(level)}/{int(max_level)}，该结果为简化筛查，不是临床对比敏感度阈值。",
        "source": "rule",
        "value": level,
    }


def _astigmatism(current: Dict[str, Any]) -> Dict[str, Any]:
    data = current.get("astigmatism") or {}
    reported = bool(data.get("reported"))
    if not data:
        return {
            "key": "astigmatism",
            "score": 0,
            "level": "insufficient",
            "interpretation": "本次未完成散光主观筛查。",
            "source": "rule",
            "value": None,
        }
    score = 58 if reported else 76
    interpretation = (
        "主观报告存在方向差异，可能提示散光倾向，建议在专业机构复核。"
        if reported
        else "本次未报告明显方向差异；散光主观筛查不能排除散光。"
    )
    return {
        "key": "astigmatism",
        "score": score,
        "level": _level(score, good=70, watch=50),
        "interpretation": interpretation,
        "source": "rule",
        "value": reported,
    }


def _color(current: Dict[str, Any]) -> Dict[str, Any]:
    data = current.get("color") or {}
    correct = _num(data.get("correct"))
    total = _num(data.get("total"))
    if correct is None or not total:
        return {
            "key": "color",
            "score": 0,
            "level": "insufficient",
            "interpretation": "本次未完成色觉筛查。",
            "source": "rule",
            "value": None,
        }
    score = clamp(correct / total * 100)
    return {
        "key": "color",
        "score": round(score),
        "level": _level(score, good=80, watch=60),
        "interpretation": f"色觉筛查识别 {int(correct)}/{int(total)}。屏幕色温与亮度会影响结果，不能替代专业色觉检查。",
        "source": "rule",
        "value": correct,
    }


def _amsler(current: Dict[str, Any]) -> Dict[str, Any]:
    data = current.get("amsler") or {}
    abnormal = data.get("right") == "abnormal" or data.get("left") == "abnormal"
    has_data = bool(data.get("right") or data.get("left"))
    if not has_data:
        return {
            "key": "amsler",
            "score": 0,
            "level": "insufficient",
            "interpretation": "本次未完成 Amsler 网格初筛。",
            "source": "rule",
            "value": None,
        }
    score = 25 if abnormal else 85
    interpretation = (
        "Amsler 网格筛查报告异常（扭曲/缺损/暗区），建议尽快到眼科复查。"
        if abnormal
        else "本次 Amsler 网格筛查未见明显异常；仍不能排除黄斑病变，建议定期复查。"
    )
    return {
        "key": "amsler",
        "score": score,
        "level": "risk" if abnormal else "good",
        "interpretation": interpretation,
        "source": "rule",
        "value": abnormal,
    }


def _behavior(profile: Dict[str, Any]) -> Dict[str, Any]:
    screen_hours = _num(profile.get("screen_hours")) or 8
    sleep_hours = _num(profile.get("sleep_hours")) or 7
    symptoms = profile.get("symptoms") or []
    if screen_hours >= 10:
        score = 35.0
    elif screen_hours >= 8:
        score = 52.0
    elif screen_hours >= 6:
        score = 70.0
    else:
        score = 86.0
    if sleep_hours < 6:
        score -= 12
    elif sleep_hours < 7:
        score -= 6
    score -= min(15, len([s for s in symptoms if s != "none"]) * 4)
    score = clamp(score)
    return {
        "key": "behavior",
        "score": round(score),
        "level": _level(score, good=70, watch=50),
        "interpretation": (
            f"每日屏幕时长约 {screen_hours:g} 小时，睡眠约 {sleep_hours:g} 小时。"
            "行为评分由屏幕时长、睡眠和自报症状规则计算。"
        ),
        "source": "rule",
        "value": score,
    }


def _red_flags(profile: Dict[str, Any], current: Dict[str, Any]) -> List[str]:
    flags: List[str] = []
    symptoms = profile.get("symptoms") or []
    for key, label in RED_FLAG_SYMPTOMS.items():
        if key in symptoms:
            flags.append(label)
    amsler = current.get("amsler") or {}
    if amsler.get("right") == "abnormal" or amsler.get("left") == "abnormal":
        flags.append("Amsler 网格筛查异常（扭曲/缺损/暗区）")
    return flags


def _pick_citations(
    chunks: List[Dict[str, Any]], keywords: List[str], limit: int = 2
) -> List[Dict[str, Any]]:
    picks: List[Dict[str, Any]] = []
    for chunk in chunks:
        haystack = f"{chunk.get('title', '')} {chunk.get('text', '')}"
        if any(keyword in haystack for keyword in keywords):
            picks.append(
                {
                    "doc_id": chunk["doc_id"],
                    "chunk_id": chunk["chunk_id"],
                    "title": chunk["title"],
                    "section": chunk.get("section", ""),
                    "url": chunk.get("url", ""),
                    "snippet": chunk.get("text", "")[:220],
                }
            )
        if len(picks) >= limit:
            break
    return picks


def build_base_report(
    profile: Dict[str, Any],
    current: Dict[str, Any],
    history: Dict[str, Any],
    chunks: List[Dict[str, Any]],
) -> Dict[str, Any]:
    dimensions = [
        _visual_acuity(current),
        _contrast(current),
        _astigmatism(current),
        _color(current),
        _amsler(current),
        _behavior(profile),
    ]
    red_flags = _red_flags(profile, current)
    by_key = {d["key"]: d for d in dimensions}

    if red_flags:
        risk = "high"
    elif by_key["amsler"]["level"] == "risk" or by_key["visualAcuity"]["level"] == "risk":
        risk = "high"
    elif any(d["level"] in ("risk", "watch") for d in dimensions if d["level"] != "insufficient"):
        risk = "moderate"
    else:
        risk = "low"

    findings: List[str] = []
    for dim in dimensions:
        if dim["level"] != "insufficient":
            findings.append(dim["interpretation"])

    recommendations: List[Dict[str, Any]] = []

    def add(
        priority: int,
        category: str,
        action: str,
        frequency: str,
        rationale: str,
        keywords: List[str],
    ) -> None:
        citations = _pick_citations(chunks, keywords)
        recommendations.append(
            {
                "priority": priority,
                "category": category,
                "action": action,
                "frequency": frequency,
                "rationale": rationale,
                "citations": citations,
                "evidence_status": "cited" if citations else "general",
            }
        )

    add(
        1,
        "behavior",
        "每用眼 20 分钟，抬头看 6 米外至少 20 秒。",
        "每 20 分钟一次",
        "20-20-20 规则用于打断持续近距离用眼，缓解数字视疲劳。",
        ["20-20-20", "休息", "远眺", "视疲劳"],
    )
    add(
        1,
        "environment",
        "把屏幕距离保持在 50–70cm，屏幕中心略低于视线。",
        "每天",
        "合适的观看距离与俯视角有助于减少调节与颈肩负担。",
        ["距离", "屏幕", "工位", "ergonomics"],
    )
    add(
        2,
        "behavior",
        "每天安排至少 20 分钟户外或远眺时间。",
        "每天",
        "户外光照与远距离视野是近视防控与视疲劳管理的重要行为因素。",
        ["户外", "远眺", "近视"],
    )
    add(
        2,
        "behavior",
        "保证 7 小时以上睡眠，避免关灯后长时间看屏幕。",
        "每天",
        "睡眠不足会加重干眼和视疲劳主观感受。",
        ["睡眠", "夜间", "干眼"],
    )
    if "dryness" in (profile.get("symptoms") or []) or "干涩" in (profile.get("symptoms") or []):
        add(
            2,
            "behavior",
            "有意识地增加眨眼；若干涩明显，可咨询药师/医生是否适合使用人工泪液；持续干涩请就医。",
            "按需",
            "眨眼频率下降是屏幕相关干眼的重要因素；人工泪液仅作一般性提示。",
            ["干眼", "眨眼", "人工泪液"],
        )
    if by_key["amsler"]["level"] == "risk" or red_flags:
        add(
            1,
            "medical",
            "尽快到眼科进行散瞳眼底检查，携带本次 Amsler 网格结果。",
            "尽快",
            "黄斑区异常筛查结果需要专业检查确认，不能依赖网页自测。",
            ["黄斑", "Amsler", "复查", "就医"],
        )
    elif risk != "low":
        add(
            2,
            "medical",
            "建议 2–4 周复测；若视力继续下降或出现闪光感、视野缺损，尽快就医。",
            "2–4 周",
            "趋势变化比单次结果更有意义；异常症状需要专业评估。",
            ["复查", "就医", "视力"],
        )
    add(
        3,
        "training",
        "完成 1 组眼球放松训练（水平/圆环/八字），感到酸胀立即停止。",
        "每天 1 次",
        "训练作为用眼行为干预，不宣称治疗近视或眼病。",
        ["训练", "眼外肌", "放松"],
    )

    plan_themes = [
        ("重启节律", ["完成一次 20-20-20 休息", "屏幕距离调整到 50–70cm"]),
        ("远眺", ["户外或窗边远眺 20 分钟", "完成水平扫视训练"]),
        ("干眼护理", ["有意识眨眼 3 组", "睡前热敷 5 分钟（如无禁忌）"]),
        ("用眼环境", ["调整屏幕亮度与环境光", "避免关灯看屏幕"]),
        ("训练", ["完成圆环训练 1 组", "记录一次用眼感受"]),
        ("复盘", ["查看本周趋势", "复测一次远视力"]),
        ("计划", ["总结本周执行情况", "生成下一周计划"]),
    ]
    seven_day_plan = [
        {"day": i + 1, "theme": theme, "tasks": tasks}
        for i, (theme, tasks) in enumerate(plan_themes)
    ]

    if risk == "high":
        headline = "本次筛查发现需要优先关注的信号，建议尽快进行专业眼科检查。"
    elif risk == "moderate":
        headline = "整体用眼风险中等：以行为调整、训练和 2–4 周复测为主。"
    else:
        headline = "本次筛查未见明显高风险信号，保持节律并定期复测即可。"

    follow_up = (
        "建议 1 周内到眼科复查。"
        if risk == "high"
        else "建议 2–4 周复测；若出现视力骤降、闪光感、视野缺损或眼痛，立即就医。"
    )

    return {
        "overallRisk": risk,
        "headline": headline,
        "dimensionScores": dimensions,
        "findings": findings,
        "recommendations": recommendations,
        "sevenDayPlan": seven_day_plan,
        "redFlags": red_flags,
        "followUp": follow_up,
        "disclaimer": DISCLAIMER,
    }