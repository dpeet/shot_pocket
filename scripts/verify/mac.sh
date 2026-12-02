#!/usr/bin/env bash
# Live-build verification harness: drives the Mac (ssh host $MAC_HOST) from the build host to build the Expo app, run it
# in the iOS Simulator, drive it with Maestro, and pull screenshots back to the build host. See
# docs/reference/verify-harness.md.
#
# The Mac build root is a throwaway tree ($MAC_ROOT/<subdir>), never a git checkout,
# because `sync` rsyncs the build host's working tree over it with --delete.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"

log() { printf '[mac.sh] %s\n' "$*" >&2; }
die() {
  printf '[mac.sh] ERROR: %s\n' "$*" >&2
  exit 1
}

# Preserve caller-supplied env vars while allowing scripts/verify/.env to set defaults.
_env_MAC_HOST="${MAC_HOST-}"
_env_MAC_ROOT="${MAC_ROOT-}"
_env_APP_SUBDIR="${APP_SUBDIR-}"
_env_SIM_DEVICE="${SIM_DEVICE-}"
_env_SIM_RUNTIME="${SIM_RUNTIME-}"
_env_SCHEME="${SCHEME-}"
_env_SHOTPOCKET_EVENT="${SHOTPOCKET_EVENT-}"

if [ -f "$SCRIPT_DIR/.env" ]; then
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/.env"
fi

MAC_HOST="${_env_MAC_HOST:-${MAC_HOST:-}}"
MAC_ROOT="${_env_MAC_ROOT:-${MAC_ROOT:-}}"
APP_SUBDIR="${_env_APP_SUBDIR:-${APP_SUBDIR:-app}}"
# iPhone 18 Pro on the iOS 27.0 runtime because the phones run iOS 27.0.1 and this pair is proven by C0.
SIM_DEVICE="${_env_SIM_DEVICE:-${SIM_DEVICE:-iPhone 18 Pro}}"
SIM_RUNTIME="${_env_SIM_RUNTIME:-${SIM_RUNTIME:-com.apple.CoreSimulator.SimRuntime.iOS-27-0}}"
SCHEME_OVERRIDE="${_env_SCHEME:-${SCHEME:-}}"
SHOTPOCKET_EVENT="${_env_SHOTPOCKET_EVENT:-${SHOTPOCKET_EVENT:-sample}}"

if [ -z "$MAC_HOST" ] || [ -z "$MAC_ROOT" ]; then
  die "MAC_HOST and MAC_ROOT must be set (via environment or scripts/verify/.env; see scripts/verify/.env.example)"
fi

VERIFY_DIR="$REPO_DIR/.verify"
SHOTS_DIR="$VERIFY_DIR/shots"
LOGS_DIR="$VERIFY_DIR/logs"
MAC_APP="$MAC_ROOT/$APP_SUBDIR"

# Run a bash script on the Mac. Non-interactive ssh skips ~/.zshrc, so PATH for node/bun/maestro is set here.
remote() {
  {
    # shellcheck disable=SC2016  # $HOME/$PATH must expand on the Mac, not here
    printf 'set -euo pipefail\nexport PATH="%s/bin:$HOME/.bun/bin:/opt/homebrew/bin:$PATH"\n' "$MAC_ROOT"
    printf 'export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true\n'
    printf 'export SHOTPOCKET_EVENT=%s\n' "$(q "$SHOTPOCKET_EVENT")"
    printf '%s\n' "$1"
  } | ssh "$MAC_HOST" 'bash -s'
}

q() { printf '%q' "$1"; }

# Mac paths must stay inside MAC_ROOT, because install/build run npm ci, prebuild and pod install there and a real
# checkout may sit nearby. MAC_ROOT itself is a deliberate operator override and is not checked.
check_subdir() {
  case "$1" in "" | /* | *..*) die "$2 must be a relative path under $MAC_ROOT without '..': '$1'" ;; esac
}
check_subdir "$APP_SUBDIR" APP_SUBDIR

# Resolve (and boot if needed) the simulator UDID for SIM_DEVICE on SIM_RUNTIME; prints the UDID.
sim_udid() {
  remote "
    udid=\$(xcrun simctl list devices available -j | /usr/bin/python3 -c '
import json, sys
d = json.load(sys.stdin)[\"devices\"].get(sys.argv[1], [])
m = [x[\"udid\"] for x in d if x[\"name\"] == sys.argv[2]]
print(m[0] if m else \"\")' $(q "$SIM_RUNTIME") $(q "$SIM_DEVICE"))
    [ -n \"\$udid\" ] || { echo 'no simulator named $SIM_DEVICE on $SIM_RUNTIME' >&2; exit 1; }
    state=\$(xcrun simctl list devices -j | /usr/bin/python3 -c '
import json, sys
for rt in json.load(sys.stdin)[\"devices\"].values():
    for x in rt:
        if x[\"udid\"] == sys.argv[1]: print(x[\"state\"])' \"\$udid\")
    if [ \"\$state\" != Booted ]; then
      echo \"booting \$udid\" >&2
      xcrun simctl boot \"\$udid\"
      xcrun simctl bootstatus \"\$udid\" >/dev/null
    fi
    echo \"\$udid\"
  "
}

bundle_id() {
  remote "cd $(q "$MAC_APP") && node -p \"require('./app.json').expo.ios.bundleIdentifier\""
}

cmd_sync() {
  local src="${1:-}" dest="${2:-}"
  [ -n "$src" ] && [ -n "$dest" ] || die "usage: sync <local-dir> <mac-subdir>   (e.g. sync . app; pack/ rides along, or sync pack app/pack alone)"
  [ -d "$src" ] || die "local dir not found: $src"
  check_subdir "$dest" mac-subdir
  # The exclude below only filters source_images/ inside a larger tree, so refuse it (or anything in it) as the source.
  local src_real originals
  src_real="$(realpath "$src")"
  originals="$(realpath -m "$REPO_DIR/source_images")"
  case "$src_real/" in "$originals"/*) die "refusing to sync source_images/ (the owner's originals never leave the build host): $src" ;; esac
  local is_repo_sync=0 is_private=0
  if [ -f "$src/scripts/select-content.ts" ]; then
    is_repo_sync=1
    (cd "$src" && SHOTPOCKET_EVENT="$SHOTPOCKET_EVENT" node scripts/select-content.ts)
    if [ ! -f "$src/content/events/$SHOTPOCKET_EVENT/event.json" ] &&
      [ -f "$src/content/events/private/$SHOTPOCKET_EVENT/event.json" ]; then
      is_private=1
    fi
  fi
  remote "mkdir -p $(q "$MAC_ROOT/$dest")"
  # source_images/ (the owner's originals) never leave the build host; pack/ is not excluded because the app bundles it.
  # .env* stays on the build host unless SYNC_ENV_LOCAL=1, which sends .env.local only (for a build that needs EXPO_PUBLIC_*).
  local filters=()
  [ "${SYNC_ENV_LOCAL:-0}" = 1 ] && filters+=(--include /.env.local)
  if [ "$is_private" = 0 ]; then
    filters+=(--exclude /content/events/private)
  fi
  filters+=(--exclude /node_modules --exclude /ios --exclude /android --exclude .git --exclude .verify --exclude .expo
    --exclude source_images --exclude '.env*')
  # --delete keeps the Mac tree an exact mirror; excluded paths (deps, generated native projects, a previously sent
  # .env.local) are also protected from deletion, so npm install and prebuild output survive a re-sync.
  rsync -a --delete --itemize-changes "${filters[@]}" "${src%/}/" "$MAC_HOST:$MAC_ROOT/$dest/" | tail -n 20
  if [ "$is_repo_sync" = 1 ] && [ "$is_private" = 0 ]; then
    remote "rm -rf $(q "$MAC_ROOT/$dest/content/events/private")"
  fi
  log "synced $src -> $MAC_HOST:$MAC_ROOT/$dest (event: $SHOTPOCKET_EVENT, env.local: ${SYNC_ENV_LOCAL:-0})"
}

# CocoaPods comes from bundler into MAC_ROOT/.bundle plus a `pod` shim in MAC_ROOT/bin (on remote()'s PATH), because
# the Mac has no CocoaPods and the harness must not install anything system-wide.
ensure_pods() {
  scp -q "$REPO_DIR/scripts/verify/Gemfile" "$MAC_HOST:$MAC_ROOT/Gemfile"
  remote "cd $(q "$MAC_ROOT") && mkdir -p bin
    export BUNDLE_GEMFILE=\$PWD/Gemfile BUNDLE_PATH=\$PWD/.bundle
    bundle check >/dev/null 2>&1 || bundle install --quiet
    cat > bin/pod <<'SHIM'
#!/bin/bash
export BUNDLE_GEMFILE=\"$MAC_ROOT/Gemfile\" BUNDLE_PATH=\"$MAC_ROOT/.bundle\"
exec /opt/homebrew/bin/bundle exec pod \"\$@\"
SHIM
    chmod +x bin/pod
    echo \"pod \$(bin/pod --version) via bundler\""
}

cmd_install() {
  ensure_pods
  log "npm install in $MAC_HOST:$MAC_APP (honors the app's .npmrc min-release-age)"
  # Skip when node_modules already matches the synced lockfile (rsync keeps the build host's mtimes), because the Mac's
  # internet may be slow and a full npm ci took 9 min in C0. FORCE=1 reinstalls anyway.
  remote "cd $(q "$MAC_APP")
    grep -q '^min-release-age=' .npmrc 2>/dev/null || { echo 'missing min-release-age in .npmrc' >&2; exit 1; }
    if [ '${FORCE:-0}' != 1 ] && [ -f package-lock.json ] && [ node_modules/.package-lock.json -nt package-lock.json ]; then
      echo 'node_modules is newer than package-lock.json; skipping (FORCE=1 to reinstall)'
      node scripts/select-content.ts
    elif [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi" 2>&1 |
    tail -n 15
  local active_id
  active_id="$(remote "cd $(q "$MAC_APP") && node -e \"const fs = require('node:fs'); const m = fs.readFileSync('content/active-event.ts', 'utf8').match(/ACTIVE_EVENT_ID[^=]*=\\s*['\\\"]([^'\\\"]+)['\\\"]/); if (!m) process.exit(1); console.log(m[1]);\"")"
  log "active event on $MAC_HOST: $active_id"
  [ "$active_id" = "$SHOTPOCKET_EVENT" ] || die "expected ACTIVE_EVENT_ID=$SHOTPOCKET_EVENT on $MAC_HOST, got '$active_id'"
  log "install done"
}

# Build with prebuild + xcodebuild (not `expo run:ios`) so the same path works for Debug and Release and does not
# depend on Expo CLI locating Simulator.app, which macOS 27 replaced with DeviceHub.app.
cmd_build() {
  local config="${1:-}"
  case "$config" in Debug | Release) ;; *) die "usage: build <Debug|Release>" ;; esac
  local udid
  udid="$(sim_udid)"
  mkdir -p "$LOGS_DIR"
  local logf="$LOGS_DIR/build-$APP_SUBDIR-$config.log"
  log "building $config for $SIM_DEVICE ($udid); full log: $logf"
  local start=$SECONDS
  if ! remote "cd $(q "$MAC_APP")
    if [ ! -d ios ] || [ app.json -nt ios/Podfile.lock ] || [ package.json -nt ios/Podfile.lock ]; then
      echo '== expo prebuild -p ios'
      CI=1 npx expo prebuild -p ios --no-install
      (cd ios && pod install)
    fi
    # iOS 27 needs the scene lifecycle (expo-build-properties ios.enableSceneSupport); fail before a 3-minute build.
    grep -q UIApplicationSceneManifest ios/*/Info.plist ||
      { echo 'Info.plist lacks UIApplicationSceneManifest: set expo-build-properties ios.enableSceneSupport=true' >&2; exit 1; }
    ws=\$(ls -d ios/*.xcworkspace | head -n 1)
    scheme=$(q "$SCHEME_OVERRIDE")
    [ -n \"\$scheme\" ] || scheme=\$(basename \"\$ws\" .xcworkspace)
    echo \"== xcodebuild \$ws scheme=\$scheme config=$config\"
    xcodebuild -workspace \"\$ws\" -scheme \"\$scheme\" -configuration $config -sdk iphonesimulator \
      -destination id=$udid -derivedDataPath $(q "$MAC_ROOT/dd/$APP_SUBDIR") build
    app=\$(ls -d $(q "$MAC_ROOT/dd/$APP_SUBDIR")/Build/Products/$config-iphonesimulator/*.app | head -n 1)
    echo \"== simctl install \$app\"
    xcrun simctl install $udid \"\$app\"" >"$logf" 2>&1; then
    tail -n 40 "$logf" >&2
    die "build $config failed after $((SECONDS - start))s (see $logf)"
  fi
  grep -E '^== |BUILD SUCCEEDED' "$logf" >&2 || true
  log "build $config installed on $udid in $((SECONDS - start))s"
}

cmd_launch() {
  local udid bid
  udid="$(sim_udid)"
  bid="$(bundle_id)"
  remote "xcrun simctl terminate $udid $(q "$bid") 2>/dev/null || true; xcrun simctl launch $udid $(q "$bid")"
  log "launched $bid on $udid"
}

cmd_shot() {
  local name="${1:-}"
  [ -n "$name" ] || die "usage: shot <name>"
  local udid remote_png="/tmp/shotpocket-$name.png"
  udid="$(sim_udid)"
  mkdir -p "$SHOTS_DIR"
  remote "xcrun simctl io $udid screenshot $(q "$remote_png") >/dev/null"
  scp -q "$MAC_HOST:$remote_png" "$SHOTS_DIR/$name.png"
  log "screenshot -> $SHOTS_DIR/$name.png"
}

# Flows that interact with pose tiles, viewer, or the Poses filter panel (hidden when the pack has zero images).
flow_needs_poses() {
  case "$1" in
    c3-p7-poses | c45-event | poses-zoom | pose-reorder | tile-hold | tile-shots | design-pass-shots | final-shots | panel-grabber)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

pack_image_count() {
  remote "if [ ! -f $(q "$MAC_APP/pack/manifest.json") ]; then echo 0; exit 0; fi
    node -e 'const fs = require(\"node:fs\"); try { const m = JSON.parse(fs.readFileSync(process.argv[1], \"utf8\")); console.log(Array.isArray(m.images) ? m.images.length : 0); } catch { console.log(0); }' $(q "$MAC_APP/pack/manifest.json")"
}

cmd_flow() {
  local flow="${1:-}"
  [ -f "$flow" ] || die "usage: flow <maestro-yaml> (file not found: ${flow:-<none>})"
  local name
  name="$(basename "$flow" .yaml)"
  if flow_needs_poses "$name"; then
    local image_count
    image_count="$(pack_image_count)"
    if [ "${image_count:-0}" -eq 0 ]; then
      log "skip $name: needs a local photo pack"
      return 0
    fi
  fi
  local udid rdir
  udid="$(sim_udid)"
  rdir="$MAC_ROOT/maestro/$name"
  mkdir -p "$SHOTS_DIR" "$LOGS_DIR"
  remote "rm -rf $(q "$rdir") && mkdir -p $(q "$rdir")"
  scp -q "$flow" "$MAC_HOST:$rdir/flow.yaml"
  # runFlow paths resolve relative to flow.yaml, so shared subflows must sit beside it.
  local subdir; subdir="$(dirname "$flow")/subflows"
  if [ -d "$subdir" ]; then scp -qr "$subdir" "$MAC_HOST:$rdir/"; fi
  local logf="$LOGS_DIR/flow-$name.log" rc=0
  log "running maestro flow $flow on $udid; log: $logf"
  # takeScreenshot paths resolve relative to the working directory, so run from rdir and pull every PNG back.
  remote "cd $(q "$rdir") && maestro --device $udid test --test-output-dir out flow.yaml" >"$logf" 2>&1 || rc=$?
  grep -vE 'WARNING|sun\.misc|jdk\.internal|--enable|final field|java\.lang' "$logf" | tail -n 30 >&2 || true
  # Maestro nests screenshots under out/<timestamp>/<flow>/takeScreenshot/; flatten them to shots/<flow-name>/<step>.png.
  remote "cd $(q "$rdir") && mkdir -p shots && { [ ! -d out ] || find out -name '*.png' -exec cp {} shots/ \\; ; }"
  rm -rf "${SHOTS_DIR:?}/$name"
  rsync -a "$MAC_HOST:$rdir/shots/" "$SHOTS_DIR/$name/"
  ls -1 "$SHOTS_DIR/$name" >&2
  [ "$rc" -eq 0 ] || die "maestro flow $name failed (rc=$rc); screenshots pulled to $SHOTS_DIR/$name"
  log "flow $name passed; screenshots in $SHOTS_DIR/$name"
}

# Debug builds send JS console output to Metro, so this tails the Metro log when Metro is running. Release builds do not
# forward console.log anywhere (C0 checked), so for Release only the app's native errors/faults from the unified log show.
cmd_logs() {
  local minutes="${1:-2}" udid bid session="shotpocket-metro-$APP_SUBDIR"
  [[ "$minutes" =~ ^[0-9]+$ ]] || die "usage: logs [minutes]   (whole minutes, e.g. 5, not '$minutes')"
  udid="$(sim_udid)"
  bid="$(bundle_id)"
  log "Metro log tail (Debug JS console) and last ${minutes}m of native errors for $bid"
  remote "if tmux has-session -t $session 2>/dev/null; then echo '== Metro /tmp/$session.log'; tail -n 40 /tmp/$session.log; fi
    exe=\$(xcrun simctl appinfo $udid $(q "$bid") | awk -F' = ' '/CFBundleExecutable/ {gsub(/[\";]/, \"\", \$2); print \$2}')
    [ -n \"\$exe\" ] || { echo 'app not installed' >&2; exit 1; }
    echo \"== unified log, process \$exe\"
    xcrun simctl spawn $udid log show --last ${minutes}m --style compact \\
      --predicate \"process == '\$exe' AND (subsystem == 'com.facebook.react.log' OR messageType == error OR messageType == fault)\" |
      grep -v 'statusBarStyle\|keyboard was not even present\|animationDidStop\|cannot add handler to 0' | tail -n 40"
}

cmd_reset_app() {
  local udid bid
  udid="$(sim_udid)"
  bid="$(bundle_id)"
  remote "xcrun simctl terminate $udid $(q "$bid") 2>/dev/null || true
    xcrun simctl uninstall $udid $(q "$bid")"
  log "uninstalled $bid from $udid (app data erased); run 'build' again to reinstall"
}

# Debug builds load JS from Metro on the Mac; Release embeds the bundle and needs no Metro.
cmd_metro() {
  local action="${1:-}" session="shotpocket-metro-$APP_SUBDIR"
  case "$action" in
    start)
      remote "tmux has-session -t $session 2>/dev/null && { echo 'metro already running' >&2; exit 0; }
        tmux new-session -d -s $session -c $(q "$MAC_APP") \
          'export PATH=\$HOME/.bun/bin:/opt/homebrew/bin:\$PATH; CI=1 npx expo start --port 8081 2>&1 | tee /tmp/$session.log'
        for _ in \$(seq 1 60); do curl -fs localhost:8081/status | grep running >/dev/null && exit 0; sleep 1; done
        echo 'metro did not answer /status within 60s' >&2; exit 1"
      log "metro running in Mac tmux session $session (log /tmp/$session.log on the Mac)"
      ;;
    stop)
      remote "tmux kill-session -t $session 2>/dev/null || true
        # tmux kill-session can leave the node child listening, so also kill 8081 listeners, but only ones whose cwd is
        # under MAC_ROOT, in case another Metro is running on 8081 from a separate checkout.
        for pid in \$(lsof -ti tcp:8081 || true); do
          cwd=\$(lsof -a -p \"\$pid\" -d cwd -Fn | sed -n 's/^n//p')
          case \"\$cwd/\" in $(q "$MAC_ROOT")/*) kill \"\$pid\" && echo \"killed metro pid \$pid (\$cwd)\" ;;
            *) echo \"left 8081 listener pid \$pid alone (cwd \$cwd is outside $MAC_ROOT)\" >&2 ;; esac
        done"
      log "metro stopped ($session)"
      ;;
    *) die "usage: metro <start|stop>" ;;
  esac
}

usage() {
  cat >&2 <<EOF
usage: APP_SUBDIR=<subdir> scripts/verify/mac.sh <command> [args]
  sync <local-dir> <mac-subdir>  rsync build-host dir to $MAC_ROOT/<mac-subdir>; never sends node_modules, ios, android, .git,
                                 .verify, .expo, source_images, .env* (SYNC_ENV_LOCAL=1 sends .env.local only)
  install                        CocoaPods via bundler + npm ci in the Mac app dir (skipped if lockfile unchanged; FORCE=1)
  build <Debug|Release>          prebuild if needed, xcodebuild for the simulator, install on it
  launch                         (re)launch the app on the simulator
  shot <name>                    screenshot -> .verify/shots/<name>.png
  flow <maestro-yaml>            run a Maestro flow, pull its screenshots into .verify/shots/<flow-name>/
  logs [minutes]                 Metro log tail (Debug JS console) + the app's native errors from the simulator log
  reset-app                      uninstall the app (clean first launch after the next build)
  metro <start|stop>             Metro dev server on the Mac (Debug builds only)
env: MAC_HOST=$MAC_HOST MAC_ROOT=$MAC_ROOT APP_SUBDIR=$APP_SUBDIR SIM_DEVICE="$SIM_DEVICE" SIM_RUNTIME=$SIM_RUNTIME SHOTPOCKET_EVENT=$SHOTPOCKET_EVENT
EOF
  exit 2
}

main() {
  local cmd="${1:-}"
  [ $# -gt 0 ] && shift
  case "$cmd" in
    sync) cmd_sync "$@" ;;
    install) cmd_install ;;
    build) cmd_build "$@" ;;
    launch) cmd_launch ;;
    shot) cmd_shot "$@" ;;
    flow) cmd_flow "$@" ;;
    logs) cmd_logs "$@" ;;
    reset-app) cmd_reset_app ;;
    metro) cmd_metro "$@" ;;
    *) usage ;;
  esac
}

main "$@"
