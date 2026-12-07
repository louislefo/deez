## Summary

Describe the changes in this pull request.

## Commit Convention

This repository uses [Conventional Commits](https://www.conventionalcommits.org/) for automatic versioning when merged into `main`:
- `fix: ...` -> patch release (`1.0.x`)
- `feat: ...` -> minor release (`1.x.0`)
- `feat!: ...` or `BREAKING CHANGE:` -> major release (`x.0.0`)

## Checklist

- [ ] Targeted `dev` for feature/fix work (or `main` for a release PR from `dev`)
- [ ] `npm run check` passes locally
- [ ] No personal paths or secrets committed
