# EyeVault 检索评测

- Retriever: `bge-small-zh-v1.5 + Chroma`
- Cases: 20
- Recall@6: **100.00%**
- MRR: **0.910**

| # | 问题 | 期望文档 | 命中排名 | Top-1 |
|---|---|---|---|---|
| 1 | 20-20-20 规则怎么执行？ | aoa-2020 | 1 | aoa-2020 |
| 2 | 长时间看屏幕眼睛干涩怎么办？ | cn-dry-eye-2020, screen-time-review | 1 | cn-dry-eye-2020 |
| 3 | 睡眠不足会让眼睛更干吗？ | sleep-eye | 1 | sleep-eye |
| 4 | 户外活动对近视防控有什么作用？ | outdoor-myopia, cn-myopia-guideline | 1 | cn-myopia-guideline |
| 5 | Amsler 网格应该怎么使用？ | amsler-guide | 1 | amsler-guide |
| 6 | 散光会导致看东西模糊吗？ | refraction-basics | 1 | refraction-basics |
| 7 | 蓝光眼镜对眼疲劳有用吗？ | blue-light-review | 1 | blue-light-review |
| 8 | 人工泪液应该怎么选？ | artificial-tears, cn-dry-eye-2020 | 1 | artificial-tears |
| 9 | 视疲劳眼酸胀怎么处理？ | cn-asthenopia-2014, screen-time-review | 1 | cn-asthenopia-2014 |
| 10 | 国家近视防控指南的用眼行为建议 | cn-myopia-guideline | 1 | cn-myopia-guideline |
| 11 | WHO 世界视力报告的主要结论 | who-vision-2019 | 1 | who-vision-2019 |
| 12 | 屏幕距离保持多少比较合适？ | screen-time-review, cn-asthenopia-2014 | 2 | aoa-2020 |
| 13 | 为什么盯屏幕会减少眨眼？ | cn-dry-eye-2020 | 2 | screen-time-review |
| 14 | 工位照明和反光怎么调整？ | cn-asthenopia-2014, screen-time-review | 5 | blue-light-review |
| 15 | 关灯后看手机对眼睛和睡眠有什么影响？ | sleep-eye, blue-light-review | 1 | sleep-eye |
| 16 | 验光和屈光不正的基础知识 | refraction-basics | 1 | refraction-basics |
| 17 | 黄斑网格出现扭曲或缺损怎么办？ | amsler-guide | 1 | amsler-guide |
| 18 | 眼睛烧灼感和异物感可能是什么？ | cn-dry-eye-2020 | 1 | cn-dry-eye-2020 |
| 19 | 学生近视和户外活动的关系 | outdoor-myopia, cn-myopia-guideline | 1 | outdoor-myopia |
| 20 | 每用眼 20 分钟休息 20 秒的建议 | aoa-2020, cn-asthenopia-2014 | 1 | aoa-2020 |

## 后端对比

| Retriever | Recall@6 | MRR |
|---|---|---|
| Chroma + bge-small-zh-v1.5 | 100.00% | 0.910 |
| local-char-ngram (fallback) | 100.00% | 0.864 |

> 20 题评测集较小，结论只用于工程演示；使用时需说明样本量与标注方式。
