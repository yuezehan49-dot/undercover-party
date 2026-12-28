#!/usr/bin/env bash
# Usage: bash tests/solo.sh http://localhost:3000 6
set -euo pipefail
base="${1:-http://localhost:3000}/api/rooms"
count="${2:-4}"
response=$(curl -fsS --max-time 30 -i -H 'Content-Type: application/json' -d \
  "{\"name\":\"侦探\",\"config\":{\"totalPlayers\":$count}}" "$base")
token=$(printf '%s\n' "$response" | awk 'tolower($1)=="x-player-token:" {gsub(/\r/,"",$2); print $2}')
code=$(printf '%s\n' "$response" | tail -1 | jq -er .roomCode)
test -n "$token"
echo "ROOM $code"
request() {
  curl -fsS --max-time 30 -H "X-Player-Token: $token" -H 'Content-Type: application/json' "$base/$code/$1" "${@:2}"
}
room=$(request start -X POST)
jq -e --argjson n "$count" '(.players | length) == $n and ([.players[] | select(.isBot)] | length) == ($n-1)
  and (.players[0].word | length > 0) and all(.players[1:][]; has("word")==false and has("role")==false)' <<<"$room" >/dev/null
previous=''
stage=''
line=''
heard='[]'
evidence='[]'
recorded=0
for ((i=0; i<720; i++)); do
  phase=$(jq -r '.phase' <<<"$room")
  step=$(jq -r '[.round,.phase,.currentPlayerSeat,.isRevote]|@tsv' <<<"$room")
  current=$(jq -r '[.round,.phase,.isRevote]|@tsv' <<<"$room")
  cue=$(jq -er '.hostLine' <<<"$room")
  if [[ "$current" != "$stage" ]]; then
    jq -e --argjson seen "$heard" '(.hostLine | length) as $n | $n > 0 and $n <= 20 and
      (.hostLine as $cue | $seen | index($cue) == null) and
      (has("history") or has("hostLines") or has("usedHostLines") | not)' <<<"$room" >/dev/null ||
      { echo "Invalid or repeated host cue at $current" >&2; exit 1; }
    heard=$(jq -c --arg cue "$cue" '. + [$cue]' <<<"$heard")
    stage="$current"
    line="$cue"
  elif [[ "$line" != "$cue" ]]; then
    echo "Host cue changed within $current" >&2
    exit 1
  fi
  if [[ "$step" != "$previous" ]]; then
    echo "$step $line"
    previous="$step"
  fi
  if [[ "$phase" == voting || "$phase" == round_result || "$phase" == game_over ]]; then
    round=$(jq -r .round <<<"$room")
    if [[ "$round" != "$recorded" ]]; then
      evidence=$(jq -c --argjson prior "$evidence" '$prior + .descriptions' <<<"$room")
      recorded="$round"
    fi
  fi
  if [[ "$phase" == game_over ]]; then
    jq -e '(.winner != null) and all(.players[]; .role != null) and all(.players[1:][]; has("word")==false)' <<<"$room" >/dev/null
    jq -e --argjson clues "$evidence" '
      .players as $players | .report as $r |
      ($r.undercoverTell | capture("^(?<seat>[1-8])号说「(?<words>[^」]+)」")) as $tell |
      ($r.summary | length > 0 and length <= 200) and
      ($r.punchline | length > 0 and length <= 30) and
      ($r.undercoverTell | length > 0 and length <= 80) and
      ($r.undercoverSeats == [$players[] | select(.role=="undercover") | .seat]) and
      ($r.quotes | length >= 2 and length <= 3) and
      all($r.quotes[]; . as $q | $players[$q.seat].name == $q.name and
        ($q.tag | length > 0) and ($q.text | length > 0) and
        any($clues[]; .seat == $q.seat and .content == $q.text)) and
      any($r.quotes[]; .seat == 0) and
      any($r.quotes[]; . as $q | $players[$q.seat].role == "undercover" and
        ($tell.seat | tonumber) == $q.seat + 1 and ($q.text | contains($tell.words)))
    ' <<<"$room" >/dev/null
    request state | jq -e --argjson report "$(jq -c .report <<<"$room")" '.report == $report' >/dev/null
    jq '{round,winner,report}' <<<"$room"
    exit 0
  elif jq -e '.phase=="describing" and .currentPlayerSeat==0' <<<"$room" >/dev/null; then
    room=$(request describe -d '{"content":"大家应该都见过它。"}')
  elif jq -e '.phase=="voting" and .players[0].alive and all(.votes[]; .seat!=0)' <<<"$room" >/dev/null; then
    target=$(jq -r '[.players[] | select(.alive and .seat!=0)][-1].seat' <<<"$room")
    room=$(request vote -d "{\"targetSeat\":$target}")
  else
    sleep 0.5
    room=$(request state)
  fi
done
echo "Game did not finish" >&2
exit 1
