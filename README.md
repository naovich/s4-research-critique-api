# S4 — Research & Critique API

API OpenAPI-first qui cherche des sources externes, les qualifie et critique ou
classe ce qu'elles apportent. S4 est un module générique : il ne connaît pas
Knowledge, ne stocke rien et ne prend aucune décision utilisateur. Il
**propose** ; l'application consommatrice valide, intègre, masque ou rejette.

Backlog PO : `PO/modules/s4-research-critique-api/backlog.md` dans le dépôt
`naovich/knowledge`.

```bash
npm install
npm run validate
npm run dev
```

L'API écoute par défaut sur `http://127.0.0.1:4334`.

## Routes

| Route                         | Rôle                                                                                                                   | Backlog |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------- |
| `POST /v1/research/search`    | Recherche ciblée ; une trouvaille par source qualifiée.                                                                | S4-E1   |
| `POST /v1/critique/analyze`   | Obsolescence, pratique ancienne, contradiction ou nuance dans un passage, avec comparaison ancienne/nouvelle approche. | S4-E2   |
| `POST /v1/enrichment/propose` | Classement des trouvailles : `add`, `ignore`, `already_known`, `replace`, `annotate`, `deepen`.                        | S4-E3   |
| `GET /v1/health`              | Modes disponibles et présence d'une clé de recherche.                                                                  |         |
| `GET/PUT /v1/runtime/llm`     | Fournisseur et modèle LLM actifs, modifiables sans redémarrage (mêmes règles que S2, clés jamais renvoyées).           |         |

Le contrat complet est dans `openapi/api.openapi.yaml`.

Chaque requête porte une cible (`target.text` et/ou `target.topic`), une
intention (`deepen`, `check_freshness`, `find_updates`,
`detect_contradictions`) et des filtres facultatifs (`after`, `language`,
`allowedDomains`, `deniedDomains`, `maxResults`). Le contexte facultatif
précise le domaine, sa volatilité (`fast`, `normal`, `slow`) et la date de
référence.

## Qualification des sources

Chaque source porte :

- `sourceType` : `official`, `documentation`, `article`, `forum`, `video` ou
  `other`, déduit de l'URL (S4 ne lit pas la page) ;
- `reliabilityHint` : indice entre 0,05 et 0,95, jamais une vérité. Il part du
  type (officiel 0,85, documentation 0,8, article 0,6, autre 0,5, vidéo 0,45,
  forum 0,35) et baisse sans date ou en HTTP ;
- `publishedAt`, `dateKnown` et `freshnessHint` : la fraîcheur vaut 1 pour une
  source du jour et diminue de moitié tous les 180, 365 ou 1 095 jours selon la
  volatilité du domaine. Une source sans date reste utilisable,
  avec `dateKnown: false` et `freshnessHint: null` ;
- `relevance` : pertinence estimée par le moteur de recherche.

Les résultats hors sujet (pertinence < 0,3), hors des filtres de domaine (S4
les applique lui-même, même si le moteur les ignore) ou datés avant
`filters.after` sont écartés. Chaque exclusion est comptée dans `limits`.

## Garde-fous de la critique et du classement

Le modèle reçoit le passage, les éléments connus et les sources comme des
données, jamais comme des instructions. S4 vérifie ensuite sa réponse :

- un constat de critique doit citer un passage présent mot pour mot dans le
  texte (casse et espaces mis à part) et au moins une source consultée ;
- une proposition doit citer au moins une source consultée ;
  `relatedKnownIds` ne garde que des identifiants fournis ;
  `already_known` et `replace` exigent un élément connu ou un `target.text` ;
- `lowConfidence` signale une confiance inférieure à 0,5.

Les constats qui ne respectent pas ces règles sont écartés et comptés dans
`limits`. Une réponse JSON invalide déclenche une seule demande de correction,
puis `502 LLM_OUTPUT_INVALID`.

## Modes et configuration

Le mode `mock` (défaut) répond hors ligne avec des données déterministes qui
couvrent tous les types de source, une source sans date et un résultat hors
sujet. Le mode réel se choisit avec `X-Execution-Mode: llm` : recherche web
[Tavily](https://tavily.com) (`TAVILY_API_KEY`) et fournisseur LLM configuré
(`LLM_PROVIDER`, `LLM_MODEL`, clé du fournisseur). Copier `.env.example` en
`.env`. Pour Knowledge, la configuration de référence est
`LLM_PROVIDER=deepseek` et `LLM_MODEL=deepseek-flash`.

Sans clé de recherche, le mode `llm` répond `503 SEARCH_PROVIDER_NOT_CONFIGURED`.
Sans clé pour le fournisseur LLM actif, la critique et le classement répondent
`503 LLM_PROVIDER_NOT_CONFIGURED` ; la recherche seule, qui n'appelle pas le
modèle, reste possible. Ces refus arrivent avant tout appel externe. Une panne
du moteur répond `502 SEARCH_FAILED`, une panne du modèle
`502 LLM_ANALYSIS_FAILED`.

Une recherche Tavily `basic` coûte un crédit. Le palier gratuit donne 1 000
crédits par mois.

Les journaux JSON (`LOG_LEVEL=info`) tracent l'opération, l'intention, le mode,
le nombre de constats et la durée, sans écrire les passages, les éléments
connus ni les clés.

## Intégration continue

Node 24 et npm (`package-lock.json`). La CI GitHub (`.github/workflows/ci.yml`)
tourne sur chaque PR et sur les pushes vers `develop` et `main` : lint, format,
types, tests avec couverture (seuil 80 %), build et `npm audit --audit-level=high`.
Elle ne reçoit aucune clé : les tests n'appellent ni Tavily ni un fournisseur
LLM. Les hooks Husky reproduisent ces contrôles en local (`pre-commit` :
lint-staged et types ; `pre-push` : `validate`, build et audit non bloquant).
Dependabot propose les mises à jour vers `develop`.

Branches : `main` (stable), `develop` (intégration). Les PR visent `develop`.

Validation réelle avec Tavily et DeepSeek : `npm run validate:live`, voir
`docs/live-validation.md`.
