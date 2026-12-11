#!/data/user/0/ai.antigem/files/usr/bin/bash
set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
PID_FILE="$DIR/data/bridge.pid"
LOG_FILE="$DIR/data/bridge.log"
mkdir -p "$DIR/data"

if [ -f "$PID_FILE" ]; then
  OLD_PID=$(cat "$PID_FILE" 2>/dev/null || true)
  if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
    echo "ULTRON Bridge already running (PID $OLD_PID)"
    exit 0
  fi
fi

nohup node "$DIR/server.mjs" > "$LOG_FILE" 2>&1 < /dev/null &
NEW_PID=$!
echo "$NEW_PID" > "$PID_FILE"

for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -sf http://127.0.0.1:7747/health >/dev/null 2>&1; then
    echo "ULTRON Bridge started (PID $NEW_PID)"
    exit 0
  fi
  sleep 0.25
done

echo "ULTRON Bridge launched (PID $NEW_PID); check $LOG_FILE"
