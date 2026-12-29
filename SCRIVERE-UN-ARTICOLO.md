# Come scrivere un articolo

Gli articoli stanno nella cartella `_posts`. Ogni articolo è un file di testo.

## Dal sito di GitHub (anche dal telefono)

1. Apri il repository `storytape` e la cartella `_posts`.
2. Premi **Add file → Create new file**.
3. Dai al file un nome così: `AAAA-MM-GG-titolo-breve.md`
   per esempio `2026-12-20-arriva-l-accademia.md`.
   La data è quella di pubblicazione, il titolo breve diventa l'indirizzo:
   `storytape.it/articoli/arriva-l-accademia/`. Solo minuscole, numeri e trattini.
4. Incolla questo modello e scrivi sotto le righe con i trattini:

```
---
title: "Il titolo dell'articolo"
description: "Una o due frasi: compaiono nell'elenco, sotto il titolo e quando condividi il link."
tipo: novità
---

Il testo dell'articolo. Un paragrafo per ogni blocco, con una riga vuota in mezzo.

## Un sottotitolo

- un elenco
- puntato

**grassetto**, *corsivo*, [un link](https://esempio.it)

> Una citazione
```

5. Premi **Commit changes**. Dopo un paio di minuti l'articolo è online
   e compare in home, nell'elenco degli articoli e nel feed RSS.

## Le due cose da ricordare

- `tipo:` è `novità` (rilasci, collaborazioni), `divulgazione` (concetti, storie vere) oppure `fantasia` (storie inventate, come la rubrica «Mixtape»).
- Per un'immagine: caricala nella cartella `img/articoli/` e scrivi
  `![descrizione dell'immagine](/img/articoli/nome-file.webp)`.
  Se vuoi che sia anche l'anteprima quando condividi il link, aggiungi in cima
  `immagine: /img/articoli/nome-file.webp`.

## Per togliere o correggere un articolo

Apri il file in `_posts`, premi la matita per modificarlo oppure i tre puntini → **Delete file**.
