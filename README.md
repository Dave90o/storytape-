# storytape.it

Sito di Storytape, pubblicato con GitHub Pages sul dominio `storytape.it` (file `CNAME`).

- `index.html` — home
- `privacy/index.html` — informativa sulla privacy e lista dei contenuti ritirati
- `ritirati/` — rimanda a `privacy/#ritirati`
- `articoli/` e `_posts/` — gli articoli (vedi `SCRIVERE-UN-ARTICOLO.md`)
- `_config.yml`, `_layouts/` — impostazioni di GitHub Pages (Jekyll), feed RSS in `/feed.xml`, sitemap automatica

## Le fonti («Da dove arrivano i libri»)

L'elenco sta solo in `privacy/index.html`, tra i commenti `fonti:inizio` e `fonti:fine`: una riga `<li><b>Nome</b> · <span>sottotitolo</span></li>` per fonte. La home lo legge da lì.

## Lista dei contenuti ritirati

La lista sta in `privacy/index.html`, in due punti da tenere uguali:
1. l'elenco leggibile tra `<!-- ritirati:inizio -->` e `<!-- ritirati:fine -->`;
2. lo script `<script type="application/json" id="st-ritirati">`, che è quello che legge l'app.

Aggiorna anche la data in `<span id="rit-data">` e il campo `"aggiornato"`.

## Netlify (per le versioni dell'app fino alla 2.9)

Le versioni già installate leggono la lista da `https://storytape-privacy.netlify.app`.
Se colleghi quel sito Netlify a questo repository, imposta **Publish directory: `privacy`**,
così la radice del sito Netlify resta la pagina con lo script `st-ritirati`.
