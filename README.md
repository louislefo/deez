<p align="center">
  <img src="assets/deez_.png" alt="deez_" width="160" />
</p>

# deez_

Client terminal moderne/rétro (**TUI**) et moteur de thèmes personnalisés pour **Deezer Desktop** sur Windows.

## Fonctionnalités

- **Interface Terminal plein écran adaptative (`deez`)** :
  - Disposition en 2 colonnes (sidebar *Mes Playlists* + panneau *Now Playing* et liste de titres).
  - Pochette haute résolution dans le terminal (**SIXEL** sous Windows Terminal, **OSC 1337** sous VS Code) et logo `deez_` par défaut.
  - Égaliseur rétro animé pendant la lecture et barre de progression temps réel.
  - Recherche multi-filtres (**Titres**, **Albums**, **Artistes**, **Playlists**) avec navigation dans les albums/artistes/playlists.
  - Affichage complet des titres de tes playlists et de tes **Coups de cœur**.
  - Démarrage automatique de Deezer Desktop en arrière-plan (caché) et fermeture propre de Deezer quand tu quittes le terminal.
- **Thèmes personnalisés dans Deezer Desktop (`src/`)** :
  - Menu natif `≡ Deezer > Thèmes` : **Normal** (100 % d'origine), **Hyper Light** (ultra minimaliste), **Terminal** (CLI/TUI) et panneau de personnalisation complet (`Alt + C`).

## Installation

```powershell
npm install
npm link
npm run patch
npm run build
```

## Utilisation

Depuis n'importe quel terminal :
```powershell
deez
```

Commandes directes :
```powershell
deez status
deez toggle
deez next
deez flow
deez playlists
deez search "Daft Punk"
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
- `q` ou `Ctrl + C` : Quitter `deez_` et couper la musique

## Restauration

Pour remettre Deezer Desktop à son état 100 % d'origine :
```powershell
npm run restore
```
