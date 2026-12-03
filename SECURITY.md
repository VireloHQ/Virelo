# Security policy

## Report a vulnerability

Use [GitHub's private vulnerability report form](https://github.com/VireloHQ/Virelo/security/advisories/new). Do not open a public issue for a suspected vulnerability.

Describe the impact and provide steps to reproduce the problem safely. For the browser app, include the affected app URL and browser version. For the self-hosted server, include the output of `virelo --version`. Use sample files and remove secrets, private paths, and personal information.

## Edition-specific guidance

- [Browser app security](apps/web/SECURITY.md): hosting and local file access.
- [Self-hosted server security](apps/server/SECURITY.md): runtime, network exposure, and access controls.

For problems that do not involve security, use the [ordinary bug report form](https://github.com/VireloHQ/Virelo/issues/new?template=bug.yml).
