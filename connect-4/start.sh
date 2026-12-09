#!/usr/bin/env bash
# Reinicia el servicio de usuario retro-games (systemd --user, arranca solo al iniciar el equipo).
# Usage: ./start.sh
systemctl --user restart retro-games.service || exit 1
echo "Arcade server reiniciado (systemctl --user status retro-games)."
echo "  Hub        : http://localhost:3000"
echo "  Connect 4  : http://localhost:3000/connect-4/"
echo "  Publico    : https://marchm.net/retro-games/ (via nginx)"
echo "  Logs       : journalctl --user -u retro-games -f"
