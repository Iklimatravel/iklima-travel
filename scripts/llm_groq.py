"""Groq (OpenAI-совместимый API) как второй бесплатный провайдер для автозаполнения.

Используется, когда GEMINI недоступен (квота/404/429). Ключ: секрет GROQ_API_KEY.
Модель по умолчанию — openai/gpt-oss-120b (из консоли Groq). Список моделей
и лимиты проверять в консоли Groq: они меняются.
"""
import json
import os
import re
import time

import requests

GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions'
GROQ_KEY = os.environ.get('GROQ_API_KEY', '').strip()
GROQ_MODEL = os.environ.get('GROQ_MODEL', 'openai/gpt-oss-120b').strip()
GROQ_PAUSE = float(os.environ.get('GROQ_PAUSE', '3'))  # секунд между вызовами (RPM 30)

_last_call = [0.0]


class GroqError(RuntimeError):
    pass


class GroqQuotaExhausted(GroqError):
    """Дневной лимит токенов/запросов исчерпан — дальше не звать до следующего дня."""


def _throttle():
    wait = GROQ_PAUSE - (time.time() - _last_call[0])
    if wait > 0:
        time.sleep(wait)
    _last_call[0] = time.time()


def _extract_json(text):
    text = text.strip()
    text = re.sub(r'^```(?:json)?\s*|\s*```$', '', text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        m = re.search(r'[\[{].*[\]}]', text, re.S)
        if m:
            return json.loads(m.group(0))
        raise


def groq(prompt, *, json_out=False, temperature=0.3, max_tokens=2048, session=None):
    """Один текстовый запрос к Groq. Возвращает строку (или dict/list при json_out)."""
    if not GROQ_KEY:
        raise GroqError('GROQ_API_KEY не задан')
    body = {
        'model': GROQ_MODEL,
        'messages': [{'role': 'user', 'content': prompt}],
        'temperature': temperature,
        'max_tokens': max_tokens,
    }
    if json_out:
        body['response_format'] = {'type': 'json_object'}
    post = session.post if session else requests.post
    _throttle()
    r = post(GROQ_URL, headers={'Authorization': f'Bearer {GROQ_KEY}'}, json=body, timeout=120)
    if r.status_code == 429:
        # 429 может быть и минутным (RPM), и дневным (RPD/TPD) — различаем по тексту.
        text = r.text.lower()
        if 'per day' in text or 'tpd' in text or 'rpd' in text:
            raise GroqQuotaExhausted(r.text[:300])
        time.sleep(20)
        raise GroqError('Groq 429 (минутный лимит), повторить позже')
    if r.status_code >= 400:
        raise GroqError(f'Groq HTTP {r.status_code}: {r.text[:300]}')
    content = r.json()['choices'][0]['message']['content'] or ''
    return _extract_json(content) if json_out else content.strip()
