# Dash4 — Articles (extension Firefox)

Crée ou **met à jour** un article du stock Dash4 depuis la fiche produit affichée : **Amazon** (tous les pays), **Alibaba**, **Hikvision** (site du fabricant, toutes langues : `/fr/`, `/en/`…), **Orbita Digital**, **LO Multimedia**, **Tevah** et tout site qui décrit ses produits en données structurées (JSON-LD, microdonnées, balises meta).

## Ce qui est repris de la page

| Champ Dash4 | Amazon | Alibaba | Tevah | Autres sites |
|---|---|---|---|---|
| Désignation | titre du produit | titre (h1) | titre (h1) | JSON-LD / og:title / h1 |
| Référence | « Numéro du modèle », « Référence fabricant » ; à défaut l'ASIN | « Model Number » des attributs clés | « Référence » / SKU | mpn, sku, « Réf. : » |
| Code-barres | EAN des détails | EAN s'il est indiqué | EAN13 | gtin13, gtin… |
| Marque | détails ou « Visiter la boutique X » | « Brand Name » | logo du fabricant, « Marque » | brand |
| Fournisseur | « Amazon » (existant si un fournisseur contient ce nom) | **le vendeur** (nom de la société) | « Tevah » (idem) | nom du site |
| Prix d'achat | prix affiché, devise selon le pays (€, $) | prix du **premier palier** de quantité (US$), palier et commande minimum rappelés | **prix HT** de préférence au TTC | offre JSON-LD, prix HT, prix affiché |
| Image | image principale en grande taille | image principale en taille d'origine | image de couverture | image du produit |
| Description | points clés | attributs clés | description courte | description |

**Hikvision** (site du fabricant, sans prix) : désignation = description du produit + modèle (« Caméra réseau dôme fixe AcuSense 4 MP DS-2CD2143G2-I »), référence = modèle (repris de l'adresse au besoin), marque Hikvision, caractéristiques clés en description, image, **fiche technique PDF ajoutée aux liens** ; catégorie proposée d'après la gamme (enregistreur, centrale → Centrale ; câble ; support, alimentation → Accessoires ; sinon Organe) ; fournisseur et prix laissés à saisir.

**Orbita Digital** (orbitadigital.com) : désignation, SKU comme référence, marque, **prix HT** (le site affiche le TTC avec la TVA espagnole ; le HT est lu dans la page et le TTC rappelé), image en grande taille, fournisseur « Orbita Digital ».

**LO Multimedia** (lomultimedia.com, Dakar) : désignation, référence tirée du titre (« LW-SIR-311 »), marque, **prix en F CFA** (devient directement le coût), image, description, fournisseur « LO Multimedia ».

Tout autre site PrestaShop (comme Orbita Digital) donne aussi son prix HT quand il le publie dans la page.

Tout se corrige avant l'envoi. Pour un champ mal lu : sélectionner le bon texte sur la page, **clic droit › Dash4 : utiliser comme… › Référence** (ou autre) puis rouvrir l'extension (le champ choisi est souligné).

À la création, l'extension :
- signale les articles **déjà dans le stock** avec la même référence ou le même code-barres ;
- crée la marque et le fournisseur s'ils n'existent pas (fournisseur avec l'adresse du site) ;
- envoie le prix en **euro ou dollar** comme prix à l'étranger : l'API calcule le coût en F CFA (taux, taxe et port des Paramètres, aperçu affiché dans la popup) ; un prix en F CFA devient directement le coût ;
- joint l'image (JPEG, PNG ou WebP, 4 Mo max) et ajoute le lien de la page dans les liens de l'article ;
- garde la dernière catégorie choisie.

## Mettre à jour un article existant

Quand l'article est déjà dans le stock (même référence ou même code-barres), la popup le signale avec un bouton **Mettre à jour**. Pour un autre article : **Mettre à jour un article existant…** › chercher par désignation, référence ou code-barres.

En mode mise à jour :
- la liste **Ce qui change** compare la fiche Dash4 à la page, champ par champ (désignation, référence, code-barres, marque, catégorie, unité, description). Seuls les champs **vides dans Dash4** sont cochés d'office ; les autres se cochent à la main. Les valeurs se corrigent dans les champs avant l'envoi ;
- **offre du fournisseur** (fournisseur saisi) : son prix (avec `costs.view`), sa référence (ASIN sur Amazon, sinon la référence) et le lien de la page sont enregistrés dans les fournisseurs de l'article ; s'il n'y est pas encore, il y est ajouté. Si c'est le **fournisseur principal**, son prix devient le coût de l'article (règle de Dash4) ; sinon le coût ne change pas ;
- l'image n'est cochée que si l'article n'en a pas (« Remplacer l'image » sinon) ; le lien de la page et la fiche technique ne sont proposés que s'ils ne sont pas déjà dans ses liens.

Droits : `stock.update` pour mettre à jour (un compte qui n'a que ce droit ouvre directement la recherche).

À la création, le lien de la page est aussi enregistré sur l'offre du fournisseur (référence ASIN pour Amazon). Un nouvel article reçoit le coefficient par défaut de Dash4 (1,2).

Droits : il faut `stock.create` ; le bloc « Prix d'achat » n'apparaît qu'avec `costs.view` (sinon l'article est créé sans coût).

## Installer

**Dernière version : [Releases](https://github.com/desmond8500/dash4firefox/releases)** → fichier `dash4-articles-<version>.xpi`.

- **Version signée** (release marquée « Signée par Mozilla ») : cliquer sur le `.xpi` depuis Firefox, ou le glisser dans une fenêtre Firefox › « Ajouter ». L'extension se met ensuite à jour toute seule (via `updates.json`).
- **Version non signée** (pré-release) : `about:debugging#/runtime/this-firefox` › « Charger un module complémentaire temporaire… » › choisir le `.xpi`. Elle disparaît à la fermeture de Firefox.

### Mises à jour automatiques

- **Version signée** : Firefox lit `updates.json` et installe seul les nouvelles versions ; l'extension lui demande de vérifier toutes les 6 heures et applique la mise à jour dès qu'elle est téléchargée (sans attendre un redémarrage).
- **Dans tous les cas** : l'extension compare sa version à la dernière release GitHub toutes les 6 heures. Une version plus récente affiche **« ↑ »** sur l'icône et un bandeau **« Version x disponible — Mettre à jour »** dans la popup (le bouton ouvre le `.xpi` signé, que Firefox propose d'installer, ou la page de la release si elle n'est pas encore signée).
- Options (⚙) › « Rechercher une mise à jour » : vérification immédiate.

### Activer la signature (une seule fois)

1. Sur [addons.mozilla.org › Gérer les clés d'API](https://addons.mozilla.org/fr/developers/addon/api/key/) (compte Firefox), générer une clé : on obtient un **émetteur JWT** (`user:…`) et un **secret JWT**.
2. Dans ce dépôt GitHub : *Settings › Secrets and variables › Actions › New repository secret* :
   - `AMO_JWT_ISSUER` = l'émetteur JWT ;
   - `AMO_JWT_SECRET` = le secret JWT.
3. *Actions › Release › Run workflow* : la version actuelle est envoyée à Mozilla (canal « non listé » : l'extension n'apparaît pas sur le catalogue public). L'approbation peut prendre de quelques minutes à quelques heures (plus long pour la toute première version) ; le workflow vérifie toutes les heures et remplace la release par le `.xpi` signé dès qu'il est disponible.

## Options

- Adresse de l'API : `https://api.dash4.yonkou.info/api` par défaut.
- Adresse de Dash4 web (lien « Ouvrir dans Dash4 ») : `https://dash4.yonkou.info`.

Une autre adresse d'API (essai en local…) demande l'accès à ce site au moment de l'enregistrement. Les images hors Amazon et Tevah demandent aussi l'accès à leur site au clic sur « Créer ».

## Développer

- Code sans étape de compilation (JavaScript, Manifest V3, Firefox 128 et plus).
- `extension/extract.js` est injecté dans l'onglet au clic ; il renvoie un objet `{ site, designation, reference, barcode, brand, price: { amount, currency, tax }, image, description, url }`. Un nouveau site = une fonction de plus à côté de `amazon()` et `tevah()`.
- Vérifications (Playwright) :
  ```sh
  node tests/extract.check.mjs   # lecture des pages exemples (tests/fixtures)
  node tests/popup.check.mjs     # parcours de la popup avec une API simulée
  ```
- Construire en local : `sh build.sh` → `dist/dash4-articles-<version>.xpi` (non signé).

## Publier une nouvelle version

1. Changer `version` dans `extension/manifest.json` (ex. `1.0.1`) et compléter « Versions » ci-dessous.
2. Pousser sur `main` : le workflow *Release* vérifie l'extension, la fait signer, publie la release `v1.0.1` et ajoute la version à `updates.json` (mise à jour automatique des Firefox qui l'ont installée).

Les sélecteurs de Tevah sont écrits pour une boutique PrestaShop/WooCommerce classique (le site n'a pas pu être consulté pendant le développement : protection anti-robots). Si un champ n'est pas lu, ajouter une page exemple dans `tests/fixtures` et ajuster `tevah()` dans `extension/extract.js`.

## Versions

- **1.4.0** — Mise à jour d'un article existant depuis la page : champs cochés un par un, offre du fournisseur (prix, référence, lien), image et liens sans doublon ; recherche d'un article ; lien de la page enregistré sur l'offre du fournisseur à la création.
- **1.3.0** — Orbita Digital (prix HT) et LO Multimedia (prix en F CFA) ; prix HT des boutiques PrestaShop ; lecture « Marque : … » plus fiable.
- **1.2.0** — Hikvision (hikvision.com, toutes langues) : modèle, description, caractéristiques, image, fiche technique PDF en lien, catégorie proposée.
- **1.1.0** — Alibaba (vendeur comme fournisseur, prix par paliers, attributs clés) ; prix en fourchette « 10 - 15 $ » lus correctement ; mises à jour automatiques (vérification toutes les 6 h, « ↑ » sur l'icône, bandeau dans la popup, recherche manuelle dans les options).
- **1.0.1** — Première version signée par Mozilla (même contenu que 1.0.0 ; Firefox 128 minimum).
- **1.0.0** — Première version : Amazon, Tevah et sites à données structurées ; connexion, doublons, marque et fournisseur créés à la volée, prix en devise, image, lien, sélection au clic droit.
