#!/usr/bin/env python3
# Feed başlık harf düzeni sözlüğünü (data/feed-title-words.json) yeniden üretir; lib/feed-title.js kullanır.
# Girdi: sitenin Merchant feed'i (curl https://pesinkaca.com/feed/google.xml) ve isteğe bağlı batiteknoloji Google Merchant listesi.
# Karışık harfli başlıklardan ve açıklamalardan I/ı/i içeren kelimelerin küçük yazımı öğrenilir (en az 3 geçiş, %70 baskın yazım).
# Baştaki "I" belirsizdir (Intel / Işık): Türkçe harf yoksa o yazımdan öğrenilmez.
# Kullanım: python3 scripts/feed-title-words.py feed.xml [bati.xml] > data/feed-title-words.json
import collections
import html
import json
import re
import sys

WORD = re.compile(r"[A-Za-zÇĞİÖŞÜçğıöşüâîû]+")
low = collections.defaultdict(collections.Counter)


def up(w):
    return w.replace('i', 'İ').replace('ı', 'I').upper()


def learn(text):
    for w in WORD.findall(text):
        if len(w) < 2 or w.isupper():
            continue
        if not (w.islower() or (w[0].isupper() and w[1:].islower())):
            continue
        if w[0] == 'I':
            if not re.search('[çğöşü]', w[1:]):
                continue
            lw = 'ı' + w[1:]
        elif w[0] == 'İ':
            lw = 'i' + w[1:]
        else:
            lw = w[0].lower() + w[1:]
        if 'i' in lw or 'ı' in lw:
            low[up(lw).replace('İ', 'I')][lw] += 1


def main(paths):
    feed = open(paths[0], encoding='utf8').read()
    for it in feed.split('<item>')[1:]:
        t = html.unescape((re.search(r'<g:title>([^<]*)', it) or [None, ''])[1])
        d = html.unescape((re.search(r'<g:description>([^<]*)', it) or [None, ''])[1])
        if any(c.islower() for c in t if c.isalpha()):
            learn(t)
        learn(d)
    for p in paths[1:]:
        for t in re.findall(r'<g:title>([^<]*)', open(p, encoding='utf8').read()):
            t = html.unescape(t)
            if any(c.islower() for c in t):
                learn(t)
    words = []
    for c in low.values():
        (w, n), = c.most_common(1)
        tot = sum(c.values())
        if tot >= 3 and n / tot >= 0.7:
            words.append(w)
    note = ('Feed başlık harf düzeni sözlüğü (lib/feed-title.js): sitedeki karışık harfli başlık ve açıklamalardan çıkarılan, '
            'I/ı/i içeren kelimelerin doğru küçük yazımı. scripts/feed-title-words.py ile yeniden üretilir; elle düzeltme '
            'lib/feed-title.js TR_FIX içinde.')
    json.dump({'note': note, 'words': ' '.join(sorted(set(words)))}, sys.stdout, ensure_ascii=False)


if __name__ == '__main__':
    main(sys.argv[1:])
