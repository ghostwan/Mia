# Mia Lite — transcription de réunions

Version allégée de Mia (dossier `mia-lite/` du dépôt) : elle **enregistre une réunion et la transcrit sur cet
ordinateur**, rien d'autre. Pas de chat, pas de modèle de langage, aucune connexion à vos outils : le
texte obtenu se copie d'un clic pour être collé où vous voulez (le chat de votre navigateur, un document…).

- **Moteur** : combinaisons modèle / langue enregistrées dans les réglages (NVIDIA Parakeet v3 par défaut,
  NVIDIA Canary pour imposer le français, Whisper base…, avec avantages et inconvénients de chacun), choisies
  avant chaque enregistrement ou pour retranscrire une réunion.
  Aucun son ni texte ne quitte la machine ; l'extension n'a aucune permission réseau.
- **En direct** : le texte apparaît au fil des prises de parole. « Copier la suite » copie ce qui est
  nouveau depuis votre dernière copie, pour coller au fur et à mesure pendant la réunion.
- **Après coup** : cochez « Transcrire à la fin » ; rien ne tourne pendant la réunion, la transcription se
  fait à l'arrêt. Le son en attente est gardé sur le disque : onglet fermé ou moteur en panne, rien n'est
  perdu, le bouton « Transcrire » reprend.
- **Reconnaissance des voix** (option) : cliquez sur le prénom de la personne qui parle, ou corrigez un
  prénom dans la transcription ; Mia Lite apprend la voix et attribue ensuite seule les prises de parole.
  Les empreintes vocales restent sur l'appareil (données biométriques : accord des personnes requis).
- **Groupes de participants** : enregistrez une liste de participants sous un nom (« Cérémonies du
  sprint »…) et choisissez-la avant chaque réunion ; « Mettre à jour » enregistre une modification.
- **Participants en pastilles** : prénoms seuls par défaut (initiale du nom pour deux mêmes prénoms),
  voix apprises mises en évidence et proposées à l'ajout (« + Voix apprise »).
- **Son d'un onglet** (option) : pour une réunion Teams ou Meet dans le navigateur, le son de l'onglet
  est capté en plus du micro.

## Installation

1. `git clone` du dépôt Mia (branche `master`).
2. `chrome://extensions` → mode développeur → « Charger l'extension non empaquetée » → le dossier
   **`mia-lite`** du dépôt (la racine du dépôt est Mia, la version complète).
3. Cliquez sur l'icône : l'enregistreur s'ouvre. Dans « Réglages et installation », copiez la commande
   affichée et lancez-la dans un terminal, **depuis la racine du dépôt** :
   `sh native/install.sh <identifiant> --transcription` (macOS et Linux, Node 18+, Python 3.12 fourni par uv ou 3.10 à 3.13 installé, ~1 Go).
   Si le moteur est déjà installé pour Mia, `sh native/install.sh <identifiant de Mia Lite>` suffit : le
   même moteur sert aux deux.
4. « Tester la transcription » doit afficher « prêt ».

Clic droit sur l'icône : « Copier la dernière transcription ».

## Données

Tout est local : `liteSettings`, `liteMeetings` (texte des réunions) et la base IndexedDB
`mia-lite-audio` (son des prises de parole, gardé 7 jours après transcription pour pouvoir
« Retranscrire », réglable). Ces clés sont propres à Mia Lite et distinctes de celles de Mia.

## Structure

| Fichier | Rôle |
| --- | --- |
| `lite/recorder.*` | La page unique : enregistrement, découpage en prises de parole, transcription, copie. |
| `lite/pcm-worklet.js` | Regroupe le son en trames de 100 ms. |
| `lite/text.js` | Mise en forme du texte copié (page et menu de l'icône). |
| `background.js` | Clic sur l'icône, pastille REC, menu « Copier la dernière transcription ». |
| `lib/transcribe.js`, `lib/voices.js` | **Copies** de `../lib/` (une extension ne lit rien hors de son dossier). Un test vérifie qu'elles sont identiques. |
| `../native/` | Hôte natif et moteur, partagés avec Mia. |
| `../tests/e2e/lite-*.js` | Tests de Mia Lite, lancés avec ceux de Mia (`cd tests && npm test`). |
