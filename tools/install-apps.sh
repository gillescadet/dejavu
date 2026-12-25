#!/bin/zsh
# Puts two icons in a folder (the Desktop by default): Déjà Vu Registration for the laptop's screen, Déjà Vu TV for the TV.
# Usage: tools/install-apps.sh [folder]
tools="${0:A:h}"
target="${1:-$HOME/Desktop}"
make_app() { # name, page, icon, identifier
  local app="$target/$1.app"
  rm -rf "$app"
  mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
  cp "$tools/$3.icns" "$app/Contents/Resources/icon.icns"
  print -r -- "#!/bin/zsh
exec ${(q)tools}/open-page.sh $2" > "$app/Contents/MacOS/launch"
  chmod +x "$app/Contents/MacOS/launch"
  cat > "$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>$1</string>
<key>CFBundleIdentifier</key><string>party.dejavu.$4</string>
<key>CFBundleExecutable</key><string>launch</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSUIElement</key><true/>
</dict></plist>
EOF
  touch "$app"
  echo "$app"
}
make_app "Déjà Vu Registration" / register registration
make_app "Déjà Vu TV" /tv tv tv
