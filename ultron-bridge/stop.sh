#!/data/user/0/ai.antigem/files/usr/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
PID_FILE="$DIR/data/bridge.pid"
if [ -f "$PID_FILE" ]; then
  PID=$(cat "$PID_FILE" 2>/dev/null || true)
  if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then
    kill "$PID" && echo "Stopped ULTRON Bridge ($PID)"
  fi
  rm -f "$PID_FILE"
else
  pkill -f "$DIR/server.mjs" 2>/dev/null && echo "Stopped ULTRON Bridge" || echo "Not running"
fi
