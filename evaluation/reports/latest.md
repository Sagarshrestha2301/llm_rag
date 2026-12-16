# Evaluation report — ragar-eval-1

- Date: 2026-12-16T10:23:33+00:00
- Commit: `0ae1f12`
- Dataset SHA-256: `821439787a601a10a344bdf2519e9f17b0b93c5ff50d047ac88542e6355a6b0f`
- Python: 3.14.10 on Windows-11-10.0.26300-SP0
- Embeddings: sentence-transformers / C:\Users\sagar\Downloads\project\llm_rag\models\bge-small-en-v1.5 (dim 384)
- LLM: ollama / qwen3.5:4b
- Retrieval: top-k=5, candidates=40, RRF k=60, weights BM25=1.0 / dense=0.7

## Retrieval

| Retriever | Recall@5 | MRR | Context precision@5 | Median latency | p95 latency |
|---|---|---|---|---|---|
| bm25 | 1.0 | 0.9392 | 0.2 | 3.6 ms | 4.6 ms |
| dense | 1.0 | 0.9122 | 0.2 | 25.8 ms | 30.4 ms |
| hybrid | 1.0 | 0.9144 | 0.2 | 26.5 ms | 31.2 ms |
| hybrid+rerank | 1.0 | 0.9865 | 0.2 | 172.3 ms | 314.5 ms |

## Answers

Answered with the `hybrid` retriever.

| Metric | Value |
|---|---|
| Questions | 40 |
| Status counts | {'not_found': 3, 'verified': 37} |
| Citation accuracy (answerable) | 1.0 |
| Fact coverage (answerable) | 1.0 |
| Faithfulness (non-refusals) | 1.0 |
| Refusal accuracy (unanswerable) | 1.0 |
| False refusal rate (answerable) | 0.0 |
| Mean answer latency | 7981.29 ms |
| Mean model latency | 7837.8225 ms |

## Per-question answers

| ID | Status | Citation correct | Fact coverage | Answer |
|---|---|---|---|---|
| q01 | verified | True | 1.0 | The 24-hour rainfall depth at Tistung was recorded as 540 mm in July 1970 [1].  [1] Flood_Damage_East_Rapti_1970.pdf, p. 1: "The 24-hour rainfall depth of 540 m |
| q02 | verified | True | 1.0 | Of the 139 households surveyed in the lower catchment, 71 were growers [1]. [1] Flood_Damage_East_Rapti_1970.pdf, p. 1: "Of the 139 households surveyed in the l |
| q03 | verified | True | 1.0 | Flood damage in the East-Rapti basin was estimated at 12,000 rupees [1].  [1] Flood_Damage_East_Rapti_1970.pdf, p. 1: "Flood damage was estimated at 12,000 rupe |
| q04 | verified | True | 1.0 | The district office dispatched 2,400 blankets to eleven village councils during the 1970 relief effort [3].  [1] Flood_Damage_East_Rapti_1970.pdf, p. 3: "Relief |
| q05 | verified | True | 1.0 | The 24-hour rainfall depth at Gaindakot reached 310 mm in August 1988 [1].  [1] Flood_Damage_East_Rapti_1970.pdf, p. 2: "The 24-hour rainfall depth at Gaindakot |
| q06 | verified | True | 1.0 | Average rice yields rose from 3.2 tonnes per hectare in 1990 to 4.7 tonnes per hectare in 2010 [1].  [1] Rice_Yields_Chitwan_Survey.pdf, p. 1: "Average rice yie |
| q07 | verified | True | 1.0 | Fertiliser subsidies reached 62 percent of smallholders by the end of the period [1]. Rice in the Terai had subsidies covering 41 percent of farmers [2]. The ir |
| q08 | verified | True | 1.0 | The recommended nitrogen application varied by region and variety. For rainfed plots using the Sarju-52 variety, 90 kg per hectare was advised [1]. In contrast, |
| q09 | verified | True | 1.0 | The Chitwan irrigation canal serves 1,850 hectares of farmland [1].  [1] Rice_Yields_Chitwan_Survey.pdf, p. 3: "It runs 14 km and serves 1,850 hectares of farml |
| q10 | verified | True | 1.0 | The Rolwaling Glacier retreated 0.8 km between 1975 and 2010 [1].  [1] Rolwaling_Glacier_Retreat.pdf, p. 1: "Retreat of the Rolwaling Glacier. The glacier termi |
| q11 | verified | True | 1.0 | Tsho Rolpa holds an estimated 76 million cubic metres of water [1].  [1] Rolwaling_Glacier_Retreat.pdf, p. 2: "It holds an estimated 76 million cubic metres of  |
| q12 | verified | True | 1.0 | The highest automatic weather station sits at an elevation of 4,850 metres [1].  [1] Rolwaling_Glacier_Retreat.pdf, p. 3: "The highest sits at 4,850 metres." |
| q13 | verified | True | 1.0 | Daily demand reached 320 million litres [1].  [1] Kathmandu_Valley_Water_Supply.pdf, p. 1: "Daily demand reached 320 million litres while supply averaged 150 mi |
| q14 | verified | True | 1.0 | The Melamchi pipeline is 26 km long [1].  [1] Kathmandu_Valley_Water_Supply.pdf, p. 2: "The Melamchi pipeline is 26 km long." |
| q15 | verified | True | 1.0 | Satellites detected 3,100 fires in 2016 [1].  [1] Forest_Fires_Middle_Hills.pdf, p. 1: "Satellites detected 3,100 fires in 2016." |
| q16 | verified | True | 1.0 | The early warning system operates 45 observation towers [1]. [1] Forest_Fires_Middle_Hills.pdf, p. 3: "An early warning system now operates 45 observation tower |
| q17 | verified | True | 1.0 | The total installed hydropower capacity reached 1,200 megawatts [1]. In the western region specifically, the installed capacity was 480 megawatts [2]. These fig |
| q18 | verified | True | 1.0 | The Upper Trishuli plant was commissioned in 2023 [1].  [1] Hydropower_Generation_Review.pdf, p. 2: "Its headrace tunnel is 8.4 km long and the plant was commis |
| q19 | not_found | — | — | Not found in the indexed documents. |
| q20 | not_found | — | — | Not found in the indexed documents. |
| q21 | not_found | — | — | Not found in the indexed documents. |
| q22 | verified | True | 1.0 | The 24-hour rainfall depth at Chatara reached 280 mm in August 2008 [1].  [1] Koshi_Flood_2008_Assessment.pdf, p. 1: "The 24-hour rainfall depth at Chatara reac |
| q23 | verified | True | 1.0 | The 2008 Koshi flood displaced 6,800 households in Sunsari district [1].  [1] Koshi_Flood_2008_Assessment.pdf, p. 1: "The embankment breach displaced 6,800 hous |
| q24 | verified | True | 1.0 | Officials distributed 5,300 blankets after the Koshi flood [2]. Relief distribution in 1970 was slow, with only 2,400 blankets dispatched to eleven village coun |
| q25 | verified | True | 1.0 | Damage to crops was estimated at 84 million rupees [3].  [3] Koshi_Flood_2008_Assessment.pdf, p. 3: "Damage to crops was estimated at 84 million rupees." |
| q26 | verified | True | 1.0 | The average rice yield in the Terai reached 3.9 tonnes per hectare in 2015 [1]. [1] Rice_Yields_Terai_2015.pdf, p. 1: "Rice in the Terai. Average yields reached |
| q27 | verified | True | 1.0 | The variety Sarju-52 was recommended for rainfed plots with a nitrogen application of 90 kg per hectare [1]. [1] Rice_Yields_Terai_2015.pdf, p. 2: "The variety  |
| q28 | verified | True | 1.0 | A tube-well programme installed 640 pumps across 12,000 hectares at a cost of 210 million rupees [1].  [1] Rice_Yields_Terai_2015.pdf, p. 3: "A tube-well progra |
| q29 | verified | True | 1.0 | The Khumbu glacier terminus retreated 0.6 km between 1980 and 2010 [1].  [1] Khumbu_Glacier_Thinning.pdf, p. 1: "The terminus retreated 0.6 km between 1980 and  |
| q30 | verified | True | 1.0 | Imja lake holds 62 million cubic metres of water [1].  [1] Khumbu_Glacier_Thinning.pdf, p. 2: "Imja lake holds 62 million cubic metres of water." |
| q31 | verified | True | 1.0 | A gate was completed in 2016 to lower the level by 3.4 metres [1].  [1] Khumbu_Glacier_Thinning.pdf, p. 2: "Imja lake holds 62 million cubic metres of water. A  |
| q32 | verified | True | 1.0 | The daily water demand in Pokhara is 48 million litres [1].  [1] Pokhara_Water_Supply.pdf, p. 1: "Daily demand is 48 million litres against a supply of 31 milli |
| q33 | verified | True | 1.0 | The Mardi pipeline is 11 km long [1].  [1] Pokhara_Water_Supply.pdf, p. 2: "The Mardi pipeline is 11 km long with a design capacity of 26 million litres per day |
| q34 | verified | True | 1.0 | Non-revenue water in Pokhara is 33 percent [2].  [2] Pokhara_Water_Supply.pdf, p. 3: "Non-revenue water is 33 percent." |
| q35 | verified | True | 1.0 | Satellites detected 1,450 fires in 2017 [1].  [1] Forest_Fires_Terai.pdf, p. 1: "Fires in the Terai. Satellites detected 1,450 fires in 2017." |
| q36 | verified | True | 1.0 | Satellites detected 1,450 fires in 2017 that burned an area of 0.9 million hectares [1]. [1] Forest_Fires_Terai.pdf, p. 1: "Burned area reached 0.9 million hect |
| q37 | verified | True | 1.0 | The Terai fire system uses 18 watch towers [1].  [1] Forest_Fires_Terai.pdf, p. 3: "The Terai system uses 18 watch towers in 7 districts with a response time of |
| q38 | verified | True | 1.0 | Installed capacity in the west reached 480 megawatts across 17 plants [1]. Run-of-river plants account for 76 percent of this capacity [1]. Annual generation is |
| q39 | verified | True | 1.0 | The Bheri plant has a capacity of 78 megawatts [2].  [2] Western_Hydropower_Review.pdf, p. 2: "The Bheri plant has 78 megawatts." |
| q40 | verified | True | 1.0 | The Bheri plant was commissioned in 2019 [2].  [2] Western_Hydropower_Review.pdf, p. 2: "The Bheri plant has 78 megawatts. Its tunnel runs 5.2 km and commission |

## Method

- A retrieved passage is relevant when it comes from the gold document and its page
  range contains a gold page. Chunks can span pages, which is why the range is used.
- Citation accuracy counts a citation only when document, page and exact quotation all
  verified against the stored page text.
- Fact coverage is string containment after lower-casing and whitespace normalisation,
  not an LLM judgement.
- Faithfulness is the share of non-refusal answers whose citations all verified.
- Latency is wall-clock inside this process, on the machine named above; it is not a
  production benchmark.
