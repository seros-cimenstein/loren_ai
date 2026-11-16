#!/usr/bin/env bash
# ./install.sh [uninstall]: puts `loren` on PATH (~/.local/bin), the loren-space skill and the loren omp extension
# (/space) into omp, and installs the browser chat's dependencies. Linux and macOS.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
cd "$here"
agent=${PI_CODING_AGENT_DIR:-$HOME/.omp/agent}
bin=$HOME/.local/bin

case ${1:-install} in
install)
	command -v bun >/dev/null || { echo "install.sh: Bun is needed (https://bun.sh)" >&2; exit 1; }
	bun install --frozen-lockfile >/dev/null
	mkdir -p "$bin" "$agent/skills" "$agent/extensions" "$HOME/spaces"
	ln -sfn "$here/bin/loren" "$bin/loren"
	ln -sfn "$here/skill" "$agent/skills/loren-space"
	ln -sfn "$here/omp-ext/loren" "$agent/extensions/loren"
	echo "installed: $bin/loren, omp skill loren-space and extension loren (/space; new omp sessions pick them up); spaces folder: ~/spaces"
	;;
uninstall)
	rm -f "$bin/loren" "$agent/skills/loren-space" "$agent/extensions/loren"
	rm -rf "$here/node_modules"
	echo "uninstalled (~/spaces kept)"
	;;
*)
	echo "usage: $0 [install|uninstall]" >&2
	exit 2
	;;
esac
