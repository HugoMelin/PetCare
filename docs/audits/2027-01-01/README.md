# Audit des dépendances PetCare — 01/01/2027

## Périmètre et référence

Dépôt local PetCare, commit de départ `9ec58f93f53e93c428101af96ce36c6d8337d2e1`, état initial propre. Travail depuis la racine contenant `package.json`, `package-lock.json`, `nuxt.config.ts` et `.github/workflows/ci-cd.yml`. Aucun workspace npm ni sous-projet JavaScript suivi identifié.

Le gestionnaire confirmé est **npm** : lockfile suivi, scripts et CI npm, artefact CI incluant le lockfile, Dockerfile utilisant npm. Aucun lockfile pnpm/yarn/bun suivi. Le verrouillage de référence est **`package-lock.json`, lockfileVersion 3**, déjà présent : aucune régénération nécessaire. Les déclarations `dependencies` et `devDependencies` du manifeste correspondent à celles du lockfile. Son empreinte est conservée dans [lockfile-sha256.txt](lockfile-sha256.txt).

Environnement de validation : **Node.js v24.22.1, npm 11.21.3**, macOS arm64. La version historique ayant créé le lockfile n'est pas déductible de son format. `packageManager: npm@11.21.3` formalise désormais la version validée ; la CI installe cette version explicitement puis utilise `npm ci` (auparavant `npm install`). Le README est aligné sur npm. Le test communications existant est ajouté à la CI.

**Nuxt déclaré `^4.2.1`, résolu `4.7.1`**. Cela décrit le dépôt contrôlé, sans présumer la version déployée. Toutes les dépendances directes déclarées/résolues sont consignées dans [direct-dependencies.json](direct-dependencies.json). Le lockfile donne les chemins, versions, URLs et intégrités des dépendances transitives.

## Méthode et résultats

Commandes depuis la racine :

```bash
node --version
npm --version
npm ci --no-audit
npm audit --json
npm ls ws glob minimatch @isaacs/nonrecursive-glob-match --all --package-lock-only
npx --no-install prisma generate
node --test tests/*.test.mjs
npm run lint
npm run format
npm run build
```

La première tentative d'audit a échoué sur la résolution DNS dans le sandbox ; une nouvelle exécution avec accès réseau a abouti. `npm audit` retourne **1** car il détecte des vulnérabilités, pas à cause d'une erreur de collecte. Capture complète : [npm-audit.json](npm-audit.json). Synthèse par avis et versions : [advisories.md](advisories.md).

**22 entrées de paquets affectés : 5 high, 14 moderate, 3 low, 0 critical**. Ce sont des entrées npm incluant les paquets parents affectés par transitivité, pas 22 vulnérabilités indépendantes ni 22 failles distantes démontrées. Les paquets portant directement des avis sont `effect`, `glob`, `koa`, `minimatch`, `mysql2`, `tar`. Les chaînes parentes comprennent notamment Prisma, Nuxt/Nitro, PWA/Workbox et le visualiseur Tailwind.

« Confirmé » ci-dessous signifie **présence d'une version dans une plage publiée**. L'exploitation de PetCare n'a pas été démontrée. La classification npm prod/dev dépend des sections du manifeste : des outils de build sont dans `dependencies`, donc `npm audit --omit=dev` ne constitue pas un audit de l'artefact réellement déployé.

## Paquets ciblés et avis officiels

Arbre des introductions transitives : [target-dependency-tree.txt](target-dependency-tree.txt). Les quatre paquets ciblés ne sont pas des dépendances directes.

| Paquet                            | Versions résolues dans le lockfile | Conclusion                                                                                                          |
| --------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `ws`                              | absent                             | Avis ws non applicables à cet inventaire npm ; aucune version à attribuer au serveur déployé.                       |
| `glob`                            | 7.2.3, 11.1.0, 14.0.9              | 11.1.0 et 14.0.9 concernés par des avis ; 7.2.3 hors des plages des trois avis détaillés ci-dessous, mais déprécié. |
| `minimatch`                       | 3.1.5, 5.1.9, 10.2.6, 11.0.31      | 10.2.6 concerné par deux avis ; les autres versions hors des plages de ces deux avis.                               |
| `@isaacs/nonrecursive-glob-match` | 1.1.14                             | Hors plage de GHSA-69rp-mmxg-f33g, corrigé en 1.1.11.                                                               |

### Vulnérabilités confirmées dans l'inventaire

- **glob 11.1.0** via `@vite-pwa/nuxt → vite-plugin-pwa → workbox-build` : [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), annulation AbortSignal incomplète. Plages officielles `>=9.0.0 <13.0.7` et `>=14.0.0 <=14.0.1`, corrections 13.0.7 / 14.0.2. **14.0.9 et 7.2.3 non concernés par cet avis**. L'exposition nécessite un parcours non fiable dont l'annulation sert de limite de ressources.
- **glob 11.1.0 et 14.0.9** (ce dernier via `nuxt → @nuxt/nitro-server → nitropack → @vercel/nft`) : [GHSA-ph72-6qx5-m2gq](https://github.com/advisories/GHSA-ph72-6qx5-m2gq), plage `>=10.4.0 <=15.0.4`, correction 15.0.5. Le problème suppose `includeChildMatches:false` et des noms de répertoires influençables.
- **Ces deux mêmes versions glob** : [GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3), plage `>=9.2.0 <15.0.14`, correction 15.0.14. Contournement des exclusions utilisant `childrenIgnored()` ; exposition conditionnée aux options et motifs utilisés.
- **minimatch 10.2.6**, partagé notamment par Workbox, `eslint-plugin-import-x` et `readdir-glob` : [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), plage `>=7.0.0 <11.0.1`, correction 11.0.1. Amplification de motifs avec `optimizationLevel >= 2`, nécessitant des motifs non fiables.
- **minimatch 10.2.6** : [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4), plage `>=7.4.0 <=11.0.7`, correction 11.0.8. Contrat d'échappement incorrect ; l'impact dépend de l'usage de `escape()` dans une règle de filtrage.

Ces chemins relèvent principalement de l'outillage de build/lint. La recherche d'imports directs `glob`/`minimatch` dans `app`, `server`, `shared`, les tests et la configuration Nuxt n'en a pas trouvé. Cela ne démontre pas l'absence d'appels indirects ni la non-exploitabilité de l'artefact. Aucun flux HTTP → glob vulnérable n'a été établi pendant ce diagnostic.

### Avis non applicables aux versions inventoriées

- [GHSA-69rp-mmxg-f33g / CVE-2026-162208](https://github.com/advisories/GHSA-69rp-mmxg-f33g) : les plages structurées officielles sont `@isaacs/nonrecursive-glob-match >=1.0.1 <=1.1.10` (correction 1.1.11) et `minimatch >=11.0.0 <=11.0.22` (correction 11.0.23). Les versions 1.1.14 et 11.0.31 du dépôt sont hors plage. Le texte narratif conserve une ancienne incertitude sur le correctif ; la conclusion s'appuie sur les champs de versions actualisés.
- [GHSA-hqmv-qgp3-jx75](https://github.com/advisories/GHSA-hqmv-qgp3-jx75), cache minimatch : plage `>=11.0.3 <=11.0.7`, correction 11.0.8 ; aucune version correspondante.
- [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw), compilation quadratique minimatch : plage `>=11.0.0 <=11.0.6`, correction 11.0.7 ; aucune version correspondante.
- Les avis ws du 30–31 décembre [CVE-2026-162250](https://github.com/advisories/GHSA-8862-65x6-997w), [CVE-2026-162251](https://github.com/advisories/GHSA-25qv-j4h4-x525), [CVE-2026-162252](https://github.com/advisories/GHSA-w7p6-25gg-jppr), [CVE-2026-162253](https://github.com/advisories/GHSA-rx28-c24h-x234) ne s'appliquent pas au graphe verrouillé, où `ws` est absent. Cette conclusion ne couvre pas une copie embarquée par un outil ou un autre service.

## Reproductibilité et limites Docker

`npm ci --no-audit` a installé 1268 paquets, exécuté `nuxt prepare` et terminé avec code 0 **sans modifier le lockfile**. Le contrôle inclut donc une véritable installation propre, pas seulement la lecture du JSON. La CI verrouille désormais les dépendances du projet et la version de npm. `packageManager` seul ne contraint pas tous les clients npm ; l'étape CI explicite assure la version utilisée.

Le Dockerfile copie un `.output` préconstruit puis exécute `npm init -y` et `npm install --save-exact sharp@<version extraite de .output>`. La version de Sharp est exacte mais ses transitives sont résolues de nouveau, sans lockfile suivi pour cette installation séparée. Le tag `node:24-alpine`, Node 24 en CI et les tags Actions restent mobiles. **La reproductibilité complète de l'image Docker n'est donc pas acquise.**

Le build local est darwin-arm64 et Nuxt Image avertit de l'inclusion de binaires Sharp pour cette plateforme. Il ne valide pas l'image Linux ni l'architecture du VPS. Aucune image déployée, version de production ou configuration VPS externe au dépôt n'a été inspectée. Les avis des paquets npm ne couvrent pas les images MySQL, Adminer, Caddy ou MailHog. Les deux liens Notion fournis sont des vues de bases liées au ticket, pas des preuves d'une version installée.

## Corrections à traiter séparément

1. Examiner `effect@3.20.0` via Prisma, `mysql2@3.24.4` via Prisma et ses pairs Better Auth/db0, et `tar@7.5.24` via Nuxt/Nitro → @vercel/nft → @mapbox/node-pre-gyp (voir [arbre des dépendances de sévérité élevée](high-severity-dependency-tree.txt)) : les avis de sévérité élevée et leurs plages sont intégralement consignés dans `advisories.md`. Vérifier les fonctions réellement utilisées avant de conclure à une exposition applicative.
2. Mettre à niveau les parents compatibles de glob/minimatch, puis refaire audit, tests et build. Les corrections publiées appartiennent parfois à d'autres versions majeures : ne pas appliquer un override global sans validation.
3. Examiner Koa via le visualiseur Tailwind, notamment l'exposition du serveur de développement.
4. Concevoir une installation Linux de Sharp verrouillée et tester l'image sur l'architecture cible ; inventorier/auditer l'artefact final et l'image (y compris les paquets système). Figer Node/image par version/digest si une reproductibilité complète est requise.

Aucun `npm audit fix`, aucune mise à jour forcée, aucun changement de version de dépendance, aucun déploiement. Les propositions automatiques npm incluent notamment des rétrogradations de Nuxt/Tailwind et des changements majeurs : elles ne constituent pas un plan de correction validé. Le lockfile existant est déjà commité ; aucune création ni commit de lockfile supplémentaire n'est nécessaire.

## Validation finale

| Vérification                                             | Résultat                                                                                                                      |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `npm ci --no-audit`                                      | Réussite, `nuxt prepare` inclus ; lockfile inchangé                                                                           |
| `npx --no-install prisma generate`                       | Réussite                                                                                                                      |
| `node --test tests/*.test.mjs` après installation propre | 127 tests : 126 réussis, 0 échec, 1 ignoré (MySQL sans variable de port)                                                      |
| Test MySQL séparé avec `REMINDER_TEST_MYSQL_PORT`        | 7 tests réussis, 0 échec, 0 ignoré ; base jetable via la fixture Compose existante, conteneur/réseau supprimés après contrôle |
| `npm run lint`                                           | Réussite                                                                                                                      |
| `npm run format`                                         | Réussite après formatage des nouveaux rapports                                                                                |
| `npm run build`                                          | Réussite Nuxt 4.7.1, environnement macOS arm64 ; avertissement de plateforme Sharp                                            |
| `git diff --check`                                       | Réussite                                                                                                                      |

Le gestionnaire, le verrouillage, l'audit et la validation locale sont établis. La CI a été adaptée dans le dépôt ; son exécution distante et l'audit de l'image Linux/du VPS restent à vérifier. Les changements de diagnostic/CI sont laissés à relire dans le répertoire de travail, sans commit ni push. Les corrections de vulnérabilités listées plus haut constituent des travaux séparés.
