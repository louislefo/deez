# Deez

Client terminal moderne/rétro (**TUI**) et moteur de thèmes personnalisés pour **Deezer Desktop** sur Windows.

## Fonctionnalités

- **Interface Terminal plein écran adaptative (`cli/deez.mjs`)** :
  - Disposition en 2 colonnes (sidebar *Mes Playlists* + panneau *Now Playing* et liste de titres).
  - Pochette haute résolution dans le terminal (**SIXEL** sous Windows Terminal, **OSC 1337** sous VS Code).
  - Égaliseur rétro animé pendant la lecture et barre de progression temps réel.
  - Recherche multi-filtres (**Titres**, **Albums**, **Artistes**, **Playlists**) avec navigation dans les albums/artistes/playlists.
  - Affichage complet des titres de tes playlists et de tes **Coups de cœur**.
  - Démarrage automatique de Deezer Desktop en arrière-plan (caché) et fermeture propre de Deezer quand tu quittes le terminal.
- **Thèmes personnalisés dans Deezer Desktop (`src/`)** :
  - Menu natif `≡ Deezer > Thèmes` : **Normal** (100 % d'origine), **Hyper Light** (ultra minimaliste), **Terminal** (CLI/TUI) et panneau de personnalisation complet (`Alt + C`).

## Installation

```powershell
npm install
npm run patch
npm run build
```

## Utilisation

```powershell
npm start
```

Commandes directes :
```powershell
node cli/deez.mjs status
node cli/deez.mjs toggle
node cli/deez.mjs next
node cli/deez.mjs flow
node cli/deez.mjs playlists
node cli/deez.mjs search "Daft Punk"
```

## Raccourcis clavier (TUI)

- `Espace` : Play / Pause
- `n` / `p` (ou flèches gauche/droite) : Suivant / Précédent
- `+` / `-` : Volume
- `s` : Shuffle
- `r` : Repeat
- `f` : Lancer Flow
- `/` : Rechercher (`Tab` pour changer de catégorie)
- `1` / `2` ou `h` / `l` : Basculer entre Recherche et Mes Playlists
- `Entrée` : Ouvrir une playlist / album / artiste ou lancer le titre sélectionné
- `Shift + P` : Lancer toute la playlist sélectionnée
- `w` : Afficher / masquer la fenêtre Deezer Desktop
- `q` ou `Ctrl + C` : Quitter Deez et couper la musique

## Restauration

Pour remettre Deezer Desktop à son état 100 % d'origine :
```powershell
npm run restore
```
