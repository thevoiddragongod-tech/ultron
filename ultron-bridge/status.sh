#!/data/user/0/ai.antigem/files/usr/bin/bash
curl -s http://127.0.0.1:7747/health || echo '{"ok":false}'
echo ""
