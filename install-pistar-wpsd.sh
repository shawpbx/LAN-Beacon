#!/usr/bin/env bash
# Root-level launcher for the Pi-Star / WPSD LAN Fleet UDP Beacon installer.
# Delegates directly to beacon-package/install-pistar-wpsd.sh so both:
#   cd /tmp/LAN-Beacon && sudo ./install-pistar-wpsd.sh
# and
#   cd /tmp/LAN-Beacon/beacon-package && sudo ./install-pistar-wpsd.sh
# work seamlessly.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec bash "${SCRIPT_DIR}/beacon-package/install-pistar-wpsd.sh" "$@"
