# presence-locale — audit de présence locale, page locale, kit de fiche Google

Démo publique du livrable vendu par EX-COMPANY dans l'offre **« Visibilité locale 7 jours »**
(offre #1 : 290 € TTC de mise en place + 39 €/mois, offre `offers.id = 1` en base).

Ce n'est pas une maquette cliquable : l'outil interroge l'**API Recherche d'entreprises**
(INSEE/RNE, licence Etalab 2.0) et l'**API Adresse** (BAN), puis produit réellement :

1. un **audit noté sur 100**, 8 critères pondérés, preuve par critère, correctifs classés
   par points gagnables ;
2. une **page locale 1 page** autonome (HTML + CSS inline, mobile, balisage
   `LocalBusiness` JSON-LD re-parsé depuis le HTML produit) ;
3. un **kit de fiche Google** (description ≤ 750 caractères, catégories, 10 attributs,
   10 prestations, 10 photos nommées et décrites, 4 publications du mois, 5 requêtes à mesurer) ;
4. les **réponses aux 5 avis d'exemple**, générées à partir de la note et des mots-clés
   de chaque avis ;
5. un **garde-fou de conformité** : le drapeau `opposition_diffusion_commerciale` de l'INSEE
   bloque la prospection, il n'est jamais ignoré.

**URL publique :** https://pierreospro.github.io/ex-company-demos/presence-locale/ (HTTP 200, vérifié le 08/12/2026)
**Dépôt public (fichiers servis + CI de test) :** https://github.com/pierreospro/ex-company-demos
(branche `master`, GitHub Pages, dossier `presence-locale/`)
**Dépôt de travail (privé) :** `pierreospro/ex-company`, dossier `products/presence-locale/` — il contient
en plus les tests, les scripts de capture et ce README. Le code du produit, lui, est intégralement public
dans le dépôt de démonstration : les 6 fichiers servis *sont* le code (aucune version « cachée »).

---

## 1. Comment ça marche

```
SIREN / nom
   │
   ├─► sources.js ──► API Recherche d'entreprises (identité, NAF, adresse, effectif,
   │                  date de création, opposition au démarchage, concurrence NAF×commune)
   │                 └► API Adresse / BAN (score de géocodage = contrôle NAP)
   │
   ├─► naf.js ──────► table NAF → métier, catégories Google, services, attributs,
   │                  idées de photos, saisonnalité, seuil de densité concurrentielle
   │
   └─► engine.js ───► fonctions PURES : audit(), renderPage(), gbpKit(), replyAll()
                       (aucune I/O, aucun DOM → identiques dans le navigateur et dans les tests)
```

- **Aucun backend, aucun compte, aucune base.** C'est un site statique : 7 fichiers servis
  (107 Ko au total, mesuré le 08/12/2026), zéro dépendance npm, zéro CDN.
- **Aucune donnée envoyée à un tiers** en dehors des deux API publiques françaises
  ci-dessus, appelées depuis le navigateur du visiteur. Rien n'est journalisé côté serveur
  (il n'y a pas de serveur).
- **Repli hors ligne :** si l'API ne répond pas, `web/data/snapshot.json` sert un instantané
  **réel** capturé le 07/12/2026 sur 3 établissements de Rouen. L'interface affiche toujours
  la provenance (`API INSEE en direct` ou `instantané du …`) — elle ne masque jamais une
  donnée périmée.
- **Champs déclarés vs mesurés :** Google Business Profile n'a pas d'API publique gratuite.
  Les champs « note, nombre d'avis, photos, horaires » sont donc *déclarés* par le client
  et l'audit l'écrit critère par critère (`source : déclaré`). Les 36 points venant de
  l'INSEE (identité légale 14, pression concurrentielle 14, ancienneté 8) sont, eux, mesurés.

### Les 8 critères de l'audit (poids = 100)

| Critère | Poids | Source |
|---|---:|---|
| Identité légale et adresse vérifiables | 14 | API INSEE |
| Pression concurrentielle locale (NAF × commune) | 14 | API INSEE |
| Cohérence nom / adresse / téléphone (NAP) | 12 | déclaré + BAN |
| Horaires renseignés et à jour | 12 | déclaré |
| Avis : volume, note, taux de réponse | 20 | déclaré (avis d'exemple **fictifs**) |
| Photos récentes (10 minimum) | 10 | déclaré |
| Description et catégorie renseignées | 10 | déclaré |
| Ancienneté de l'établissement | 8 | API INSEE |

Un score n'est pas une note Google : c'est l'écart entre ce qui est vérifiable et ce qui manque.

## 2. Comment on le lance

```bash
cd products/presence-locale

# Démo locale (zéro dépendance, Node ≥ 20)
node scripts/serve.mjs 8787        # http://127.0.0.1:8787/

# Tests unitaires du moteur et de la normalisation (32 tests, 0 échec)
node --test test/

# Contrôles statiques des fichiers publiés : références cassées, imports ES,
# ressources externes, secrets (c'est ce que la CI du dépôt public exécute)
node checks.mjs

# Moteur tel qu'il est déployé : 8 invariants sur une entreprise synthétique
node selftest.mjs

# Vérification de bout en bout, hors ligne (3 établissements réels figés)
node scripts/e2e.mjs

# Vérification de bout en bout CONTRE L'URL PUBLIQUE :
#   - chaque fichier nécessaire répond 200 ;
#   - les .js/.css servis sont identiques octet pour octet aux fichiers testés localement ;
#   - le bandeau de démo et le chargement du module ES sont bien présents.
node scripts/e2e.mjs https://pierreospro.github.io/ex-company-demos/presence-locale/

# Rafraîchir les données réelles (instantané + fixtures)
node scripts/capture.mjs
```

Aucune variable d'environnement, aucune clé, aucun `npm install`.

### Cas de démonstration (données publiques réelles, aucun client)

| SIREN | Entreprise | Ce que le cas démontre |
|---|---|---|
| 947870697 | Lemarchand Plomberie, Rouen | cible prioritaire : artisan récent, 184 concurrents NAF |
| 402256499 | Tourmente Coiffure, Rouen | rue commerçante dense, 580 concurrents NAF (pression maximale) |
| 811398684 | VH Plomberie, Rouen | **opposition au démarchage** → le garde-fou bloque la prospection |

## 3. Déploiement

Publication statique sur GitHub Pages, dossier `presence-locale/` du dépôt
`pierreospro/ex-company-demos` (branche `master`, racine). Recopie de `web/` puis commit :

```bash
gh repo clone pierreospro/ex-company-demos /tmp/ex-company-demos
mkdir -p /tmp/ex-company-demos/presence-locale
cp -r products/presence-locale/web/* /tmp/ex-company-demos/presence-locale/
cd /tmp/ex-company-demos && git add -A && git commit -m "demo(presence-locale): ..." && git push
```

Pages reconstruit en ~1 min. Vérifier ensuite avec `node scripts/e2e.mjs <url>` : le script
compare les empreintes SHA-256 des fichiers servis à ceux du dépôt, donc « ça marche en local »
ne peut pas être confondu avec « c'est en ligne ».

## 4. Coût d'exploitation : **0 € / mois**

| Poste | Coût | Preuve / condition |
|---|---:|---|
| Hébergement (GitHub Pages, dépôt public) | **0 €** | 1 Go de site, 100 Go/mois de bande passante (limite souple GitHub) ; pas de carte bancaire |
| API Recherche d'entreprises (INSEE/RNE) | **0 €** | publique, sans clé, sans inscription ; quota indicatif ~7 requêtes/s par IP |
| API Adresse (BAN) | **0 €** | publique, sans clé |
| Nom de domaine | **0 €** | aucune domaine acheté : URL `*.github.io` |
| Base de données / serveur / CDN | **0 €** | aucun : site 100 % statique |
| Dépendances npm | **0 €** | aucune dépendance |
| Génération PDF (version client) | **0 €** | `reportlab` + `pypdf` dans `./.venv` (open source), voir §6 |
| **Total** | **0 € / mois** | |

**Risque de coût futur, écrit noir sur blanc :** GitHub Pages est gratuit mais soumis à une
limite d'usage raisonnable ; l'API INSEE est gratuite et sans engagement de débit garanti.
Si l'un des deux devenait payant ou limité, l'alternative gratuite est un simple dossier
statique servi par n'importe quel hébergeur (Cloudflare Pages gratuit, ou l'hébergement du
client). Aucun code ne dépend d'un service payant.

**Coût réel : du temps d'agent, pas de l'argent.** Générer un livrable complet prend
quelques secondes ; le temps humain part dans la vérification des champs déclarés, le
recadrage des photos fournies par le client et le relevé de position (§5).

## 5. Limites connues (ce que la démo ne fait pas)

1. **Position mesurée seulement quand un relevé existe.** Pas d'API gratuite, et la page
   `google.fr` bloque l'IP du serveur. La mesure se fait sur **Google Maps**, session anonyme
   sans historique, par un relevé horodaté (capture PNG + SHA-256) : la démo affiche deux blocs
   séparés, « mesuré » (position, résultats examinés, top 3 au moment de la capture, empreinte)
   et « à mesurer » (requête du kit sans relevé). Une requête sans relevé n'est jamais
   « position 0 » ; une fiche non identifiée est « non attribuable » (absence non prouvée).
2. **Aucun avis Google réel lu.** Les 5 avis affichés sont **fictifs** et étiquetés comme tels ;
   seules les réponses sont réellement générées. La note/le volume saisis sont *déclarés*.
3. **Pas d'accès à Google Business Profile.** Le kit est livré en copier-coller ; l'application
   directe sur la fiche exige que le client nous ajoute comme gestionnaire (OAuth, à faire).
4. **Table NAF volontairement bornée à 8 familles** (plomberie/chauffage, électricité,
   serrurerie, coiffure, boulangerie, restauration, garage). Tout autre code tombe sur une
   famille générique « Artisanat » : le livrable reste correct mais moins précis.
5. **Les seuils de densité concurrentielle sont des hypothèses de calibrage** relevées à Rouen
   le 07/12/2026 (`densityRef`), pas une loi. Ils servent à comparer deux communes, pas à
   prédire un classement.
6. **L'instantané de secours vieillit.** Il est daté et affiché comme tel ; il n'est pas
   rafraîchi automatiquement (pas de cron sur GitHub Pages).
7. **Le PDF n'est pas produit par le navigateur.** La démo livre Markdown/JSON/HTML ; le PDF
   d'audit remis au client (3–4 pages : en-tête, date, source par critère, correctifs, position
   mesurée vs à mesurer) est produit **côté agent** (reportlab + relecture pypdf, 3–4 pages
   contrôlées). Ce n'est pas un bouton du site statique, et c'est écrit ici pour que personne ne
   l'annonce autrement.
8. **Pas de mesure d'audience.** Aucun script tiers, donc aucune statistique de visite :
   volontaire (coût 0, pas de cookie, pas de bandeau).
9. **Les photos ne sont pas prises par nous.** La démo nomme et décrit les 10 photos ; le recadrage
   4:3 (720×540), le renommage aux noms du kit et le retrait des métadonnées EXIF (dont le GPS) se
   font **sur les photos fournies par le client**, avec un manifeste JSON (dimensions, octets,
   SHA-256) par fichier. Sans photo fournie, rien n'est fabriqué : aucune image n'est inventée.

## 6. Ce qui manque pour la version payante

| Manque | Pourquoi c'est bloquant | Effort estimé |
|---|---|---|
| ~~**PDF d'audit paginé et marqué** (3–4 pages)~~ **fait** | livré côté agent (en-tête EX-COMPANY, date, source par critère, correctifs, position mesurée/à mesurer), relu par pypdf : 3–4 pages contrôlées ; pas de bouton dans le navigateur (site statique) | 0 — livré le 08/12/2026 |
| **Accès Google Business Profile (OAuth)** | appliquer le kit et lire les vrais avis sans copier-coller | 2–3 j + validation Google |
| ~~**Mesure de position réelle**~~ **fait (relevé + branchement)** | relevé horodaté Google Maps (5 requêtes, capture + SHA-256) rendu dans la démo et dans le PDF ; reste un travail d'agent, pas une API | 0 — livré le 08/12/2026 ; ≈ 15 min/client/mois |
| **Hébergement par client** | la page doit vivre sur le domaine du client, pas sur `github.io` | 0,5 j (Cloudflare Pages au nom du client) |
| **Encaissement** | Stripe/PayPal ne sont pas connectés (approbations #2 en attente) | dépend du propriétaire |
| **Suivi mensuel automatisé** | le 39 €/mois suppose une veille récurrente (cron + PDF de suivi) | 1–2 j |
| **Photos** | prises de vue **fournies par le client** ; recadrage 4:3, renommage et retrait EXIF scriptés, la sélection des sujets reste humaine | par client (sélection + fourniture) |

## 7. Sécurité et conformité

- Aucun secret, aucune clé, aucun `.env` : le code peut être public sans risque.
- Tout contenu injecté dans la page générée est échappé (`esc()`), et le JSON-LD neutralise
  `<` / `>` : un nom d'entreprise ne peut pas casser la balise `<script>`.
- Aucune donnée personnelle collectée, aucun cookie, aucun formulaire envoyé.
- Les données d'entreprise sont publiques (INSEE/RNE) sous licence Etalab 2.0, avec la source
  affichée sur la page générée et dans l'audit.
- Le drapeau `opposition_diffusion_commerciale` est traité comme un veto, pas comme un avis.
- Les identités des trois cas sont réelles et publiques ; **elles ne sont pas des clients**,
  et les avis affichés sont explicitement fictifs.

## 8. État vérifié

| Contrôle | Commande | Résultat (rejoué le 08/12/2026) |
|---|---|---|
| Tests unitaires | `node --test test/` | 32 tests, 32 passés, 0 échec |
| E2E moteur | `node scripts/e2e.mjs` | 4 contrôles (3 établissements réels, scores 60,3 / 61,7 / 65,8 /100) |
| E2E URL publique | `node scripts/e2e.mjs <url>` | 13 contrôles, 7 fichiers en HTTP 200, empreintes SHA-256 identiques |
| CI du dépôt public | `gh run list -R pierreospro/ex-company-demos` | workflow `selftest` : `completed success` à chaque push |
| Rendu navigateur, API en direct | ouverture réelle de l'URL, SIREN saisi | « API INSEE en direct … relues à 00:08:58 », BAN 0.975, audit 60,3/100, page générée, JSON-LD re-parsé 8/8 |
| Garde-fou opposition | SIREN 811398684 | « prospection interdite (opposition au démarchage) » affiché, aucune action de contact proposée |
| Double soumission (course réseau) | deux requêtes lancées à 200 ms d'intervalle, puis clic pendant le chargement initial | la **dernière** requête gagne dans les deux cas (jeton `state.reqSeq` dans `app.js`) ; l'audit affiché correspond toujours au champ visible |

Ces sept contrôles ont été exécutés par `eng-ex` dans la session du 08/12/2026 ; les sorties brutes sont
citées dans le commentaire de la tâche kanban `t_c95c35ae`.
