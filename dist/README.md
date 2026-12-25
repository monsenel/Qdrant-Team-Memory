# Install from release archives

Download the archive for your harness from [GitHub Releases](https://github.com/pouyaSamie/Qdrant-Team-Memory/releases/latest). Each release includes `SHA256SUMS` with the archive checksums. The examples use version `0.3.0`.

## Codex

Download `codexqdrant-teamMemory-0.3.0.tar.gz` and run:

```sh
tar -xzf codexqdrant-teamMemory-0.3.0.tar.gz
cd codexqdrant-teamMemory
bash install.sh
```

The ZIP contains the same plugin files. Reopen Codex after installation. [Codex setup and uninstall guide](../packages/codexqdrant-teamMemory/README.md)

## Antigravity

Download `agyqdrant-teamMemory-0.3.0.tar.gz` and run:

```sh
tar -xzf agyqdrant-teamMemory-0.3.0.tar.gz
cd agyqdrant-teamMemory
bash install.sh
```

The ZIP contains the same plugin files. Reopen Antigravity after installation. [Antigravity setup guide](../packages/agyqdrant-teamMemory/README.md)

## OpenCode

Download `opencodeqdrant-teamMemory-0.3.0.tar.gz` and run:

```sh
tar -xzf opencodeqdrant-teamMemory-0.3.0.tar.gz
cd opencodeqdrant-teamMemory
bash install.sh
```

The ZIP contains the same plugin files. Reopen OpenCode after installation. [OpenCode setup and uninstall guide](../packages/opencodeqdrant-teamMemory/README.md)

## ZCode

Download `zcodeqdrant-teamMemory-0.3.0.tar.gz` and run:

```sh
tar -xzf zcodeqdrant-teamMemory-0.3.0.tar.gz
cd zcodeqdrant-teamMemory
bash install.sh
```

The ZIP contains the same plugin files. Reopen ZCode after installation. [ZCode setup and uninstall guide](../packages/zcodeqdrant-teamMemory/README.md)

## T3 Code

Download `t3codeqdrant-teamMemory-0.3.0.tar.gz` and run:

```sh
tar -xzf t3codeqdrant-teamMemory-0.3.0.tar.gz
cd t3codeqdrant-teamMemory
bash install.sh
```

The ZIP contains the same plugin files. Restart T3 Code after installation. [T3 Code setup and uninstall guide](../packages/t3codeqdrant-teamMemory/README.md)

## DeepSeek Harness

Download `dshqdrant-teamMemory-0.3.0.tgz` and run:

```sh
dsh plugin --profile web add "$PWD/dshqdrant-teamMemory-0.3.0.tgz"
```

Replace `web` if you use a different profile. In DeepSeek Harness Desktop, use **Plugins → Add plugin** and select the `.tgz`. The optional ZIP contains the same `.tgz` and both installation guides. Restart the harness after installation. [DeepSeek Harness setup guide](../packages/dshqdrant-teamMemory/README.md)
