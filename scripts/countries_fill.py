"""Наполнение страниц стран через Groq (отели остаются на Gemini).

Пишет countries.json со статусом "draft". На сайт НЕ публикуется:
публикация только после проверки владельцем (см. CLAUDE.md).
Погоду по месяцам здесь не придумываем: её берём из Open-Meteo отдельным шагом (TODO: проверить эндпоинт).
"""
import json
import os
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(__file__))
from llm_groq import groq, GroqQuotaExhausted, GroqError  # noqa: E402

OUT = os.environ.get('COUNTRIES_OUT', 'countries.json')
COUNTRIES = [
    {'slug': 'egypt', 'name': 'Египет'},
    {'slug': 'uae', 'name': 'ОАЭ'},
    {'slug': 'qatar', 'name': 'Катар'},
    {'slug': 'azerbaijan', 'name': 'Азербайджан'},
    {'slug': 'georgia', 'name': 'Грузия'},
    {'slug': 'armenia', 'name': 'Армения'},
    {'slug': 'vietnam', 'name': 'Вьетнам'},
    {'slug': 'thailand', 'name': 'Таиланд'},
    {'slug': 'singapore', 'name': 'Сингапур'},
    {'slug': 'indonesia', 'name': 'Индонезия'},
    {'slug': 'malaysia', 'name': 'Малайзия'},
    {'slug': 'turkey', 'name': 'Турция'},
    {'slug': 'sri-lanka', 'name': 'Шри-Ланка'},
    {'slug': 'maldives', 'name': 'Мальдивы'},
    {'slug': 'mauritius', 'name': 'Маврикий'},
]
BATCH_1 = ['egypt', 'uae', 'turkey', 'thailand', 'vietnam', 'maldives', 'georgia', 'armenia']
BATCH_2 = ['qatar', 'azerbaijan', 'singapore', 'indonesia', 'malaysia', 'sri-lanka', 'mauritius']
FIELDS = ['season', 'best_time', 'what_to_buy', 'what_to_take', 'life_hacks', 'visa_uz']

PROMPT = """Ты пишешь справочную страницу для туристов из Узбекистана.
Страна: {name}. Ответь ТОЛЬКО JSON-объектом с ключами {fields}.
Каждое значение — короткий текст на русском (2–5 предложений или список через «;»).
Не выдумывай цифры и правила: если не уверен, напиши «уточняйте в посольстве / у туроператора».
Для visa_uz укажи, нужна ли виза гражданам Узбекистана, и что на дату проверки сверить по официальному сайту."""


def fill_one(country, call=groq):
    text = call(PROMPT.format(name=country['name'], fields=', '.join(FIELDS)), json_out=True)
    if not isinstance(text, dict):
        raise GroqError('ответ не JSON-объект')
    missing = [f for f in FIELDS if not str(text.get(f, '')).strip()]
    if missing:
        raise GroqError(f'пустые поля: {missing}')
    return {k: str(text[k]).strip() for k in FIELDS}


def main():
    data = {}
    if os.path.exists(OUT):
        with open(OUT, encoding='utf-8') as f:
            data = json.load(f)
    done = 0
    batch = os.environ.get('COUNTRY_BATCH', '1')
    slugs = {'1': BATCH_1, '2': BATCH_2, 'all': None}.get(batch, BATCH_1)
    for c in COUNTRIES:
        if slugs is not None and c['slug'] not in slugs:
            continue
        if c['slug'] in data and data[c['slug']].get('status') == 'draft':
            continue
        try:
            fields = fill_one(c)
        except GroqQuotaExhausted as e:
            print(f'Groq: дневной лимит, стоп: {e}')
            break
        except GroqError as e:
            print(f'{c["slug"]}: пропуск: {e}')
            continue
        data[c['slug']] = {
            'name': c['name'], 'status': 'draft', 'weather': None,
            'updated': datetime.now(timezone.utc).isoformat(timespec='seconds'),
            **fields,
        }
        done += 1
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print(f'готово: {done}, всего в файле: {len(data)}')


if __name__ == '__main__':
    main()
