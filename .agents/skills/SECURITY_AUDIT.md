# Agent Sprite Forge — Vendored Skills Security & Prompt-Injection Audit

- **Source Repository**: `https://github.com/0x0funky/agent-sprite-forge`
- **Pinned Commit**: `6b4e565a14712af701d94acd13cdbbeb1633d14a`
- **License**: MIT (`LICENSE-agent-sprite-forge-MIT.md`)
- **Audit Date**: 2026-12-27
- **Auto-Update Policy**: **`DISABLED` (`autoUpdate: false`)** — Skills are frozen, vendored, and SHA-256 checksummed in `.agents/skills/.agent-sprite-forge.install.json` and `.agents/skills/PROVENANCE.json`. ModelScaper **never** pulls or auto-updates skills from GitHub at runtime to eliminate remote prompt-injection and supply-chain drift.

## Vendored Skills (5 Skills · 239 Files)

| Skill | Files | Python Scripts | References | SHA-256 Tree Digest (Prefix) |
| --- | ---: | ---: | ---: | --- |
| `codeart2d` | 42 | 13 | 16 | `d9f8b4c7d557` |
| `generate2dmap` | 87 | 40 | 23 | `f06cbf7f1d9a` |
| `generate2dmedia` | 22 | 9 | 13 | `b1309073935b` |
| `generate2dsprite` | 53 | 28 | 22 | `e8eb89bf5718` |
| `video2dsprite` | 35 | 20 | 15 | `52835e8a4bf7` |

## Static Security & Prompt-Injection Scan Results

Scanned all 1,058 upstream repository files (and all 239 vendored skill files) before execution:

| Check Category | Findings | Disposition |
| --- | ---: | --- |
| Prompt override / jailbreak phrases (`ignore previous`, `system prompt`, etc.) | **0** | Clean |
| Secret / credential exfiltration (`~/.ssh`, `/etc/passwd`, `.aws`, cookies, exfil directives) | **0** | Clean |
| Suspicious shell pipes (`curl \| sh`, `wget \| bash`, `base64 -d \|`, `/dev/tcp`) | **0** | Clean |
| Hidden HTML comment directives (`<!-- ... -->`) | **0** | Clean |
| Dynamic Python code execution (`eval`, `exec`, `__import__`, `pickle.loads`, `os.system`, `shell=True`) | **0** | Clean (2 comment mentions of `codex exec` only) |
| Malicious hidden/bidi Unicode characters | **0** | Clean (only explicit UTF-8 BOM `\ufeff` check in `forge_core.py:502`) |
| `ctypes` native calls | Benign only | Audited: POSIX `renameat2`/`renamex_np` atomic no-replace file writes in `forge_core.py` and Windows version lookup in `codeart_core.py` |
| `requirements.txt` dependencies | 3 standard libs | `numpy>=1.26`, `Pillow>=10.1`, `scipy>=1.11` |
| Outbound network endpoints | Provider APIs only | Only called in `generate2dmedia` when explicitly invoked with user-configured keys (`api.openai.com`, `generativelanguage.googleapis.com`, `api.x.ai`, `ark.ap-southeast.bytepluses.com`, `rest.fal.ai` / `queue.fal.run` / `v3.fal.media`) |

## Operational Guardrails

1. **No Auto-Sync**: Updating these skills requires an explicit human review, re-scan, and git commit.
2. **Budget & Approval Precedence**: ModelScaper's pre-call USD/token threshold policy (`TokenUsageLedger`) and approval gates always take precedence over any per-skill routing notes.
3. **Integrity Verification**: Every file's SHA-256 hash is recorded in `.agent-sprite-forge.install.json` and verified by `forge_doctor.py` (`skills.install: 239 files match the install manifest`).
