import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

for (const file of ['source/template.html', 'index.html']) {
  test(`${file}: every language defines the full translation set`, () => {
    const html = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const start = html.indexOf('const T={');
    const end = html.indexOf('const C=', start);
    assert.ok(start >= 0 && end > start, 'translation initialization found');
    const document = {
      querySelectorAll(selector) {
        const key = selector === '[data-i]' ? 'i' : 'ph';
        return Array.from(html.slice(0, start).matchAll(
          new RegExp('<([\\w-]+)\\b([^<>]*\\bdata-' + key + '="([^"]+)"[^<>]*)>([^<]*)', 'g')
        ), ([, , attrs, value, label]) => ({
          dataset: { [key]: value },
          hasAttribute: name => attrs.includes(name),
          textContent: label,
          innerHTML: label,
          placeholder: attrs.match(/placeholder="([^"]*)"/)?.[1]
        }));
      }
    };
    const translations = runInNewContext(html.slice(start, end) + '\nT;', { document });
    const keys = new Set(['send_tg', 'send_api', ...Object.keys(translations.uz), ...Object.keys(translations.en)]);
    for (const [lang, dictionary] of Object.entries(translations)) {
      const missing = [...keys].filter(key => !Object.hasOwn(dictionary, key));
      assert.deepEqual(missing, [], `${lang} missing translations`);
    }
    assert.equal(translations.ru.send_tg, 'Отправить заявку в Telegram');
    assert.equal(translations.ru.send_api, 'Отправить заявку');
  });
}
