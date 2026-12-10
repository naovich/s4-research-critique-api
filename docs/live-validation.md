# Validation réelle de S4 (AT-236)

Le banc `scripts/validate-live.mjs` appelle les routes HTTP de production en
mode `llm` : vraie recherche web Tavily et vrai modèle. Aucun retour fournisseur
n'est simulé. Le script ne lit ni n'affiche les clés : le serveur utilise sa
propre configuration. Les appels consomment des crédits Tavily (environ 6) et
des jetons LLM.

## Reproduire

```sh
npm ci && npm run build
# .env : TAVILY_API_KEY, DEEPSEEK_API_KEY, LLM_PROVIDER=deepseek, LLM_MODEL=deepseek-flash
HOST=127.0.0.1 PORT=4334 npm start

# autre terminal
npm run validate:live
```

`S4_ORIGIN` change le port ; seul le loopback est accepté. Le code de sortie
vaut 1 si un cas échoue.

## Cas couverts

| Cas                             | Route                 | Ce qui est vérifié                                                                         |
| ------------------------------- | --------------------- | ------------------------------------------------------------------------------------------ |
| `search-fr-dated`               | `/research/search`    | Sources avec URL, indice de fiabilité dans ]0, 1[, `dateKnown` cohérent.                   |
| `search-allowed-domain`         | `/research/search`    | `allowedDomains` respecté.                                                                 |
| `critique-outdated-html`        | `/critique/analyze`   | Mise en page par tableaux et balise `font` signalées, avec preuves et sources.             |
| `critique-contradiction-health` | `/critique/analyze`   | « Les antibiotiques guérissent la grippe » est contredit.                                  |
| `critique-correct-statement`    | `/critique/analyze`   | Une affirmation juste n'est pas contredite avec une confiance ≥ 0,7.                       |
| `propose-with-known-context`    | `/enrichment/propose` | Chaque proposition a une raison et des sources ; `relatedKnownIds` limité aux ids fournis. |

## Résultat du 10 décembre 2026

DeepSeek `deepseek-flash` (V4.1 Flash, réflexion désactivée), Tavily `basic`.
**6 cas sur 6 passent.**

- Recherche : 0,7 à 1,1 s. Le filtre de domaine est respecté.
- Critique : 4 à 10 s. La mise en page par tableaux et la balise `font` sont
  classées `outdated_practice` (confiance 0,5 à 0,55), avec MDN et web.dev en
  preuve. La phrase sur les antibiotiques est une `contradiction` à 0,9.
  L'ébullition de l'eau reçoit seulement une `nuance` (0,6) : la température
  dépend de la pression, ce que le texte précise déjà.
- Proposition : 6 s, six propositions `deepen` reliées à l'élément connu.

Un premier essai manuel sur le même texte HTML, avec en plus la phrase « le CSS
sert surtout à changer les couleurs », a donné trois constats : deux `replace`
et une `nuance`.

## Limites observées

- `language: fr` ne fait que favoriser le français : Tavily renvoie encore des
  pages en anglais, et parfois une page MDN dans une autre langue quand aucune
  langue n'est demandée.
- Beaucoup de pages n'ont pas de date (jusqu'à 6 sur 6 dans un cas). Elles
  restent utilisables, signalées par `dateKnown: false`.
- Le titre fourni par le moteur est parfois pauvre (« Medium »).
- La pertinence Tavily d'une bonne source peut être basse (0,35) : le seuil
  hors sujet est fixé à 0,3.
- Les résultats web changent d'un jour à l'autre : le banc vérifie des
  propriétés, pas un texte exact.
