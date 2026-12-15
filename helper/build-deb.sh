#!/bin/sh
# Builds the helper's Debian package.
#
#   helper/build-deb.sh VERSION OUTPUT_FOLDER
#
# Prints the package's path.
set -eu
umask 022

version=${1:?Usage: helper/build-deb.sh VERSION OUTPUT_FOLDER}
output=${2:?Usage: helper/build-deb.sh VERSION OUTPUT_FOLDER}
case $version in
    [0-9]*[!A-Za-z0-9.+~-]* | [!0-9]*)
        echo "Not a package version: $version" >&2
        exit 2
        ;;
esac
here=$(cd "$(dirname "$0")" && pwd)
root=$(mktemp -d)
chmod 0755 "$root"
trap 'rm -rf "$root"' EXIT

install -d -m 0755 "$root/DEBIAN" "$root/usr/libexec" "$root/usr/share/polkit-1/actions" \
    "$root/usr/share/doc/mitoshi-cleaner-helper"
install -m 0755 "$here/mitoshi-cleaner-helper" "$root/usr/libexec/mitoshi-cleaner-helper"
install -m 0644 "$here/io.github.tomashgombosh.mitoshi-cleaner.helper.policy" \
    "$root/usr/share/polkit-1/actions/io.github.tomashgombosh.mitoshi-cleaner.helper.policy"
install -m 0644 "$here/../LICENSE" "$root/usr/share/doc/mitoshi-cleaner-helper/copyright"

cat > "$root/DEBIAN/control" <<EOF
Package: mitoshi-cleaner-helper
Version: $version
Architecture: all
Section: admin
Priority: optional
Maintainer: Tomash Gombosh <https://github.com/TomashGombosh/mitoshi/issues>
Depends: pkexec
Homepage: https://github.com/TomashGombosh/mitoshi
Description: Root helper for the Mitoshi Cleaner GNOME extension
 Lets Mitoshi remove old snap versions, system logs older than two weeks and
 downloaded package files. Each cleanup asks for an administrator's password.
EOF

mkdir -p "$output"
package="$output/mitoshi-cleaner-helper_${version}_all.deb"
dpkg-deb --root-owner-group --build "$root" "$package" >/dev/null
echo "$package"
