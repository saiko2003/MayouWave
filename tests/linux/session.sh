#!/usr/bin/env bash
# Session de test sous Linux : serveur de son muet et compositeur (transparence), puis la commande donnée.
# Usage : xvfb-run -a dbus-run-session -- bash tests/linux/session.sh <commande…>
set -euo pipefail
XDG_RUNTIME_DIR="$(mktemp -d)"
export XDG_RUNTIME_DIR
chmod 700 "$XDG_RUNTIME_DIR"
pulseaudio --start --exit-idle-time=-1
pactl load-module module-null-sink sink_name=mayou >/dev/null
pactl set-default-sink mayou
# Un seul scénario à la fois : le son mesuré est alors celui de l'application testée.
export MAYOU_MONITOR=mayou.monitor MAYOU_LANES=1 MAYOU_SLOW=2
# Sans gestionnaire de fenêtres, « réduire » ne fait rien.
openbox >/dev/null 2>&1 &
picom --backend xrender >/dev/null 2>&1 &
trap 'kill %1 %2 2>/dev/null || true; pulseaudio --kill || true' EXIT
"$@"
